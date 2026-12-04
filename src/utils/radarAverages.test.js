import { describe, expect, it, vi } from "vitest";
import {
  buildRadarItems,
  fetchAllListPages,
  loadRadarAverages,
  mapWithConcurrency,
  toRadarScore,
} from "./radarAverages";

/** Simula uma listagem paginada da API v2: { data: { data, pagination: { totalItems } } }. */
const paginated = (rows) =>
  vi.fn(async ({ page = 1, limit = 100 } = {}) => {
    const start = (page - 1) * limit;
    return { data: { data: rows.slice(start, start + limit), pagination: { totalItems: rows.length } } };
  });

const analytics = (scores) =>
  vi.fn(async (id) => {
    if (scores[id] instanceof Error) throw scores[id];
    return { data: { data: scores[id] ?? { ams: null, observatory: null } } };
  });

const baseDeps = (overrides = {}) => ({
  listDirectories: paginated([]),
  listWebsites: paginated([]),
  listPages: paginated([]),
  getDirectoryAnalytics: analytics({}),
  getWebsiteAnalytics: analytics({}),
  isDirectoryInObservatory: (d) => Boolean(d.isInObservatory),
  isPageInObservatory: (p) => Boolean(p.isInObservatory),
  ...overrides,
});

describe("toRadarScore", () => {
  it("arredonda a uma casa decimal", () => {
    expect(toRadarScore(7.26)).toBe(7.3);
    expect(toRadarScore("8.04")).toBe(8);
    expect(toRadarScore(10)).toBe(10);
    expect(toRadarScore(1)).toBe(1);
  });

  it("devolve null para valores sem nota ou fora da escala de 1 a 10", () => {
    for (const raw of [null, undefined, "", "abc", NaN, Infinity, 0, 0.9, 10.01, -3]) {
      expect(toRadarScore(raw)).toBeNull();
    }
  });
});

describe("buildRadarItems", () => {
  const accessors = {
    getKey: (r) => r.id,
    getLabel: (r) => r.name,
    getScore: (r) => r.score,
    getHref: (r) => (r.href ? r.href : undefined),
  };

  it("exclui itens sem nota ou sem rótulo e ordena por rótulo de forma estável", () => {
    const items = buildRadarItems(
      [
        { id: 3, name: "Saúde", score: 6.55 },
        { id: 1, name: "ensino", score: 8 },
        { id: 2, name: "Ambiente", score: null },
        { id: 4, name: "  ", score: 5 },
        { id: 5, name: "Ensino", score: 7, href: "/x" },
        { id: 6, name: "Diretório 10", score: 4 },
        { id: 7, name: "Diretório 2", score: 4 },
      ],
      accessors
    );
    expect(items).toEqual([
      { key: "7", label: "Diretório 2", value: 4 },
      { key: "6", label: "Diretório 10", value: 4 },
      { key: "1", label: "ensino", value: 8 },
      { key: "5", label: "Ensino", value: 7, href: "/x" },
      { key: "3", label: "Saúde", value: 6.6 },
    ]);
  });

  it("devolve a mesma ordem para entradas em ordens diferentes", () => {
    const rows = [
      { id: 2, name: "B", score: 5 },
      { id: 1, name: "A", score: 5 },
      { id: 3, name: "b", score: 5 },
    ];
    const a = buildRadarItems(rows, accessors);
    const b = buildRadarItems([...rows].reverse(), accessors);
    expect(a).toEqual(b);
  });
});

