import { Button } from "@a12e/accessmonitor-ds";
import { useTranslation } from "react-i18next";
import { Modal } from "./Modal";
import { useTheme } from "../context/ThemeContext";

/**
 * Confirmação antes de eliminar as páginas de sítios web, categorias, diretórios ou entidades.
 * `message` diz o que vai ser eliminado; o texto fixo explica que as páginas só saem do AMS.
 * Enquanto `isDeleting` for true os botões ficam desativados e o progresso é anunciado.
 */
export function ConfirmDeletePagesModal({ isOpen, message, isDeleting = false, onConfirm, onCancel }) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  return (
    <Modal isOpen={isOpen} onRequestClose={onCancel} title={t("PAGES_DELETE.confirm_title")}>
      <p>{message}</p>
      <p>{t("PAGES_DELETE.confirm_explanation")}</p>
      <p>{t("PAGES_DELETE.confirm_question")}</p>
      <p role="status">{isDeleting ? t("PAGES_DELETE.in_progress") : ""}</p>
      <div className="d-flex gap-2">
        <Button
          darkTheme={theme}
          text={t("PAGES_DELETE.confirm")}
          className="btn-primary"
          onClick={onConfirm}
          disabled={isDeleting}
        />
        <Button
          darkTheme={theme}
          text={t("PAGES_DELETE.cancel")}
          variant="danger"
          onClick={onCancel}
          disabled={isDeleting}
        />
      </div>
    </Modal>
  );
}

export default ConfirmDeletePagesModal;
