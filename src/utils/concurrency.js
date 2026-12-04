/**
 * Corre `fn` sobre cada item com no máximo `limit` promessas em curso, mantendo a ordem dos resultados.
 * Rejeita à primeira falha de `fn`: quem precisa de recolher sucessos e falhas apanha o erro dentro de `fn`.
 */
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

/**
 * Corre `fn` sobre cada item com concorrência limitada e nunca rejeita.
 * Devolve { succeeded: [{ item, value }], failed: [{ item, error }] }, pela ordem dos itens.
 */
export async function settleWithConcurrency(items, limit, fn) {
  const outcomes = await mapWithConcurrency(items, limit, async (item, index) => {
    try {
      return { ok: true, item, value: await fn(item, index) };
    } catch (error) {
      return { ok: false, item, error };
    }
  });
  return {
    succeeded: outcomes.filter((o) => o.ok).map(({ item, value }) => ({ item, value })),
    failed: outcomes.filter((o) => !o.ok).map(({ item, error }) => ({ item, error })),
  };
}

/** Divide uma lista em blocos de `size` elementos. */
export function chunk(items, size) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

/** O servidor limita pagination[limit] a 100. */
export const MAX_PAGE_LIMIT = 100;

/**
 * Lê todas as páginas de uma listagem paginada da API v2. `fetchPage({ page, limit })` devolve a
 * resposta do axios ({ data: { data: [...], pagination: { totalItems } } }).
 * Para quando já leu totalItems itens, quando uma página vem incompleta ou vazia, ou ao fim de maxPages.
 */
export async function fetchAllPaginated(fetchPage, { limit = MAX_PAGE_LIMIT, maxPages = 1000 } = {}) {
  const safeLimit = Math.min(Math.max(1, Number(limit) || MAX_PAGE_LIMIT), MAX_PAGE_LIMIT);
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
