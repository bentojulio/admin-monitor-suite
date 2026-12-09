import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { api } from "../config/api";
import {
  deleteWebsites,
  getDeleteWebsitesErrorKey,
  getUpdateWebsiteUrlErrorKey,
  getWebsiteUrlErrorKey,
  isSameWebsiteUrl,
  readWebsiteDeclaration,
  readWebsiteStamp,
  updateWebsiteUrl,
} from "./websites";
import { createPages } from "./pages";

describe("services/websites e criação de páginas (ARTE-28)", () => {
  let originalAdapter;
  let requests;

  beforeEach(() => {
    requests = [];
    originalAdapter = api.defaults.adapter;
    api.defaults.adapter = async (config) => {
      requests.push(config);
      return { data: {}, status: 200, statusText: "OK", headers: {}, config };
    };
  });

  afterEach(() => {
    api.defaults.adapter = originalAdapter;
  });

  it("apaga vários sítios web com um só DELETE /websites e body { websiteIds }", async () => {
    await deleteWebsites([5, "7", 7, "x", 0]);

    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe("delete");
    expect(requests[0].url).toBe("/websites");
    expect(JSON.parse(requests[0].data)).toEqual({ websiteIds: [5, 7] });
  });

  it("não faz pedido sem ids válidos", async () => {
    await expect(deleteWebsites([])).rejects.toThrow();
    expect(requests).toHaveLength(0);
  });

  it("escolhe a mensagem de erro conforme o estado HTTP", () => {
    expect(getDeleteWebsitesErrorKey({ response: { status: 403 } })).toBe("WEBSITES_DELETE.forbidden");
    expect(getDeleteWebsitesErrorKey({ response: { status: 500 } })).toBe("WEBSITES_DELETE.error");
  });

  it("cria páginas com POST /pages/website/{websiteId}/page (PageController_create_v2)", async () => {
    await createPages("12", [" https://a.pt/ ", "", "https://a.pt/b"]);

    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe("post");
    expect(requests[0].url).toBe("/pages/website/12/page");
    expect(JSON.parse(requests[0].data)).toEqual({
      pagesUrl: ["https://a.pt/", "https://a.pt/b"],
    });
  });

  it("não cria páginas sem sítio web ou sem URLs", async () => {
    await expect(createPages(null, ["https://a.pt"])).rejects.toThrow();
    await expect(createPages(3, [" "])).rejects.toThrow();
    expect(requests).toHaveLength(0);
  });
});

describe("services/websites: URL do sítio web", () => {
  let originalAdapter;
  let requests;

  beforeEach(() => {
    requests = [];
    originalAdapter = api.defaults.adapter;
    api.defaults.adapter = async (config) => {
      requests.push(config);
      return { data: {}, status: 200, statusText: "OK", headers: {}, config };
    };
  });

  afterEach(() => {
    api.defaults.adapter = originalAdapter;
  });

  it("faz PATCH /websites/:id/url com o baseUrl com trim", async () => {
    await updateWebsiteUrl(12, "  https://exemplo.pt/a  ");

    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe("patch");
    expect(requests[0].url).toBe("/websites/12/url");
    expect(JSON.parse(requests[0].data)).toEqual({ baseUrl: "https://exemplo.pt/a" });
  });

  it("aceita URLs http/https completos, com trim", () => {
    expect(getWebsiteUrlErrorKey("https://www.exemplo.pt")).toBeNull();
    expect(getWebsiteUrlErrorKey("  http://exemplo.pt/a?b=1#c  ")).toBeNull();
  });

  it.each([
    ["", "WEBSITES_PAGE.URL.required"],
    ["   ", "WEBSITES_PAGE.URL.required"],
    ["https://exem plo.pt", "WEBSITES_PAGE.URL.invalid"],
    ["https://exemplo.pt/a b", "WEBSITES_PAGE.URL.invalid"],
    ["https://exemplo.pt/a\u00a0b", "WEBSITES_PAGE.URL.invalid"],
    ["https://exemplo.pt/\u0007", "WEBSITES_PAGE.URL.invalid"],
    ["https://exemplo.pt/<x>", "WEBSITES_PAGE.URL.invalid"],
    ["https://exemplo.pt/{x}", "WEBSITES_PAGE.URL.invalid"],
    ["exemplo.pt", "WEBSITES_PAGE.URL.invalid"],
    ["ftp://exemplo.pt", "WEBSITES_PAGE.URL.invalid"],
    ["javascript:alert(1)", "WEBSITES_PAGE.URL.invalid"],
  ])("rejeita %j", (value, key) => {
    expect(getWebsiteUrlErrorKey(value)).toBe(key);
  });

  it("compara URLs com trim, host sem maiúsculas e barra final só na raiz", () => {
    expect(isSameWebsiteUrl(" https://Exemplo.PT ", "https://exemplo.pt/")).toBe(true);
    expect(isSameWebsiteUrl("https://exemplo.pt/a", "https://exemplo.pt/a/")).toBe(false);
    expect(isSameWebsiteUrl("https://exemplo.pt/A", "https://exemplo.pt/a")).toBe(false);
    expect(isSameWebsiteUrl("http://exemplo.pt", "https://exemplo.pt")).toBe(false);
  });

  it("escolhe a mensagem de erro do PATCH do URL conforme o estado HTTP", () => {
    expect(getUpdateWebsiteUrlErrorKey({ response: { status: 409 } })).toBe("WEBSITES_PAGE.URL.update_conflict");
    expect(getUpdateWebsiteUrlErrorKey({ response: { status: 400 } })).toBe("WEBSITES_PAGE.URL.update_invalid");
    expect(getUpdateWebsiteUrlErrorKey({ response: { status: 403 } })).toBe("WEBSITES_PAGE.URL.update_forbidden");
    expect(getUpdateWebsiteUrlErrorKey(new Error("rede"))).toBe("WEBSITES_PAGE.URL.update_error");
  });
});

describe("services/websites: selo e declaração (changelog API v2 2026-12-09)", () => {
  it("lê o nível e a data do selo em stamp e stampDate, não em updatedAt", () => {
    const stamp = {
      id: 1, websiteId: 9, stamp: "gold", stampDate: "2026-10-01T00:00:00.000Z",
      createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
    };
    expect(readWebsiteStamp({ data: stamp })).toEqual({ level: "gold", date: "2026-10-01T00:00:00.000Z" });
    expect(readWebsiteStamp({ data: { data: stamp } })).toEqual({ level: "gold", date: "2026-10-01T00:00:00.000Z" });
    expect(readWebsiteStamp({ data: { ...stamp, stampDate: null } })).toEqual({ level: "gold", date: "" });
    expect(readWebsiteStamp(undefined)).toEqual({ level: "", date: "" });
  });

  it("lê o nível e a data da declaração em declaration e declarationDate", () => {
    const declaration = {
      id: 2, websiteId: 9, declaration: "1", declarationDate: "2026-09-15T00:00:00.000Z",
      createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
    };
    expect(readWebsiteDeclaration({ data: declaration })).toEqual({ level: "1", date: "2026-09-15T00:00:00.000Z" });
    expect(readWebsiteDeclaration({ data: null })).toEqual({ level: "", date: "" });
  });
});
