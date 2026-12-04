/**
 * Médias de nota para o radar "Média da nota por diretoria/website/página".
 *
 * O backend não devolve a nota por filho numa só chamada, por isso as médias são
 * montadas no AMS a partir das listagens que já existem:
 *
 * - global:    GET /directories (todas as páginas da listagem) + GET /analytics/directory/{id} por diretório,
 *              nota = bloco[scope].score. No Observatório só entram diretórios com isInObservatory.
 * - directory: GET /websites?filters[directoryId]={id} + GET /analytics/website/{id} por sítio web,
 *              nota = bloco[scope].score.
 * - website:   GET /pages?filters[websiteId]={id}, nota = evaluation.score (última avaliação da página).
 *              No Observatório só entram páginas que estão no observatório.
 *
 * Cada item devolvido tem o formato { key, label, value, href? }, com value entre 1 e 10 e uma casa decimal.
 */

export const RADAR_LEVELS = Object.freeze({ GLOBAL: "global", DIRECTORY: "directory", WEBSITE: "website" });
export const RADAR_SCOPES = Object.freeze({ AMS: "ams", OBSERVATORY: "observatory" });

/** Escala AccessMonitor. */
export const RADAR_SCORE_MIN = 1;
export const RADAR_SCORE_MAX = 10;

/** O servidor limita pagination[limit] a 100. */
export const RADAR_PAGE_LIMIT = 100;
/** Salvaguarda contra ciclos sem fim se a paginação vier inconsistente (100 x 100 = 10 000 itens). */
export const RADAR_MAX_PAGES = 100;
/** Pedidos de analytics em simultâneo (um por diretório ou por sítio web). */
export const RADAR_CONCURRENCY = 4;

/**
 * Converte uma nota para a escala do radar. Devolve null quando não há nota válida
 * (null, vazio, não numérica ou fora de 1 a 10), para que o item seja excluído.
 */
export function toRadarScore(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value)) return null;
  if (value < RADAR_SCORE_MIN || value > RADAR_SCORE_MAX) return null;
  return Math.round(value * 10) / 10;
}

const labelCollator = new Intl.Collator("pt", { numeric: true, sensitivity: "base" });

/** Ordem estável: por rótulo (sem distinguir maiúsculas nem acentos) e, em empate, pela chave. */
export function compareRadarItems(a, b) {
  const byLabel = labelCollator.compare(a.label, b.label);
  if (byLabel !== 0) return byLabel;
  return String(a.key).localeCompare(String(b.key), "en", { numeric: true });
}

/**
 * Transforma linhas arbitrárias em itens do radar, exclui as que não têm nota nem rótulo
 * e ordena de forma estável.
 */
export function buildRadarItems(rows = [], { getKey, getLabel, getScore, getHref } = {}) {
  const items = [];
  for (const row of rows) {
    const value = toRadarScore(getScore(row));
    if (value === null) continue;
    const label = String(getLabel(row) ?? "").trim();
    if (!label) continue;
    const item = { key: String(getKey(row)), label, value };
    const href = getHref ? getHref(row) : undefined;
    if (href) item.href = href;
    items.push(item);
  }
  return items.sort(compareRadarItems);
}

/**
 * Lê todas as páginas de uma listagem paginada. `fetchPage({ page, limit })` devolve a resposta
 * do axios ({ data: { data: [...], pagination: { totalItems } } }).
 * Para quando já tem totalItems itens, quando uma página vem incompleta ou vazia, ou ao fim de maxPages.
 */
export async function fetchAllListPages(fetchPage, { limit = RADAR_PAGE_LIMIT, maxPages = RADAR_MAX_PAGES } = {}) {
  const safeLimit = Math.min(Math.max(1, Number(limit) || RADAR_PAGE_LIMIT), RADAR_PAGE_LIMIT);
  const all = [];
  let totalItems = null;
  for (let page = 1; page <= maxPages; page += 1) {
    const response = await fetchPage({ page, limit: safeLimit });
    const body = response?.data ?? {};
    const items = Array.isArray(body.data) ? body.data : [];
    const reportedTotal = Number(body.pagination?.totalItems);
    if (Number.isFinite(reportedTotal)) totalItems = reportedTotal;
    all.push(...items);
    if (items.length < safeLimit) break;
    if (totalItems !== null && all.length >= totalItems) break;
  }
  return all;
}

/** Corre `fn` sobre cada item com no máximo `limit` promessas em curso, mantendo a ordem dos resultados. */
export async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

const scoreFromAnalytics = (response, scope) => {
  const block = response?.data?.data?.[scope];
  if (!block) return null;
  // Sem páginas avaliadas a API pode devolver score 0 ou null: não conta para a média.
  if (block.total_pages_evaluated !== undefined && Number(block.total_pages_evaluated) === 0) return null;
  return block.score;
};

