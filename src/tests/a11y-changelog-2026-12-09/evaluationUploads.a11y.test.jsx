/**
 * T4: acessibilidade do upload de relatórios da extensão (arte-tester-acessibilidade), WCAG 2.2 AA.
 * EvaluationUploads.jsx e o wrapper local src/components/FileInput.jsx, com os serviços em mock.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import EvaluationUploads from "../../pages/Pages/components/EvaluationUploads";
import { listUploads, uploadEvaluationFile } from "../../services/evaluationUploads";
import { handleUploadEvent, subscribeUploadNotifications } from "../../utils/evaluationUploadEvents";
import { defeito } from "./helpers";

vi.mock("../../context/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../../i18n", () => ({ default: { t: (key) => key } }));
vi.mock("../../services/evaluationUploads", async (importOriginal) => ({
  ...(await importOriginal()),
  listUploads: vi.fn(),
  uploadEvaluationFile: vi.fn(),
}));

const jsonFile = (name, size = 10) => {
  const file = new File(["{}"], name, { type: "application/json" });
  Object.defineProperty(file, "size", { value: size });
  return file;
};
const field = () => screen.getByLabelText("EVALUATION_UPLOADS.file_label");
const pick = (files) => fireEvent.change(field(), { target: { files } });
const sendButton = () => screen.getByRole("button", { name: "EVALUATION_UPLOADS.send_button" });

const uploads = [
  { uploadId: "u1", status: "FAILED", errorMessage: "JSON inválido", evaluationId: null, createdAt: "2026-12-09T10:00:00Z" },
  { uploadId: "u2", status: "COMPLETED", errorMessage: null, evaluationId: 55, createdAt: "2026-12-09T11:00:00Z" },
];

let unsubscribeToasts;
let toasts;

beforeEach(() => {
  vi.mocked(listUploads).mockReset().mockResolvedValue([]);
  vi.mocked(uploadEvaluationFile).mockReset();
  toasts = [];
  unsubscribeToasts = subscribeUploadNotifications((n) => toasts.push(n));
});
afterEach(() => unsubscribeToasts());

describe("T4 a11y: campo de ficheiro (wrapper local) (1.3.1, 3.3.2, 4.1.2)", () => {
  it("label associado, dica em aria-describedby, nativo e focável", async () => {
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");
    expect(field().tagName).toBe("INPUT");
    expect(field()).toHaveAttribute("type", "file");
    expect(field()).not.toHaveAttribute("tabindex");
    expect(field()).toHaveAccessibleDescription("EVALUATION_UPLOADS.file_hint");
    expect(field()).not.toHaveAttribute("aria-invalid");
  });

  it("erro de validação: aria-invalid e mensagem na descrição, depois da dica", async () => {
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    pick([new File(["x"], "notas.txt", { type: "text/plain" })]);
    expect(field()).toHaveAttribute("aria-invalid", "true");
    expect(field()).toHaveAccessibleDescription(
      "EVALUATION_UPLOADS.file_hint notas.txt: EVALUATION_UPLOADS.errors.not_json"
    );
  });

  defeito("o erro de validação ao escolher o ficheiro é anunciado (região viva presente antes)", async () => {
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");
    // O contentor do erro tem de existir antes, com aria-live ou role=alert, para ser anunciado.
    const liveBefore = [...document.querySelectorAll('[aria-live], [role="alert"], [role="status"]')];
    pick([new File(["x"], "notas.txt", { type: "text/plain" })]);
    const errorNode = screen.getByText(/notas\.txt: EVALUATION_UPLOADS\.errors\.not_json/);
    expect(liveBefore.some((node) => node.contains(errorNode))).toBe(true);
  });

  defeito(
    "Enviar sem ficheiro: quando o foco chega ao campo, o erro já está na descrição",
    async () => {
      render(<EvaluationUploads websiteId={3} pageId={9} />);
      await screen.findByText("EVALUATION_UPLOADS.list_empty");
      let describedAtFocus = null;
      field().addEventListener("focus", (e) => {
        describedAtFocus = e.target.getAttribute("aria-describedby");
      });
      fireEvent.click(sendButton());
      expect(field()).toHaveFocus();
      // Hoje o focus() corre antes do render com o erro: o leitor de ecrã lê só a dica.
      expect(describedAtFocus).toContain("evaluation-uploads-files-error");
    }
  );
});

describe("T4 a11y: tabela de uploads (1.3.1, 1.4.1)", () => {
  it("tem caption e cabeçalhos de coluna, e o estado é texto e não só cor", async () => {
    vi.mocked(listUploads).mockResolvedValue(uploads);
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    const table = await screen.findByRole("table", { name: "EVALUATION_UPLOADS.list_caption" });
    const headers = within(table).getAllByRole("columnheader");
    expect(headers.map((h) => h.textContent)).toEqual([
      "EVALUATION_UPLOADS.col_date",
      "EVALUATION_UPLOADS.col_status",
      "EVALUATION_UPLOADS.col_message",
      "EVALUATION_UPLOADS.col_evaluation",
    ]);
    headers.forEach((h) => expect(h).toHaveAttribute("scope", "col"));
    const rows = within(table).getAllByRole("row").slice(1);
    expect(within(rows[0]).getByText("EVALUATION_UPLOADS.status.FAILED")).toBeInTheDocument();
    expect(within(rows[1]).getByText("EVALUATION_UPLOADS.status.COMPLETED")).toBeInTheDocument();
    // Nenhuma célula de estado depende de classes de cor
    rows.forEach((row) => expect(row.cells[1].className).toBe(""));
  });

  it("a secção tem nome pelo h2 e a lista um h3 a seguir", async () => {
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    expect(screen.getByRole("region", { name: "EVALUATION_UPLOADS.title" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "EVALUATION_UPLOADS.list_title" })).toBeInTheDocument();
  });
});

describe("T4 a11y: mensagens de estado (4.1.3)", () => {
  it("as regiões status e alert existem vazias antes de qualquer envio", async () => {
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(screen.getByRole("alert")).toBeEmptyDOMElement();
  });

  it("um 400 do backend é anunciado em role=alert com a mensagem do servidor e o nome do ficheiro", async () => {
    vi.mocked(uploadEvaluationFile).mockRejectedValue({
      response: { status: 400, data: { message: "Relatório de outra página" } },
    });
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");
    const alert = screen.getByRole("alert");
    pick([jsonFile("a.json")]);
    fireEvent.click(sendButton());
    await waitFor(() => expect(alert).toHaveTextContent("a.json: Relatório de outra página"));
    // Mesmo nó que já existia: o anúncio não depende de inserir a região
    expect(screen.getByRole("alert")).toBe(alert);
  });

  it("o mesmo 400 numa segunda tentativa volta a ser anunciado (a região é limpa antes)", async () => {
    vi.mocked(uploadEvaluationFile).mockRejectedValue({ response: { status: 400, data: { message: "Recusado" } } });
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");
    const alert = screen.getByRole("alert");
    pick([jsonFile("a.json")]);
    fireEvent.click(sendButton());
    await waitFor(() => expect(alert).toHaveTextContent("a.json: Recusado"));
    const texts = [];
    const observer = new MutationObserver(() => texts.push(alert.textContent));
    observer.observe(alert, { childList: true, characterData: true, subtree: true });
    fireEvent.click(sendButton());
    await waitFor(() => expect(texts.at(-1)).toBe("a.json: Recusado"));
    observer.disconnect();
    expect(texts).toContain("");
  });

  it("evaluation-upload:finished com o ecrã aberto: um só anúncio, na região local, sem toast", async () => {
    vi.mocked(listUploads).mockResolvedValue([{ ...uploads[1], status: "PROCESSING", evaluationId: null }]);
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    await screen.findByRole("table");
    const status = screen.getByRole("status");
    act(() =>
      handleUploadEvent({ event: "evaluation-upload:finished", uploadId: "u2", pageId: 9, status: "COMPLETED", evaluationId: 55 })
    );
    expect(status).toHaveTextContent("EVALUATION_UPLOADS.live_completed");
    expect(toasts).toEqual([]);
    expect(screen.getAllByText("EVALUATION_UPLOADS.live_completed")).toHaveLength(1);
  });

  it("FAILED é anunciado em role=alert com o motivo", async () => {
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");
    act(() =>
      handleUploadEvent({ event: "evaluation-upload:finished", uploadId: "u9", pageId: 9, status: "FAILED", errorMessage: "JSON inválido" })
    );
    expect(screen.getByRole("alert")).toHaveTextContent("EVALUATION_UPLOADS.live_failed");
    expect(toasts).toEqual([]);
  });

  defeito("um upload de outra página termina com este ecrã aberto: o resultado não se perde (toast)", async () => {
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");
    act(() =>
      handleUploadEvent({ event: "evaluation-upload:finished", uploadId: "x", pageId: 10, status: "FAILED", errorMessage: "erro" })
    );
    // Hoje o evento vai só para o ecrã da página 9, que o ignora: nem anúncio local nem toast.
    expect(toasts).toHaveLength(1);
  });
});
