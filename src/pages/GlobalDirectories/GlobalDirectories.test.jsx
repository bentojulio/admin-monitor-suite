/**
 * GlobalDirectories monta as abas AMS e Observatório ao mesmo tempo (o Tabs do DS só as esconde).
 * Os dois radares partilham a listagem de diretórios e cada /analytics/directory/{id}, por isso
 * nenhum desses pedidos se repete (observação 5 do relatório T8).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { analyticsBlock, httpError, ok, paged, parseRequest, requestedPaths, translate } from "../../tests/arte-t8/radarHarness";

vi.mock("react-i18next", async () => {
  const { getTranslator } = await import("../../tests/arte-t8/radarHarness");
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
const { default: GlobalDirectories } = await import("./GlobalDirectories.jsx");

const directories = Array.from({ length: 6 }, (_, i) => ({
  id: i + 1,
  name: `Diretoria ${i + 1}`,
  isInObservatory: (i + 1) % 2 === 0,
}));

function handleGet(url) {
  const { path, query } = parseRequest(url);
  if (path === "/analytics/global") {
    return ok({ data: { ams: { directoriesCount: 6 }, observatory: { directoriesCount: 3 } } });
  }
  if (/^\/analytics\/directory\/\d+$/.test(path)) {
    return ok({ data: { ams: analyticsBlock(5), observatory: analyticsBlock(6) } });
  }
  if (path === "/directories") return paged(directories, query);
  return Promise.reject(httpError(404));
}

beforeEach(() => {
  vi.mocked(api.get).mockReset().mockImplementation(handleGet);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("GlobalDirectories: radares das abas AMS e Observatório", () => {
  it("monta as duas abas sem repetir /analytics/directory/{id} nem a listagem de diretórios", async () => {
    render(
      <MemoryRouter initialEntries={["/dashboard/directories"]}>
        <GlobalDirectories />
      </MemoryRouter>
    );
    const loading = translate("pt", "RADAR_AVERAGES.loading");
    await waitFor(() => expect(screen.queryAllByText(loading)).toHaveLength(0), { timeout: 8000 });

    // As duas abas estão montadas: há um radar em cada uma.
    expect(document.querySelectorAll("figure.radar-chart")).toHaveLength(2);

    const paths = requestedPaths(api.get);
    const analytics = paths.filter((u) => u.startsWith("/analytics/directory/"));
    expect(analytics).toHaveLength(6);
    expect(new Set(analytics).size).toBe(6);
    const listing = paths.filter(
      (u) => u.startsWith("/directories?") && parseRequest(u).query.pagination?.limit === "100"
    );
    expect(listing).toHaveLength(1);
  }, 20000);
});
