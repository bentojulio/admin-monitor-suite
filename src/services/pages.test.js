import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { api, getApiPath } from "../config/api";
import { createPages, deletePages, deleteSelectedPages, getDeletePagesErrorKey, getDeleteSelectedPagesFeedback, getObservatoryFeedback, isPageInObservatory, normalizePageIds, togglePagesObservatory } from "./pages";

describe("services/pages", () => {
  let originalAdapter;
  let requests;

  beforeEach(() => {
    requests = [];
    originalAdapter = api.defaults.adapter;
    // Captura o pedido tal como o axios o enviaria para a rede.
    api.defaults.adapter = async (config) => {
      requests.push(config);
      return { data: {}, status: 200, statusText: "OK", headers: {}, config };
    };
  });

  afterEach(() => {
    api.defaults.adapter = originalAdapter;
  });

  it("envia DELETE /pages/website/:websiteId com o body { pageIds } para uma página", async () => {
    await deletePages(12, [2331]);

    expect(requests).toHaveLength(1);
    const [config] = requests;
    expect(config.method).toBe("delete");
    expect(config.url).toBe("/pages/website/12");
    // A versão vem do .env (VITE_API_VERSION); por omissão é /v2.
    expect(config.baseURL.endsWith(getApiPath())).toBe(true);
    expect(JSON.parse(config.data)).toEqual({ pageIds: [2331] });
  });

  it("envia um único pedido com todos os ids selecionados, convertidos para número", async () => {
    await deletePages("12", ["2331", 15, 15, "abc", null]);

    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe("delete");
    expect(requests[0].url).toBe("/pages/website/12");
    expect(JSON.parse(requests[0].data)).toEqual({ pageIds: [2331, 15] });
  });

  it("não faz pedido sem sítio web válido ou sem ids válidos", async () => {
    await expect(deletePages(12, [])).rejects.toThrow();
    await expect(deletePages(12, ["x"])).rejects.toThrow();
    await expect(deletePages(undefined, [1])).rejects.toThrow();
    await expect(deletePages("abc", [1])).rejects.toThrow();
    expect(requests).toHaveLength(0);
  });

  it("apaga uma seleção que mistura sítios web com um DELETE por sítio web", async () => {
    const result = await deleteSelectedPages([
      { id: 1, websiteId: 10 },
      { id: 2, websiteId: "10" },
      { id: 3, websiteId: 20 },
      { id: 3, websiteId: 20 },
    ]);

    expect(result).toEqual({ deleted: 3, failed: 0, errors: [] });
    const sent = requests.map((r) => [r.method, r.url, JSON.parse(r.data).pageIds]);
    expect(sent).toEqual([
      ["delete", "/pages/website/10", [1, 2]],
      ["delete", "/pages/website/20", [3]],
    ]);
    expect(getDeleteSelectedPagesFeedback(result)).toEqual({ key: "PAGES_PAGE.DELETE.success", params: { count: 3 } });
  });

  it("conta as páginas de um sítio web que falhou e as linhas sem websiteId", async () => {
    api.defaults.adapter = async (config) => {
      requests.push(config);
      if (config.url === "/pages/website/20") {
        const error = new Error("forbidden");
        error.response = { status: 403 };
        throw error;
      }
      return { data: {}, status: 200, statusText: "OK", headers: {}, config };
    };

    const partial = await deleteSelectedPages([
      { id: 1, websiteId: 10 },
      { id: 2, websiteId: 20 },
      { id: 3 },
    ]);
    expect(partial.deleted).toBe(1);
    expect(partial.failed).toBe(2);
    expect(getDeleteSelectedPagesFeedback(partial)).toEqual({ key: "PAGES_PAGE.DELETE.partial", params: { deleted: 1, failed: 2 } });

    const none = await deleteSelectedPages([{ id: 2, websiteId: 20 }]);
    expect(getDeleteSelectedPagesFeedback(none)).toEqual({ key: "PAGES_PAGE.DELETE.forbidden", params: {} });
  });

  it("cria páginas com POST /pages/website/:websiteId/page e o corpo { pagesUrl } sem websiteId", async () => {
    await createPages(12, ["https://a.pt/", " https://a.pt/b "]);

    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe("post");
    expect(requests[0].url).toBe("/pages/website/12/page");
    expect(JSON.parse(requests[0].data)).toEqual({ pagesUrl: ["https://a.pt/", "https://a.pt/b"] });
  });

  it("normaliza ids", () => {
    expect(normalizePageIds([" 7 ", 7, 0, -1, 1.5, "8"])).toEqual([7, 8]);
  });

  it("escolhe a mensagem de erro conforme o estado HTTP", () => {
    expect(getDeletePagesErrorKey({ response: { status: 403 } })).toBe("PAGES_PAGE.DELETE.forbidden");
    expect(getDeletePagesErrorKey({ response: { status: 500 } })).toBe("PAGES_PAGE.DELETE.error");
    expect(getDeletePagesErrorKey(new Error("network"))).toBe("PAGES_PAGE.DELETE.error");
  });
});

describe("services/pages: observatório", () => {
  let originalAdapter;
  let requests;

  beforeEach(() => {
    requests = [];
    originalAdapter = api.defaults.adapter;
    // A página 3 falha; as outras respondem 201.
    api.defaults.adapter = async (config) => {
      requests.push(config);
      if (config.url.endsWith("/page/3/toggle-observatory")) {
        return Promise.reject(Object.assign(new Error("HTTP 500"), { response: { status: 500 } }));
      }
      return { data: {}, status: 201, statusText: "Created", headers: {}, config };
    };
  });

  afterEach(() => {
    api.defaults.adapter = originalAdapter;
  });

  it("lê o estado do observatório em isInObservatory ou showInMonitor", () => {
    expect(isPageInObservatory({ isInObservatory: true })).toBe(true);
    expect(isPageInObservatory({ isInObservatory: false, showInMonitor: true })).toBe(false);
    expect(isPageInObservatory({ showInMonitor: true })).toBe(true);
    expect(isPageInObservatory({})).toBe(false);
  });

  it("faz um POST toggle-observatory por página e conta as mostradas, escondidas e falhadas", async () => {
    const summary = await togglePagesObservatory([
      { id: 1, websiteId: 10, inObservatory: false },
      { id: 2, websiteId: 10, inObservatory: true },
      { id: 3, websiteId: 10, inObservatory: false },
    ]);

    expect(requests.map((r) => [r.method, r.url])).toEqual([
      ["post", "/pages/website/10/page/1/toggle-observatory"],
      ["post", "/pages/website/10/page/2/toggle-observatory"],
      ["post", "/pages/website/10/page/3/toggle-observatory"],
    ]);
    expect(summary).toEqual({ shown: 1, hidden: 1, failed: 1 });
    expect(getObservatoryFeedback(summary)).toBe(
      "1 página(s) passaram a ser mostradas no observatório. 1 página(s) deixaram de ser mostradas no observatório. Não foi possível atualizar 1 página(s). Tente novamente."
    );
  });
});
