import qs from "qs";
import { api } from "../config/api";
import { chunk, fetchAllPaginated, MAX_PAGE_LIMIT, settleWithConcurrency } from "../utils/concurrency";

/**
 * Normaliza ids de página para inteiros positivos, sem duplicados.
 * Aceita números ou strings numéricas (ex.: "2331").
 */
export const normalizePageIds = (ids = []) => {
  const unique = new Set();
  for (const raw of ids) {
    const id = typeof raw === "string" ? Number(raw.trim()) : Number(raw);
    if (Number.isInteger(id) && id > 0) unique.add(id);
  }
  return [...unique];
};

/**
 * DELETE /pages com body { "pageIds": [<ids>] }.
 * O axios só envia body num DELETE quando passado em `config.data`.
 */
export const deletePages = (ids) => {
  const pageIds = normalizePageIds(ids);
  if (pageIds.length === 0) {
    return Promise.reject(new Error("deletePages: no valid page ids"));
  }
  return api.delete("/pages", { data: { pageIds } });
};

/**
 * Converte o erro de um pedido de remoção na chave i18n a mostrarn.
 */
export const getDeletePagesErrorKey = (error) => {
  const status = error?.response?.status;
  if (status === 403) return "PAGES_PAGE.DELETE.forbidden";
  return "PAGES_PAGE.DELETE.error";
};

/**
 * Criar páginas (Page > PageController_create_v2):
 * POST /v2/pages/website/{websiteId}/page com body { websiteId: number, pagesUrl: string[] }
 * (ambos obrigatórios, pagesUrl com pelo menos um URL). Exige `website:can_edit` e responde
 * 400 com dados inválidos ou URL duplicado. Substitui o POST /v2/pages com `tag`.
 */
export const createPages = (websiteId, urls) => {
  const id = Number(websiteId);
  const pagesUrl = (urls || []).map((url) => String(url).trim()).filter(Boolean);
  if (!Number.isInteger(id) || id <= 0 || pagesUrl.length === 0) {
    return Promise.reject(new Error("createPages: website id and at least one URL are required"));
  }
  return api.post(`/pages/website/${id}/page`, { websiteId: id, pagesUrl });
};

const SITEMAP_MAX_BYTES = 5 * 1024 * 1024;

/**
 * POST /v2/pages/website/{websiteId}/sitemap (multipart, campo `file`, .xml ou .txt, máx. 5MB).
 * O servidor lê o ficheiro e cria as páginas no sítio web.
 */
export const createPagesFromSitemap = (websiteId, file) => {
  const id = Number(websiteId);
  if (!Number.isInteger(id) || id <= 0 || !file) {
    return Promise.reject(new Error("createPagesFromSitemap: website id and file are required"));
  }
  if (file.size > SITEMAP_MAX_BYTES) {
    return Promise.reject(new Error("createPagesFromSitemap: file exceeds 5MB"));
  }
  const body = new FormData();
  body.append("file", file);
  return api.post(`/pages/website/${id}/sitemap`, body, { headers: { "Content-Type": "multipart/form-data" } });
};

/**
 * Estado "visível no observatório" de uma página devolvida por GET /v2/pages.
 * A listagem global lia `isInObservatory` e a do sítio web `showInMonitor`; aceita os dois
 * até o contrato v5 documentar o campo.
 */
export const isPageInObservatory = (page) => Boolean(page?.isInObservatory ?? page?.showInMonitor);

/**
 * POST /v2/pages/website/{websiteId}/page/{pageId}/toggle-observatory, um pedido por página.
 * Cada linha traz { id, websiteId, inObservatory } (estado antes do toggle).
 * Usa allSettled para que uma falha não esconda as páginas que mudaram.
 */
export const togglePagesObservatory = async (rows = []) => {
  const results = await Promise.allSettled(
    rows.map((row) => api.post(`/pages/website/${row.websiteId}/page/${row.id}/toggle-observatory`))
  );
  const summary = { shown: 0, hidden: 0, failed: 0 };
  results.forEach((result, index) => {
    if (result.status === "rejected") summary.failed += 1;
    else if (rows[index].inObservatory) summary.hidden += 1;
    else summary.shown += 1;
  });
  return summary;
};

