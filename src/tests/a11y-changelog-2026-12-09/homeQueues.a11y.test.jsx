/**
 * T7: acessibilidade das filas de avaliação na Home (arte-tester-acessibilidade), WCAG 2.2 AA.
 * QueueMetrics (diálogo de confirmação e mensagens), CardAvaliation e o botão do Bull Board.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Home from "../../pages/Home";
import QueueMetrics from "../../components/QueueMetrics";
import { Modal } from "../../components/Modal";
import { api } from "../../config/api";
import { cancelQueueEvaluations, getQueueMetrics } from "../../services/queues";
import { defeito, headingLevels, headingSkips } from "./helpers";
import "../../index.css";

vi.mock("../../config/api", () => ({ api: { get: vi.fn(), post: vi.fn() } }));
vi.mock("../../context/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../../i18n", () => ({ default: { t: (key) => key } }));
vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ authorizationLevel: "manager" }),
  usePermissions: () => ({ canView: true, canCreate: true, canEdit: true, canDelete: true }),
}));
vi.mock("../../services/queues", async (importOriginal) => ({
  ...(await importOriginal()),
  getQueueMetrics: vi.fn(),
  cancelQueueEvaluations: vi.fn(),
}));

const evaluations = { evalCount: 1, dateCountStart: "2026-01-01", waiting: 0, failed: 0, processing: 0 };
const overview = {
  ams: { directories: 1, tags: 1, websites: 1, pages: 1, entities: 1, users: 1, evaluations },
  observatory: { directories: 1, tags: 1, websites: 1, pages: 1, entities: 1 },
  mymonitor: { users: 1, websites: 1, pages: 1, evaluations },
  accessmonitor: { evalCount: 1, dateCountStart: "2026-01-01" },
};
const metrics = {
  ams: { waiting: 5, active: 1, errors: 0 },
  monitor: { waiting: 0, active: 0, errors: 0 },
  quarterly: { waiting: 0, active: 0, errors: 0 },
};

const renderHome = () => render(<MemoryRouter><Home /></MemoryRouter>);
const renderQueue = () =>
  render(<QueueMetrics queue="ams" metrics={metrics.ams} onCancelled={vi.fn()} />);
const cancelButton = () => screen.getByRole("button", { name: "QUEUES.cancel_button" });

const openDialog = async () => {
  cancelButton().focus();
  fireEvent.click(cancelButton());
  const dialog = await screen.findByRole("dialog", { name: "QUEUES.confirm_title" });
  await waitFor(() => expect(screen.getByRole("button", { name: "QUEUES.confirm_no" })).toHaveFocus());
  return dialog;
};

beforeEach(() => {
  vi.mocked(api.get).mockReset().mockResolvedValue({ data: { data: overview } });
  vi.mocked(getQueueMetrics).mockReset().mockResolvedValue(metrics);
  vi.mocked(cancelQueueEvaluations).mockReset();
});

describe("T7 a11y: diálogo de confirmação (2.1.2, 2.4.3, 4.1.2)", () => {
  it("é um dialog modal com nome pelo título e foco inicial no botão seguro (Não)", async () => {
    renderQueue();
    const dialog = await openDialog();
    expect(dialog).toHaveAttribute("aria-modal", "true");
  });

  it("Tab e Shift+Tab ficam presos no diálogo", async () => {
    renderQueue();
    await openDialog();
    const yes = screen.getByRole("button", { name: "QUEUES.confirm_yes" });
    const no = screen.getByRole("button", { name: "QUEUES.confirm_no" });
    fireEvent.keyDown(no, { key: "Tab" });
    expect(yes).toHaveFocus();
    fireEvent.keyDown(yes, { key: "Tab", shiftKey: true });
    expect(no).toHaveFocus();
  });

  it("Escape fecha e o foco volta ao botão que abriu o diálogo", async () => {
    renderQueue();
    await openDialog();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(cancelButton()).toHaveFocus();
  });

  it("depois de confirmar, o foco volta ao botão e o resultado é anunciado em role=status", async () => {
    vi.mocked(cancelQueueEvaluations).mockResolvedValue(3);
    renderQueue();
    await openDialog();
    const status = screen.getAllByRole("status")[0];
    fireEvent.click(screen.getByRole("button", { name: "QUEUES.confirm_yes" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(cancelButton()).toHaveFocus();
    expect(status).toHaveTextContent("QUEUES.cancel_success");
  });

  defeito("um erro ao cancelar é anunciado numa região role=alert que já existia antes", async () => {
    vi.mocked(cancelQueueEvaluations).mockRejectedValue({ response: { status: 403 } });
    renderQueue();
    const alertsBefore = screen.queryAllByRole("alert");
    await openDialog();
    fireEvent.click(screen.getByRole("button", { name: "QUEUES.confirm_yes" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("QUEUES.errors.forbidden");
    // Hoje o mesmo <p> troca role=status por role=alert no momento do erro: muitos leitores
    // de ecrã não registam a região nova e o erro não é lido.
    expect(alertsBefore).toContain(alert);
  });

  defeito("tema escuro: o texto do diálogo tem contraste com o fundo branco do diálogo", () => {
    render(
      <div className="dark-theme">
        <main>
          <Modal isOpen title="Cancelar avaliações" onRequestClose={() => {}}>
            <p>Vai cancelar as avaliações da fila AMS.</p>
          </Modal>
        </main>
      </div>
    );
    const panel = screen.getByRole("dialog").firstChild;
    const text = screen.getByText(/Vai cancelar/);
    const title = screen.getByRole("heading", { name: "Cancelar avaliações" });
    // Hoje: fundo inline #fff e `.dark-theme p, h2 { color: white !important }` = 1:1.
    expect(getComputedStyle(panel).backgroundColor).toBe("rgb(255, 255, 255)");
    expect(getComputedStyle(text).color).not.toBe("rgb(255, 255, 255)");
    expect(getComputedStyle(title).color).not.toBe("rgb(255, 255, 255)");
  });
});

describe("T7 a11y: Home com nível MANAGER", () => {
  it("cabeçalhos sem saltos de nível: h1 > h2 > h3 (cartões) > h4 (filas)", async () => {
    renderHome();
    await screen.findAllByText(/QUEUES.waiting: 5/);
    const levels = headingLevels();
    expect(levels[0]).toBe(1);
    expect(headingSkips(levels)).toEqual([]);
    expect(screen.getAllByRole("heading", { level: 4, name: "QUEUES.metrics_title" })).toHaveLength(3);
    expect(screen.getByRole("heading", { level: 3, name: "QUEUES.board_title" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "QUEUES.quarterly_title" })).toBeInTheDocument();
  });

  it("cada bloco de fila é uma região com o nome do seu cabeçalho", async () => {
    renderHome();
    await screen.findAllByText(/QUEUES.waiting: 5/);
    expect(screen.getAllByRole("region", { name: "QUEUES.metrics_title" })).toHaveLength(3);
  });

  it("o erro do Bull Board vai para um role=alert que já existe vazio", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderHome();
    await screen.findAllByText(/QUEUES.waiting: 5/);
    const alerts = screen.getAllByRole("alert");
    const boardAlert = alerts.find((a) => a.textContent === "");
    fireEvent.click(screen.getByRole("button", { name: "QUEUES.board_button" }));
    await waitFor(() => expect(boardAlert).toHaveTextContent("QUEUES.errors.popup_blocked"));
    open.mockRestore();
  });

  defeito("o botão do Bull Board avisa no nome ou na descrição que abre uma janela nova", async () => {
    renderHome();
    await screen.findAllByText(/QUEUES.waiting: 5/);
    const button = screen.getByRole("button", { name: "QUEUES.board_button" });
    const text = `${button.textContent} ${button.getAttribute("aria-describedby") ? "descrito" : ""}`;
    expect(text).toMatch(/janela|window|descrito/i);
  });

  defeito("um erro nas métricas é anunciado uma vez e não três (uma por fila)", async () => {
    vi.mocked(getQueueMetrics).mockRejectedValue({ response: { status: 500 } });
    renderHome();
    await screen.findAllByText("QUEUES.errors.generic");
    const alerts = screen.getAllByRole("alert").filter((a) => a.textContent === "QUEUES.errors.generic");
    expect(alerts).toHaveLength(1);
  });
});
