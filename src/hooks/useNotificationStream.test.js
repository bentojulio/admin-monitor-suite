import { describe, expect, it } from "vitest";
import { parseNotification } from "./useNotificationStream";

// T6 (changelog API v2 2026-12-09): novos eventos global-evaluation:* e evaluation-upload:finished.
const envelope = (payload, timestamp) => JSON.stringify({ event: payload.event, visibility: "AMS", timestamp, payload });

describe("parseNotification", () => {
  it("entrega evaluation:* e crawler:* como antes", () => {
    expect(parseNotification("", envelope({ event: "evaluation:started", pageId: 1, websiteId: 2 }, "t1"))).toEqual({
      evaluationEvent: { event: "evaluation:started", pageId: 1, websiteId: 2 },
    });
    expect(parseNotification("", envelope({ event: "crawler:started", crawlerId: 3 }, "t1"))).toEqual({
      crawlerEvent: { event: "crawler:started", crawlerId: 3 },
    });
  });

  it("entrega global-evaluation:started e global-evaluation:finished", () => {
    expect(parseNotification("", envelope({ event: "global-evaluation:started" }, "t2"))).toEqual({
      globalEvaluationEvent: { event: "global-evaluation:started" },
    });
    expect(parseNotification("", envelope({ event: "global-evaluation:finished" }, "t3"))).toEqual({
      globalEvaluationEvent: { event: "global-evaluation:finished" },
    });
  });

  it("entrega evaluation-upload:finished com o payload completo, sem o confundir com evaluation:*", () => {
    const payload = { event: "evaluation-upload:finished", uploadId: "u1", pageId: 9, status: "COMPLETED", errorMessage: null, evaluationId: 77 };
    expect(parseNotification("", envelope(payload, "t4"))).toEqual({ uploadEvent: payload });
  });

  it("ignora a repetição do mesmo evento (uma por visibilidade) e distingue uploads pelo uploadId", () => {
    const a = { event: "evaluation-upload:finished", uploadId: "a", pageId: 9, status: "FAILED" };
    const b = { ...a, uploadId: "b" };
    expect(parseNotification("", envelope(a, "t5")).uploadEvent).toBeDefined();
    expect(parseNotification("", envelope(a, "t5"))).toEqual({ ignore: true });
    expect(parseNotification("", envelope(b, "t5")).uploadEvent).toBeDefined();
  });

  it("devolve uma notificação genérica para outros eventos", () => {
    expect(parseNotification("info", JSON.stringify({ message: "olá" }))).toEqual({ type: "info", title: "", message: "olá" });
    expect(parseNotification("ping", "texto")).toEqual({ type: "ping", title: "", message: "texto" });
  });
});
