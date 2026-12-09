import { api } from "../config/api";

/**
 * Equipas (changelog API v2 de 2026-12-09).
 *
 * POST /v2/teams { teamName }: criar já não aceita `userIds` nem `websiteIds`. As associações
 * fazem-se depois com PATCH /v2/teams/:id/websites e PATCH /v2/teams/:id/members { add, remove }.
 */
export const createTeam = (teamName) => api.post("/teams", { teamName });

/** PATCH /v2/teams/:id { teamName }: muda o nome de uma equipa existente. */
export const renameTeam = (teamId, teamName) =>
  api.patch(`/teams/${encodeURIComponent(teamId)}`, { teamName });

/** PATCH /v2/teams/:id/websites { add, remove } */
export const updateTeamWebsites = (teamId, { add = [], remove = [] } = {}) =>
  api.patch(`/teams/${encodeURIComponent(teamId)}/websites`, { add, remove });

/** PATCH /v2/teams/:id/members { add, remove } */
export const updateTeamMembers = (teamId, { add = [], remove = [] } = {}) =>
  api.patch(`/teams/${encodeURIComponent(teamId)}/members`, { add, remove });

/** Lê o id da equipa criada, com ou sem envelope { data }. */
export const getCreatedTeamId = (response) => response?.data?.data?.id ?? response?.data?.id;
