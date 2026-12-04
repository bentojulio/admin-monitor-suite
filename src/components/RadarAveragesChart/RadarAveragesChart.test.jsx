import { describe, it, expect } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { RadarAveragesChart } from "./index";

const makeItems = (n) =>
  Array.from({ length: n }, (_, i) => ({
    key: `d${i + 1}`,
    label: `Diretório ${i + 1}`,
    value: 1 + (i % 10),
    href: `/dashboard/directories/${i + 1}`,
  }));

const ITEMS = [
  { key: "d1", label: "Diretório A", value: 7.4, href: "/dashboard/directories/1" },
  { key: "d2", label: "Diretório B", value: 5, href: "/dashboard/directories/2" },
  { key: "d3", label: "Diretório C", value: 9.1, href: "/dashboard/directories/3" },
];

// MemoryRouter (sem data router): o createMemoryRouter cria Request com AbortSignal, que o jsdom não suporta.
function LocationProbe() {
  const location = useLocation();
  return <span data-testid="pathname">{location.pathname}</span>;
}

function renderChart(props = {}) {
  render(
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
        <Route path="/dashboard/directories/:id" element={<h1>detalhe do diretório</h1>} />
      </Routes>
      <LocationProbe />
    </MemoryRouter>
  );
}

describe("RadarAveragesChart", () => {
  it("shows the loading state", () => {
    renderChart({ loading: true, items: ITEMS });
    expect(screen.getByRole("status")).toHaveTextContent("RADAR_AVERAGES.loading");
    expect(screen.queryByRole("figure")).not.toBeInTheDocument();
  });

  it("announces a generic error", () => {
    renderChart({ error: new Error("boom") });
    expect(screen.getByRole("alert")).toHaveTextContent("RADAR_AVERAGES.error");
  });

  it("announces a permission error on 403", () => {
    renderChart({ error: { response: { status: 403 } } });
    expect(screen.getByRole("alert")).toHaveTextContent("RADAR_AVERAGES.forbidden");
  });

  it("renders the DS RadarChart with title, headers and formatted values", () => {
    renderChart({ items: ITEMS });
    const figure = screen.getByRole("figure", { name: "Média da nota por diretoria" });
    expect(figure).toHaveClass("radar-chart", "light");
    expect(figure.querySelector("polygon.radar-chart__area")).not.toBeNull();
    expect(figure.querySelector("canvas")).toBeNull();

    const table = within(figure).getByRole("table");
    expect(within(table).getByRole("columnheader", { name: "Diretório" })).toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: "RADAR_AVERAGES.average_column" })).toBeInTheDocument();
    // Bug 6: a caption é só o título; a escala já vem no título e não se repete.
    expect(table.querySelector("caption").textContent).toBe("Média da nota por diretoria");
    // pt: uma casa decimal com vírgula, mesmo para valores inteiros.
    expect(within(table).getByText("7,4")).toBeInTheDocument();
    expect(within(table).getByText("5,0")).toBeInTheDocument();
    expect(screen.getByText("RADAR_AVERAGES.keyboard_hint")).toBeInTheDocument();
  });

  it("uses the dark theme", () => {
    renderChart({ items: ITEMS, theme: "dark" });
    expect(screen.getByRole("figure")).toHaveClass("radar-chart", "dark");
  });

  it("links table rows and chart points to the internal route under the basename", () => {
    renderChart({ items: ITEMS });
    const figure = screen.getByRole("figure");
    const rowLink = within(within(figure).getByRole("table")).getByRole("link", { name: "Diretório A" });
    expect(rowLink).toHaveAttribute("href", "/ams/dashboard/directories/1");
    const point = figure.querySelector('a.radar-chart__point[aria-label^="Diretório B"]');
    expect(point).toHaveAttribute("href", "/ams/dashboard/directories/2");
  });

  it("keeps a single /ams prefix in every href, also in the expanded collapsible table", () => {
    renderChart({ items: makeItems(15) });
    const figure = screen.getByRole("figure");
    fireEvent.click(within(figure).getByRole("button", { name: "RADAR_AVERAGES.show_table" }));
    const links = within(within(figure).getByRole("table")).getAllByRole("link");
    expect(links).toHaveLength(15);
    links.forEach((a, i) => expect(a).toHaveAttribute("href", `/ams/dashboard/directories/${i + 1}`));
    const pointHrefs = [...figure.querySelectorAll("a.radar-chart__point")].map((a) => a.getAttribute("href"));
    expect(pointHrefs).toHaveLength(15);
    pointHrefs.forEach((href, i) => expect(href).toBe(`/ams/dashboard/directories/${i + 1}`));
    [...links.map((a) => a.getAttribute("href")), ...pointHrefs].forEach((href) =>
      expect(href).not.toMatch(/^\/ams\/ams\//)
    );
  });

  it("navigates with the router from the expanded collapsible table", async () => {
    renderChart({ items: makeItems(15) });
    fireEvent.click(screen.getByRole("button", { name: "RADAR_AVERAGES.show_table" }));
    fireEvent.click(within(screen.getByRole("table")).getByRole("link", { name: "Diretório 14" }), { button: 0 });
    expect(await screen.findByRole("heading", { name: "detalhe do diretório" })).toBeInTheDocument();
    expect(screen.getByTestId("pathname")).toHaveTextContent("/dashboard/directories/14");
  });

  it("uses the i18n labels for the data table toggle", () => {
    renderChart({ items: makeItems(13) });
    const button = screen.getByRole("button", { name: "RADAR_AVERAGES.show_table" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button);
    expect(button).toHaveAccessibleName("RADAR_AVERAGES.hide_table");
    expect(button).toHaveAttribute("aria-expanded", "true");
  });

  it("navigates with the router when a chart point is clicked", async () => {
    renderChart({ items: ITEMS });
    const point = screen.getByRole("figure").querySelector('a.radar-chart__point[aria-label^="Diretório C"]');
    fireEvent.click(point, { button: 0 });
    expect(await screen.findByRole("heading", { name: "detalhe do diretório" })).toBeInTheDocument();
    expect(screen.getByTestId("pathname")).toHaveTextContent("/dashboard/directories/3");
  });

  it("navigates with the router when a table link is clicked", async () => {
    renderChart({ items: ITEMS });
    fireEvent.click(within(screen.getByRole("table")).getByRole("link", { name: "Diretório A" }), { button: 0 });
    expect(await screen.findByRole("heading", { name: "detalhe do diretório" })).toBeInTheDocument();
    expect(screen.getByTestId("pathname")).toHaveTextContent("/dashboard/directories/1");
  });

  it("shows the too-few-items text and the table when there are fewer than 3 items", () => {
    renderChart({ items: ITEMS.slice(0, 2) });
    const figure = screen.getByRole("figure");
    expect(within(figure).getByText("RADAR_AVERAGES.too_few_axes")).toBeInTheDocument();
    expect(figure.querySelector("polygon")).toBeNull();
    expect(within(figure).getByRole("table")).toBeInTheDocument();
  });

  it("shows the empty text when there are no items", () => {
    renderChart({ items: [] });
    const figure = screen.getByRole("figure");
    expect(within(figure).getByText("RADAR_AVERAGES.empty")).toBeInTheDocument();
    expect(figure.querySelector("polygon")).toBeNull();
  });
});
