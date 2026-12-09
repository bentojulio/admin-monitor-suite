import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../config/api";
import {
  cancelQueueEvaluations,
  getQueueErrorKey,
  getQueueMetrics,
  normalizeQueueMetrics,
  openBoardAccess,
} from "./queues";

// T7 (changelog API v2 2026-12-09): filas no Início.
describe("services/queues", () => {
  let originalAdapter;
  let requests;
  let reply;

  beforeEach(() => {
    requests = [];
    reply = () => ({ data: {}, status: 200 });
    originalAdapter = api.defaults.adapter;
    api.defaults.adapter = async (config) => {
      requests.push(config);
      const { data, status } = reply(config);
      if (status >= 400) {
        const error = new Error(`HTTP ${status}`);
        error.response = { status, data };
        throw error;
      }
      return { data, status, statusText: "OK", headers: {}, config };
    };
  });

  afterEach(() => {
    api.defaults.adapter = originalAdapter;
  });

  it("lê as métricas de GET /queues/metrics e preenche o que faltar com 0", async () => {
    reply = () => ({
      data: { ams: { waiting: 3, active: 1, errors: 2 }, monitor: { waiting: "4" }, quarterly: null },
      status: 200,
    });

    const metrics = await getQueueMetrics();

    expect(requests[0].method).toBe("get");
    expect(requests[0].url).toBe("/queues/metrics");
    expect(metrics).toEqual({
      ams: { waiting: 3, active: 1, errors: 2 },
      monitor: { waiting: 4, active: 0, errors: 0 },
      quarterly: { waiting: 0, active: 0, errors: 0 },
    });
    expect(normalizeQueueMetrics({ data: undefined }).ams).toEqual({ waiting: 0, active: 0, errors: 0 });
  });

  it("cancela com POST /queues/evaluations/{queue}/cancel e devolve o número cancelado", async () => {
    reply = () => ({ data: { cancelled: 12 }, status: 201 });

    await expect(cancelQueueEvaluations("monitor")).resolves.toBe(12);
    expect(requests[0].method).toBe("post");
    expect(requests[0].url).toBe("/queues/evaluations/monitor/cancel");
    await expect(cancelQueueEvaluations("outra")).rejects.toThrow();
    expect(requests).toHaveLength(1);
  });

  it("abre a janela antes do pedido e só depois lhe dá o URL do Bull Board", async () => {
    const order = [];
    const win = { location: { href: "" }, close: vi.fn(), opener: {} };
    const open = vi.fn(() => {
      order.push("open");
      return win;
    });
    reply = () => {
      order.push("request");
      return { data: { url: "https://board.example/ams?token=abc" }, status: 201 };
    };

    await expect(openBoardAccess({ open })).resolves.toBe(true);

    expect(open).toHaveBeenCalledWith("", "_blank");
    expect(order).toEqual(["open", "request"]);
    expect(requests[0].url).toBe("/queues/board-access");
    expect(win.opener).toBeNull();
    expect(win.location.href).toBe("https://board.example/ams?token=abc");
  });

  it("fecha a janela quando o pedido falha e indica popup bloqueado", async () => {
    const win = { location: { href: "" }, close: vi.fn() };
    reply = () => ({ data: {}, status: 403 });

    const error = await openBoardAccess({ open: () => win }).catch((e) => e);
    expect(win.close).toHaveBeenCalled();
    expect(getQueueErrorKey(error)).toBe("QUEUES.errors.forbidden");

    const blocked = await openBoardAccess({ open: () => null }).catch((e) => e);
    expect(getQueueErrorKey(blocked)).toBe("QUEUES.errors.popup_blocked");
    expect(getQueueErrorKey(new Error("x"))).toBe("QUEUES.errors.generic");
  });
});
