/**
 * T8 (provisório): radar "média da nota" ao nível de ecrã, com a API simulada.
 * Ecrãs: TabGlobalAMS e TabGlobalObservatory (eixo = diretoria), ViewDirectories (eixo = website)
 * e ViewWebSite (eixo = página). Verifica eixos, título pt/en, escala 1 a 10, estados sem dados e
 * com menos de 3 itens, consola limpa, ausência de /totals, filtro isInObservatory e o fim do
 * texto fixo "38 diretórios".
 *
 * MemoryRouter e não createMemoryRouter: o data router cria Request com AbortSignal, que o jsdom recusa.
 * O react-chartjs-2 é simulado porque o jsdom não tem canvas (os histogramas não são o alvo destes testes).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import {
  analyticsBlock,
  getRadarFigure,
  getTranslator,
  httpError,
  ok,
  paged,
  parseRequest,
  radarAxisLabels,
  radarCircleLabels,
  radarScaleTicks,
  radarValues,
  requestedPaths,
  translate,
} from "./radarHarness";

const i18nState = vi.hoisted(() => ({ lang: "pt" }));

vi.mock("react-i18next", async () => {
  const { getTranslator: tr } = await import("./radarHarness");
  return {
    useTranslation: () => ({
      t: tr(i18nState.lang),
      i18n: { language: i18nState.lang, changeLanguage: () => Promise.resolve() },
    }),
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

/* ----------------------------- dados simulados ----------------------------- */

const DIRECTORIES = [
  { id: 1, name: "Saúde", isInObservatory: true },
  { id: 2, name: "Educação", isInObservatory: true },
  { id: 3, name: "Autarquias", isInObservatory: true },
  { id: 4, name: "Interno", isInObservatory: false },
];
const DIRECTORY_ANALYTICS = {
  1: { ams: 8.04, observatory: 7.5 },
  2: { ams: 6.66, observatory: 6.1 },
  3: { ams: 5, observatory: 4.2 },
  4: { ams: 9.9, observatory: 9.9 },
};
const WEBSITES = [
  { id: 11, title: "Portal SNS", baseUrl: "https://sns.gov.pt", directoryId: 1, createdAt: "2026-01-01T00:00:00.000Z" },
  { id: 12, title: "", baseUrl: "https://dgs.pt", directoryId: 1, createdAt: "2026-01-01T00:00:00.000Z" },
  { id: 13, title: "Hospital X", baseUrl: "https://hx.pt", directoryId: 1, createdAt: "2026-01-01T00:00:00.000Z" },
];
const WEBSITE_ANALYTICS = { 11: 7.2, 12: 8.81, 13: 3 };
const PAGES = [
  { id: 101, url: "https://sns.gov.pt/", websiteId: 11, evaluation: { score: 9.15 }, isInObservatory: true },
  { id: 102, url: "https://sns.gov.pt/contactos", websiteId: 11, evaluation: { score: 6 }, isInObservatory: false },
  { id: 103, url: "https://sns.gov.pt/servicos", websiteId: 11, evaluation: { score: 4.44 }, isInObservatory: true },
];

/** Cenário de API: cada teste pode sobrepor as listas ou as respostas de analytics. */
let scenario;
const baseScenario = () => ({
  directories: DIRECTORIES,
  directoryAnalytics: (id) => ok({ data: {
    ams: analyticsBlock(DIRECTORY_ANALYTICS[id]?.ams),
    observatory: analyticsBlock(DIRECTORY_ANALYTICS[id]?.observatory),
  } }),
  websites: WEBSITES,
  websiteAnalytics: (id) => ok({ data: { ams: analyticsBlock(WEBSITE_ANALYTICS[id]), observatory: null } }),
  pages: PAGES,
  global: () => ok({ data: { ams: { directoriesCount: 4 }, observatory: { directoriesCount: 3 } } }),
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
    const rows = term ? scenario.directories.filter((d) => d.name === term) : scenario.directories;
    return paged(rows, query);
  }
  if (path === "/websites") {
    const dir = query?.filters?.directoryId;
    const rows = dir ? scenario.websites.filter((w) => String(w.directoryId) === String(dir)) : scenario.websites;
    return paged(rows, query);
  }
  if (path === "/pages") {
    const site = query?.filters?.websiteId;
    const rows = site ? scenario.pages.filter((p) => String(p.websiteId) === String(site)) : scenario.pages;
    return paged(rows, query);
  }
  return Promise.reject(httpError(404));
}