describe("fetchAllListPages", () => {
  it("percorre todas as páginas com limit 100", async () => {
    const rows = Array.from({ length: 250 }, (_, i) => ({ id: i + 1 }));
    const fetchPage = paginated(rows);
    const all = await fetchAllListPages(fetchPage);
    expect(all).toHaveLength(250);
    expect(fetchPage).toHaveBeenCalledTimes(3);
    expect(fetchPage.mock.calls.map(([p]) => p)).toEqual([
      { page: 1, limit: 100 },
      { page: 2, limit: 100 },
      { page: 3, limit: 100 },
    ]);
  });

  it("nunca pede mais de 100 por página", async () => {
    const fetchPage = paginated([{ id: 1 }]);
    await fetchAllListPages(fetchPage, { limit: 500 });
    expect(fetchPage.mock.calls[0][0].limit).toBe(100);
  });

  it("para quando totalItems é atingido numa página cheia", async () => {
    const rows = Array.from({ length: 200 }, (_, i) => ({ id: i }));
    const fetchPage = paginated(rows);
    await fetchAllListPages(fetchPage);
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it("respeita maxPages se a API devolver sempre páginas cheias", async () => {
    const fetchPage = vi.fn(async () => ({ data: { data: Array.from({ length: 100 }, () => ({})) } }));
    const all = await fetchAllListPages(fetchPage, { maxPages: 3 });
    expect(fetchPage).toHaveBeenCalledTimes(3);
    expect(all).toHaveLength(300);
  });

  it("propaga o erro da listagem", async () => {
    const fetchPage = vi.fn(async () => {
      throw new Error("boom");
    });
    await expect(fetchAllListPages(fetchPage)).rejects.toThrow("boom");
  });
});

describe("mapWithConcurrency", () => {
  it("mantém a ordem e limita os pedidos em curso", async () => {
    let running = 0;
    let peak = 0;
    const result = await mapWithConcurrency([5, 1, 3, 2, 4], 2, async (n) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, n));
      running -= 1;
      return n * 10;
    });
    expect(result).toEqual([50, 10, 30, 20, 40]);
    expect(peak).toBeLessThanOrEqual(2);
  });
});

