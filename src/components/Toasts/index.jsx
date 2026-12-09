import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNotificationStream } from "../../hooks/useNotificationStream.js";
import { handleEvaluationEvent, subscribeEvaluationNotifications } from "../../utils/evaluationEvents.js";
import { handleCrawlerEvent, subscribeCrawlerNotifications } from "../../utils/crawlerEvents.js";
import {
  handleGlobalEvaluationEvent,
  subscribeGlobalEvaluationNotifications,
} from "../../utils/globalEvaluationEvents.js";
import { handleUploadEvent, subscribeUploadNotifications } from "../../utils/evaluationUploadEvents.js";

const AUTO_CLOSE_MS = 8000;
const MAX_TOASTS = 5;

const VARIANTS = {
  success: "text-bg-success",
  error: "text-bg-danger",
  danger: "text-bg-danger",
  warning: "text-bg-warning",
  info: "text-bg-primary",
};

let nextId = 0;

/**
 * Um toast. Fecha sozinho ao fim de AUTO_CLOSE_MS, mas o tempo pára enquanto o rato está por
 * cima ou o foco está dentro (WCAG 2.2.1) e retoma com o tempo que faltava.
 */
const Toast = ({ toast, onDismiss, onClose }) => {
  const { t } = useTranslation();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const remainingRef = useRef(AUTO_CLOSE_MS);
  const paused = hovered || focused;

  useEffect(() => {
    if (paused) return undefined;
    const startedAt = Date.now();
    const timer = setTimeout(() => onDismiss(toast.id), remainingRef.current);
    return () => {
      clearTimeout(timer);
      remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAt));
    };
  }, [paused, onDismiss, toast.id]);

  return (
    <div
      className={`toast show ${VARIANTS[String(toast.type).toLowerCase()] || VARIANTS.info}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <div className="d-flex align-items-start">
        <div className="toast-body">
          {toast.title && <strong className="d-block">{toast.title}</strong>}
          {toast.message}
        </div>
        <button
          type="button"
          className="btn-close btn-close-white me-2 m-auto"
          aria-label={t("TOASTS.close")}
          onClick={(event) => onClose(toast.id, event.currentTarget)}
        />
      </div>
    </div>
  );
};

const Toasts = () => {
  const [toasts, setToasts] = useState([]);
  const containerRef = useRef(null);
  // Elemento que tinha o foco antes de o foco entrar nos toasts (para onde volta ao fechar).
  const focusOriginRef = useRef(null);

  const dismiss = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  // Fechar pelo botão: se o foco estava no toast, passa para o toast seguinte (ou anterior),
  // senão volta ao sítio de onde veio, ao conteúdo principal ou, em último caso, à região.
  const close = useCallback((id, button) => {
    const container = containerRef.current;
    const hadFocus = container && container.contains(document.activeElement);
    let target = null;
    if (hadFocus) {
      const buttons = [...container.querySelectorAll("button.btn-close")];
      const index = buttons.indexOf(button);
      target = buttons[index + 1] ?? buttons[index - 1] ?? null;
      const origin = focusOriginRef.current;
      if (!target && origin && origin.isConnected && origin !== document.body) target = origin;
      if (!target) target = document.getElementById("main-content");
      if (!target) target = container;
      if (target === container || target.id === "main-content") {
        if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
      }
    }
    dismiss(id);
    target?.focus();
  }, [dismiss]);

  const show = useCallback((notification) => {
    const id = ++nextId;
    setToasts((current) => [...current, { ...notification, id }].slice(-MAX_TOASTS));
  }, []);

  // Evaluation started/completed notifications (grouped by website) come from the store.
  useEffect(() => subscribeEvaluationNotifications(show), [show]);

  useEffect(() => subscribeCrawlerNotifications(show), [show]);

  useEffect(() => subscribeGlobalEvaluationNotifications(show), [show]);

  useEffect(() => subscribeUploadNotifications(show), [show]);

  useNotificationStream(
    useCallback((notification) => {
      // Only evaluation, crawler, global evaluation and evaluation upload events
      // produce notifications; any other stream message is ignored.
      if (notification.evaluationEvent) handleEvaluationEvent(notification.evaluationEvent);
      else if (notification.crawlerEvent) handleCrawlerEvent(notification.crawlerEvent);
      else if (notification.globalEvaluationEvent) handleGlobalEvaluationEvent(notification.globalEvaluationEvent);
      else if (notification.uploadEvent) handleUploadEvent(notification.uploadEvent);
    }, [])
  );

  return (
    <div
      ref={containerRef}
      className="toast-container position-fixed bottom-0 end-0 p-3"
      style={{ zIndex: 2000 }}
      role="status"
      aria-live="polite"
      onFocus={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) focusOriginRef.current = event.relatedTarget;
      }}
    >
      {toasts.map((toast) => (
        <Toast key={toast.id} toast={toast} onDismiss={dismiss} onClose={close} />
      ))}
    </div>
  );
};

export default Toasts;
