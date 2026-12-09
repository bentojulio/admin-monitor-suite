import { api } from "../config/api";

/**
 * Upload de relatórios da extensão, por página (changelog API v2 de 2026-12-09).
 * Base: /v2/evaluations/website/:websiteId/page/:pageId/uploads
 *
 * 1. POST {base} (header opcional Idempotency-Key, um por ficheiro) -> 201 { uploadId, url }
 * 2. PUT {url} direto ao S3, sem Authorization e fora do interceptor do axios,
 *    Content-Type: application/json, corpo = o ficheiro tal como saiu da extensão (máx. 15 MB).
 *    O url vale 5 minutos.
 * 3. POST {base}/:uploadId/complete -> 202 { uploadId, status, errorMessage, evaluationId, createdAt, updatedAt };
 *    400 se o relatório for recusado (a mensagem do backend é mostrada).
 * 4. GET {base} -> lista no mesmo formato, mais recentes primeiro, até 50.
 */

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const UPLOAD_STATUSES = ["PENDING", "PROCESSING", "COMPLETED", "FAILED"];

const uploadsBase = (websiteId, pageId) =>
  `/evaluations/website/${encodeURIComponent(websiteId)}/page/${encodeURIComponent(pageId)}/uploads`;

const unwrap = (response) => {
  const body = response?.data;
  return body && typeof body === "object" && !Array.isArray(body) && "data" in body ? body.data : body;
};

export const newIdempotencyKey = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // Fallback RFC 4122 v4 para contextos sem crypto.randomUUID (http sem TLS).
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
};

/**
 * Valida um ficheiro antes de o enviar. Devolve a chave i18n do erro ou null.
 */
export const validateUploadFile = (file) => {
  if (!file) return "EVALUATION_UPLOADS.errors.no_file";
  const isJson = /\.json$/i.test(file.name || "") || file.type === "application/json";
  if (!isJson) return "EVALUATION_UPLOADS.errors.not_json";
  if (!file.size) return "EVALUATION_UPLOADS.errors.empty";
  if (file.size > MAX_UPLOAD_BYTES) return "EVALUATION_UPLOADS.errors.too_large";
  return null;
};

/** POST {base} -> { uploadId, url } */
export const createUpload = async (websiteId, pageId, { idempotencyKey } = {}) => {
  const headers = idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined;
  return unwrap(await api.post(uploadsBase(websiteId, pageId), undefined, headers ? { headers } : undefined));
};

/**
 * PUT {url} com o ficheiro. Usa fetch e não a instância `api`: o pedido vai direto ao S3,
 * sem Authorization nem baseURL.
 */
export const putUploadFile = async (url, file, { fetchImpl = (...args) => fetch(...args) } = {}) => {
  const response = await fetchImpl(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: file,
  });
  if (!response.ok) {
    const error = new Error(`upload PUT ${response.status}`);
    error.uploadStatus = response.status;
    throw error;
  }
  return response;
};

/** POST {base}/:uploadId/complete -> { uploadId, status, errorMessage, evaluationId, createdAt, updatedAt } */
export const completeUpload = async (websiteId, pageId, uploadId) =>
  unwrap(await api.post(`${uploadsBase(websiteId, pageId)}/${encodeURIComponent(uploadId)}/complete`));

/** GET {base} -> uploads da página, mais recentes primeiro (até 50). */
export const listUploads = async (websiteId, pageId) => {
  const data = unwrap(await api.get(uploadsBase(websiteId, pageId)));
  return Array.isArray(data) ? data : [];
};

/**
 * Envia um ficheiro: valida, pede o URL, faz o PUT e confirma.
 * Devolve o upload devolvido pelo complete.
 * `onCreated({ uploadId })` é chamado quando o servidor confirma a criação (201): a partir daí
 * a chave de idempotência já está gasta nesse upload.
 */
export const uploadEvaluationFile = async (
  websiteId,
  pageId,
  file,
  { fetchImpl, idempotencyKey = newIdempotencyKey(), onCreated } = {}
) => {
  const invalid = validateUploadFile(file);
  if (invalid) {
    const error = new Error(invalid);
    error.i18nKey = invalid;
    throw error;
  }
  const { uploadId, url } = (await createUpload(websiteId, pageId, { idempotencyKey })) ?? {};
  if (!uploadId || !url) throw new Error("upload: missing uploadId or url");
  onCreated?.({ uploadId });
  await putUploadFile(url, file, fetchImpl ? { fetchImpl } : undefined);
  return completeUpload(websiteId, pageId, uploadId);
};

/**
 * Mensagem a mostrar para um erro do envio: a do backend num 400, senão uma chave i18n
 * traduzida com `t`.
 */
export const getUploadErrorMessage = (error, t) => {
  if (error?.i18nKey) return t(error.i18nKey);
  const status = error?.response?.status;
  if (status === 400) {
    const message = error.response.data?.message;
    const text = Array.isArray(message) ? message.join(" ") : message;
    if (typeof text === "string" && text.trim()) return text;
    return t("EVALUATION_UPLOADS.errors.rejected");
  }
  if (status === 403) return t("EVALUATION_UPLOADS.errors.forbidden");
  if (error?.uploadStatus) return t("EVALUATION_UPLOADS.errors.storage");
  return t("EVALUATION_UPLOADS.errors.generic");
};
