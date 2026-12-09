import { afterEach, describe, expect, it, vi } from "vitest";
import { handleCrawlerEvent, subscribeCrawlerNotifications } from "./crawlerEvents";
import { handleGlobalEvaluationEvent, subscribeGlobalEvaluationNotifications } from "./globalEvaluationEvents";
import { handleUploadEvent, subscribeUploadEvents, subscribeUploadNotifications } from "./evaluationUploadEvents";
import { crawlerStatusHtml } from "../components/EvaluationStatus";

vi.mock("../i18n", () => ({ default: { t: (key) => key } }));

// T6 (changelog API v2 2026-12-09).
describe("eventos SSE", () => {
  const unsubscribers = [];
  afterEach(() => {
    unsubscribers.splice(0).forEach((fn) => fn());
  });

  it("crawler:stalled deixou de existir e não gera notificação", () => {
    const fn = vi.fn();
    unsubscribers.push(subscribeCrawlerNotifications(fn));
    handleCrawlerEvent({ event: "crawler:stalled", crawlerId: 1, websiteId: 2, baseUrl: "https://a.pt" });
    expect(fn).not.toHaveBeenCalled();
    // O estado "stalled" já não tem desenho próprio.
    expect(crawlerStatusHtml(undefined, { status: "stalled" })).not.toContain("Parado sem progresso");
  });

  it("global-evaluation:started e finished geram notificações", () => {
    const fn = vi.fn();
    unsubscribers.push(subscribeGlobalEvaluationNotifications(fn));
    handleGlobalEvaluationEvent({ event: "global-evaluation:started" });
    handleGlobalEvaluationEvent({ event: "global-evaluation:finished" });
    expect(fn.mock.calls.map(([n]) => n.message)).toEqual([
      "GLOBAL_EVALUATION_EVENTS.started",
      "GLOBAL_EVALUATION_EVENTS.finished",
    ]);
  });

  it("evaluation-upload:finished vai para o ecrã que está a ouvir e não para os toasts", () => {
    // O ecrã devolve true quando trata o evento (é da página que tem aberta).
    const screen = vi.fn(() => true);
    const toast = vi.fn();
    unsubscribers.push(subscribeUploadNotifications(toast));
    const off = subscribeUploadEvents(screen);
    handleUploadEvent({ event: "evaluation-upload:finished", uploadId: "u1", pageId: 3, status: "COMPLETED", errorMessage: null, evaluationId: 8 });
    off();
    expect(screen).toHaveBeenCalledWith({ uploadId: "u1", pageId: 3, status: "COMPLETED", errorMessage: null, evaluationId: 8 });
    expect(toast).not.toHaveBeenCalled();
  });

  it("um ecrã que não trata o evento (outra página) deixa-o seguir para os toasts", () => {
    const toast = vi.fn();
    unsubscribers.push(subscribeUploadNotifications(toast));
    const off = subscribeUploadEvents(() => false);
    handleUploadEvent({ event: "evaluation-upload:finished", uploadId: "u4", pageId: 10, status: "COMPLETED" });
    off();
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("sem ecrã a ouvir, evaluation-upload:finished gera um toast de sucesso ou de erro", () => {
    const toast = vi.fn();
    unsubscribers.push(subscribeUploadNotifications(toast));
    handleUploadEvent({ event: "evaluation-upload:finished", uploadId: "u2", pageId: 3, status: "COMPLETED" });
    handleUploadEvent({ event: "evaluation-upload:finished", uploadId: "u3", pageId: 3, status: "FAILED", errorMessage: "JSON inválido" });
    expect(toast.mock.calls.map(([n]) => [n.type, n.message])).toEqual([
      ["success", "EVALUATION_UPLOADS.event_completed"],
      ["error", "EVALUATION_UPLOADS.event_failed"],
    ]);
  });
});
