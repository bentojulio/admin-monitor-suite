// Adaptador fino sobre o RadarChart do @a12e/accessmonitor-ds para o radar "média da nota".
// Trata os estados de carregamento, erro e 403, passa os textos i18n, o tema e o idioma,
// e liga a navegação ao react-router. Não desenha nenhum gráfico próprio.
// Recebe os itens de useRadarAverages ({ key, label, value, href? }, value de 1 a 10, href rota interna).
import { forwardRef, useCallback, useMemo } from "react";
import { Link, useHref, useNavigate } from "react-router-dom";
import { RadarChart, RADAR_MIN_ITEMS } from "@a12e/accessmonitor-ds";
import { useTranslation } from "react-i18next";
import { RADAR_SCORE_MAX, RADAR_SCORE_MIN } from "../../utils/radarAverages";

const MIN_ITEMS = RADAR_MIN_ITEMS ?? 3;

/**
 * O RadarChart usa o href tal como vem nos pontos do SVG (<a href>), por isso recebe o caminho
 * completo do browser, já com o basename do router (/ams). Para navegar dentro da aplicação
 * (Link e navigate) volta-se a tirar o basename.
 */
export function withBasename(basename, route) {
  if (!route) return route;
  return `${basename}${route.startsWith("/") ? route : `/${route}`}`;
}

export function withoutBasename(basename, path) {
  if (!path || !basename || !path.startsWith(basename)) return path;
  const rest = path.slice(basename.length);
  return rest.startsWith("/") ? rest : `/${rest}`;
}

const useBasename = () => useHref("/").replace(/\/$/, "");

const RouterLink = forwardRef(function RouterLink({ to, href, children, ...rest }, ref) {
  const basename = useBasename();
  return (
    <Link ref={ref} to={withoutBasename(basename, to ?? href)} {...rest}>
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
  const basename = useBasename();
  const lang = i18n?.language ?? "pt";

  const data = useMemo(
    () => items.map((item) => (item.href ? { ...item, href: withBasename(basename, item.href) } : item)),
    [items, basename]
  );

  const formatValue = useCallback(
    (v) => v.toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    [lang]
  );
  const scaleLabel = useCallback((min, max) => t("RADAR_AVERAGES.scale_label", { min, max }), [t]);
  const onItemNavigate = useCallback(
    (item) => navigate(withoutBasename(basename, item.href)),
    [navigate, basename]
  );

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
      data={data}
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
      scaleLabel={scaleLabel}
      formatValue={formatValue}
      darkTheme={theme === "dark" ? "dark" : "light"}
      linkComponent={RouterLink}
      onItemNavigate={onItemNavigate}
    />
  );
}

export default RadarAveragesChart;
