import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Home from "./index";
import { api } from "../../config/api";
import { getQueueMetrics } from "../../services/queues";
import { handleGlobalEvaluationEvent } from "../../utils/globalEvaluationEvents";

let authorizationLevel = "manager";

vi.mock("../../config/api", () => ({ api: { get: vi.fn(), post: vi.fn() } }));
vi.mock("../../context/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../../i18n", () => ({ default: { t: (key) => key } }));
vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ authorizationLevel }),
  usePermissions: () => ({ canView: true, canCreate: true, canEdit: true, canDelete: true }),
}));
vi.mock("../../services/queues", async (importOriginal) => ({
  ...(await importOriginal()),
  getQueueMetrics: vi.fn(),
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

// T7: as métricas das filas só voltam a ser pedidas quando mudam as condições reais.
describe("Home: métricas das filas", () => {
  beforeEach(() => {
    authorizationLevel = "manager";
    vi.mocked(api.get).mockReset().mockResolvedValue({ data: { data: overview } });
    vi.mocked(getQueueMetrics).mockReset().mockResolvedValue(metrics);
  });

  it("pede as métricas uma só vez, mesmo com re-renders (t muda de identidade a cada render)", async () => {
    const { rerender } = renderHome();
    await screen.findAllByText(/QUEUES.waiting: 5/);
    rerender(<MemoryRouter><Home /></MemoryRouter>);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(getQueueMetrics).toHaveBeenCalledTimes(1);
  });

  it("volta a pedir as métricas quando termina uma avaliação global", async () => {
    renderHome();
    await waitFor(() => expect(getQueueMetrics).toHaveBeenCalledTimes(1));
    act(() => handleGlobalEvaluationEvent({ event: "global-evaluation:finished" }));
    await waitFor(() => expect(getQueueMetrics).toHaveBeenCalledTimes(2));
  });

  it("anuncia o erro das métricas com role=alert", async () => {
    vi.mocked(getQueueMetrics).mockRejectedValue({ response: { status: 403 } });
    renderHome();
    expect((await screen.findAllByText("QUEUES.errors.forbidden"))[0]).toHaveAttribute("role", "alert");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(getQueueMetrics).toHaveBeenCalledTimes(1);
  });

  it("não pede nem mostra as filas a quem não é manager", async () => {
    authorizationLevel = "editor";
    renderHome();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(getQueueMetrics).not.toHaveBeenCalled();
    expect(screen.queryByText("QUEUES.board_title")).not.toBeInTheDocument();
  });
});
