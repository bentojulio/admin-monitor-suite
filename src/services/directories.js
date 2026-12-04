import qs from "qs";
import { api } from "../config/api";

/**
 * GET /v2/directories?pagination[limit]=&pagination[page]=&filters[...]=&sorts[...]=
 * Responde { data: [{ id, name, isInObservatory, ... }], pagination: { totalItems, ... } }.
 * O servidor limita pagination[limit] a 100.
 */
export const listDirectories = ({ page = 1, limit = 100, filters, sorts } = {}) => {
  const query = { pagination: { limit, page } };
  if (filters && Object.keys(filters).length > 0) query.filters = filters;
  if (sorts && Object.keys(sorts).length > 0) query.sorts = sorts;
  return api.get(`/directories?${qs.stringify(query)}`);
};

/** Aceita os dois nomes que o campo já teve na API (isInObservatory na v2 atual, showInObservatory no DTO antigo). */
export const isDirectoryInObservatory = (directory) =>
  Boolean(directory?.isInObservatory ?? directory?.showInObservatory);
