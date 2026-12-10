import qs from "qs";
import { api } from "../config/api";
import { chunk, fetchAllPaginated, MAX_PAGE_LIMIT, settleWithConcurrency } from "../utils/concurrency";
import { listWebsites } from "./websites";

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
 * DELETE /v2/pages/website/:websiteId com body { "pageIds": [<ids>] } (changelog API v2 de 2026-12-09).
 * Todas as páginas têm de pertencer ao sítio web indicado na rota.
 * O axios só envia body num DELETE quando passado em `config.data`.
 */
export const deletePages = (websiteId, ids) => {
  const id = Number(websiteId);
  const pageIds = normalizePageIds(ids);
  if (!Number.isInteger(id) || id <= 0) {
    return Promise.reject(new Error("deletePages: invalid website id"));
  }
  if (pageIds.length === 0) {
    return Promise.reject(new Error("deletePages: no valid page ids"));
  }
  return api.delete(`/pages/website/${id}`, { data: { pageIds } });
};

/**
 * Apaga páginas selecionadas numa lista que pode misturar sítios web (lista global de páginas).
 * Agrupa as linhas { id, websiteId } por sítio web e faz um DELETE por grupo.
 * Nunca rejeita por falha parcial. Devolve { deleted, failed, errors }, em que deleted e failed
 * contam páginas; linhas sem websiteId válido contam como falhadas.
 */
export const deleteSelectedPages = async (rows = []) => {
  const groups = new Map();
  let failed = 0;
  for (const row of rows) {
    const websiteId = Number(row?.websiteId);
    const [pageId] = normalizePageIds([row?.id]);
    if (!pageId) continue;
    if (!Number.isInteger(websiteId) || websiteId <= 0) {
      failed += 1;
      continue;
    }
    if (!groups.has(websiteId)) groups.set(websiteId, new Set());
    groups.get(websiteId).add(pageId);
  }
  const entries = [...groups.entries()];
  const results = await Promise.allSettled(entries.map(([websiteId, ids]) => deletePages(websiteId, [...ids])));
  let deleted = 0;
  const errors = [];
  results.forEach((result, index) => {
    const count = entries[index][1].size;
    if (result.status === "fulfilled") deleted += count;
    else {
      failed += count;
      errors.push(result.reason);
    }
  });
  return { deleted, failed, errors };
};

/**
 * Converte o erro de um pedido de remoção na chave i18n a mostrar.
 */
export const getDeletePagesErrorKey = (error) => {
  const status = error?.response?.status;
  if (status === 403) return "PAGES_PAGE.DELETE.forbidden";
  return "PAGES_PAGE.DELETE.error";
};

/** Mensagem para o resultado de deleteSelectedPages: { key, params }. */
export const getDeleteSelectedPagesFeedback = ({ deleted = 0, failed = 0, errors = [] } = {}) => {
  if (failed === 0) return { key: "PAGES_PAGE.DELETE.success", params: { count: deleted } };
  if (deleted === 0) return { key: getDeletePagesErrorKey(errors[0]), params: {} };
  return { key: "PAGES_PAGE.DELETE.partial", params: { deleted, failed } };
};

/**
 * Criar páginas (Page > PageController_create_v2):
 * POST /v2/pages/website/{websiteId}/page com body { pagesUrl: string[] } (pelo menos um URL).
 * Desde o changelog da API v2 de 2026-12-09 o websiteId só vai na rota. Exige `website:can_edit`
 * e responde 400 com dados inválidos ou URL duplicado. Substitui o POST /v2/pages com `tag`.
 */