/** Mensagem de feedback para o resultado de togglePagesObservatory. */
export const getObservatoryFeedback = ({ shown, hidden, failed }) => {
  const parts = [];
  if (shown > 0) parts.push(`${shown} página(s) passaram a ser mostradas no observatório.`);
  if (hidden > 0) parts.push(`${hidden} página(s) deixaram de ser mostradas no observatório.`);
  if (failed > 0) parts.push(`Não foi possível atualizar ${failed} página(s). Tente novamente.`);
  return parts.join(" ");
};

/**
 * GET /v2/pages?pagination[limit]=&pagination[page]=&filters[websiteId]=&sorts[...]=
 * Responde { data: [{ id, url, websiteId, evaluation: { score, createdAt, A, AA, AAA, tagCount } | null }],
 * pagination: { totalItems, ... } }. `evaluation` é a última avaliação da página.
 */
export const listPages = ({ page = 1, limit = 100, filters, sorts } = {}) => {
  const query = { pagination: { limit, page } };
  if (filters && Object.keys(filters).length > 0) query.filters = filters;
  if (sorts && Object.keys(sorts).length > 0) query.sorts = sorts;
  return api.get(`/pages?${qs.stringify(query)}`);
};

/** DELETE /pages aceita qualquer número de ids; os pedidos vão em blocos para não ficarem enormes. */
export const PAGES_DELETE_CHUNK_SIZE = 100;
/** Sítios web tratados em simultâneo por deletePagesOfWebsites. */
export const PAGES_DELETE_CONCURRENCY = 4;

/** Ids de todas as páginas de um sítio web: GET /pages?filters[websiteId]= paginado até totalItems. */
export const listAllPageIdsOfWebsite = async (websiteId) => {
  const pages = await fetchAllPaginated(
    ({ page, limit }) => listPages({ page, limit, filters: { websiteId } }),
    { limit: MAX_PAGE_LIMIT }
  );
  return normalizePageIds(pages.map((page) => page?.id));
};

/**
 * Elimina todas as páginas dos sítios web indicados (substitui o POST /website/pages/deleteBulk, que já não existe).
 * Para cada sítio web lê os ids com GET /pages?filters[websiteId]= e chama DELETE /pages { pageIds } em blocos
 * de PAGES_DELETE_CHUNK_SIZE. O servidor retira o contexto AMS; a página só desaparece de vez se não estiver
 * noutro contexto (MyMonitor, StudyMonitor).
 *
 * Nunca rejeita por falha parcial. Devolve:
 * { total, succeeded: [{ websiteId, pages }], failed: [{ websiteId, error }], pagesRemoved }
 * em que pagesRemoved inclui os blocos já removidos de um sítio web que falhou a meio.
 */
export const deletePagesOfWebsites = async (websiteIds, { concurrency = PAGES_DELETE_CONCURRENCY } = {}) => {
  // Os ids de sítio web seguem as mesmas regras dos de página (inteiros positivos, sem duplicados).
  const ids = normalizePageIds(websiteIds);
  let pagesRemoved = 0;
  const { succeeded, failed } = await settleWithConcurrency(ids, concurrency, async (websiteId) => {
    const pageIds = await listAllPageIdsOfWebsite(websiteId);
    for (const block of chunk(pageIds, PAGES_DELETE_CHUNK_SIZE)) {
      await deletePages(block);
      pagesRemoved += block.length;
    }
    return pageIds.length;
  });
  return {
    total: ids.length,
    succeeded: succeeded.map(({ item, value }) => ({ websiteId: item, pages: value })),
    failed: failed.map(({ item, error }) => ({ websiteId: item, error })),
    pagesRemoved,
  };
};

const isForbidden = (error) => error?.response?.status === 403;

/**
 * Mensagem para o resultado de deletePagesOfWebsites: { key, params, role }.
 * role é "status" quando correu bem e "alert" quando houve falhas.
 */
export const getDeletePagesOfWebsitesFeedback = ({ total = 0, succeeded = [], failed = [], pagesRemoved = 0 } = {}) => {
  if (failed.length === 0) {
    if (total === 0 || pagesRemoved === 0) return { key: "PAGES_DELETE.no_pages", params: {}, role: "status" };
    return { key: "PAGES_DELETE.success", params: { count: pagesRemoved }, role: "status" };
  }
  if (succeeded.length === 0) {
    if (failed.some((f) => isForbidden(f.error))) return { key: "PAGES_DELETE.forbidden", params: {}, role: "alert" };
    return { key: "PAGES_DELETE.error", params: {}, role: "alert" };
  }
  return { key: "PAGES_DELETE.partial", params: { failed: failed.length, total }, role: "alert" };
};
