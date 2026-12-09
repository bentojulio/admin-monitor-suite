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
 *
 * `unavailable`: as métricas não puderam ser lidas. O erro é anunciado uma só vez por quem
 * pede as métricas (Home); aqui só se mostra que não há dados, sem role=alert.
 * O resultado do cancelamento vai para duas regiões fixas, que existem desde o início:
 * role=status para o sucesso e role=alert para o erro.
 */
const QueueMetrics = ({ queue, metrics, loading = false, unavailable = false, onCancelled }) => {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  // Chave e parâmetros, traduzidos no render (o texto acompanha a mudança de idioma).
  const [success, setSuccess] = useState(null);
  const [failureKey, setFailureKey] = useState("");

  const queueName = t(`QUEUES.names.${queue}`);
  const headingId = `queue-metrics-${queue}`;

  const handleConfirm = async () => {
    setCancelling(true);
    setSuccess(null);
    setFailureKey("");
    try {
      const cancelled = await cancelQueueEvaluations(queue);
      setSuccess({ count: cancelled });
      onCancelled?.(queue, cancelled);
    } catch (err) {
      setFailureKey(getQueueErrorKey(err));
    } finally {
      setCancelling(false);
      setConfirmOpen(false);
    }
  };

  return (
    <section className="mt-3" aria-labelledby={headingId}>
      <h4 id={headingId} className="h6">{t("QUEUES.metrics_title", { queue: queueName })}</h4>
      {loading && <p>{t("QUEUES.loading")}</p>}
      {!loading && unavailable && <p>{t("QUEUES.metrics_unavailable")}</p>}
      {!loading && !unavailable && metrics && (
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
      <p role="status" className="mt-2">
        {success ? t("QUEUES.cancel_success", { count: success.count, queue: queueName }) : ""}
      </p>
      <p role="alert">{failureKey ? t(failureKey) : ""}</p>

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
  unavailable: PropTypes.bool,
  onCancelled: PropTypes.func,
};

export default QueueMetrics;
