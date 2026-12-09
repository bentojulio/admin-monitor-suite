/**
 * T7 (changelog API v2 2026-12-09): filas no Início, com os serviços reais e o axios simulado.
 * - GET /v2/queues/metrics -> { ams, monitor, quarterly }
 * - POST /v2/queues/evaluations/{ams|monitor|quarterly}/cancel depois da confirmação -> { cancelled }
 * - POST /v2/queues/board-access -> { url }; a janela abre-se no próprio clique e fecha se o pedido falhar
 * - Só managers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

let authorizationLevel = "manager";

// Tradução que mostra os parâmetros, para confirmar o número anunciado.
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key, params) => (params && typeof params === "object" ? `${key} ${JSON.stringify(params)}` : key),
    i18n: { language: "pt", changeLanguage: () => Promise.resolve() },
  }),
  Trans: ({ i18nKey, children }) => i18nKey ?? children,
  initReactI18next: { type: "3rdParty", init: () => {} },
}));
vi.mock("../../config/api", () => ({ api: { get: vi.fn(), post: vi.fn() } }));
vi.mock("../../context/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../../i18n", () => ({ default: { t: (key) => key } }));
vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ authorizationLevel }),
  usePermissions: () => ({ canView: true, canCreate: true, canEdit: true, canDelete: true }),
}));

const { api } = await import("../../config/api");
const { default: Home } = await import("../../pages/Home/index");

const evaluations = { evalCount: 1, dateCountStart: "2026-01-01", waiting: 0, failed: 0, processing: 0 };
const overview = {
  ams: { directories: 1, tags: 1, websites: 1, pages: 1, entities: 1, users: 1, evaluations },
  observatory: { directories: 1, tags: 1, websites: 1, pages: 1, entities: 1 },
  mymonitor: { users: 1, websites: 1, pages: 1, evaluations },
  accessmonitor: { evalCount: 1, dateCountStart: "2026-01-01" },
};
const metrics = {
  ams: { waiting: 11, active: 2, errors: 1 },
  monitor: { waiting: 22, active: 0, errors: 0 },
  quarterly: { waiting: 33, active: 3, errors: 0 },
};

const metricsCalls = () => vi.mocked(api.get).mock.calls.filter(([url]) => url === "/queues/metrics");
const renderHome = () => render(<MemoryRouter><Home /></MemoryRouter>);
const queueSection = (queue) =>
  screen.getByRole("region", { name: new RegExp(`QUEUES.metrics_title.*QUEUES.names.${queue}`) });

let openSpy;

describe("Home: filas de avaliação (T7)", () => {
  beforeEach(() => {
    authorizationLevel = "manager";
    vi.mocked(api.get).mockReset().mockImplementation(async (url) => {
      if (url === "/queues/metrics") return { data: metrics };
      return { data: { data: overview } };
    });
    vi.mocked(api.post).mockReset();
    openSpy = vi.spyOn(window, "open");
  });

  afterEach(() => {
    openSpy.mockRestore();
  });

  it("pede GET /queues/metrics e mostra as três filas", async () => {
    renderHome();
    await screen.findByText("QUEUES.waiting: 11");
    expect(screen.getByText("QUEUES.waiting: 22")).toBeInTheDocument();
    expect(screen.getByText("QUEUES.waiting: 33")).toBeInTheDocument();
    expect(metricsCalls()).toHaveLength(1);
  });

  it("cancela a fila trimestral com POST /queues/evaluations/quarterly/cancel só depois de confirmar e anuncia o número", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { cancelled: 33 } });
    renderHome();
    await screen.findByText("QUEUES.waiting: 33");

    const section = queueSection("quarterly");
    fireEvent.click(within(section).getByRole("button", { name: /QUEUES.cancel_button/ }));
    expect(api.post).not.toHaveBeenCalled();

    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "QUEUES.confirm_yes" }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/queues/evaluations/quarterly/cancel"));
    expect(api.post).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(within(section).getAllByRole("status").some((el) => /QUEUES.cancel_success .*"count":33/.test(el.textContent))).toBe(true)
    );
    // Depois de cancelar, as métricas voltam a ser pedidas.
    await waitFor(() => expect(metricsCalls()).toHaveLength(2));
  });

  it.each(["ams", "monitor"])("cancela a fila %s na rota certa", async (queue) => {
    vi.mocked(api.post).mockResolvedValue({ data: { cancelled: 0 } });
    renderHome();
    await screen.findByText("QUEUES.waiting: 11");
    fireEvent.click(within(queueSection(queue)).getByRole("button", { name: /QUEUES.cancel_button/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "QUEUES.confirm_yes" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(`/queues/evaluations/${queue}/cancel`));
  });

  it("Bull Board: window.open acontece de forma síncrona no clique, antes do POST, e depois recebe o URL", async () => {
    const win = { location: { href: "" }, close: vi.fn(), opener: window };
    openSpy.mockImplementation(() => win);
    let resolvePost;
    vi.mocked(api.post).mockImplementation(() => new Promise((resolve) => { resolvePost = resolve; }));
    renderHome();
    await screen.findByText("QUEUES.waiting: 11");

    fireEvent.click(screen.getByRole("button", { name: "QUEUES.board_button" }));
    // Ainda dentro do mesmo tick do clique.
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenCalledWith("", "_blank");

    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/queues/board-access"));
    resolvePost({ data: { url: "https://board.example/ams?token=uso-unico" } });
    await waitFor(() => expect(win.location.href).toBe("https://board.example/ams?token=uso-unico"));
    expect(win.opener).toBeNull();
    expect(win.close).not.toHaveBeenCalled();
  });

  it("Bull Board: se o POST /queues/board-access falhar, fecha a janela e mostra o erro", async () => {
    const win = { location: { href: "" }, close: vi.fn() };
    openSpy.mockImplementation(() => win);
    vi.mocked(api.post).mockRejectedValue({ response: { status: 403 } });
    renderHome();
    await screen.findByText("QUEUES.waiting: 11");

    fireEvent.click(screen.getByRole("button", { name: "QUEUES.board_button" }));

    await waitFor(() => expect(win.close).toHaveBeenCalledTimes(1));
    expect(win.location.href).toBe("");
    expect(await screen.findByText("QUEUES.errors.forbidden")).toHaveAttribute("role", "alert");
  });

  it("Bull Board: com o popup bloqueado não faz o pedido e avisa", async () => {
    openSpy.mockImplementation(() => null);
    renderHome();
    await screen.findByText("QUEUES.waiting: 11");
    fireEvent.click(screen.getByRole("button", { name: "QUEUES.board_button" }));
    expect(await screen.findByText("QUEUES.errors.popup_blocked")).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it.each(["editor", "viewer", "admin", undefined])("nível %s não vê as filas nem pede métricas", async (level) => {
    authorizationLevel = level;
    renderHome();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(metricsCalls()).toHaveLength(0);
    expect(screen.queryByText("QUEUES.board_title")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /QUEUES.cancel_button/ })).not.toBeInTheDocument();
  });

  it("aceita o nível MANAGER em maiúsculas", async () => {
    authorizationLevel = "MANAGER";
    renderHome();
    await screen.findByText("QUEUES.waiting: 11");
  });
});