/* --------------------------------- render --------------------------------- */

const SCREENS = {
  globalAms: {
    name: "TabGlobalAMS",
    entry: "/dashboard/directories",
    route: "/dashboard/directories",
    element: () => <TabGlobalAMS theme="light" />,
    titleKey: "RADAR_AVERAGES.title_directories",
    captionKey: "RADAR_AVERAGES.caption_global_ams",
    columnKey: "RADAR_AVERAGES.column_directory",
  },
  globalObs: {
    name: "TabGlobalObservatory",
    entry: "/dashboard/directories",
    route: "/dashboard/directories",
    element: () => <TabGlobalObservatory theme="light" barOptionsCopy={{}} />,
    titleKey: "RADAR_AVERAGES.title_directories",
    captionKey: "RADAR_AVERAGES.caption_global_observatory",
    columnKey: "RADAR_AVERAGES.column_directory",
  },
  directory: {
    name: "ViewDirectories",
    entry: "/dashboard/directories/view/Saúde",
    route: "/dashboard/directories/view/:directoryName",
    element: () => <ViewDirectories />,
    titleKey: "RADAR_AVERAGES.title_websites",
    captionKey: "RADAR_AVERAGES.caption_directory",
    captionVars: { directoryName: "Saúde" },
    columnKey: "RADAR_AVERAGES.column_website",
  },
  website: {
    name: "ViewWebSite",
    entry: "/dashboard/websites/view/11/Portal SNS",
    route: "/dashboard/websites/view/:id/:websiteName",
    element: () => <ViewWebSite />,
    titleKey: "RADAR_AVERAGES.title_pages",
    captionKey: "RADAR_AVERAGES.caption_website",
    captionVars: { websiteName: "Portal SNS" },
    columnKey: "RADAR_AVERAGES.column_page",
  },
};

function renderScreen(screenDef) {
  return render(
    <MemoryRouter basename="/ams" initialEntries={[`/ams${screenDef.entry}`]}>
      <Routes>
        <Route path={screenDef.route} element={screenDef.element()} />
      </Routes>
    </MemoryRouter>
  );
}

/** Espera que o radar saia do estado "a calcular" e devolve a figura. */
async function waitForRadar(container, lang = "pt") {
  const loadingText = translate(lang, "RADAR_AVERAGES.loading");
  await waitFor(() => expect(screen.queryByText(loadingText)).not.toBeInTheDocument(), { timeout: 4000 });
  const figure = await waitFor(() => {
    const node = getRadarFigure(container);
    expect(node).not.toBeNull();
    return node;
  });
  return figure;
}

/* --------------------------------- consola -------------------------------- */

let consoleErrors;
let consoleWarns;
beforeEach(() => {
  i18nState.lang = "pt";
  scenario = baseScenario();
  localStorage.clear();
  // O i18next (LanguageDetector) grava sempre o idioma; o ViewWebSite lê-o sem verificar null.
  localStorage.setItem("i18nextLng", "pt");
  vi.mocked(api.get).mockReset().mockImplementation(handleGet);
  vi.mocked(api.post).mockReset().mockResolvedValue({ status: 200, data: {} });
  consoleErrors = [];
  consoleWarns = [];
  // Os avisos "not wrapped in act(...)" vêm dos pedidos com debounce fora do act do Testing Library;
  // são do ambiente de teste e não aparecem no browser, por isso ficam de fora.
  vi.spyOn(console, "error").mockImplementation((...args) => {
    const text = args.map(String).join(" ");
    if (!text.includes("not wrapped in act(")) consoleErrors.push(text);
  });
  vi.spyOn(console, "warn").mockImplementation((...args) => consoleWarns.push(args.map(String).join(" ")));
});
afterEach(() => {
  vi.restoreAllMocks();
});

const radarRequests = () =>
  requestedPaths(api.get).filter((u) => /^\/(directories|websites|pages|analytics\/(directory|website))/.test(u));

