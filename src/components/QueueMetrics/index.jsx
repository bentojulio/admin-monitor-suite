import { useState } from "react";
import PropTypes from "prop-types";
import { Button } from "@a12e/accessmonitor-ds";
import { useTranslation } from "react-i18next";
import { Modal } from "../Modal";
import { useTheme } from "../../context/ThemeContext";
import { cancelQueueEvaluations, getQueueErrorKey } from "../../services/queues";

/**
 * Métricas de uma fila de avaliação ({ waiting, active, errors }) e o botão para cancelar
 * as avaliações dessa fila, com confirmação em diálogo e o número cancelado anunciado.
 * Só é mostrado a utilizadores com nível MANAGER (decidido por quem o usa).
 */
const QueueMetrics = ({ queue, metrics, loading = false, error = "", onCancelled }) => {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  // Chave e parâmetros, traduzidos no render (o texto acompanha a mudança de idioma).
  const [feedback, setFeedback] = useState({ role: "status", key: "", params: undefined });

  const queueName = t(`QUEUES.names.${queue}`);
  const headingId = `queue-metrics-${queue}`;

  const handleConfirm = async () => {
    setCancelling(true);
    try {
      const cancelled = await cancelQueueEvaluations(queue);
      setFeedback({ role: "status", key: "QUEUES.cancel_success", params: { count: cancelled, queue } });
      onCancelled?.(queue, cancelled);
    } catch (err) {
      setFeedback({ role: "alert", key: getQueueErrorKey(err), params: undefined });
    } finally {
      setCancelling(false);
      setConfirmOpen(false);
    }
  };

  return (
    <section className="mt-3" aria-labelledby={headingId}>
      <h4 id={headingId} className="h6">{t("QUEUES.metrics_title", { queue: queueName })}</h4>
      {loading && <p>{t("QUEUES.loading")}</p>}
      {!loading && error && <p role="alert">{error}</p>}
      {!loading && !error && metrics && (
        <ul className="list-unstyled">
          <li>{t("QUEUES.waiting")}: {metrics.waiting}</li>
          <li>{t("QUEUES.active")}: {metrics.active}</li>
          <li>{t("QUEUES.errors_count")}: {metrics.errors}</li>
        </ul>
      )}
      <Button
        darkTheme={theme}
        variant="danger"
        text={t("QUEUES.cancel_button", { queue: queueName })}
        onClick={() => setConfirmOpen(true)}
        disabled={cancelling}
      />
      <p role={feedback.role} className="mt-2">
        {feedback.key
          ? t(feedback.key, feedback.params && { ...feedback.params, queue: t(`QUEUES.names.${feedback.params.queue}`) })
          : ""}
      </p>

      <Modal
        isOpen={confirmOpen}
        onRequestClose={() => !cancelling && setConfirmOpen(false)}
        title={t("QUEUES.confirm_title")}
        initialFocusId={`queue-cancel-no-${queue}`}
      >
        <p>{t("QUEUES.confirm_message", { queue: queueName })}</p>
        <p role="status">{cancelling ? t("QUEUES.cancelling") : ""}</p>
        <div className="d-flex gap-2">
          <Button
            darkTheme={theme}
            variant="danger"
            text={t("QUEUES.confirm_yes")}
            onClick={handleConfirm}
            disabled={cancelling}
          />
          <Button
            id={`queue-cancel-no-${queue}`}
            darkTheme={theme}
            text={t("QUEUES.confirm_no")}
            onClick={() => setConfirmOpen(false)}
            disabled={cancelling}
          />
        </div>
      </Modal>
    </section>
  );
};

QueueMetrics.propTypes = {
  queue: PropTypes.oneOf(["ams", "monitor", "quarterly"]).isRequired,
  metrics: PropTypes.shape({ waiting: PropTypes.number, active: PropTypes.number, errors: PropTypes.number }),
  loading: PropTypes.bool,
  error: PropTypes.string,
  onCancelled: PropTypes.func,
};

export default QueueMetrics;
