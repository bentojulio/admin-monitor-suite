import { useEffect, useState } from "react";
import { listDirectories, isDirectoryInObservatory } from "../services/directories";
import { listWebsites } from "../services/websites";
import { listPages, isPageInObservatory } from "../services/pages";
import { getDirectoryAnalytics, getWebsiteAnalytics } from "../services/analytics";
import { loadRadarAverages, memoizeAsync, RADAR_LEVELS, RADAR_SCOPES } from "../utils/radarAverages";

const defaultDeps = {
  listDirectories,
  listWebsites,
  listPages,
  getDirectoryAnalytics,
  getWebsiteAnalytics,
  isDirectoryInObservatory,
  isPageInObservatory,
};

/**
 * Dependências partilhadas por vários radares montados ao mesmo tempo (por exemplo as abas AMS e
 * Observatório de GlobalDirectories, que o Tabs do DS monta em simultâneo). A listagem de diretórios e
 * cada /analytics/directory/{id} são pedidos uma só vez enquanto estas dependências existirem; um pedido
 * que falha sai da cache para poder ser repetido. Criar com useMemo no componente pai.
 */
export function createSharedRadarDeps(base = defaultDeps) {
  return {
    ...base,
    listDirectories: memoizeAsync(base.listDirectories, (params) => JSON.stringify(params ?? null)),
    getDirectoryAnalytics: memoizeAsync(base.getDirectoryAnalytics, (id) => String(id)),
  };
}

/** Estado da resolução do id de que os níveis directory e website precisam. */
export const RADAR_ID_STATUS = Object.freeze({ PENDING: "pending", RESOLVED: "resolved", ERROR: "error" });

const initialState = { items: [], total: 0, failures: 0, loading: true, error: null };
const emptyState = { items: [], total: 0, failures: 0, loading: false, error: null };

const hasValue = (id) => id !== null && id !== undefined && id !== "";

/**
 * Médias de nota para o radar de um nível:
 * - useRadarAverages("global", null, "ams" | "observatory")  → uma entrada por diretório
 * - useRadarAverages("directory", directoryId)                → uma entrada por sítio web
 * - useRadarAverages("website", websiteId)                    → uma entrada por página
 *
 * Devolve { items: [{ key, label, value, href? }], total, failures, loading, error }.
 *
 * Nos níveis directory e website, `idStatus` diz em que ponto está a obtenção do id:
 * - "pending":  ainda por resolver, fica em loading sem pedidos;
 * - "resolved": resolvido; sem id (por exemplo, diretório inexistente) devolve o estado vazio;
 * - "error":    a resolução falhou; devolve `idError` (ou um erro genérico) como erro.
 * Sem `idStatus`, o id em falta conta como "pending" e o id presente como "resolved".
 */
export function useRadarAverages(
  level,
  id = null,
  scope = RADAR_SCOPES.AMS,
  { deps = defaultDeps, idStatus, idError = null } = {}
) {
  const [state, setState] = useState(initialState);
  const needsId = level !== RADAR_LEVELS.GLOBAL;
  const status = !needsId
    ? RADAR_ID_STATUS.RESOLVED
    : idStatus ?? (hasValue(id) ? RADAR_ID_STATUS.RESOLVED : RADAR_ID_STATUS.PENDING);
  const ready = status === RADAR_ID_STATUS.RESOLVED && (!needsId || hasValue(id));

  useEffect(() => {
    if (status === RADAR_ID_STATUS.PENDING) {
      setState(initialState);
      return undefined;
    }
    if (status === RADAR_ID_STATUS.ERROR) {
      setState({ ...emptyState, error: idError ?? new Error("Não foi possível obter o identificador do radar") });
      return undefined;
    }
    if (!ready) {
      // Resolvido sem id (por exemplo, diretório que não existe): estado vazio, sem pedidos.
      setState(emptyState);
      return undefined;
    }
    let cancelled = false;
    setState(initialState);
    loadRadarAverages(level, id, scope, deps)
      .then((result) => {
        if (!cancelled) setState({ ...result, loading: false, error: null });
      })
      .catch((error) => {
        if (!cancelled) setState({ ...emptyState, error });
      });
    return () => {
      cancelled = true;
    };
  }, [level, id, scope, status, ready, idError, deps]);

  return state;
}

export default useRadarAverages;
