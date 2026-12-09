import i18n from "../i18n";

/**
 * Eventos SSE `evaluation-upload:finished` (changelog API v2 de 2026-12-09), com o payload
 * { uploadId, pageId, status, errorMessage, evaluationId }.
 *
 * Os ecrãs que mostram uploads (ViewPages) subscrevem com subscribeUploadEvents e anunciam
 * o resultado na sua própria região aria-live. Quando nenhum ecrã está a ouvir, o resultado
 * segue para os toasts, para não se perder nem ser anunciado duas vezes.
 */

const handlers = new Set();
const notifiers = new Set();

const notify = (notification) => notifiers.forEach((fn) => fn(notification));

export const handleUploadEvent = (payload) => {
  if (!payload || typeof payload !== "object") return;
  if (payload.event !== "evaluation-upload:finished") return;
  const upload = {
    uploadId: payload.uploadId,
    pageId: payload.pageId,
    status: payload.status,
    errorMessage: payload.errorMessage ?? null,
    evaluationId: payload.evaluationId ?? null,
  };
  if (handlers.size > 0) {
    handlers.forEach((fn) => fn(upload));
    return;
  }
  if (upload.status === "COMPLETED") {
    notify({ type: "success", title: "", message: i18n.t("EVALUATION_UPLOADS.event_completed", { page: upload.pageId }) });
  } else if (upload.status === "FAILED") {
    notify({
      type: "error",
      title: "",
      message: i18n.t("EVALUATION_UPLOADS.event_failed", { page: upload.pageId, reason: upload.errorMessage || "-" }),
    });
  }
};

/** Recebe cada upload terminado: { uploadId, pageId, status, errorMessage, evaluationId }. */
export const subscribeUploadEvents = (fn) => {
  handlers.add(fn);
  return () => handlers.delete(fn);
};

export const subscribeUploadNotifications = (fn) => {
  notifiers.add(fn);
  return () => notifiers.delete(fn);
};
