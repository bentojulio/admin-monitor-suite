// Testes de acessibilidade do radar "média da nota" (adaptador do AMS + RadarChart do @a12e/accessmonitor-ds).
// Cobrem WCAG 1.1.1, 1.3.1, 2.1.1, 2.4.3 e 4.1.2 ao nível do DOM (jsdom). Contraste, foco visível,
// tamanho dos alvos e reflow são verificados no Storybook com Playwright (ver relatório da tarefa T9/T4).
// Os defeitos 1 (links da tabela escondida no Tab), 5 (nome repetido na descrição) e 6 (caption repetia
// a escala) foram corrigidos no @a12e/accessmonitor-ds 1.5.0 e ficam aqui como critério de aceitação.
import { describe, it, expect } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { RadarAveragesChart } from "./index";

const makeItems = (n, withHref = true) =>
  Array.from({ length: n }, (_, i) => ({
    key: `p${i + 1}`,
    label: `https://www.exemplo.gov.pt/servicos/pagina-${i + 1}`,
    value: Math.round((1 + ((i * 37 + 11) % 90) / 10) * 10) / 10,
    ...(withHref ? { href: `/dashboard/websites/1/pages/${i + 1}` } : {}),
  }));

const ITEMS = [
  { key: "d1", label: "Diretório A", value: 7.4, href: "/dashboard/directories/1" },
  { key: "d2", label: "Diretório B", value: 5, href: "/dashboard/directories/2" },
  { key: "d3", label: "Diretório C", value: 9.1, href: "/dashboard/directories/3" },
  { key: "d4", label: "Diretório D", value: 3.2, href: "/dashboard/directories/4" },
];

function renderChart(props = {}) {
  return render(
    <MemoryRouter basename="/ams" initialEntries={["/ams/dashboard/home"]}>
      <Routes>
        <Route
          path="/dashboard/home"
          element={
            <RadarAveragesChart
              caption="Média da nota por diretoria"
              nameColumn="Diretório"
              theme="light"
              {...props}
            />
          }
        />
      </Routes>
    </MemoryRouter>
  );
}

const points = (figure) => [...figure.querySelectorAll(".radar-chart__point")];
const tableWrapper = (figure) => figure.querySelector(".radar-chart__table-wrapper");
// Elementos que entram na ordem de tabulação (links com href, botões ou tabindex >= 0).
const tabbable = (root) =>
  [...root.querySelectorAll("a[href], button, [tabindex]")].filter((el) => el.getAttribute("tabindex") !== "-1");

