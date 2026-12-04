import { useState, useEffect, useCallback } from "react";
import { sortFields } from "./table.config.jsx";
import { useServerSort } from "../../hooks/useServerSort";
import qs from "qs";
import { Button, Breadcrumb } from "@a12e/accessmonitor-ds";
import "./style.users.css";
import { Link, useLocation, useNavigate } from "react-router-dom";
import ContentListWebSites from "./components/ContentListWebSites.jsx";
import { useTranslation } from "react-i18next";
import { api } from "../../config/api";
import { Modal } from "../../components/Modal";
import { useTheme } from "../../context/ThemeContext";
import { setRootNavigationContext, setWebsiteNavigationContext } from "../../utils/navigation";
import { useUniqueCheckboxSelection } from "../../hooks/useUniqueCheckboxSelection";
import { usePermissions } from "../../context/AuthContext";
import { deleteWebsites, getDeleteWebsitesErrorKey } from "../../services/websites";
import { evaluateWebsites, getEvaluationFeedback } from "../../services/evaluations";
import { deletePagesOfWebsites, getDeletePagesOfWebsitesFeedback } from "../../services/pages";
import { useConfirmedBulkAction } from "../../hooks/useConfirmedBulkAction";
import { ConfirmDeletePagesModal } from "../../components/ConfirmDeletePagesModal";

