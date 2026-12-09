import { useCallback, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import moment from "moment";
import { Button } from "@a12e/accessmonitor-ds";
import { useTranslation } from "react-i18next";
import { useTheme } from "../../../context/ThemeContext";
import FileInput from "../../../components/FileInput";
import {
  getUploadErrorMessage,
  listUploads,
  uploadEvaluationFile,
  validateUploadFile,
} from "../../../services/evaluationUploads";
import { subscribeUploadEvents } from "../../../utils/evaluationUploadEvents";

/**
 * Importar relatórios da extensão para uma página (T4, changelog API v2 de 2026-12-09):
 * escolher um ou vários .json, enviar, ver a lista de uploads com o estado e receber o
 * resultado do processamento pelo evento SSE evaluation-upload:finished.
 * `onCompleted` é chamado quando um upload fica COMPLETED, para recarregar as avaliações.
 */
const EvaluationUploads = ({ websiteId, pageId, onCompleted }) => {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const inputRef = useRef(null);
  const onCompletedRef = useRef(onCompleted);
  onCompletedRef.current = onCompleted;
  // `t` muda de identidade (mudança de idioma, mocks): não pode ser dependência dos efeitos
  // que pedem dados, senão a lista volta a ser pedida a cada render.
  const tRef = useRef(t);
  tRef.current = t;

  const [files, setFiles] = useState([]);
  const [fileError, setFileError] = useState("");
  const [sending, setSending] = useState(false);
  const [uploads, setUploads] = useState([]);
  const [listLoading, setListLoading] = useState(true);
  // Guarda o erro e não a mensagem: a tradução é feita no render.
  const [listError, setListError] = useState(null);
  const [status, setStatus] = useState("");
  const [alert, setAlert] = useState("");

  const loadUploads = useCallback(async () => {
    setListLoading(true);
    setListError(null);
    try {
      setUploads(await listUploads(websiteId, pageId));
    } catch (error) {
      setListError(error);
    } finally {
      setListLoading(false);
    }
  }, [websiteId, pageId]);

  useEffect(() => {
    loadUploads();
  }, [loadUploads]);

  // Resultado do processamento em tempo real.
  useEffect(
    () =>
      subscribeUploadEvents((upload) => {
        if (String(upload.pageId) !== String(pageId)) return;
        setUploads((current) => {
          const exists = current.some((item) => item.uploadId === upload.uploadId);
          if (!exists) return current;
          return current.map((item) =>
            item.uploadId === upload.uploadId
              ? { ...item, status: upload.status, errorMessage: upload.errorMessage, evaluationId: upload.evaluationId }
              : item
          );
        });
        if (upload.status === "COMPLETED") {
          setStatus(tRef.current("EVALUATION_UPLOADS.live_completed"));
          onCompletedRef.current?.();
        } else if (upload.status === "FAILED") {
          setAlert(tRef.current("EVALUATION_UPLOADS.live_failed", { reason: upload.errorMessage || "-" }));
        }
        // O evento pode chegar antes de o upload aparecer na lista: volta a pedir a lista.
        loadUploads();
      }),
    [pageId, loadUploads]
  );

  const handleFilesChange = (selected) => {
    setFiles(selected);
    const invalid = selected
      .map((file) => ({ file, key: validateUploadFile(file) }))
      .filter((item) => item.key);
    setFileError(invalid.map(({ file, key }) => `${file.name}: ${t(key)}`).join(" "));
  };

  const resetInput = () => {
    setFiles([]);
    if (inputRef.current) inputRef.current.value = "";
  };

  const handleSend = async () => {
    setStatus("");
    setAlert("");
    if (files.length === 0) {
      setFileError(t("EVALUATION_UPLOADS.errors.no_file"));
      inputRef.current?.focus();
      return;
    }
    if (fileError) {
      inputRef.current?.focus();
      return;
    }
    setSending(true);
    setStatus(t("EVALUATION_UPLOADS.sending", { count: files.length }));
    const failures = [];
    let completed = false;
    let sent = 0;
    // Um ficheiro de cada vez: cada um tem a sua chave de idempotência e o seu URL de 5 minutos.
    for (const file of files) {
      try {
        const upload = await uploadEvaluationFile(websiteId, pageId, file);
        sent += 1;
        if (upload?.status === "COMPLETED") completed = true;
      } catch (error) {
        failures.push(`${file.name}: ${getUploadErrorMessage(error, t)}`);
      }
    }
    setSending(false);
    setStatus(sent > 0 ? t("EVALUATION_UPLOADS.sent", { count: sent }) : "");
    setAlert(failures.join(" "));
    if (failures.length === 0) resetInput();
    await loadUploads();
    if (completed) onCompleted?.();
  };

  const formatDate = (value) => (value ? moment(value).format("DD/MM/YYYY HH:mm") : "-");

  return (
    <section className="mt-5 bg-white p-4" aria-labelledby="evaluation-uploads-title">
      <h2 id="evaluation-uploads-title" className="mb-3">{t("EVALUATION_UPLOADS.title")}</h2>
      <p>{t("EVALUATION_UPLOADS.description")}</p>

      <FileInput
        ref={inputRef}
        id="evaluation-uploads-files"
        label={t("EVALUATION_UPLOADS.file_label")}
        hint={t("EVALUATION_UPLOADS.file_hint")}
        error={fileError}
        accept=".json,application/json"
        multiple
        disabled={sending}
        onChange={handleFilesChange}
        darkTheme={theme}
      />
      <Button
        darkTheme={theme}
        className="btn-primary"
        text={sending ? t("EVALUATION_UPLOADS.sending_button") : t("EVALUATION_UPLOADS.send_button")}
        onClick={handleSend}
        disabled={sending}
      />

      <div role="status" aria-live="polite" className="mt-3">{status}</div>
      <div role="alert" className="mt-1">{alert}</div>

      <h3 className="h5 mt-4">{t("EVALUATION_UPLOADS.list_title")}</h3>
      {listLoading && uploads.length === 0 && <p>{t("EVALUATION_UPLOADS.list_loading")}</p>}
      {!listLoading && listError && <p role="alert">{getUploadErrorMessage(listError, t)}</p>}
      {!listLoading && !listError && uploads.length === 0 && <p>{t("EVALUATION_UPLOADS.list_empty")}</p>}
      {uploads.length > 0 && (
        <table className="table">
          <caption>{t("EVALUATION_UPLOADS.list_caption")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("EVALUATION_UPLOADS.col_date")}</th>
              <th scope="col">{t("EVALUATION_UPLOADS.col_status")}</th>
              <th scope="col">{t("EVALUATION_UPLOADS.col_message")}</th>
              <th scope="col">{t("EVALUATION_UPLOADS.col_evaluation")}</th>
            </tr>
          </thead>
          <tbody>
            {uploads.map((upload) => (
              <tr key={upload.uploadId}>
                <td>{formatDate(upload.createdAt)}</td>
                <td>{t(`EVALUATION_UPLOADS.status.${upload.status}`, { defaultValue: upload.status })}</td>
                <td>{upload.errorMessage || "-"}</td>
                <td>{upload.evaluationId ?? "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
};

EvaluationUploads.propTypes = {
  websiteId: PropTypes.oneOfType([PropTypes.number, PropTypes.string]).isRequired,
  pageId: PropTypes.oneOfType([PropTypes.number, PropTypes.string]).isRequired,
  onCompleted: PropTypes.func,
};

export default EvaluationUploads;
