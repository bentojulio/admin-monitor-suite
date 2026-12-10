import { afterEach, beforeEach, describe, expect, it } from "vitest";
import qs from "qs";
import { api } from "../config/api";
import {
  deletePagesOfWebsites,
  getDeletePagesOfWebsitesFeedback,
  PAGES_DELETE_CHUNK_SIZE,
} from "./pages";

const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { response: { status } });

/**
 * Backend falso: `pagesByWebsite` diz quantas páginas tem cada sítio web (ids websiteId*10000 + n).
 * GET /pages respeita pagination[limit]/[page] e filters[websiteId]; DELETE /pages remove os ids.
 * `fail(config)` pode devolver um estado HTTP para simular erros.
 */
function installFakeBackend(pagesByWebsite, fail = () => null) {
  const store = new Map(
    Object.entries(pagesByWebsite).map(([websiteId, count]) => [
      Number(websiteId),
      Array.from({ length: count }, (_, i) => Number(websiteId) * 10000 + i + 1),
    ])
  );
  const requests = [];
  api.defaults.adapter = async (config) => {
    const [path, query = ""] = config.url.split("?");
    const params = qs.parse(query);
    requests.push({ method: config.method, path, params, body: config.data ? JSON.parse(config.data) : undefined });
    const status = fail({ method: config.method, path, params, body: config.data ? JSON.parse(config.data) : undefined });
    if (status) throw httpError(status);
    if (config.method === "get" && path === "/pages") {
      const ids = store.get(Number(params.filters?.websiteId)) ?? [];
      const limit = Number(params.pagination.limit);
      const page = Number(params.pagination.page);
      const data = ids.slice((page - 1) * limit, page * limit).map((id) => ({ id, url: `https://x/${id}` }));
      return { status: 200, data: { data, pagination: { totalItems: ids.length } }, headers: {}, config };
    }
    const deleteMatch = config.method === "delete" && path.match(/^\/pages\/website\/(\d+)$/);
    if (deleteMatch) {
      // DELETE /pages/website/:websiteId: todas as páginas do corpo têm de ser desse sítio web.
      const websiteId = Number(deleteMatch[1]);
      const pageIds = JSON.parse(config.data).pageIds;
      if (!pageIds.every((id) => Math.floor(id / 10000) === websiteId)) throw httpError(400);
      return { status: 200, data: "", headers: {}, config };
    }
    throw httpError(404);
  };
  return requests;
}