export const createPages = (websiteId, urls) => {
  const id = Number(websiteId);
  const pagesUrl = (urls || []).map((url) => String(url).trim()).filter(Boolean);
  if (!Number.isInteger(id) || id <= 0 || pagesUrl.length === 0) {
    return Promise.reject(new Error("createPages: website id and at least one URL are required"));
  }
  return api.post(`/pages/website/${id}/page`, { pagesUrl });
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

/** DELETE /pages/website/:websiteId aceita qualquer número de ids; os pedidos vão em blocos para não ficarem enormes. */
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
 * Elimina todas as páginas dos sítios web indicados (substitui o antigo pedido em lote por sítio web, que já não existe na v2).
 * Para cada sítio web lê os ids com GET /pages?filters[websiteId]= e chama DELETE /pages/website/:websiteId { pageIds } em blocos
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
      await deletePages(websiteId, block);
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

/**
 * Filtro de GET /v2/websites para cada tipo de contentor (WebsiteFilterDTO do monitor-server develop-v2:
 * filters[tagId], filters[directoryId], filters[institutionId]).
 */
export const CONTAINER_WEBSITE_FILTERS = Object.freeze({
  tag: "tagId",
  directory: "directoryId",
  institution: "institutionId",
});

/** Ids de todos os sítios web de uma categoria, diretório ou entidade, com GET /websites paginado. */
export const listAllWebsiteIdsOfContainer = async (kind, containerId) => {
  const filter = CONTAINER_WEBSITE_FILTERS[kind];
  if (!filter) throw new Error(`listAllWebsiteIdsOfContainer: unknown kind "${kind}"`);
  const websites = await fetchAllPaginated(
    ({ page, limit }) => listWebsites({ page, limit, filters: { [filter]: containerId } }),
    { limit: MAX_PAGE_LIMIT }
  );
  return normalizePageIds(websites.map((website) => website?.id));
};

/**
 * Elimina todas as páginas dos sítios web de categorias, diretórios ou entidades (substitui os
 * pedidos em lote por categoria, diretório e entidade, que já não existem na v2).
 * Resolve os sítios web de cada contentor, tira os repetidos e chama deletePagesOfWebsites.
 *
 * Nunca rejeita por falha parcial. Devolve o resultado de deletePagesOfWebsites com
 * `containers: { kind, total, succeeded: number[], failed: [{ id, error }] }`. Um contentor falha se não
 * for possível listar os seus sítios web ou se as páginas de algum deles não forem eliminadas.
 */
export const deletePagesOfContainers = async (kind, ids, { concurrency = PAGES_DELETE_CONCURRENCY } = {}) => {
  if (!CONTAINER_WEBSITE_FILTERS[kind]) throw new Error(`deletePagesOfContainers: unknown kind "${kind}"`);
  const containerIds = normalizePageIds(ids);
  const resolved = await settleWithConcurrency(containerIds, concurrency, (id) =>
    listAllWebsiteIdsOfContainer(kind, id)
  );
  const websiteIds = [...new Set(resolved.succeeded.flatMap(({ value }) => value))];
  const result = await deletePagesOfWebsites(websiteIds, { concurrency });

  const websiteErrors = new Map(result.failed.map(({ websiteId, error }) => [websiteId, error]));
  const succeeded = [];
  const failed = resolved.failed.map(({ item, error }) => ({ id: item, error }));
  for (const { item, value } of resolved.succeeded) {
    const failedWebsite = value.find((websiteId) => websiteErrors.has(websiteId));
    if (failedWebsite === undefined) succeeded.push(item);
    else failed.push({ id: item, error: websiteErrors.get(failedWebsite) });
  }
  // Mantém a ordem da seleção.
  failed.sort((a, b) => containerIds.indexOf(a.id) - containerIds.indexOf(b.id));

  return { ...result, containers: { kind, total: containerIds.length, succeeded, failed } };
};

/** Mensagem para o resultado de deletePagesOfContainers: { key, params, role }. */
export const getDeletePagesOfContainersFeedback = (result = {}) => {
  const { kind, total = 0, succeeded = [], failed = [] } = result.containers ?? {};
  if (failed.length === 0) return getDeletePagesOfWebsitesFeedback({ ...result, failed: [] });
  if (succeeded.length === 0) {
    if (failed.some((f) => isForbidden(f.error))) return { key: "PAGES_DELETE.forbidden", params: {}, role: "alert" };
    return { key: "PAGES_DELETE.error", params: {}, role: "alert" };
  }
  return { key: `PAGES_DELETE.partial_${kind}`, params: { failed: failed.length, total }, role: "alert" };
};
