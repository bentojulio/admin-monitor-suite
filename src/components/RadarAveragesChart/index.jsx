// TODO(T2): substituir pelo RadarChart do @a12e/accessmonitor-ds
// Wrapper local temporário: radar do chart.js já usado no projeto + tabela alternativa do DS.
// Recebe os itens de useRadarAverages ({ key, label, value, href? }, value de 1 a 10).
import { useMemo } from "react";
import { Radar } from "react-chartjs-2";
import { SortingTable, Tabs } from "@a12e/accessmonitor-ds";
import { useTranslation } from "react-i18next";
import { RADAR_SCORE_MAX, RADAR_SCORE_MIN } from "../../utils/radarAverages";

const appBaseUrl = `${import.meta.env.VITE_API_URL ?? ""}${(import.meta.env.VITE_ROUTE_URL ?? "").replace(/\/$/, "")}`;
const toAppUrl = (path) => `${appBaseUrl}${path}`;

const MIN_AXES = 3;
const MAX_AXIS_LABEL = 32;
const shortLabel = (label) => (label.length > MAX_AXIS_LABEL ? `${label.slice(0, MAX_AXIS_LABEL - 1)}…` : label);

/**
 * @param {object} props
 * @param {Array<{key: string, label: string, value: number, href?: string}>} props.items
 * @param {boolean} props.loading
 * @param {Error|null} props.error
 * @param {string} props.caption        legenda da tabela e descrição do gráfico
 * @param {string} props.nameColumn     cabeçalho da coluna dos nomes (diretório, sítio web ou página)
 * @param {string} props.theme          "light" ou "dark"
 */
export function RadarAveragesChart({ items = [], loading = false, error = null, caption, nameColumn, theme }) {
  const { t } = useTranslation();
  const isLight = theme === "light";

  const tableRows = useMemo(
    () => items.map((item) => ({ id: item.key, name: item.label, average: item.value.toFixed(1), href: item.href })),
    [items]
  );
  const hasLinks = items.some((item) => item.href);

  const radarData = useMemo(() => ({
    labels: items.map((item) => shortLabel(item.label)),
    datasets: [{
      label: t("RADAR_AVERAGES.dataset_label"),
      data: items.map((item) => item.value),
      backgroundColor: "rgba(51, 51, 153, 0.25)",
      borderColor: "rgba(51, 51, 153, 1)",
      borderWidth: 2,
      pointBackgroundColor: "rgba(51, 51, 153, 1)",
      pointRadius: 3,
    }],
  }), [items, t]);

  const radarOptions = useMemo(() => {
    const color = isLight ? "black" : "white";
    const gridColor = isLight ? "rgba(0,0,0,0.1)" : "rgba(255,255,255,0.15)";
    return {
      responsive: true,
      plugins: {
        legend: { labels: { color } },
        tooltip: {
          callbacks: {
            title: (ctx) => items[ctx[0]?.dataIndex]?.label ?? "",
            label: (ctx) => `${ctx.dataset.label}: ${Number(ctx.raw).toFixed(1)}`,
          },
        },
      },
      scales: {
        r: {
          min: RADAR_SCORE_MIN,
          max: RADAR_SCORE_MAX,
          ticks: { stepSize: 1, color, backdropColor: "transparent" },
          pointLabels: { display: true, color },
          grid: { color: gridColor },
          angleLines: { color: gridColor },
        },
      },
    };
  }, [isLight, items]);

  if (loading) return <p className="text-muted" role="status">{t("RADAR_AVERAGES.loading")}</p>;

  if (error) {
    const key = error?.response?.status === 403 ? "RADAR_AVERAGES.forbidden" : "RADAR_AVERAGES.error";
    return <p className="text-danger" role="alert">{t(key)}</p>;
  }

  if (items.length === 0) return <p className="text-muted">{t("RADAR_AVERAGES.empty")}</p>;

  const table = (
    <SortingTable
      darkTheme={theme}
      hasSort={false}
      pagination={false}
      caption={caption}
      headers={[[
        { type: "Text", nRow: 1, name: nameColumn, property: "name" },
        { type: "Text", nRow: 1, name: t("RADAR_AVERAGES.average_column"), property: "average", justifyCenter: true },
      ]]}
      dataList={tableRows}
      columnsOptions={{
        name: hasLinks
          ? { type: "Link", center: false, bold: false, href: (row) => (row.href ? toAppUrl(row.href) : "#") }
          : { type: "Text", center: false, bold: false },
        average: { type: "Text", center: true, bold: false },
      }}
    />
  );

  if (items.length < MIN_AXES) {
    return (
      <>
        <p className="text-muted">{t("RADAR_AVERAGES.too_few_axes", { count: MIN_AXES })}</p>
        {table}
      </>
    );
  }

  return (
    <Tabs
      defaultActiveKey="chart"
      darkTheme={theme}
      tabs={[
        {
          eventKey: "chart",
          title: t("RADAR_AVERAGES.chart_tab"),
          component: (
            <div style={{ display: "flex", justifyContent: "center", width: "100%", maxWidth: "700px", margin: "0 auto" }}>
              <Radar role="img" aria-label={t("RADAR_AVERAGES.aria_label", { caption })} data={radarData} options={radarOptions} />
            </div>
          ),
        },
        { eventKey: "table", title: t("RADAR_AVERAGES.table_tab"), component: table },
      ]}
    />
  );
}

export default RadarAveragesChart;
