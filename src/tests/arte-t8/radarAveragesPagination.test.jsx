/**
 * T8 (provisório): radar "média da nota" ao nível de ecrã, com a API simulada.
 * Paginação com mais de 100 itens (o servidor limita pagination[limit] a 100), falhas parciais
 * e totais dos pedidos de analytics, concorrência dos pedidos e estado quando o diretório não existe.
 *
 * MemoryRouter e não createMemoryRouter: o data router cria Request com AbortSignal, que o jsdom recusa.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import {
  analyticsBlock,
  getRadarFigure,
  httpError,
  ok,
  paged,
  parseRequest,
  radarAxisLabels,
  requestedPaths,
  translate,
} from "./radarHarness";

vi.mock("react-i18next", async () => {
  const { getTranslator } = await import("./radarHarness");
  const t = getTranslator("pt");
  return {
    useTranslation: () => ({ t, i18n: { language: "pt", changeLanguage: () => Promise.resolve() } }),
    Trans: ({ i18nKey, children }) => i18nKey ?? children,
    initReactI18next: { type: "3rdParty", init: () => {} },
  };
});
vi.mock("../../config/api", () => ({
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn(), put: vi.fn(), patch: vi.fn() },
}));
vi.mock("../../context/AuthContext", () => ({
  usePermissions: () => ({ canCreate: true, canEdit: true, canDelete: true, canView: true }),
  useAuth: () => ({ user: { id: 1, role: "admin" }, isAuthenticated: true }),
}));
vi.mock("../../context/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../../context/ThemeContext.jsx", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("react-chartjs-2", () => ({
  Bar: () => <div data-testid="chartjs-bar" />,
  Radar: () => <div data-testid="chartjs-radar" />,
  Line: () => <div data-testid="chartjs-line" />,
  Doughnut: () => <div data-testid="chartjs-doughnut" />,
}));

const { api } = await import("../../config/api");
const { default: TabGlobalAMS } = await import("../../pages/GlobalDirectories/components/TabGlobalAMS.jsx");
const { TabGlobalObservatory } = await import("../../pages/GlobalDirectories/components/TabGlobalObservatory.jsx");
const { default: ViewDirectories } = await import("../../pages/Directories/ViewDirectories.jsx");
const { default: ViewWebSite } = await import("../../pages/Websites/ViewWebSite.jsx");

const pad = (n) => String(n).padStart(3, "0");
const makeDirectories = (n) =>
  Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `Diretoria ${pad(i + 1)}`, isInObservatory: (i + 1) % 2 === 0 }));
const makeWebsites = (n, directoryId = 1) =>
  Array.from({ length: n }, (_, i) => ({
    id: 1000 + i,
    title: `Sítio ${pad(i + 1)}`,
    baseUrl: `https://s${i + 1}.pt`,
    directoryId,
    createdAt: "2026-01-01T00:00:00.000Z",
  }));
const makePages = (n, websiteId = 7) =>
  Array.from({ length: n }, (_, i) => ({
    id: 5000 + i,
    url: `https://site.pt/p${pad(i + 1)}`,
    websiteId,
    evaluation: { score: 1 + (i % 10) * 0.9 },
  }));
/** Nota determinística entre 1 e 10 a partir do id. */
const scoreFor = (id) => 1 + (id % 9);

let scenario;
const baseScenario = () => ({
  directories: makeDirectories(230),
  websites: makeWebsites(150),
  pages: makePages(120),
  directoryAnalytics: (id) => ok({ data: { ams: analyticsBlock(scoreFor(id)), observatory: analyticsBlock(scoreFor(id)) } }),
  websiteAnalytics: (id) => ok({ data: { ams: analyticsBlock(scoreFor(id)), observatory: null } }),
  global: () => ok({ data: { ams: { directoriesCount: 230 }, observatory: { directoriesCount: 115 } } }),
});

function handleGet(url) {
  const { path, query } = parseRequest(url);
  if (path === "/analytics/global") return scenario.global();
  let m = path.match(/^\/analytics\/directory\/(\d+)$/);
  if (m) return scenario.directoryAnalytics(Number(m[1]));
  m = path.match(/^\/analytics\/website\/(\d+)$/);
  if (m) return scenario.websiteAnalytics(Number(m[1]));
  if (path === "/directories") {
    const term = query?.filters?.searchTerm;
    return paged(term ? scenario.directories.filter((d) => d.name === term) : scenario.directories, query);
  }
  if (path === "/websites") {
    const dir = query?.filters?.directoryId;
    return paged(dir ? scenario.websites.filter((w) => String(w.directoryId) === String(dir)) : scenario.websites, query);
  }
  if (path === "/pages") {
    const site = query?.filters?.websiteId;
    return paged(site ? scenario.pages.filter((p) => String(p.websiteId) === String(site)) : scenario.pages, query);
  }
  return Promise.reject(httpError(404));
}

