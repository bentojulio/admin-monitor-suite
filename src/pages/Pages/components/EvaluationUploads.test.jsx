import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import EvaluationUploads from "./EvaluationUploads";
import { listUploads, uploadEvaluationFile } from "../../../services/evaluationUploads";
import { handleUploadEvent } from "../../../utils/evaluationUploadEvents";

vi.mock("../../../context/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../../../i18n", () => ({ default: { t: (key) => key } }));
vi.mock("../../../services/evaluationUploads", async (importOriginal) => ({
  ...(await importOriginal()),
  listUploads: vi.fn(),
  uploadEvaluationFile: vi.fn(),
}));

// T4 (changelog API v2 2026-12-09): upload de relatórios da extensão em ViewPages.
const jsonFile = (name = "r.json") => new File(['{"a":1}'], name, { type: "application/json" });
const pick = (files) => fireEvent.change(screen.getByLabelText("EVALUATION_UPLOADS.file_label"), { target: { files } });

describe("EvaluationUploads", () => {
  beforeEach(() => {
    vi.mocked(listUploads).mockReset().mockResolvedValue([]);
    vi.mocked(uploadEvaluationFile).mockReset();
  });

  it("tem o campo de ficheiro associado ao label e à dica, aceita vários .json e mostra a lista vazia", async () => {
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    const input = screen.getByLabelText("EVALUATION_UPLOADS.file_label");
    expect(input).toHaveAttribute("type", "file");
    expect(input).toHaveAttribute("multiple");
    expect(input).toHaveAttribute("accept", ".json,application/json");
    expect(input).toHaveAccessibleDescription("EVALUATION_UPLOADS.file_hint");
    expect(await screen.findByText("EVALUATION_UPLOADS.list_empty")).toBeInTheDocument();
    expect(listUploads).toHaveBeenCalledWith(3, 9);
  });

  it("valida no cliente e liga o erro ao campo com aria-describedby", async () => {
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    pick([new File(["x"], "notas.txt", { type: "text/plain" })]);
    const input = screen.getByLabelText("EVALUATION_UPLOADS.file_label");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription(/notas\.txt: EVALUATION_UPLOADS\.errors\.not_json/);

    fireEvent.click(screen.getByRole("button", { name: "EVALUATION_UPLOADS.send_button" }));
    expect(uploadEvaluationFile).not.toHaveBeenCalled();
  });

  it("envia cada ficheiro, anuncia o resultado, mostra a mensagem do backend e atualiza a lista", async () => {
    vi.mocked(uploadEvaluationFile)
      .mockResolvedValueOnce({ uploadId: "u1", status: "PENDING" })
      .mockRejectedValueOnce({ response: { status: 400, data: { message: "Relatório de outra página" } } });
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");

    const uploads = [
      { uploadId: "u1", status: "PENDING", errorMessage: null, evaluationId: null, createdAt: "2026-12-09T10:00:00Z" },
    ];
    vi.mocked(listUploads).mockResolvedValue(uploads);
    const a = jsonFile("a.json");
    const b = jsonFile("b.json");
    pick([a, b]);
    fireEvent.click(screen.getByRole("button", { name: "EVALUATION_UPLOADS.send_button" }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("b.json: Relatório de outra página"));
    expect(uploadEvaluationFile).toHaveBeenNthCalledWith(1, 3, 9, a, expect.objectContaining({ idempotencyKey: expect.any(String) }));
    expect(uploadEvaluationFile).toHaveBeenNthCalledWith(2, 3, 9, b, expect.objectContaining({ idempotencyKey: expect.any(String) }));
    expect(screen.getByRole("status")).toHaveTextContent("EVALUATION_UPLOADS.sent");
    expect(await screen.findByText("EVALUATION_UPLOADS.status.PENDING")).toBeInTheDocument();
  });

  it("atualiza o estado com evaluation-upload:finished e recarrega as avaliações quando COMPLETED", async () => {
    const onCompleted = vi.fn();
    vi.mocked(listUploads).mockResolvedValue([
      { uploadId: "u1", status: "PROCESSING", errorMessage: null, evaluationId: null, createdAt: "2026-12-09T10:00:00Z" },
    ]);
    render(<EvaluationUploads websiteId={3} pageId={9} onCompleted={onCompleted} />);
    await screen.findByText("EVALUATION_UPLOADS.status.PROCESSING");

    vi.mocked(listUploads).mockResolvedValue([
      { uploadId: "u1", status: "COMPLETED", errorMessage: null, evaluationId: 55, createdAt: "2026-12-09T10:00:00Z" },
    ]);
    act(() => {
      handleUploadEvent({ event: "evaluation-upload:finished", uploadId: "u1", pageId: 9, status: "COMPLETED", errorMessage: null, evaluationId: 55 });
    });

    expect(await screen.findByText("EVALUATION_UPLOADS.status.COMPLETED")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("EVALUATION_UPLOADS.live_completed");
    expect(onCompleted).toHaveBeenCalledTimes(1);
    await screen.findByText("55");
  });

  it("ignora eventos de outras páginas", async () => {
    const onCompleted = vi.fn();
    render(<EvaluationUploads websiteId={3} pageId={9} onCompleted={onCompleted} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");
    act(() => {
      handleUploadEvent({ event: "evaluation-upload:finished", uploadId: "x", pageId: 10, status: "COMPLETED" });
    });
    expect(onCompleted).not.toHaveBeenCalled();
  });
});

describe("EvaluationUploads: pedidos da lista", () => {
  beforeEach(() => {
    vi.mocked(listUploads).mockReset().mockResolvedValue([]);
  });

  it("pede a lista uma só vez ao montar, mesmo com re-renders (t muda de identidade a cada render)", async () => {
    const { rerender } = render(<EvaluationUploads websiteId={3} pageId={9} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");
    rerender(<EvaluationUploads websiteId={3} pageId={9} />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(listUploads).toHaveBeenCalledTimes(1);
    expect(screen.getByText("EVALUATION_UPLOADS.list_empty")).toBeInTheDocument();
  });

  it("mostra o erro da lista com role=alert", async () => {
    vi.mocked(listUploads).mockRejectedValue({ response: { status: 403 } });
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    expect(await screen.findByText("EVALUATION_UPLOADS.errors.forbidden")).toHaveAttribute("role", "alert");
  });
});

describe("EvaluationUploads: chave de idempotência no reenvio", () => {
  beforeEach(() => {
    vi.mocked(listUploads).mockReset().mockResolvedValue([]);
    vi.mocked(uploadEvaluationFile).mockReset();
  });

  const sendOnce = async () => {
    fireEvent.click(screen.getByRole("button", { name: "EVALUATION_UPLOADS.send_button" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "EVALUATION_UPLOADS.send_button" })).toBeEnabled());
  };

  it("reutiliza a chave quando a criação não foi confirmada (falha de rede no POST)", async () => {
    vi.mocked(uploadEvaluationFile)
      .mockRejectedValueOnce(new Error("Network Error"))
      .mockResolvedValueOnce({ uploadId: "u1", status: "PENDING" });
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");
    pick([jsonFile("a.json")]);
    await sendOnce();
    await sendOnce();
    const [first, second] = vi.mocked(uploadEvaluationFile).mock.calls.map((call) => call[3].idempotencyKey);
    expect(second).toBe(first);
  });

  it("usa uma chave nova quando o upload já tinha sido criado e falhou depois", async () => {
    vi.mocked(uploadEvaluationFile)
      .mockImplementationOnce(async (_w, _p, _f, { onCreated }) => {
        onCreated({ uploadId: "u1" });
        throw { response: { status: 400, data: { message: "Relatório inválido" } } };
      })
      .mockResolvedValueOnce({ uploadId: "u2", status: "PENDING" });
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");
    pick([jsonFile("a.json")]);
    await sendOnce();
    await sendOnce();
    const [first, second] = vi.mocked(uploadEvaluationFile).mock.calls.map((call) => call[3].idempotencyKey);
    expect(second).not.toBe(first);
  });
});
