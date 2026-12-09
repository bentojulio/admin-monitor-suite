import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import QueueMetrics from "./index";
import { cancelQueueEvaluations } from "../../services/queues";

vi.mock("../../context/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../../services/queues", async (importOriginal) => ({
  ...(await importOriginal()),
  cancelQueueEvaluations: vi.fn(),
}));

// T7 (changelog API v2 2026-12-09): cancelar avaliações de uma fila com confirmação acessível.
describe("QueueMetrics", () => {
  const confirmSpy = vi.spyOn(window, "confirm");

  beforeEach(() => {
    vi.mocked(cancelQueueEvaluations).mockReset();
    confirmSpy.mockClear();
  });

  it("mostra as métricas da fila", () => {
    render(<QueueMetrics queue="ams" metrics={{ waiting: 4, active: 2, errors: 1 }} />);
    expect(screen.getByText("QUEUES.waiting: 4", { exact: false })).toBeInTheDocument();
    expect(screen.getByText(/QUEUES.active: 2/)).toBeInTheDocument();
    expect(screen.getByText(/QUEUES.errors_count: 1/)).toBeInTheDocument();
  });

  it("sem métricas indica que não há dados, sem anunciar o erro (a Home anuncia-o uma vez)", () => {
    render(<QueueMetrics queue="ams" unavailable />);
    expect(screen.getByText("QUEUES.metrics_unavailable")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeEmptyDOMElement();
  });

  it("pede confirmação num diálogo, cancela e anuncia o resultado", async () => {
    vi.mocked(cancelQueueEvaluations).mockResolvedValue(7);
    const onCancelled = vi.fn();
    render(<QueueMetrics queue="monitor" metrics={{ waiting: 7, active: 0, errors: 0 }} onCancelled={onCancelled} />);

    fireEvent.click(screen.getByRole("button", { name: "QUEUES.cancel_button" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("QUEUES.confirm_message");
    expect(cancelQueueEvaluations).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "QUEUES.confirm_yes" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(cancelQueueEvaluations).toHaveBeenCalledWith("monitor");
    expect(onCancelled).toHaveBeenCalledWith("monitor", 7);
    expect(screen.getAllByRole("status").some((el) => el.textContent === "QUEUES.cancel_success")).toBe(true);
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it("não cancela quando o utilizador recusa", () => {
    render(<QueueMetrics queue="quarterly" metrics={{ waiting: 1, active: 0, errors: 0 }} />);
    fireEvent.click(screen.getByRole("button", { name: "QUEUES.cancel_button" }));
    fireEvent.click(screen.getByRole("button", { name: "QUEUES.confirm_no" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(cancelQueueEvaluations).not.toHaveBeenCalled();
  });

  it("anuncia a falha do cancelamento com role=alert", async () => {
    vi.mocked(cancelQueueEvaluations).mockRejectedValue({ response: { status: 403 } });
    render(<QueueMetrics queue="ams" metrics={{ waiting: 1, active: 0, errors: 0 }} />);
    fireEvent.click(screen.getByRole("button", { name: "QUEUES.cancel_button" }));
    fireEvent.click(screen.getByRole("button", { name: "QUEUES.confirm_yes" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("QUEUES.errors.forbidden"));
  });
});