function renderAt(entry, route, element) {
  return render(
    <MemoryRouter basename="/ams" initialEntries={[`/ams${entry}`]}>
      <Routes>
        <Route path={route} element={element} />
      </Routes>
    </MemoryRouter>
  );
}
const renderGlobalAms = () => renderAt("/dashboard/directories", "/dashboard/directories", <TabGlobalAMS theme="light" />);
const renderGlobalObs = () =>
  renderAt("/dashboard/directories", "/dashboard/directories", <TabGlobalObservatory theme="light" barOptionsCopy={{}} />);
const renderDirectory = (name = "Diretoria 001") =>
  renderAt(`/dashboard/directories/view/${name}`, "/dashboard/directories/view/:directoryName", <ViewDirectories />);
const renderWebsite = () =>
  renderAt("/dashboard/websites/view/7/Site", "/dashboard/websites/view/:id/:websiteName", <ViewWebSite />);

const LOADING = translate("pt", "RADAR_AVERAGES.loading");
async function waitForRadarSettled() {
  await waitFor(() => expect(screen.queryByText(LOADING)).not.toBeInTheDocument(), { timeout: 8000 });
}

/** Páginas pedidas a uma listagem (filtrando pelo limite 100 que o radar usa). */
const radarListPages = (prefix) =>
  requestedPaths(api.get)
    .filter((u) => u.startsWith(`${prefix}?`))
    .map((u) => parseRequest(u).query)
    .filter((q) => q.pagination?.limit === "100")
    .map((q) => Number(q.pagination.page));