describe("loadRadarAverages", () => {
  it("global/ams: uma entrada por diretório com a nota média do bloco ams", async () => {
    const deps = baseDeps({
      listDirectories: paginated([
        { id: 1, name: "Saúde", isInObservatory: true },
        { id: 2, name: "Ambiente", isInObservatory: false },
        { id: 3, name: "Educação", isInObservatory: true },
      ]),
      getDirectoryAnalytics: analytics({
        1: { ams: { score: 7.44, total_pages_evaluated: 10 }, observatory: { score: 6.1, total_pages_evaluated: 4 } },
        2: { ams: { score: 5.05, total_pages_evaluated: 3 }, observatory: { score: 9, total_pages_evaluated: 1 } },
        3: { ams: { score: 0, total_pages_evaluated: 0 }, observatory: { score: 8, total_pages_evaluated: 2 } },
      }),
    });
    const result = await loadRadarAverages("global", null, "ams", deps);
    expect(result.items).toEqual([
      { key: "2", label: "Ambiente", value: 5.1, href: "/dashboard/directories/view/Ambiente" },
      { key: "1", label: "Saúde", value: 7.4, href: "/dashboard/directories/view/Sa%C3%BAde" },
    ]);
    expect(result.total).toBe(3);
    expect(result.failures).toBe(0);
  });

  it("global/observatory: só diretórios do observatório e bloco observatory", async () => {
    const deps = baseDeps({
      listDirectories: paginated([
        { id: 1, name: "Saúde", isInObservatory: true },
        { id: 2, name: "Ambiente", isInObservatory: false },
        { id: 3, name: "Educação", isInObservatory: true },
      ]),
      getDirectoryAnalytics: analytics({
        1: { ams: { score: 7.44 }, observatory: { score: 6.1, total_pages_evaluated: 4 } },
        3: { ams: { score: 0 }, observatory: { score: 8, total_pages_evaluated: 2 } },
      }),
    });
    const result = await loadRadarAverages("global", null, "observatory", deps);
    expect(result.items.map((i) => [i.label, i.value])).toEqual([
      ["Educação", 8],
      ["Saúde", 6.1],
    ]);
    expect(result.total).toBe(2);
    expect(deps.getDirectoryAnalytics).not.toHaveBeenCalledWith(2);
  });

  it("global: uma falha num diretório só exclui esse diretório", async () => {
    const deps = baseDeps({
      listDirectories: paginated([
        { id: 1, name: "A" },
        { id: 2, name: "B" },
      ]),
      getDirectoryAnalytics: analytics({ 1: new Error("500"), 2: { ams: { score: 9.99 } } }),
    });
    const result = await loadRadarAverages("global", null, "ams", deps);
    expect(result.items).toEqual([{ key: "2", label: "B", value: 10, href: "/dashboard/directories/view/B" }]);
    expect(result.failures).toBe(1);
  });

  it("global: se todos os pedidos de analytics falharem o erro sobe", async () => {
    const deps = baseDeps({
      listDirectories: paginated([{ id: 1, name: "A" }]),
      getDirectoryAnalytics: analytics({ 1: new Error("403") }),
    });
    await expect(loadRadarAverages("global", null, "ams", deps)).rejects.toThrow("403");
  });

  it("directory: websites do diretório (todas as páginas da listagem) com a nota de /analytics/website", async () => {
    const websites = Array.from({ length: 130 }, (_, i) => ({ id: i + 1, title: `Site ${i + 1}`, baseUrl: `https://s${i + 1}.pt` }));
    const scores = Object.fromEntries(websites.map((w) => [w.id, { ams: { score: (w.id % 9) + 1.5 } }]));
    scores[5] = { ams: { score: null, total_pages_evaluated: 0 } };
    const deps = baseDeps({ listWebsites: paginated(websites), getWebsiteAnalytics: analytics(scores) });

    const result = await loadRadarAverages("directory", 42, "ams", deps);

    expect(deps.listWebsites).toHaveBeenCalledTimes(2);
    expect(deps.listWebsites.mock.calls[0][0]).toEqual({ page: 1, limit: 100, filters: { directoryId: 42 } });
    expect(result.total).toBe(130);
    expect(result.items).toHaveLength(129);
    expect(result.items[0]).toEqual({ key: "1", label: "Site 1", value: 2.5, href: "/dashboard/websites/view/1/Site%201" });
    expect(result.items[1].label).toBe("Site 2");
    expect(result.items.find((i) => i.key === "5")).toBeUndefined();
  });

  it("directory: usa o baseUrl quando o sítio web não tem título", async () => {
    const deps = baseDeps({
      listWebsites: paginated([{ id: 9, title: "", baseUrl: "https://x.pt" }]),
      getWebsiteAnalytics: analytics({ 9: { ams: { score: 6 } } }),
    });
    const { items } = await loadRadarAverages("directory", 1, "ams", deps);
    expect(items).toEqual([{ key: "9", label: "https://x.pt", value: 6, href: "/dashboard/websites/view/9/https%3A%2F%2Fx.pt" }]);
  });

  it("directory/website sem id devolvem lista vazia sem pedidos", async () => {
    const deps = baseDeps();
    expect(await loadRadarAverages("directory", null, "ams", deps)).toEqual({ items: [], total: 0, failures: 0 });
    expect(await loadRadarAverages("website", undefined, "ams", deps)).toEqual({ items: [], total: 0, failures: 0 });
    expect(deps.listWebsites).not.toHaveBeenCalled();
    expect(deps.listPages).not.toHaveBeenCalled();
  });

  it("website: uma entrada por página com a nota da última avaliação, sem páginas por avaliar", async () => {
    const deps = baseDeps({
      listPages: paginated([
        { id: 11, url: "https://x.pt/b", evaluation: { score: "7.25" } },
        { id: 10, url: "https://x.pt/a", evaluation: { score: 9.1 } },
        { id: 12, url: "https://x.pt/c", evaluation: null },
      ]),
    });
    const result = await loadRadarAverages("website", "7", "ams", deps);
    expect(deps.listPages.mock.calls[0][0]).toEqual({ page: 1, limit: 100, filters: { websiteId: 7 } });
    expect(result.items).toEqual([
      { key: "10", label: "https://x.pt/a", value: 9.1, href: "/dashboard/pages/view/https%3A%2F%2Fx.pt%2Fa" },
      { key: "11", label: "https://x.pt/b", value: 7.3, href: "/dashboard/pages/view/https%3A%2F%2Fx.pt%2Fb" },
    ]);
    expect(result.total).toBe(3);
  });

  it("website/observatory: só páginas que estão no observatório", async () => {
    const deps = baseDeps({
      listPages: paginated([
        { id: 1, url: "u1", isInObservatory: true, evaluation: { score: 5 } },
        { id: 2, url: "u2", isInObservatory: false, evaluation: { score: 6 } },
      ]),
    });
    const { items } = await loadRadarAverages("website", 1, "observatory", deps);
    expect(items.map((i) => i.label)).toEqual(["u1"]);
  });

  it("rejeita níveis e âmbitos desconhecidos", async () => {
    await expect(loadRadarAverages("entity", 1, "ams", baseDeps())).rejects.toThrow();
    await expect(loadRadarAverages("global", null, "monitor", baseDeps())).rejects.toThrow();
  });
});
