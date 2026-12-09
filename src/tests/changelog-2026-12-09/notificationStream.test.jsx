/**
 * T6 (changelog API v2 2026-12-09): eventos SSE de ponta a ponta. O fetch de
 * GET /v2/notifications/stream é simulado e devolve blocos SSE; os Toasts reais leem-nos.
 * - global-evaluation:started / finished geram toasts
 * - evaluation-upload:finished gera toast quando nenhum ecrã está a ouvir
 * - crawler:stalled é ignorado
 * Inclui a verificação de que as chaves novas existem em pt e en.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import pt from "../../i18n/locale/Portuguese.json";
import en from "../../i18n/locale/English.json";

vi.mock("../../i18n", () => ({
  default: { t: (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key) },
}));

const { default: Toasts } = await import("../../components/Toasts");

const sse = (payload, timestamp) =>
  `event: message\ndata: ${JSON.stringify({ event: payload.event, visibility: "AMS", timestamp, payload })}\n\n`;

let fetchMock;

const streamOf = (text) => {
  const bytes = new TextEncoder().encode(text);
  let sent = false;
  return {
    ok: true,
    status: 200,
    body: {
      getReader: () => ({
        // Entrega tudo de uma vez e depois fica pendente, como uma ligação aberta.
        read: () => (sent ? new Promise(() => {}) : ((sent = true), Promise.resolve({ value: bytes, done: false }))),
      }),
    },
  };
};

describe("T6: stream de notificações até aos toasts", () => {
  beforeEach(() => {
    localStorage.setItem("@AMS:token", "tok");
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "debug").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("liga com Authorization Bearer e Accept text/event-stream", async () => {
    fetchMock.mockResolvedValue(streamOf(""));
    render(<Toasts />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/notifications\/stream$/);
    expect(init.headers).toMatchObject({ Authorization: "Bearer tok", Accept: "text/event-stream" });
  });

  it("global-evaluation:started e finished aparecem como toasts", async () => {
    fetchMock.mockResolvedValue(
      streamOf(sse({ event: "global-evaluation:started" }, "g1") + sse({ event: "global-evaluation:finished" }, "g2"))
    );
    render(<Toasts />);
    expect(await screen.findByText("GLOBAL_EVALUATION_EVENTS.started")).toBeInTheDocument();
    expect(screen.getByText("GLOBAL_EVALUATION_EVENTS.finished")).toBeInTheDocument();
  });

  it("evaluation-upload:finished sem ecrã a ouvir gera toasts de sucesso e de erro, e a repetição por visibilidade é ignorada", async () => {
    const ok = { event: "evaluation-upload:finished", uploadId: "u1", pageId: 9, status: "COMPLETED", errorMessage: null, evaluationId: 4 };
    const ko = { event: "evaluation-upload:finished", uploadId: "u2", pageId: 9, status: "FAILED", errorMessage: "JSON inválido", evaluationId: null };
    fetchMock.mockResolvedValue(streamOf(sse(ok, "t1") + sse(ok, "t1") + sse(ko, "t2")));
    render(<Toasts />);

    expect(await screen.findByText(/EVALUATION_UPLOADS.event_completed/)).toBeInTheDocument();
    expect(screen.getByText(/EVALUATION_UPLOADS.event_failed .*JSON inválido/)).toBeInTheDocument();
    expect(screen.getAllByText(/EVALUATION_UPLOADS.event_completed/)).toHaveLength(1);
  });

  it("crawler:stalled não gera nenhum toast", async () => {
    fetchMock.mockResolvedValue(
      streamOf(
        sse({ event: "crawler:stalled", crawlerId: 1, websiteId: 2, baseUrl: "https://a.pt" }, "c1") +
          sse({ event: "global-evaluation:started" }, "c2")
      )
    );
    const { container } = render(<Toasts />);
    await screen.findByText("GLOBAL_EVALUATION_EVENTS.started");
    expect(container.querySelectorAll(".toast")).toHaveLength(1);
  });
});

describe("T4/T6/T7: chaves i18n novas em pt e en", () => {
  const keysOf = (obj, prefix = "") =>
    Object.entries(obj).flatMap(([k, v]) => (v && typeof v === "object" ? keysOf(v, `${prefix}${k}.`) : [`${prefix}${k}`]));

  it.each(["EVALUATION_UPLOADS", "QUEUES", "GLOBAL_EVALUATION_EVENTS"])("%s tem as mesmas chaves nas duas línguas", (ns) => {
    expect(pt[ns]).toBeDefined();
    expect(en[ns]).toBeDefined();
    expect(keysOf(en[ns]).sort()).toEqual(keysOf(pt[ns]).sort());
  });

  it("os quatro estados de upload estão traduzidos", () => {
    for (const status of ["PENDING", "PROCESSING", "COMPLETED", "FAILED"]) {
      expect(pt.EVALUATION_UPLOADS.status[status]).toBeTruthy();
      expect(en.EVALUATION_UPLOADS.status[status]).toBeTruthy();
    }
  });
});