const WebSiteList = () => {
  const { t } = useTranslation();
  const { canCreate, canEdit, canDelete } = usePermissions();
  const { theme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [data, setData] = useState([]);
  const [checkboxesSelected, setCheckboxesSelected] = useUniqueCheckboxSelection([]);
  const [totalItems, setTotalItems] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(50);
  const { sorts, onSortChange } = useServerSort(sortFields, () => setCurrentPage(1));
  const [search, setSearch] = useState("");
  const [showFeedbackModal, setShowFeedbackModal] = useState(false);
  const [, setShowCrawlingModal] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState("");
  const [feedbackRole, setFeedbackRole] = useState(null);
  const [showConfirmDeleteModal, setShowConfirmDeleteModal] = useState(false);
  const breadcrumbs = [
    { children: <Link to="/dashboard/home">Início</Link> },
    {
      title: "Sítios Web",
    },
  ];

  useEffect(() => {
    // Clear root context and website context when viewing website list
    setRootNavigationContext(null);
    setWebsiteNavigationContext(null);
  }, []);

  useEffect(() => {
    const currentPath = location.pathname;
    const lastPath = localStorage.getItem("currentPath");
    if (lastPath && lastPath !== currentPath) {
      localStorage.setItem("previousPath", lastPath);
    }
    localStorage.setItem("currentPath", currentPath);
  }, [location.pathname]);

  const handleSearchChange = (e) => {
    const value = typeof e === 'string' ? e : (e?.target?.value ?? "");
    setSearch(value);
    setCurrentPage(1);
  };

  const fetchData = useCallback(async (page, limit, search) => {
    const queryObj = { pagination: { limit, page } };
    if (search) queryObj.filters = { searchTerm: search };
    if (sorts) queryObj.sorts = sorts;
    const query = qs.stringify(queryObj);
    const response = await api.get(`/websites?${query}`);
    const { data, pagination } = response.data;
    setData(
      data.map((item) => ({
        id: item.id,
        Title: item.title,
        BaseUrl: item.baseUrl,
        Creation_Date: new Date(item.createdAt),
        edit: "Editar",
      }))
    );
    setTotalItems(pagination.totalItems);
  }, [sorts]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      fetchData(currentPage, itemsPerPage, search);
    }, 300);
    return () => clearTimeout(timeout);
  }, [currentPage, itemsPerPage, search, fetchData]);

  const handlePageChange = (page) => setCurrentPage(page);

  const handleItemsPerPageChange = (n) => {
    setItemsPerPage(n);
    setCurrentPage(1);
  };

  const handleCrawlingWebsites = async (selectedItems) => {
    if (selectedItems.length === 0) {
      setFeedbackMessage(
        "Por favor, selecione pelo menos um sítio web para fazer crawling."
      );
      setShowFeedbackModal(true);
      return;
    }

    const websitesId = selectedItems.map(item => item.id);

    try {
      const responses = await api.post(`/discovery`, {
        websitesId
      });

      if (responses.status === 201 || responses.status === 200) {
        setFeedbackMessage("O crawling foi iniciado com sucesso! O processo será executado em segundo plano.");
        setCheckboxesSelected([]);
        setShowCrawlingModal(false);
        await fetchData(1, itemsPerPage, "");
      }
    } catch {
      setFeedbackMessage("Erro ao iniciar o crawling. Tente novamente.");
    }
    setShowFeedbackModal(true);
  };

  const handleDeleteWebsites = () => {
    if (!canDelete) return;
    if (checkboxesSelected.length === 0) {
      setFeedbackMessage("Por favor, selecione pelo menos um sítio web para eliminar.");
      setShowFeedbackModal(true);
      return;
    }
    setShowConfirmDeleteModal(true);
  };

  const confirmDeleteWebsites = async () => {
    if (!canDelete) return;
    const websiteIds = checkboxesSelected.map((item) => item.id);
    try {
      await deleteWebsites(websiteIds);
      setFeedbackMessage(t("WEBSITES_DELETE.success", { count: websiteIds.length }));
      setCheckboxesSelected([]);
      await fetchData(currentPage, itemsPerPage, search);
    } catch (error) {
      setFeedbackMessage(t(getDeleteWebsitesErrorKey(error)));
    }
    setShowConfirmDeleteModal(false);
    setShowFeedbackModal(true);
  };

  const closeFeedbackModal = () => {
    setShowFeedbackModal(false);
    setFeedbackRole(null);
  };

  // Eliminar as páginas dos sítios web selecionados: GET /pages?filters[websiteId] + DELETE /pages em blocos.
  const deletePagesAction = useConfirmedBulkAction({
    run: () => deletePagesOfWebsites(checkboxesSelected.map((item) => item.id)),
    getFeedback: getDeletePagesOfWebsitesFeedback,
    errorKey: "PAGES_DELETE.error",
    onSettled: async (result) => {
      // Só saem da seleção os sítios web tratados; os que falharam ficam para nova tentativa.
      const done = new Set((result?.succeeded ?? []).map((entry) => entry.websiteId));
      if (done.size > 0) setCheckboxesSelected((prev) => prev.filter((item) => !done.has(Number(item.id))));
      await fetchData(currentPage, itemsPerPage, search);
    },
    onFeedback: ({ key, params, role }) => {
      setFeedbackMessage(t(key, params));
      setFeedbackRole(role);
      setShowFeedbackModal(true);
    },
  });

  const handleDeletePagesWebsites = () => {
    if (!canDelete) return;
    if (checkboxesSelected.length === 0) {
      setFeedbackMessage(t("PAGES_DELETE.none_selected"));
      setFeedbackRole("alert");
      setShowFeedbackModal(true);
      return;
    }
    deletePagesAction.open();
  };

  // Handle re-evaluate websites
  const handleReevaluateWebsites = async () => {
    if (!canEdit) return;
    if (checkboxesSelected.length === 0) {
      setFeedbackMessage(t("EVALUATIONS.none_selected_websites"));
      setShowFeedbackModal(true);
      return;
    }
    try {
      const result = await evaluateWebsites(checkboxesSelected.map((item) => item.id));
      const { key, params } = getEvaluationFeedback(result);
      setFeedbackMessage(t(key, params));
      if (result.succeeded.length > 0) {
        setCheckboxesSelected([]);
        setSearch("");
        await fetchData(1, itemsPerPage, "");
      }
    } catch {
      setFeedbackMessage(t("EVALUATIONS.error"));
    }
    setShowFeedbackModal(true);
  };

  return (
    <div>
      <Breadcrumb data={breadcrumbs} />
      <h1>{t("WEBSITES_PAGE.LIST.title_list")}</h1>
      <p>
        Abaixo encontra a listagem de todos os sítios web registados no
        AdminMonitorSuite, num total de {totalItems} sítios web.
      </p>
      <div>
        {canCreate && (
        <div className="d-flex gap-2 mb-3">
          <Button
            darkTheme={theme}
            text="Criar sítio web"
            icon={"AMA-Adicionar-Line"}
            className="btn-primary"
            onClick={() => navigate("/dashboard/websites/create")}
          />
        </div>
        )}
        <ContentListWebSites
          onSortChange={onSortChange}
          title={t("WEBSITES_PAGE.LIST.subtitle_list")}
          checkboxesSelected={checkboxesSelected}
          setCheckboxesSelected={setCheckboxesSelected}
          data={data}
          setData={setData}
          totalItems={totalItems}
          currentPage={currentPage}
          itemsPerPage={itemsPerPage}
          onPageChange={handlePageChange}
          onItemsPerPageChange={handleItemsPerPageChange}
          search={search}
          handleSearchChange={handleSearchChange}
          onDeleteWebsites={handleDeleteWebsites}
          onDeletePagesWebsites={handleDeletePagesWebsites}
          isDeletingPages={deletePagesAction.isRunning}
          onReevaluateWebsites={handleReevaluateWebsites}
          onCrawlWebsites={handleCrawlingWebsites}
          navigate={navigate}
          setItemsPerPage={setItemsPerPage}
        />
      </div>
      <Modal
        isOpen={showConfirmDeleteModal}
        onRequestClose={() => setShowConfirmDeleteModal(false)}
        title="Eliminar Sítios Web"
      >
        <p>Tem a certeza que pretende eliminar {checkboxesSelected.length} sítio(s) web selecionado(s)?</p>
        <div className="d-flex gap-2">
          <Button darkTheme={theme} text="Confirmar" className="btn-primary" onClick={confirmDeleteWebsites} />
          <Button darkTheme={theme} text="Cancelar" variant="danger" onClick={() => setShowConfirmDeleteModal(false)} />
        </div>
      </Modal>
      <ConfirmDeletePagesModal
        isOpen={deletePagesAction.isConfirmOpen}
        message={t("PAGES_DELETE.confirm_websites", { count: checkboxesSelected.length })}
        isDeleting={deletePagesAction.isRunning}
        onConfirm={deletePagesAction.confirm}
        onCancel={deletePagesAction.close}
      />
      <Modal
        isOpen={showFeedbackModal}
        onRequestClose={closeFeedbackModal}
        title="Sítios Web"
      >
        <p role={feedbackRole || undefined}>{feedbackMessage}</p>
        <Button
          darkTheme={theme}
          text="OK"
          className="btn-primary"
          onClick={closeFeedbackModal}
        />
      </Modal>

    </div>
  );
};

export default WebSiteList;
