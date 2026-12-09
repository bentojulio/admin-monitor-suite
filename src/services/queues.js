import { api } from "../config/api";

/**
 * Filas de avaliação (changelog API v2 de 2026-12-09). Só para o nível MANAGER.
 *
 * - GET  /v2/queues/metrics                         -> { ams, monitor, quarterly }, cada um { waiting, active, errors }
 * - POST /v2/queues/evaluations/{queue}/cancel      -> { cancelled }
 * - POST /v2/queues/board-access                    -> { url } (uso único, válido 30 s)
 *
 * Não se usam /queues/:queueName/jobs/:jobId/cancel nem cancel-pending.
 */

export const EVALUATION_QUEUES = ["ams", "monitor", "quarterly"];

const unwrap = (response) => {
  const body = response?.data;
  return body && typeof body === "object" && "data" in body ? body.data : body;
};

const toCount = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

/** Normaliza as métricas para { ams, monitor, quarterly } com { waiting, active, errors } numéricos. */
export const normalizeQueueMetrics = (raw) =>
  Object.fromEntries(
    EVALUATION_QUEUES.map((queue) => {
      const m = raw?.[queue] ?? {};
      return [queue, { waiting: toCount(m.waiting), active: toCount(m.active), errors: toCount(m.errors) }];
    })
  );

export const getQueueMetrics = async () => normalizeQueueMetrics(unwrap(await api.get("/queues/metrics")));

const assertQueue = (queue) => {
  if (!EVALUATION_QUEUES.includes(queue)) throw new Error(`Unknown evaluation queue: ${queue}`);
};

/** Cancela as avaliações da fila indicada e devolve o número cancelado. */
export const cancelQueueEvaluations = async (queue) => {
  assertQueue(queue);
  const data = unwrap(await api.post(`/queues/evaluations/${queue}/cancel`));
  return toCount(data?.cancelled);
};

/** Pede um URL de acesso único ao Bull Board. */
export const requestBoardAccess = async () => {
  const url = unwrap(await api.post("/queues/board-access"))?.url;
  if (typeof url !== "string" || url === "") throw new Error("board-access: missing url");
  return url;
};

/**
 * Abre o Bull Board numa janela nova. Tem de ser chamado diretamente no clique: a janela abre-se
 * logo (síncrono, para o bloqueador de popups não a travar) e só depois recebe o URL.
 * Devolve true se abriu; se o pedido falhar fecha a janela e lança o erro.
 */
export const openBoardAccess = async ({ open = (...args) => window.open(...args) } = {}) => {
  const win = open("", "_blank");
  if (!win) throw new Error("popup-blocked");
  try {
    // A janela fica sem acesso à página de origem (equivalente a noopener depois de aberta).
    win.opener = null;
  } catch {
    // alguns browsers não deixam escrever opener; segue
  }
  try {
    const url = await requestBoardAccess();
    win.location.href = url;
    return true;
  } catch (error) {
    win.close();
    throw error;
  }
};

/** Chave i18n para um erro destas rotas. */
export const getQueueErrorKey = (error) => {
  if (error?.message === "popup-blocked") return "QUEUES.errors.popup_blocked";
  if (error?.response?.status === 403) return "QUEUES.errors.forbidden";
  return "QUEUES.errors.generic";
};