describe("deletePagesOfWebsites", () => {
  let originalAdapter;
  beforeEach(() => {
    originalAdapter = api.defaults.adapter;
  });
  afterEach(() => {
    api.defaults.adapter = originalAdapter;
  });

  it("lê todas as páginas de listagem (limite 100) e elimina em blocos de 100", async () => {
    const requests = installFakeBackend({ 7: 250 });

    const result = await deletePagesOfWebsites([7]);

    const gets = requests.filter((r) => r.method === "get");
    expect(gets.map((r) => r.params.pagination)).toEqual([
      { limit: "100", page: "1" },
      { limit: "100", page: "2" },
      { limit: "100", page: "3" },
    ]);
    expect(gets.every((r) => r.params.filters.websiteId === "7")).toBe(true);

    const deletes = requests.filter((r) => r.method === "delete");
    expect(PAGES_DELETE_CHUNK_SIZE).toBe(100);
    expect(deletes.map((r) => r.body.pageIds.length)).toEqual([100, 100, 50]);
    expect(new Set(deletes.flatMap((r) => r.body.pageIds)).size).toBe(250);

    expect(result).toEqual({ total: 1, succeeded: [{ websiteId: 7, pages: 250 }], failed: [], pagesRemoved: 250 });
  });

  it("para de paginar quando já leu totalItems, mesmo com uma página cheia", async () => {
    const requests = installFakeBackend({ 3: 100 });
    await deletePagesOfWebsites([3]);
    expect(requests.filter((r) => r.method === "get")).toHaveLength(1);
    expect(requests.filter((r) => r.method === "delete")).toHaveLength(1);
  });

  it("não chama DELETE para um sítio web sem páginas e conta-o como sucesso", async () => {
    const requests = installFakeBackend({ 5: 0 });
    const result = await deletePagesOfWebsites([5]);
    expect(requests.filter((r) => r.method === "delete")).toHaveLength(0);
    expect(result).toEqual({ total: 1, succeeded: [{ websiteId: 5, pages: 0 }], failed: [], pagesRemoved: 0 });
    expect(getDeletePagesOfWebsitesFeedback(result).key).toBe("PAGES_DELETE.no_pages");
  });

  it("recolhe falhas parciais sem rejeitar e sem parar os outros sítios web", async () => {
    // O sítio web 2 falha no segundo bloco; o 3 falha logo na listagem.
    installFakeBackend({ 1: 30, 2: 150, 3: 10, 4: 5 }, ({ method, path, params, body }) => {
      if (method === "delete" && body.pageIds[0] === 20101) return 500;
      if (method === "get" && path === "/pages" && params.filters.websiteId === "3") return 500;
      return null;
    });

    const result = await deletePagesOfWebsites(["1", 2, 3, 4, 4], { concurrency: 2 });

    expect(result.total).toBe(4);
    expect(result.succeeded).toEqual([
      { websiteId: 1, pages: 30 },
      { websiteId: 4, pages: 5 },
    ]);
    expect(result.failed.map((f) => [f.websiteId, f.error.response.status])).toEqual([
      [2, 500],
      [3, 500],
    ]);
    // 30 + 5 + o primeiro bloco de 100 do sítio web 2.
    expect(result.pagesRemoved).toBe(135);
    expect(getDeletePagesOfWebsitesFeedback(result)).toEqual({
      key: "PAGES_DELETE.partial",
      params: { failed: 2, total: 4 },
      role: "alert",
    });
  });

  it("comunica 403 quando nenhum sítio web pôde ser tratado por falta de permissão", async () => {
    installFakeBackend({ 1: 3, 2: 3 }, ({ method }) => (method === "delete" ? 403 : null));
    const result = await deletePagesOfWebsites([1, 2]);
    expect(result.succeeded).toEqual([]);
    expect(result.failed).toHaveLength(2);
    expect(getDeletePagesOfWebsitesFeedback(result)).toEqual({ key: "PAGES_DELETE.forbidden", params: {}, role: "alert" });
  });

  it("respeita o limite de concorrência", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const ids = [1, 2, 3, 4, 5, 6, 7, 8];
    api.defaults.adapter = async (config) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      return { status: 200, data: { data: [], pagination: { totalItems: 0 } }, headers: {}, config };
    };
    const result = await deletePagesOfWebsites(ids, { concurrency: 3 });
    expect(result.succeeded).toHaveLength(8);
    expect(maxInFlight).toBeLessThanOrEqual(3);
  });
});

describe("getDeletePagesOfWebsitesFeedback", () => {
  it("sucesso com o número de páginas retiradas", () => {
    expect(
      getDeletePagesOfWebsitesFeedback({ total: 2, succeeded: [{}, {}], failed: [], pagesRemoved: 12 })
    ).toEqual({ key: "PAGES_DELETE.success", params: { count: 12 }, role: "status" });
  });

  it("erro genérico quando tudo falha sem 403", () => {
    expect(
      getDeletePagesOfWebsitesFeedback({ total: 1, succeeded: [], failed: [{ websiteId: 1, error: httpError(500) }] })
    ).toEqual({ key: "PAGES_DELETE.error", params: {}, role: "alert" });
    expect(
      getDeletePagesOfWebsitesFeedback({ total: 1, succeeded: [], failed: [{ websiteId: 1, error: new Error("network") }] }).key
    ).toBe("PAGES_DELETE.error");
  });
});