describe("RadarAveragesChart, acessibilidade", () => {
  describe("4.1.2 / 1.1.1 nomes e papéis", () => {
    it("a figura tem o nome do título e o grupo SVG só tem a instrução de teclado como descrição", () => {
      renderChart({ items: ITEMS });
      const figure = screen.getByRole("figure", { name: "Média da nota por diretoria" });
      const svg = figure.querySelector("svg");
      expect(svg).toHaveAttribute("role", "group");
      // Na 1.5.0 o grupo deixou de repetir o título da figura que o contém.
      expect(svg).not.toHaveAttribute("aria-label");
      expect(svg).not.toHaveAttribute("aria-labelledby");
      expect(svg).toHaveAccessibleName("");
      expect(svg).toHaveAccessibleDescription("RADAR_AVERAGES.keyboard_hint");
    });

    it("cada ponto tem nome 'etiqueta: valor' com o valor formatado em pt", () => {
      renderChart({ items: ITEMS });
      const figure = screen.getByRole("figure");
      expect(within(figure).getByRole("link", { name: "Diretório A: 7,4" })).toBeInTheDocument();
      expect(within(figure).getByRole("link", { name: "Diretório B: 5,0" })).toBeInTheDocument();
      points(figure).forEach((p) => expect(p).toHaveAccessibleName(/^Diretório [A-D]: \d,\d$/));
    });

    it("os pontos sem href são imagens com nome (não ficam sem papel)", () => {
      renderChart({ items: makeItems(5, false) });
      const imgs = within(screen.getByRole("figure")).getAllByRole("img");
      expect(imgs).toHaveLength(5);
      imgs.forEach((img) => expect(img).toHaveAccessibleName(/: \d,\d$/));
    });

    it("as partes decorativas do SVG (grelha, escala, área, etiquetas) estão escondidas da árvore", () => {
      renderChart({ items: ITEMS });
      const figure = screen.getByRole("figure");
      for (const sel of [".radar-chart__grid", ".radar-chart__scale", ".radar-chart__area", ".radar-chart__labels"]) {
        expect(figure.querySelector(sel)).toHaveAttribute("aria-hidden", "true");
      }
    });
  });

  describe("1.3.1 tabela alternativa", () => {
    it("tem caption, cabeçalhos de coluna com scope=col e cabeçalho de linha com scope=row", () => {
      renderChart({ items: ITEMS });
      const table = within(screen.getByRole("figure")).getByRole("table");
      expect(table.querySelector("caption")).toHaveTextContent(/^Média da nota por diretoria/);
      const cols = within(table).getAllByRole("columnheader");
      expect(cols).toHaveLength(2);
      cols.forEach((th) => expect(th).toHaveAttribute("scope", "col"));
      const rowHeaders = within(table).getAllByRole("rowheader");
      expect(rowHeaders).toHaveLength(ITEMS.length);
      rowHeaders.forEach((th) => expect(th).toHaveAttribute("scope", "row"));
      expect(within(table).getAllByRole("row")).toHaveLength(ITEMS.length + 1);
    });

    it("Bug 6: a caption da tabela é só o título e não repete a escala", () => {
      const title = "Média da nota por diretoria, na escala AccessMonitor de 1 a 10";
      renderChart({ items: ITEMS, caption: title });
      const caption = within(screen.getByRole("figure")).getByRole("table").querySelector("caption");
      expect(caption.textContent).toBe(title);
      expect(caption.textContent).not.toMatch(/RADAR_AVERAGES\.scale_label|Escala de|Scale from/);
      expect(caption.textContent.match(/1 a 10/g)).toHaveLength(1);
    });

    it("com menos de 3 itens a tabela é visível (sem sr-only, sem hidden, sem botão) e não há SVG", () => {
      renderChart({ items: ITEMS.slice(0, 2) });
      const figure = screen.getByRole("figure");
      expect(figure.querySelector("svg")).toBeNull();
      const wrapper = tableWrapper(figure);
      expect(within(wrapper).getByRole("table")).toBeVisible();
      expect(wrapper).not.toHaveClass("radar-chart__sr-only");
      expect(wrapper).not.toHaveAttribute("hidden");
      expect(within(figure).queryByRole("button")).toBeNull();
      // Visível, por isso os links da tabela ficam na ordem de tabulação.
      const links = within(wrapper).getAllByRole("link");
      expect(links).toHaveLength(2);
      links.forEach((a) => expect(a).not.toHaveAttribute("tabindex", "-1"));
    });

    it("com 3 a 12 itens a tabela fica só para leitores de ecrã, sem botão para a mostrar", () => {
      renderChart({ items: makeItems(12) });
      const figure = screen.getByRole("figure");
      const wrapper = tableWrapper(figure);
      expect(wrapper).toHaveClass("radar-chart__sr-only");
      expect(wrapper).not.toHaveAttribute("hidden");
      expect(within(wrapper).getByRole("table")).toBeInTheDocument();
      expect(within(figure).queryByRole("button")).toBeNull();
    });
  });

  describe("2.1.1 / 2.4.3 teclado com roving tabindex", () => {
    it("com 100 itens há um único ponto na ordem de tabulação", () => {
      renderChart({ items: makeItems(100) });
      const figure = screen.getByRole("figure");
      const all = points(figure);
      expect(all).toHaveLength(100);
      expect(all.filter((p) => p.getAttribute("tabindex") === "0")).toHaveLength(1);
      expect(all.filter((p) => p.getAttribute("tabindex") === "-1")).toHaveLength(99);
      // Acima de maxVisibleLabels (12) as etiquetas dos eixos não são desenhadas
      expect(figure.querySelector(".radar-chart__labels")).toBeNull();
    });

    it("setas, Home e End percorrem os pontos em ciclo e movem o tab stop", () => {
      renderChart({ items: makeItems(100) });
      const all = points(screen.getByRole("figure"));
      all[0].focus();
      fireEvent.keyDown(all[0], { key: "ArrowLeft" });
      expect(all[99]).toHaveFocus();
      expect(all[99]).toHaveAttribute("tabindex", "0");
      expect(all[0]).toHaveAttribute("tabindex", "-1");
      fireEvent.keyDown(all[99], { key: "ArrowRight" });
      expect(all[0]).toHaveFocus();
      fireEvent.keyDown(all[0], { key: "ArrowDown" });
      expect(all[1]).toHaveFocus();
      fireEvent.keyDown(all[1], { key: "ArrowUp" });
      expect(all[0]).toHaveFocus();
      fireEvent.keyDown(all[0], { key: "End" });
      expect(all[99]).toHaveFocus();
      fireEvent.keyDown(all[99], { key: "Home" });
      expect(all[0]).toHaveFocus();
    });

    it("o tooltip aparece no foco, é só visual (aria-hidden) e fecha com Escape sem perder o foco", () => {
      renderChart({ items: ITEMS });
      const figure = screen.getByRole("figure");
      const point = within(figure).getByRole("link", { name: "Diretório C: 9,1" });
      fireEvent.focus(point);
      const tooltip = figure.querySelector('[role="tooltip"]');
      expect(tooltip).not.toBeNull();
      expect(tooltip).toHaveTextContent("Diretório C");
      expect(tooltip).toHaveTextContent("9,1");
      // O nome do ponto já tem a mesma informação: o tooltip fica fora da árvore de acessibilidade.
      expect(tooltip).toHaveAttribute("aria-hidden", "true");
      expect(screen.queryByRole("tooltip")).toBeNull();
      expect(point).not.toHaveAttribute("aria-describedby");
      point.focus();
      fireEvent.keyDown(point, { key: "Escape" });
      expect(figure.querySelector('[role="tooltip"]')).toBeNull();
      expect(point).toHaveFocus();
    });
  });

  describe("estados (4.1.3)", () => {
    it("carregamento é role=status e erro/403 são role=alert, sem figura", () => {
      const { unmount } = renderChart({ loading: true, items: ITEMS });
      expect(screen.getByRole("status")).toHaveTextContent("RADAR_AVERAGES.loading");
      expect(screen.queryByRole("figure")).toBeNull();
      unmount();
      renderChart({ error: { response: { status: 403 } } });
      expect(screen.getByRole("alert")).toHaveTextContent("RADAR_AVERAGES.forbidden");
      expect(screen.queryByRole("figure")).toBeNull();
    });
  });

  describe("tabela recolhível com mais de 12 itens (2.4.3, 4.1.2)", () => {
    it("tem um botão com aria-expanded e aria-controls que mostra e esconde a tabela", () => {
      renderChart({ items: makeItems(13) });
      const figure = screen.getByRole("figure");
      const wrapper = tableWrapper(figure);
      const button = within(figure).getByRole("button", { name: "RADAR_AVERAGES.show_table" });
      expect(button).toHaveAttribute("type", "button");
      expect(button).toHaveAttribute("aria-expanded", "false");
      expect(button).toHaveAttribute("aria-controls", wrapper.id);
      expect(wrapper).not.toHaveClass("radar-chart__sr-only");
      expect(wrapper).toHaveAttribute("hidden");
      expect(within(figure).queryByRole("table")).toBeNull();

      fireEvent.click(button);
      expect(button).toHaveAttribute("aria-expanded", "true");
      expect(button).toHaveAccessibleName("RADAR_AVERAGES.hide_table");
      expect(wrapper).not.toHaveAttribute("hidden");
      expect(within(figure).getByRole("table")).toBeVisible();

      fireEvent.click(button);
      expect(button).toHaveAttribute("aria-expanded", "false");
      expect(button).toHaveAccessibleName("RADAR_AVERAGES.show_table");
      expect(wrapper).toHaveAttribute("hidden");
    });

    it("os links da tabela só são focáveis com a tabela aberta", () => {
      renderChart({ items: makeItems(100) });
      const figure = screen.getByRole("figure");
      const wrapper = tableWrapper(figure);
      // Fechada: o wrapper tem hidden (display: none), por isso nenhum link é alcançável por Tab.
      expect(wrapper).toHaveAttribute("hidden");
      const hiddenLinks = within(wrapper).getAllByRole("link", { hidden: true });
      expect(hiddenLinks).toHaveLength(100);
      hiddenLinks.forEach((a) => expect(a).not.toBeVisible());
      expect(within(wrapper).queryAllByRole("link")).toHaveLength(0);

      fireEvent.click(within(figure).getByRole("button", { name: "RADAR_AVERAGES.show_table" }));
      const links = within(wrapper).getAllByRole("link");
      expect(links).toHaveLength(100);
      links.forEach((a) => {
        expect(a).toBeVisible();
        expect(a).not.toHaveAttribute("tabindex", "-1");
      });
      expect(tabbable(wrapper)).toHaveLength(100);
    });
  });

  describe("defeitos corrigidos no DS 1.5.0", () => {
    // Bug 1 (DS, 2.4.3 / 2.4.7): os links da tabela visualmente escondida ficavam na ordem de tabulação.
    // No ecrã do sítio web cada página é um link, por isso o utilizador de teclado passava por N paragens
    // invisíveis depois do gráfico. Até 12 itens a tabela é sr-only e os links levam tabindex=-1; acima
    // disso a tabela recolhível fechada tem hidden (ver o describe anterior).
    it("Bug 1: a tabela escondida não acrescenta paragens de tabulação invisíveis", () => {
      renderChart({ items: makeItems(12) });
      const wrapper = tableWrapper(screen.getByRole("figure"));
      expect(wrapper).toHaveClass("radar-chart__sr-only");
      const links = within(wrapper).getAllByRole("link");
      expect(links).toHaveLength(12);
      links.forEach((a) => expect(a).toHaveAttribute("tabindex", "-1"));
      expect(tabbable(wrapper)).toHaveLength(0);
    });

    // Bug 5 (DS, 4.1.2 boa prática): o tooltip repetia o nome do ponto como descrição, por isso o
    // leitor de ecrã lia "Diretório C: 9,1" e logo a seguir "Diretório C 9,1".
    it("Bug 5: a descrição do ponto não repete o seu nome", () => {
      renderChart({ items: ITEMS });
      const point = within(screen.getByRole("figure")).getByRole("link", { name: "Diretório C: 9,1" });
      fireEvent.focus(point);
      const description = point.getAttribute("aria-describedby")
        ? document.getElementById(point.getAttribute("aria-describedby")).textContent
        : "";
      expect(description.replace(/\s|:/g, "")).not.toBe("DiretórioC9,1");
      expect(point).toHaveAccessibleDescription("");
    });
  });
});