/* ---------------------------------- testes --------------------------------- */

describe("T8 radar média da nota: eixos por ecrã", () => {
  it("TabGlobalAMS: um eixo por diretoria (todas), ordem por rótulo, notas do bloco ams", async () => {
    const { container } = renderScreen(SCREENS.globalAms);
    const figure = await waitForRadar(container);
    expect(radarAxisLabels(figure)).toEqual(["Autarquias", "Educação", "Interno", "Saúde"]);
    expect(radarValues(figure)).toEqual(["5,0", "6,7", "9,9", "8,0"]);
    expect(radarCircleLabels(figure)).toHaveLength(4);
    expect(figure.querySelectorAll("a.radar-chart__point")).toHaveLength(4);
    // Liga ao detalhe da diretoria, com o basename do router.
    const link = within(within(figure).getByRole("table")).getByRole("link", { name: "Saúde" });
    expect(link).toHaveAttribute("href", "/ams/dashboard/directories/view/Sa%C3%BAde");
  });

  it("TabGlobalObservatory: só diretorias com isInObservatory, notas do bloco observatory", async () => {
    const { container } = renderScreen(SCREENS.globalObs);
    const figure = await waitForRadar(container);
    expect(radarAxisLabels(figure)).toEqual(["Autarquias", "Educação", "Saúde"]);
    expect(radarValues(figure)).toEqual(["4,2", "6,1", "7,5"]);
    expect(within(figure).queryByText("Interno")).not.toBeInTheDocument();
    // A diretoria fora do observatório nem chega a ser pedida aos analytics.
    expect(requestedPaths(api.get)).not.toContain("/analytics/directory/4");
  });

  it("TabGlobalObservatory: aceita o nome antigo showInObservatory", async () => {
    scenario.directories = DIRECTORIES.map(({ isInObservatory, ...rest }) => ({ ...rest, showInObservatory: isInObservatory }));
    const { container } = renderScreen(SCREENS.globalObs);
    const figure = await waitForRadar(container);
    expect(radarAxisLabels(figure)).toEqual(["Autarquias", "Educação", "Saúde"]);
  });

  it("ViewDirectories: um eixo por website do diretório (baseUrl quando não há título)", async () => {
    const { container } = renderScreen(SCREENS.directory);
    const figure = await waitForRadar(container);
    expect(radarAxisLabels(figure)).toEqual(["Hospital X", "https://dgs.pt", "Portal SNS"]);
    expect(radarValues(figure)).toEqual(["3,0", "8,8", "7,2"]);
    const websiteCalls = requestedPaths(api.get).filter((u) => u.startsWith("/websites?"));
    expect(websiteCalls.some((u) => parseRequest(u).query.filters?.directoryId === "1" && parseRequest(u).query.pagination?.limit === "100")).toBe(true);
    const link = within(within(figure).getByRole("table")).getByRole("link", { name: "Portal SNS" });
    expect(link).toHaveAttribute("href", "/ams/dashboard/websites/view/11/Portal%20SNS");
  });

  it("ViewWebSite: um eixo por página, nota da última avaliação", async () => {
    const { container } = renderScreen(SCREENS.website);
    const figure = await waitForRadar(container);
    expect(radarAxisLabels(figure)).toEqual([
      "https://sns.gov.pt/",
      "https://sns.gov.pt/contactos",
      "https://sns.gov.pt/servicos",
    ]);
    expect(radarValues(figure)).toEqual(["9,2", "6,0", "4,4"]);
    const pageCalls = requestedPaths(api.get).filter((u) => u.startsWith("/pages?"));
    expect(pageCalls.some((u) => parseRequest(u).query.filters?.websiteId === "11" && parseRequest(u).query.pagination?.limit === "100")).toBe(true);
  });
});

