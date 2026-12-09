import { useSyncExternalStore } from "react";
import i18n from "../i18n";

/**
 * Estado em tempo real da avaliação global, alimentado pelos eventos SSE
 * `global-evaluation:started` e `global-evaluation:finished` (changelog API v2 de 2026-12-09).
 *
 * - `running`: há uma avaliação global em curso.
 * - `finishedTick`: sobe quando uma avaliação global termina, para os ecrãs voltarem a pedir dados.
 *
 * O changelog não descreve o payload destes eventos, por isso só se usa o nome do evento.
 */

let state = { running: false, finishedTick: 0 };
const listeners = new Set();
const notifiers = new Set();

const setState = (patch) => {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
};

const notify = (notification) => notifiers.forEach((fn) => fn(notification));

export const handleGlobalEvaluationEvent = (payload) => {
  if (!payload || typeof payload !== "object") return;
  if (payload.event === "global-evaluation:started") {
    setState({ running: true });
    notify({ type: "info", title: "", message: i18n.t("GLOBAL_EVALUATION_EVENTS.started") });
    return;
  }
  if (payload.event === "global-evaluation:finished") {
    setState({ running: false, finishedTick: state.finishedTick + 1 });
    notify({ type: "success", title: "", message: i18n.t("GLOBAL_EVALUATION_EVENTS.finished") });
  }
};

export const subscribeGlobalEvaluationNotifications = (fn) => {
  notifiers.add(fn);
  return () => notifiers.delete(fn);
};

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Live global evaluation state: { running, finishedTick }. */
export const useGlobalEvaluationState = () => useSyncExternalStore(subscribe, () => state);