beforeEach(() => {
  scenario = baseScenario();
  localStorage.clear();
  localStorage.setItem("i18nextLng", "pt");
  vi.mocked(api.get).mockReset().mockImplementation(handleGet);
  vi.mocked(api.post).mockReset().mockResolvedValue({ status: 200, data: {} });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("T8 radar: paginação com mais de 100 itens", () => {
  it("TabGlobalAMS: 230 diretorias lidas em 3 páginas de 100 e todas no radar", async () => {
    const { container } = renderGlobalAms();
    await waitForRadarSettled();
    expect(radarListPages("/directories")).toEqual([1, 2, 3]);
    const figure = getRadarFigure(container);
    const labels = radarAxisLabels(figure);
    expect(labels).toHaveLength(230);
    expect(new Set(labels).size).toBe(230);
    expect(labels[0]).toBe("Diretoria 001");
    expect(labels[229]).toBe("Diretoria 230");
    // Um pedido de analytics por diretoria, sem repetições.
    const analytics = requestedPaths(api.get).filter((u) => u.startsWith("/analytics/directory/"));
    expect(analytics).toHaveLength(230);
    expect(new Set(analytics).size).toBe(230);
  }, 20000);

  it("TabGlobalObservatory: filtra isInObservatory depois de ler todas as páginas (115 de 230)", async () => {
    const { container } = renderGlobalObs();
    await waitForRadarSettled();
    expect(radarListPages("/directories")).toEqual([1, 2, 3]);
    const labels = radarAxisLabels(getRadarFigure(container));
    expect(labels).toHaveLength(115);
    // Inclui diretorias do observatório que só aparecem na 3.ª página.
    expect(labels).toContain("Diretoria 230");
    expect(labels).not.toContain("Diretoria 229");
    const analytics = requestedPaths(api.get).filter((u) => u.startsWith("/analytics/directory/"));
    expect(analytics).toHaveLength(115);
  }, 20000);

  it("ViewDirectories: 150 websites lidos em 2 páginas de 100 com filters[directoryId]", async () => {
    const { container } = renderDirectory();
    await waitForRadarSettled();
    const queries = requestedPaths(api.get)
      .filter((u) => u.startsWith("/websites?"))
      .map((u) => parseRequest(u).query)
      .filter((q) => q.pagination?.limit === "100");
    expect(queries.map((q) => q.pagination.page)).toEqual(["1", "2"]);
    expect(queries.every((q) => q.filters?.directoryId === "1")).toBe(true);
    expect(radarAxisLabels(getRadarFigure(container))).toHaveLength(150);
  }, 20000);

  it("ViewWebSite: 120 páginas lidas em 2 páginas de 100 com filters[websiteId]", async () => {
    const { container } = renderWebsite();
    await waitForRadarSettled();
    const queries = requestedPaths(api.get)
      .filter((u) => u.startsWith("/pages?"))
      .map((u) => parseRequest(u).query)
      .filter((q) => q.pagination?.limit === "100");
    expect(queries.map((q) => q.pagination.page)).toEqual(["1", "2"]);
    expect(queries.every((q) => q.filters?.websiteId === "7")).toBe(true);
    expect(radarAxisLabels(getRadarFigure(container))).toHaveLength(120);
  }, 20000);

  it("exatamente 100 itens: pede uma página a mais só se o total não o disser, e mostra os 100", async () => {
    scenario.directories = makeDirectories(100);
    const { container } = renderGlobalAms();
    await waitForRadarSettled();
    expect(radarListPages("/directories")).toEqual([1]);
    expect(radarAxisLabels(getRadarFigure(container))).toHaveLength(100);
  }, 20000);

  it("nunca pede mais de 100 por página à listagem do radar", async () => {
    renderGlobalAms();
    await waitForRadarSettled();
    const limits = requestedPaths(api.get)
      .filter((u) => u.startsWith("/directories?"))
      .map((u) => Number(parseRequest(u).query.pagination?.limit));
    expect(limits.every((l) => l <= 100)).toBe(true);
  }, 20000);

  it("uma falha na 2.ª página da listagem mostra o estado de erro (não um radar incompleto)", async () => {
    vi.mocked(api.get).mockImplementation((url) => {
      const { path, query } = parseRequest(url);
      if (path === "/directories" && query.pagination?.page === "2") return Promise.reject(httpError(500));
      return handleGet(url);
    });
    const { container } = renderGlobalAms();
    await waitFor(() => expect(screen.getByText(translate("pt", "RADAR_AVERAGES.error"))).toBeInTheDocument(), { timeout: 8000 });
    expect(getRadarFigure(container)).toBeNull();
  }, 20000);
});

describe("T8 radar: falhas parciais de analytics", () => {
  const ERROR_TEXT = translate("pt", "RADAR_AVERAGES.error");
  const FORBIDDEN_TEXT = translate("pt", "RADAR_AVERAGES.forbidden");

  it("TabGlobalAMS: diretorias cujo /analytics falha são excluídas e as restantes aparecem sem alerta", async () => {
    scenario.directories = makeDirectories(6);
    const failing = new Set([2, 5]);
    scenario.directoryAnalytics = (id) =>
      failing.has(id) ? Promise.reject(httpError(500)) : ok({ data: { ams: analyticsBlock(scoreFor(id)), observatory: null } });
    const { container } = renderGlobalAms();
    await waitForRadarSettled();
    const figure = getRadarFigure(container);
    expect(radarAxisLabels(figure)).toEqual(["Diretoria 001", "Diretoria 003", "Diretoria 004", "Diretoria 006"]);
    expect(figure.querySelector("polygon.radar-chart__area")).not.toBeNull();
    expect(screen.queryByText(ERROR_TEXT)).not.toBeInTheDocument();
  });

  it("TabGlobalAMS: com 230 diretorias e 1 em cada 10 a falhar, ficam 207 eixos", async () => {
    scenario.directoryAnalytics = (id) =>
      id % 10 === 0 ? Promise.reject(httpError(503)) : ok({ data: { ams: analyticsBlock(scoreFor(id)), observatory: null } });
    const { container } = renderGlobalAms();
    await waitForRadarSettled();
    expect(radarAxisLabels(getRadarFigure(container))).toHaveLength(207);
  }, 20000);

  it("TabGlobalObservatory: falha parcial só exclui a diretoria do observatório afetada", async () => {
    scenario.directories = makeDirectories(8); // observatório: 2, 4, 6, 8
    scenario.directoryAnalytics = (id) =>
      id === 4 ? Promise.reject(httpError(500)) : ok({ data: { ams: null, observatory: analyticsBlock(scoreFor(id)) } });
    const { container } = renderGlobalObs();
    await waitForRadarSettled();
    expect(radarAxisLabels(getRadarFigure(container))).toEqual(["Diretoria 002", "Diretoria 006", "Diretoria 008"]);
  });

  it("ViewDirectories: falhas parciais em /analytics/website deixam o radar com os restantes websites", async () => {
    scenario.websites = makeWebsites(5);
    scenario.websiteAnalytics = (id) =>
      id === 1001 ? Promise.reject(httpError(500)) : ok({ data: { ams: analyticsBlock(scoreFor(id)), observatory: null } });
    const { container } = renderDirectory();
    await waitForRadarSettled();
    expect(radarAxisLabels(getRadarFigure(container))).toEqual(["Sítio 001", "Sítio 003", "Sítio 004", "Sítio 005"]);
    expect(screen.queryByText(ERROR_TEXT)).not.toBeInTheDocument();
  });

  it("falhas que deixam menos de 3 eixos mostram o aviso de poucos itens com a tabela", async () => {
    scenario.directories = makeDirectories(4);
    scenario.directoryAnalytics = (id) =>
      id <= 2 ? Promise.reject(httpError(500)) : ok({ data: { ams: analyticsBlock(scoreFor(id)), observatory: null } });
    const { container } = renderGlobalAms();
    await waitForRadarSettled();
    const figure = getRadarFigure(container);
    expect(within(figure).getByText(translate("pt", "RADAR_AVERAGES.too_few_axes", { count: 3 }))).toBeInTheDocument();
    expect(radarAxisLabels(figure)).toEqual(["Diretoria 003", "Diretoria 004"]);
  });

  it("TabGlobalAMS: se todos os /analytics falharem mostra o erro genérico", async () => {
    scenario.directories = makeDirectories(5);
    scenario.directoryAnalytics = () => Promise.reject(httpError(500));
    const { container } = renderGlobalAms();
    await waitFor(() => expect(screen.getByText(ERROR_TEXT)).toBeInTheDocument(), { timeout: 8000 });
    expect(screen.getByText(ERROR_TEXT)).toHaveAttribute("role", "alert");
    expect(getRadarFigure(container)).toBeNull();
  });

  it("ViewDirectories: se todos os /analytics/website derem 403 mostra o aviso de permissão", async () => {
    scenario.websites = makeWebsites(3);
    scenario.websiteAnalytics = () => Promise.reject(httpError(403));
    const { container } = renderDirectory();
    await waitFor(() => expect(screen.getByText(FORBIDDEN_TEXT)).toBeInTheDocument(), { timeout: 8000 });
    expect(getRadarFigure(container)).toBeNull();
  });

  it("os pedidos de analytics correm com no máximo 4 em simultâneo", async () => {
    scenario.directories = makeDirectories(12);
    let inFlight = 0;
    let peak = 0;
    scenario.directoryAnalytics = (id) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      return new Promise((resolve) =>
        setTimeout(() => {
          inFlight -= 1;
          resolve({ status: 200, data: { data: { ams: analyticsBlock(scoreFor(id)), observatory: null } } });
        }, 5)
      );
    };
    const { container } = renderGlobalAms();
    await waitForRadarSettled();
    expect(radarAxisLabels(getRadarFigure(container))).toHaveLength(12);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(4);
  });
});

describe("T8 radar: diretório inexistente ou por resolver", () => {
  // Bug T8-B1: o ViewDirectories põe directoryId a null quando o nome não existe (ou a resolução falha)
  // e o useRadarAverages fica em loading para sempre enquanto o id não existir.
  // Corrigido: o hook distingue id por resolver, resolvido sem id e resolução com erro.
  it("T8-B1: diretório que não existe não deixa o radar preso em \"A calcular as médias...\"", async () => {
    renderDirectory("Não existe");
    await waitFor(() => expect(requestedPaths(api.get).some((u) => u.startsWith("/directories?"))).toBe(true));
    await waitFor(() => expect(screen.queryByText(LOADING)).not.toBeInTheDocument(), { timeout: 2000 });
    // Estado vazio, sem erro e sem pedidos de websites para o radar.
    expect(screen.getByText(translate("pt", "RADAR_AVERAGES.empty"))).toBeInTheDocument();
    expect(screen.queryByText(translate("pt", "RADAR_AVERAGES.error"))).not.toBeInTheDocument();
    expect(requestedPaths(api.get).some((u) => u.startsWith("/websites?"))).toBe(false);
  }, 10000);

  it("T8-B1: falha a resolver o diretório não deixa o radar preso em \"A calcular as médias...\"", async () => {
    vi.mocked(api.get).mockImplementation((url) =>
      parseRequest(url).path === "/directories" ? Promise.reject(httpError(500)) : handleGet(url)
    );
    renderDirectory();
    await waitFor(() => expect(requestedPaths(api.get).some((u) => u.startsWith("/directories?"))).toBe(true));
    await waitFor(() => expect(screen.queryByText(LOADING)).not.toBeInTheDocument(), { timeout: 2000 });
    // Estado de erro anunciado.
    expect(screen.getByText(translate("pt", "RADAR_AVERAGES.error"))).toHaveAttribute("role", "alert");
  }, 10000);
});