describe("T8 radar média da nota: título, legenda e escala", () => {
  for (const key of Object.keys(SCREENS)) {
    const def = SCREENS[key];
    for (const lang of ["pt", "en"]) {
      it(`${def.name} [${lang}]: título, legenda da figura, coluna e escala de 1 a 10`, async () => {
        i18nState.lang = lang;
        localStorage.setItem("i18nextLng", lang);
        const { container } = renderScreen(def);
        const figure = await waitForRadar(container, lang);
        const title = translate(lang, def.titleKey);
        const caption = translate(lang, def.captionKey, def.captionVars);
        // Os textos existem no ficheiro de locale (não caem para a chave).
        expect(title).not.toBe(def.titleKey);
        expect(caption).not.toBe(def.captionKey);
        expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
        expect(figure).toHaveAccessibleName(caption);
        expect(caption).toMatch(lang === "pt" ? /de 1 a 10/ : /from 1 to 10/);

        const table = within(figure).getByRole("table");
        expect(within(table).getByRole("columnheader", { name: translate(lang, def.columnKey) })).toBeInTheDocument();
        expect(within(table).getByRole("columnheader", { name: translate(lang, "RADAR_AVERAGES.average_column") })).toBeInTheDocument();
        // A legenda da tabela é o próprio título (que já diz a escala), sem repetir "Escala de 1 a 10" (Bug 6).
        expect(table.querySelector("caption").textContent).toBe(caption);

        // Escala fixa de 1 a 10 no raio, independente das notas recebidas.
        expect(radarScaleTicks(figure)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
        // Separador decimal do idioma.
        expect(radarValues(figure).every((v) => (lang === "pt" ? /^\d+,\d$/ : /^\d+\.\d$/).test(v))).toBe(true);
      });
    }
  }

  it("a escala continua de 1 a 10 quando todas as notas estão entre 8 e 9", async () => {
    scenario.directoryAnalytics = (id) => ok({ data: { ams: analyticsBlock(8 + id / 10), observatory: null } });
    const { container } = renderScreen(SCREENS.globalAms);
    const figure = await waitForRadar(container);
    expect(radarScaleTicks(figure)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
  });
});

describe("T8 radar média da nota: estados sem dados e com menos de 3 itens", () => {
  const cases = [
    {
      key: "globalAms",
      empty: (s) => { s.directories = []; },
      few: (s) => { s.directories = DIRECTORIES.slice(0, 2); },
    },
    {
      key: "globalObs",
      empty: (s) => { s.directories = DIRECTORIES.map((d) => ({ ...d, isInObservatory: false })); },
      few: (s) => { s.directories = DIRECTORIES.map((d) => ({ ...d, isInObservatory: d.id <= 2 })); },
    },
    {
      key: "directory",
      empty: (s) => { s.websites = []; },
      few: (s) => { s.websites = WEBSITES.slice(0, 2); },
    },
    {
      key: "website",
      empty: (s) => { s.pages = PAGES.map((p) => ({ ...p, evaluation: null })); },
      few: (s) => { s.pages = PAGES.slice(0, 1); },
    },
  ];

  for (const { key, empty, few } of cases) {
    const def = SCREENS[key];
    it(`${def.name}: sem dados mostra o texto vazio e não desenha o radar`, async () => {
      empty(scenario);
      const { container } = renderScreen(def);
      const figure = await waitForRadar(container);
      expect(within(figure).getByText(translate("pt", "RADAR_AVERAGES.empty"))).toBeInTheDocument();
      expect(figure.querySelector("polygon")).toBeNull();
      expect(figure.querySelector("svg")).toBeNull();
    });

    it(`${def.name}: com menos de 3 itens mostra o aviso e a tabela, sem polígono`, async () => {
      few(scenario);
      const { container } = renderScreen(def);
      const figure = await waitForRadar(container);
      expect(within(figure).getByText(translate("pt", "RADAR_AVERAGES.too_few_axes", { count: 3 }))).toBeInTheDocument();
      expect(figure.querySelector("polygon")).toBeNull();
      expect(radarAxisLabels(figure).length).toBeGreaterThan(0);
      expect(radarAxisLabels(figure).length).toBeLessThan(3);
    });
  }

  it("itens sem nota (score null, 0 páginas avaliadas) não contam como eixo", async () => {
    scenario.directoryAnalytics = (id) =>
      ok({ data: { ams: id === 2 ? { score: 0, total_pages_evaluated: 0 } : analyticsBlock(DIRECTORY_ANALYTICS[id].ams), observatory: null } });
    const { container } = renderScreen(SCREENS.globalAms);
    const figure = await waitForRadar(container);
    expect(radarAxisLabels(figure)).toEqual(["Autarquias", "Interno", "Saúde"]);
  });

  it("um erro 403 na listagem mostra o alerta de permissão no lugar do radar", async () => {
    const base = scenario;
    vi.mocked(api.get).mockImplementation((url) =>
      parseRequest(url).path === "/directories" ? Promise.reject(httpError(403)) : handleGet(url)
    );
    scenario = base;
    const { container } = renderScreen(SCREENS.globalAms);
    await waitFor(() => expect(screen.getByText(translate("pt", "RADAR_AVERAGES.forbidden"))).toBeInTheDocument());
    expect(screen.getByText(translate("pt", "RADAR_AVERAGES.forbidden"))).toHaveAttribute("role", "alert");
    expect(getRadarFigure(container)).toBeNull();
  });
});

describe("T8 radar média da nota: regressões do ecrã global", () => {
  for (const key of ["globalAms", "globalObs"]) {
    const def = SCREENS[key];
    it(`${def.name}: não chama /totals`, async () => {
      const { container } = renderScreen(def);
      await waitForRadar(container);
      await waitFor(() => expect(requestedPaths(api.get)).toContain("/analytics/global"));
      expect(requestedPaths(api.get).some((u) => /(^|\/)totals(\?|$|\/)/.test(u))).toBe(false);
    });

    it(`${def.name}: o texto fixo "38 diretórios" desapareceu e a contagem vem de analytics/global`, async () => {
      const { container } = renderScreen(def);
      await waitForRadar(container);
      const expectedCount = key === "globalAms" ? 4 : 3;
      const textKey = key === "globalAms" ? "GLOBAL_TABS.directories_total" : "GLOBAL_TABS.directories_total_observatory";
      await waitFor(() => expect(screen.getByText(translate("pt", textKey, { count: expectedCount }))).toBeInTheDocument());
      expect(container.textContent).not.toMatch(/38 diret/i);
    });

    it(`${def.name}: sem directoriesCount usa o nº de diretorias do radar e nunca mostra 38`, async () => {
      scenario.global = () => ok({ data: { ams: {}, observatory: {} } });
      const { container } = renderScreen(def);
      await waitForRadar(container);
      const expectedCount = key === "globalAms" ? 4 : 3;
      const textKey = key === "globalAms" ? "GLOBAL_TABS.directories_total" : "GLOBAL_TABS.directories_total_observatory";
      await waitFor(() => expect(screen.getByText(translate("pt", textKey, { count: expectedCount }))).toBeInTheDocument());
      expect(container.textContent).not.toMatch(/38 diret/i);
    });
  }
});

describe("T8 radar média da nota: consola limpa", () => {
  for (const key of Object.keys(SCREENS)) {
    const def = SCREENS[key];
    it(`${def.name}: renderiza o radar sem erros nem avisos na consola`, async () => {
      const { container } = renderScreen(def);
      await waitForRadar(container);
      // Deixa terminar os pedidos com debounce (tabelas) antes de verificar a consola.
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(consoleErrors).toEqual([]);
      expect(consoleWarns).toEqual([]);
    });
  }
});

// Garante que os pedidos do radar passam todos pela API simulada (nenhum vai à rede).
describe("T8 radar média da nota: pedidos", () => {
  it("TabGlobalAMS: lista diretorias com limit 100 e pede /analytics/directory/{id} a cada uma", async () => {
    const { container } = renderScreen(SCREENS.globalAms);
    await waitForRadar(container);
    const calls = radarRequests();
    const listing = calls.filter((u) => u.startsWith("/directories?"));
    expect(listing.length).toBeGreaterThan(0);
    expect(listing.every((u) => parseRequest(u).query.pagination?.limit === "100")).toBe(true);
    for (const d of DIRECTORIES) expect(calls).toContain(`/analytics/directory/${d.id}`);
  });
});

// Evita que o t estável deixe de o ser sem dar por isso.
it("T8 harness: o tradutor é estável por idioma", () => {
  expect(getTranslator("pt")).toBe(getTranslator("pt"));
  expect(getTranslator("pt")).not.toBe(getTranslator("en"));
});
