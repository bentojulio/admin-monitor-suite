/**
 * D2: nas listas de categorias, diretórios e entidades, "eliminar páginas" pede confirmação,
 * envia só os ids dos itens selecionados (em Diretórios eram enviados os objetos da linha),
 * mostra o relatório com o role certo e refresca a lista.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../config/api", () => ({
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn(), put: vi.fn(), patch: vi.fn() },
}));
vi.mock("../context/AuthContext", () => ({
  usePermissions: () => ({ canCreate: true, canEdit: true, canDelete: true, canView: true }),
  useAuth: () => ({ user: { id: 1, role: "admin" }, isAuthenticated: true }),
}));
vi.mock("../context/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../services/pages", async (importOriginal) => ({
  ...(await importOriginal()),
  deletePagesOfContainers: vi.fn(),
}));

const { api } = await import("../config/api");
const { deletePagesOfContainers } = await import("../services/pages");

const row = { id: 7, name: "Linha 7", shortName: "s7", longName: "l7", createdAt: "2026-01-01T00:00:00.000Z" };

const LISTS = [
  { name: "Categories", kind: "tag", endpoint: "/tags", button: "CATEGORIES_PAGE.LIST.delete_pages", load: () => import("../pages/Categories/index.jsx") },
  { name: "Directories", kind: "directory", endpoint: "/directories", button: "DIRECTORIES_PAGE.LIST.delete_page", load: () => import("../pages/Directories/index.jsx") },
  { name: "Entities", kind: "institution", endpoint: "/institutions/", button: "ENTITIES_PAGE.LIST.delete_pages", load: () => import("../pages/Entities/index.jsx") },
];

const listCalls = (endpoint) => api.get.mock.calls.filter(([url]) => url.split("?")[0] === endpoint);

beforeEach(() => {
  api.get.mockReset();
  api.get.mockResolvedValue({ status: 200, data: { data: [row], pagination: { totalItems: 1 } } });
  deletePagesOfContainers.mockReset();
});

describe.each(LISTS)("eliminar páginas em $name", ({ kind, endpoint, button, load }) => {
  const renderAndSelect = async () => {
    const { default: Page } = await load();
    render(
      <MemoryRouter>
        <Page />
      </MemoryRouter>
    );
    await waitFor(() => expect(listCalls(endpoint).length).toBeGreaterThan(0), { timeout: 2000 });
    await waitFor(() => expect(screen.getAllByRole("checkbox").length).toBeGreaterThan(0));
    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[checkboxes.length - 1]);
    await waitFor(() => expect(screen.getByRole("button", { name: button })).toBeEnabled());
  };

  it("confirma, envia os ids e anuncia o sucesso com role=status", async () => {
    deletePagesOfContainers.mockResolvedValue({
      total: 2,
      succeeded: [{ websiteId: 1, pages: 3 }, { websiteId: 2, pages: 1 }],
      failed: [],
      pagesRemoved: 4,
      containers: { kind, total: 1, succeeded: [7], failed: [] },
    });
    await renderAndSelect();

    fireEvent.click(screen.getByRole("button", { name: button }));
    expect(deletePagesOfContainers).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(`PAGES_DELETE.confirm_${kind}`)).toBeInTheDocument();
    expect(within(dialog).getByText("PAGES_DELETE.confirm_explanation")).toBeInTheDocument();

    const callsBefore = listCalls(endpoint).length;
    fireEvent.click(within(dialog).getByRole("button", { name: "PAGES_DELETE.confirm" }));

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("PAGES_DELETE.success"));
    expect(deletePagesOfContainers).toHaveBeenCalledTimes(1);
    expect(deletePagesOfContainers).toHaveBeenCalledWith(kind, [7]);
    expect(listCalls(endpoint).length).toBeGreaterThan(callsBefore);
  });

  it("anuncia a falha parcial com role=alert e refresca a lista", async () => {
    deletePagesOfContainers.mockResolvedValue({
      total: 1,
      succeeded: [],
      failed: [{ websiteId: 1, error: new Error("x") }],
      pagesRemoved: 0,
      containers: { kind, total: 2, succeeded: [8], failed: [{ id: 7, error: new Error("x") }] },
    });
    await renderAndSelect();

    fireEvent.click(screen.getByRole("button", { name: button }));
    const dialog = await screen.findByRole("dialog");
    const callsBefore = listCalls(endpoint).length;
    fireEvent.click(within(dialog).getByRole("button", { name: "PAGES_DELETE.confirm" }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(`PAGES_DELETE.partial_${kind}`));
    expect(listCalls(endpoint).length).toBeGreaterThan(callsBefore);
  });

  it("cancelar não elimina nada", async () => {
    await renderAndSelect();
    fireEvent.click(screen.getByRole("button", { name: button }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "PAGES_DELETE.cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(deletePagesOfContainers).not.toHaveBeenCalled();
  });
});