/**
 * Lê a nota de cada filho através do endpoint de analytics. Uma falha num filho exclui
 * só esse filho; se todos falharem, o erro sobe para o ecrã mostrar o estado de erro.
 */
async function scoresFromAnalytics(children, getAnalytics, scope, concurrency) {
  let failures = 0;
  let lastError = null;
  const scores = await mapWithConcurrency(children, concurrency, async (child) => {
    try {
      const response = await getAnalytics(child.id);
      return scoreFromAnalytics(response, scope);
    } catch (error) {
      failures += 1;
      lastError = error;
      return null;
    }
  });
  if (children.length > 0 && failures === children.length) throw lastError;
  return { scores, failures };
}

export const directoryHref = (name) => `/dashboard/directories/view/${encodeURIComponent(name)}`;
export const websiteHref = (id, title) => `/dashboard/websites/view/${id}/${encodeURIComponent(title)}`;
export const pageHref = (url) => `/dashboard/pages/view/${encodeURIComponent(url)}`;

/**
 * Carrega as médias de um nível. `deps` traz as funções de serviço (injetadas para os testes):
 * { listDirectories, listWebsites, listPages, getDirectoryAnalytics, getWebsiteAnalytics,
 *   isDirectoryInObservatory, isPageInObservatory }.
 * Devolve { items, total, failures }: total é o nº de filhos considerados (antes de excluir os sem nota).
 */
export async function loadRadarAverages(level, id, scope = RADAR_SCOPES.AMS, deps, { concurrency = RADAR_CONCURRENCY } = {}) {
  if (!Object.values(RADAR_SCOPES).includes(scope)) throw new Error(`Âmbito de radar desconhecido: ${scope}`);
  const isObservatory = scope === RADAR_SCOPES.OBSERVATORY;

  if (level === RADAR_LEVELS.GLOBAL) {
    const all = await fetchAllListPages((params) => deps.listDirectories(params));
    const directories = isObservatory ? all.filter(deps.isDirectoryInObservatory) : all;
    const { scores, failures } = await scoresFromAnalytics(directories, deps.getDirectoryAnalytics, scope, concurrency);
    const rows = directories.map((directory, index) => ({ ...directory, score: scores[index] }));
    return {
      items: buildRadarItems(rows, {
        getKey: (row) => row.id,
        getLabel: (row) => row.name,
        getScore: (row) => row.score,
        getHref: (row) => (row.name ? directoryHref(row.name) : undefined),
      }),
      total: directories.length,
      failures,
    };
  }

  if (level === RADAR_LEVELS.DIRECTORY) {
    if (id === null || id === undefined || id === "") return { items: [], total: 0, failures: 0 };
    const websites = await fetchAllListPages((params) =>
      deps.listWebsites({ ...params, filters: { directoryId: id } })
    );
    const { scores, failures } = await scoresFromAnalytics(websites, deps.getWebsiteAnalytics, scope, concurrency);
    const rows = websites.map((website, index) => ({ ...website, score: scores[index] }));
    return {
      items: buildRadarItems(rows, {
        getKey: (row) => row.id,
        getLabel: (row) => row.title || row.baseUrl,
        getScore: (row) => row.score,
        getHref: (row) => websiteHref(row.id, row.title || row.baseUrl || ""),
      }),
      total: websites.length,
      failures,
    };
  }

  if (level === RADAR_LEVELS.WEBSITE) {
    if (id === null || id === undefined || id === "") return { items: [], total: 0, failures: 0 };
    const all = await fetchAllListPages((params) =>
      deps.listPages({ ...params, filters: { websiteId: Number(id) } })
    );
    const pages = isObservatory ? all.filter(deps.isPageInObservatory) : all;
    return {
      items: buildRadarItems(pages, {
        getKey: (row) => row.id,
        getLabel: (row) => row.url,
        getScore: (row) => row.evaluation?.score,
        getHref: (row) => (row.url ? pageHref(row.url) : undefined),
      }),
      total: pages.length,
      failures: 0,
    };
  }

  throw new Error(`Nível de radar desconhecido: ${level}`);
}

/**
 * Partilha a promessa de `fn` entre chamadas com a mesma chave, para que dois radares montados ao
 * mesmo tempo não repitam o mesmo pedido. Uma promessa rejeitada sai da cache.
 */
export function memoizeAsync(fn, keyFn = (arg) => String(arg)) {
  const cache = new Map();
  return (...args) => {
    const key = keyFn(...args);
    if (cache.has(key)) return cache.get(key);
    const promise = Promise.resolve()
      .then(() => fn(...args))
      .catch((error) => {
        cache.delete(key);
        throw error;
      });
    cache.set(key, promise);
    return promise;
  };
}
