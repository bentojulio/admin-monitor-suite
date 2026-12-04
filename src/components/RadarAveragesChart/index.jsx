// Adaptador fino sobre o RadarChart do @a12e/accessmonitor-ds para o radar "média da nota".
// Trata os estados de carregamento, erro e 403, passa os textos i18n, o tema e o idioma,
// e liga a navegação ao react-router. Não desenha nenhum gráfico próprio.
// Recebe os itens de useRadarAverages ({ key, label, value, href? }, value de 1 a 10, href rota interna).
import { forwardRef, useCallback } from "react";
import { Link, useHref, useNavigate } from "react-router-dom";
import { RadarChart, RADAR_MIN_ITEMS } from "@a12e/accessmonitor-ds";
import { useTranslation } from "react-i18next";
import { RADAR_SCORE_MAX, RADAR_SCORE_MIN } from "../../utils/radarAverages";

const MIN_ITEMS = RADAR_MIN_ITEMS ?? 3;

/**
 * Link da tabela. O RadarChart passa `to` (o item.href original, relativo ao router), `href` (já
 * resolvido com o basename, usado pelo DS nos pontos do SVG), `tabIndex` (-1 quando a tabela é só
 * para leitores de ecrã) e `children`. O Link do react-router acrescenta o basename sozinho.
 */
const RouterLink = forwardRef(function RouterLink({ to, href, tabIndex, children, ...rest }, ref) {
  return (
    <Link ref={ref} to={to ?? href} tabIndex={tabIndex} {...rest}>
      {children}
    </Link>
  );
});

/**
 * @param {object} props
 * @param {Array<{key: string, label: string, value: number, href?: string}>} props.items
 * @param {boolean} props.loading
 * @param {Error|null} props.error
 * @param {string} props.caption        título do gráfico e legenda da tabela
 * @param {string} props.nameColumn     cabeçalho da coluna dos nomes (diretório, sítio web ou página)
 * @param {string} props.theme          "light" ou "dark", vindo de useTheme()
 */
export function RadarAveragesChart({ items = [], loading = false, error = null, caption, nameColumn, theme }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  // Os pontos do SVG são <a href> nativos: precisam do caminho completo do browser, com o basename (/ams).
  const basename = useHref("/").replace(/\/$/, "");
  const lang = i18n?.language ?? "pt";

  const formatValue = useCallback(
    (v) => v.toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    [lang]
  );
  const resolveHref = useCallback((item) => (item.href ? basename + item.href : undefined), [basename]);
  const onItemNavigate = useCallback((item) => navigate(item.href), [navigate]);

  if (loading) return <p className="text-muted" role="status">{t("RADAR_AVERAGES.loading")}</p>;

  if (error) {
    const key = error?.response?.status === 403 ? "RADAR_AVERAGES.forbidden" : "RADAR_AVERAGES.error";
    return <p className="text-danger" role="alert">{t(key)}</p>;
  }

  const emptyText = items.length === 0
    ? t("RADAR_AVERAGES.empty")
    : t("RADAR_AVERAGES.too_few_axes", { count: MIN_ITEMS });

  return (
    <RadarChart
      data={items}
      min={RADAR_SCORE_MIN}
      max={RADAR_SCORE_MAX}
      stepSize={1}
      title={caption}
      datasetLabel={t("RADAR_AVERAGES.dataset_label")}
      labelHeader={nameColumn}
      valueHeader={t("RADAR_AVERAGES.average_column")}
      emptyText={emptyText}
      keyboardHint={t("RADAR_AVERAGES.keyboard_hint")}
      noValueText={t("RADAR_AVERAGES.no_value")}
      // O título já indica a escala (1 a 10); repeti-la na caption da tabela era redundante.
      scaleLabel={null}
      showTableLabel={t("RADAR_AVERAGES.show_table")}
      hideTableLabel={t("RADAR_AVERAGES.hide_table")}
      formatValue={formatValue}
      darkTheme={theme === "dark" ? "dark" : "light"}
      linkComponent={RouterLink}
      resolveHref={resolveHref}
      onItemNavigate={onItemNavigate}
    />
  );
}

export default RadarAveragesChart;
