/**
 * T7: acessibilidade das filas de avaliação na Home (arte-tester-acessibilidade), WCAG 2.2 AA.
 * QueueMetrics (diálogo de confirmação e mensagens), CardAvaliation e o botão do Bull Board.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Home from "../../pages/Home";
import QueueMetrics from "../../components/QueueMetrics";
import { Modal } from "../../components/Modal";
import { api } from "../../config/api";
import { cancelQueueEvaluations, getQueueMetrics } from "../../services/queues";
import { defeito, headingLevels, headingSkips } from "./helpers";
import "../../index.css";

vi.mock("../../config/api", () => ({ api: { get: vi.fn(), post: vi.fn() } }));
let theme = "light";
vi.mock("../../context/ThemeContext", () => ({ useTheme: () => ({ theme }) }));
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

// Contraste WCAG entre duas cores hex (#rrggbb).
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
// Converte "rgb(r, g, b)", "#rgb"/"#rrggbb" ou "var(--token)" (resolvido nas regras :root
// carregadas, o jsdom não resolve var()) para #rrggbb.
const toHex = (value) => {
  let v = String(value).trim();
  const token = v.match(/^var\((--[\w-]+)\)$/);
  if (token) {
    const decl = [...document.styleSheets]
      .flatMap((sheet) => [...sheet.cssRules])
      .filter((rule) => rule.selectorText === ":root")
      .map((rule) => rule.style.getPropertyValue(token[1]).trim())
      .filter(Boolean);
    v = decl.at(-1);
  }
  const rgb = v.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
  if (rgb) return `#${rgb.slice(1).map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`;
  if (/^#[0-9a-f]{3}$/i.test(v)) return `#${[...v.slice(1)].map((c) => c + c).join("")}`;
  return v.toLowerCase();
};

beforeEach(() => {
  theme = "light";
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

  it("um erro ao cancelar é anunciado numa região role=alert que já existia antes", async () => {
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

  it("tema escuro: o texto do diálogo tem contraste com o fundo branco do diálogo", () => {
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
    // Antes: fundo inline #fff e `.dark-theme p, h2 { color: white !important }` = 1:1.
    // O texto passou para var(--ama-color-text-gray): mede-se o rácio com o valor do token.
    const background = toHex(getComputedStyle(panel).backgroundColor);
    expect(background).toBe("#ffffff");
    [text, title].forEach((node) => {
      const color = toHex(getComputedStyle(node).color);
      expect(color).toMatch(/^#[0-9a-f]{6}$/);
      expect(contrast(color, background)).toBeGreaterThanOrEqual(4.5);
    });
  });

  defeito(
    "tema escuro: os botões dentro do painel claro do diálogo não usam a variante escura do DS",
    async () => {
      // Com o painel claro, a variante escura do Button do DS dá, sobre #FFFFFF:
      // hover com texto #B6DCF6 sobre fundo transparente 1,44:1 (1.4.3) e foco com borda
      // #F9CE41 a 1,51:1 do painel e 1,04:1 do fundo #B6DCF6 do botão (1.4.11, 2.4.7).
      // O foco inicial do diálogo cai precisamente no botão "Não" (primário).
      theme = "dark";
      render(
        <div className="dark-theme">
          <QueueMetrics queue="ams" metrics={metrics.ams} onCancelled={vi.fn()} />
        </div>
      );
      const dialog = await openDialog();
      expect(dialog.querySelectorAll(".ama.btn.dark")).toHaveLength(0);
    }
  );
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

  it("o erro do Bull Board vai para um role=alert que já existia vazio, e só para um", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderHome();
    await screen.findAllByText(/QUEUES.waiting: 5/);
    const alertsBefore = screen.getAllByRole("alert");
    alertsBefore.forEach((a) => expect(a).toBeEmptyDOMElement());
    fireEvent.click(screen.getByRole("button", { name: "QUEUES.board_button" }));
    await waitFor(() =>
      expect(screen.getAllByRole("alert").filter((a) => a.textContent === "QUEUES.errors.popup_blocked")).toHaveLength(1)
    );
    const boardAlert = screen.getAllByRole("alert").find((a) => a.textContent === "QUEUES.errors.popup_blocked");
    expect(alertsBefore).toContain(boardAlert);
    open.mockRestore();
  });

  it("o botão do Bull Board é descrito pelo texto que avisa da janela nova (pt e en)", async () => {
    renderHome();
    await screen.findAllByText(/QUEUES.waiting: 5/);
    const button = screen.getByRole("button", { name: "QUEUES.board_button" });
    expect(button).toHaveAccessibleDescription("QUEUES.board_description");
    const pt = (await import("../../i18n/locale/Portuguese.json")).default;
    const en = (await import("../../i18n/locale/English.json")).default;
    expect(pt.QUEUES.board_description).toMatch(/janela nova/i);
    expect(en.QUEUES.board_description).toMatch(/new window/i);
  });

  it("a secção 'Avaliações' é uma região com h2 e contém os cartões h3 e as filas", async () => {
    renderHome();
    await screen.findAllByText(/QUEUES.waiting: 5/);
    const section = screen.getByRole("region", { name: "HOME_PAGE.evaluations_title" });
    const h2 = screen.getByRole("heading", { level: 2, name: "HOME_PAGE.evaluations_title" });
    expect(section.firstElementChild).toBe(h2);
    const cards = ["AdminMonitorSuite (AMS)", "AccessMonitor", "MyMonitor", "QUEUES.quarterly_title", "QUEUES.board_title"];
    cards.forEach((name) =>
      expect(section.contains(screen.getByRole("heading", { level: 3, name }))).toBe(true)
    );
    // Nenhum h3 da página fica fora de uma secção com h2 próprio
    expect(headingLevels(section).filter((l) => l === 2)).toEqual([2]);
    // Ordem de leitura = ordem visual (sem `order`/`flex-direction: column-reverse`)
    [...section.children].forEach((child) => expect(getComputedStyle(child).order || "0").toBe("0"));
  });

  it("um erro nas métricas é anunciado uma vez e não três (uma por fila)", async () => {
    vi.mocked(getQueueMetrics).mockRejectedValue({ response: { status: 500 } });
    renderHome();
    await screen.findAllByText("QUEUES.errors.generic");
    const alerts = screen.getAllByRole("alert").filter((a) => a.textContent === "QUEUES.errors.generic");
    expect(alerts).toHaveLength(1);
  });
});
