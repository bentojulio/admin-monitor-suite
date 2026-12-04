import { useEffect, useState } from "react";
import { listDirectories, isDirectoryInObservatory } from "../services/directories";
import { listWebsites } from "../services/websites";
import { listPages, isPageInObservatory } from "../services/pages";
import { getDirectoryAnalytics, getWebsiteAnalytics } from "../services/analytics";
import { loadRadarAverages, RADAR_LEVELS, RADAR_SCOPES } from "../utils/radarAverages";

const defaultDeps = {
  listDirectories,
  listWebsites,
  listPages,
  getDirectoryAnalytics,
  getWebsiteAnalytics,
  isDirectoryInObservatory,
  isPageInObservatory,
};

const initialState = { items: [], total: 0, failures: 0, loading: true, error: null };

/**
 * Médias de nota para o radar de um nível:
 * - useRadarAverages("global", null, "ams" | "observatory")  → uma entrada por diretório
 * - useRadarAverages("directory", directoryId)                → uma entrada por sítio web
 * - useRadarAverages("website", websiteId)                    → uma entrada por página
 *
 * Devolve { items: [{ key, label, value, href? }], total, failures, loading, error }.
 * Para os níveis directory e website fica em loading enquanto o id não existir.
 */
export function useRadarAverages(level, id = null, scope = RADAR_SCOPES.AMS, { deps = defaultDeps } = {}) {
  const [state, setState] = useState(initialState);
  const needsId = level !== RADAR_LEVELS.GLOBAL;
  const ready = !needsId || (id !== null && id !== undefined && id !== "");

  useEffect(() => {
    if (!ready) {
      setState(initialState);
      return undefined;
    }
    let cancelled = false;
    setState(initialState);
    loadRadarAverages(level, id, scope, deps)
      .then((result) => {
        if (!cancelled) setState({ ...result, loading: false, error: null });
      })
      .catch((error) => {
        if (!cancelled) setState({ items: [], total: 0, failures: 0, loading: false, error });
      });
    return () => {
      cancelled = true;
    };
  }, [level, id, scope, ready, deps]);

  return state;
}

export default useRadarAverages;
