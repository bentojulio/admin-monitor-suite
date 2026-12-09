import { api } from "../config/api";

/**
 * PATCH /v2/institutions/:institutionId { shortName, longName }.
 * Desde o changelog da API v2 de 2026-12-09 o id vai na rota e não no corpo,
 * e a resposta passa a ser a instituição atualizada (antes era `true`).
 */
export const updateInstitution = (institutionId, { shortName, longName } = {}) =>
  api.patch(`/institutions/${encodeURIComponent(institutionId)}`, { shortName, longName });

/** Lê a instituição devolvida pelo PATCH, aceitando o envelope { data } ou o objeto direto. */
export const getUpdatedInstitution = (response) => {
  const body = response?.data;
  const institution = body && typeof body === "object" && "data" in body ? body.data : body;
  return institution && typeof institution === "object" ? institution : null;
};
