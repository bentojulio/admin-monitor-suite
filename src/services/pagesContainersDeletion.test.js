import { afterEach, beforeEach, describe, expect, it } from "vitest";
import qs from "qs";
import { api } from "../config/api";
import { deletePagesOfContainers, getDeletePagesOfContainersFeedback } from "./pages";

const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { response: { status } });

/**
 * Backend falso para a cadeia contentor -> sítios web -> páginas.
 * `websitesByFilter` = { "tagId:1": [10, 11], ... }; `pagesByWebsite` = { 10: 3, ... }.
 * `fail(request)` pode devolver um estado HTTP para simular erros.
 */
function installFakeBackend({ websitesByFilter, pagesByWebsite }, fail = () => null) {
  const requests = [];
  const paginate = (items, params) => {
    const limit = Number(params.pagination.limit);
    const page = Number(params.pagination.page);
    return { data: items.slice((page - 1) * limit, page * limit), pagination: { totalItems: items.length } };
  };
  api.defaults.adapter = async (config) => {
    const [path, query = ""] = config.url.split("?");
    const params = qs.parse(query);
    const request = { method: config.method, path, params, body: config.data ? JSON.parse(config.data) : undefined };
    requests.push(request);
    const status = fail(request);
    if (status) throw httpError(status);
    if (config.method === "get" && path === "/websites") {
      const [filter, value] = Object.entries(params.filters ?? {})[0] ?? [];
      const ids = websitesByFilter[`${filter}:${value}`] ?? [];
      return { status: 200, data: paginate(ids.map((id) => ({ id, title: `W${id}` })), params), headers: {}, config };
    }
    if (config.method === "get" && path === "/pages") {
      const websiteId = Number(params.filters.websiteId);
      const ids = Array.from({ length: pagesByWebsite[websiteId] ?? 0 }, (_, i) => websiteId * 1000 + i + 1);
      return { status: 200, data: paginate(ids.map((id) => ({ id })), params), headers: {}, config };
    }
    const deleteMatch = config.method === "delete" && path.match(/^\/pages\/website\/(\d+)$/);
    if (deleteMatch) {
      // DELETE /pages/website/:websiteId: todas as páginas do corpo têm de ser desse sítio web.
      const websiteId = Number(deleteMatch[1]);
      const pageIds = JSON.parse(config.data).pageIds;
      if (!pageIds.every((id) => Math.floor(id / 1000) === websiteId)) throw httpError(400);
      return { status: 200, data: "", headers: {}, config };
    }
    throw httpError(404);
  };
  return requests;
}

describe("deletePagesOfContainers", () => {
  let originalAdapter;
  beforeEach(() => {
    originalAdapter = api.defaults.adapter;
  });
  afterEach(() => {
    api.defaults.adapter = originalAdapter;
  });

  it.each([
    ["tag", "tagId"],
    ["directory", "directoryId"],
    ["institution", "institutionId"],
  ])("%s: filtra /websites por filters[%s] e elimina as páginas de cada sítio web", async (kind, filter) => {
    const requests = installFakeBackend({
      websitesByFilter: { [`${filter}:1`]: [10, 11] },
      pagesByWebsite: { 10: 3, 11: 2 },
    });

    const result = await deletePagesOfContainers(kind, [1]);

    const websiteGets = requests.filter((r) => r.path === "/websites");
    expect(websiteGets).toHaveLength(1);
    expect(websiteGets[0].params).toEqual({ pagination: { limit: "100", page: "1" }, filters: { [filter]: "1" } });
    const deleted = requests.filter((r) => r.method === "delete").flatMap((r) => r.body.pageIds);
    expect(deleted.sort()).toEqual([10001, 10002, 10003, 11001, 11002]);
    expect(result.pagesRemoved).toBe(5);
    expect(result.containers).toEqual({ kind, total: 1, succeeded: [1], failed: [] });
    expect(getDeletePagesOfContainersFeedback(result)).toEqual({
      key: "PAGES_DELETE.success",
      params: { count: 5 },
      role: "status",
    });
  });

  it("pagina /websites (100 por pedido) e não repete sítios web partilhados entre contentores", async () => {
    const many = Array.from({ length: 130 }, (_, i) => 100 + i);
    const requests = installFakeBackend({
      websitesByFilter: { "tagId:1": many, "tagId:2": [100, 101, 500] },
      pagesByWebsite: { 100: 1, 500: 1 },
    });

    const result = await deletePagesOfContainers("tag", [1, "2", 2]);

    const tag1Pages = requests
      .filter((r) => r.path === "/websites" && r.params.filters.tagId === "1")
      .map((r) => r.params.pagination.page);
    expect(tag1Pages).toEqual(["1", "2"]);
    // 131 sítios web distintos: um GET /pages por sítio web.
    const pageGets = requests.filter((r) => r.path === "/pages" && r.method === "get");
    expect(pageGets).toHaveLength(131);
    expect(new Set(pageGets.map((r) => r.params.filters.websiteId)).size).toBe(131);
    expect(result.total).toBe(131);
    expect(result.containers.succeeded).toEqual([1, 2]);
  });

  it("um contentor sem sítios web não faz pedidos de páginas e dá 'sem páginas'", async () => {
    const requests = installFakeBackend({ websitesByFilter: {}, pagesByWebsite: {} });
    const result = await deletePagesOfContainers("directory", [9]);
    expect(requests.filter((r) => r.path === "/pages")).toHaveLength(0);
    expect(result.containers.succeeded).toEqual([9]);
    expect(getDeletePagesOfContainersFeedback(result).key).toBe("PAGES_DELETE.no_pages");
  });

  it("relata falhas parciais: listagem de sítios web e eliminação de páginas", async () => {
    installFakeBackend(
      {
        websitesByFilter: { "institutionId:1": [10], "institutionId:2": [20], "institutionId:3": [30] },
        pagesByWebsite: { 10: 2, 20: 2, 30: 2 },
      },
      ({ method, path, params, body }) => {
        if (path === "/websites" && params.filters.institutionId === "2") return 500;
        if (method === "delete" && body.pageIds.includes(30001)) return 500;
        return null;
      }
    );

    const result = await deletePagesOfContainers("institution", [1, 2, 3]);

    expect(result.containers.succeeded).toEqual([1]);
    expect(result.containers.failed.map((f) => [f.id, f.error.response.status])).toEqual([
      [2, 500],
      [3, 500],
    ]);
    expect(result.pagesRemoved).toBe(2);
    expect(getDeletePagesOfContainersFeedback(result)).toEqual({
      key: "PAGES_DELETE.partial_institution",
      params: { failed: 2, total: 3 },
      role: "alert",
    });
  });

  it("comunica 403 quando nenhum contentor pôde ser tratado", async () => {
    installFakeBackend(
      { websitesByFilter: { "tagId:1": [10] }, pagesByWebsite: { 10: 1 } },
      ({ method }) => (method === "delete" ? 403 : null)
    );
    const result = await deletePagesOfContainers("tag", [1]);
    expect(getDeletePagesOfContainersFeedback(result)).toEqual({ key: "PAGES_DELETE.forbidden", params: {}, role: "alert" });
  });

  it("recusa um tipo de contentor desconhecido", async () => {
    await expect(deletePagesOfContainers("team", [1])).rejects.toThrow(/unknown kind/);
  });
});
