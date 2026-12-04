/**
 * T8 (provisório): utilitários partilhados pelos testes de ecrã do radar "média da nota".
 * API simulada (o mock de ../../config/api é feito em cada ficheiro de teste), tradutor que
 * lê os ficheiros de locale reais (pt e en) e helpers para ler o RadarChart do DS.
 */
import qs from "qs";
import { within } from "@testing-library/react";
import pt from "../../i18n/locale/Portuguese.json";
import en from "../../i18n/locale/English.json";

const LOCALES = { pt, en };

const lookup = (dict, key) => key.split(".").reduce((node, part) => (node == null ? undefined : node[part]), dict);

const interpolate = (text, options = {}) =>
  text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name) => (options[name] !== undefined ? String(options[name]) : `{{${name}}}`));

/** t() estável por idioma (como o do i18next), para não provocar ciclos em useEffect([t]). */
const translators = {};
export function getTranslator(lang) {
  if (!translators[lang]) {
    translators[lang] = (key, options = {}) => {
      const dict = LOCALES[lang] ?? LOCALES.pt;
      let value;
      if (options && options.count !== undefined) {
        value = lookup(dict, `${key}_${Number(options.count) === 1 ? "one" : "other"}`);
      }
      if (value === undefined) value = lookup(dict, key);
      if (typeof value !== "string") return key;
      return interpolate(value, options);
    };
  }
  return translators[lang];
}

export const translate = (lang, key, options) => getTranslator(lang)(key, options);

/** Parte o URL de um pedido axios em caminho e query já interpretada. */
export function parseRequest(url) {
  const [path, query = ""] = String(url).split("?");
  return { path, query: qs.parse(query) };
}

export const ok = (data) => Promise.resolve({ status: 200, data });

/** Resposta de listagem v2 paginada, cortada pela página e limite pedidos. */
export function paged(rows, query) {
  const limit = Number(query?.pagination?.limit ?? 50);
  const page = Number(query?.pagination?.page ?? 1);
  const slice = rows.slice((page - 1) * limit, page * limit);
  return ok({
    timestamp: "t",
    data: slice,
    pagination: { totalItems: rows.length, itemsPerPage: limit, totalPages: Math.ceil(rows.length / limit), currentPage: page },
  });
}

/** Bloco de analytics mínimo, com a nota e o nº de páginas avaliadas. */
export const analyticsBlock = (score, totalPages = 10) =>
  score === undefined ? null : { score, total_pages_evaluated: totalPages, scoreDistributionFrequency: [] };

export function httpError(status) {
  return Object.assign(new Error(`HTTP ${status}`), { response: { status, data: {} } });
}

/** A figura do radar (o DS desenha <figure aria-labelledby=figcaption>). */
export const getRadarFigure = (container) => container.querySelector("figure.radar-chart");

/**
 * Tabela de dados do radar. Com mais de 12 itens o DS torna-a recolhível e fecha-a por omissão
 * (atributo hidden), por isso lê-se também quando está escondida: aqui interessa o conteúdo.
 */
const radarTable = (figure) => within(figure).getByRole("table", { hidden: true });

/** Rótulos dos eixos tal como aparecem na tabela acessível (texto completo, sem truncar). */
export function radarAxisLabels(figure) {
  const table = radarTable(figure);
  return within(table)
    .getAllByRole("rowheader", { hidden: true })
    .map((cell) => cell.textContent.trim());
}

/** Valores da coluna da nota, pela ordem da tabela. */
export function radarValues(figure) {
  const table = radarTable(figure);
  return within(table)
    .getAllByRole("row", { hidden: true })
    .slice(1)
    .map((row) => row.querySelector("td")?.textContent.trim());
}

/** Marcas da escala radial do SVG (texto dos ticks). */
export const radarScaleTicks = (figure) =>
  [...figure.querySelectorAll("g.radar-chart__scale text")].map((node) => node.textContent.trim());

/** Rótulos desenhados na circunferência (podem vir truncados pelo DS). */
export const radarCircleLabels = (figure) => [...figure.querySelectorAll("g.radar-chart__labels text")];

/** Recolhe os pedidos GET feitos à API simulada. */
export const requestedPaths = (getMock) => getMock.mock.calls.map(([url]) => String(url));
