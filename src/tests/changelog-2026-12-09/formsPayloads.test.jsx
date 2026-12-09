/**
 * T2 e T3 (changelog API v2 2026-12-09), ao nível dos formulários:
 * - T2: editar instituição faz PATCH /institutions/:id sem id no corpo e o formulário fica com a
 *   instituição devolvida pelo PATCH.
 * - T3: equipas criadas só com { teamName }; PATCH /teams/:id { teamName } só quando o nome muda;
 *   selo e declaração do sítio web lidos de stampDate e declarationDate.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Routes } from "react-router-dom";
import { fireEvent, render, screen, waitFor } from "../utils/test-utils";

vi.mock("../../config/api", () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));
vi.mock("../../context/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../../i18n", () => ({ default: { t: (key) => key } }));
vi.mock("../../utils/navigation", async (importOriginal) => ({
  ...(await importOriginal()),
  extractNavigationContext: vi.fn(() => null),
}));
const mockNavigate = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return { ...actual, useNavigate: () => mockNavigate };
});

// Separadores do sítio web: mostram só os valores que o formulário preencheu.
vi.mock("../../pages/Websites/Tabs/acessiblityDeclaration", () => ({
  default: ({ watch }) => (
    <dl>
      <dt>declaração</dt>
      <dd data-testid="decl-level">{watch("compliance")}</dd>
      <dd data-testid="decl-date">{watch("accessibility_declaration_date")}</dd>
      <dt>selo</dt>
      <dd data-testid="stamp-level">{watch("type_seal")}</dd>
      <dd data-testid="stamp-date">{watch("usability_seal_date")}</dd>
    </dl>
  ),
}));
vi.mock("../../pages/Websites/Tabs/usuabilitySeal", () => ({ default: () => null }));
vi.mock("../../pages/Websites/Tabs/associations", () => ({ default: () => null }));

const { api } = await import("../../config/api");
const { default: EntitiesCreateForm } = await import("../../pages/Entities/EntitiesCreateForm");
const { default: TeamsCreateForm } = await import("../../pages/Teams/TeamsCreateForm");
const { default: WebSiteCreateForm } = await import("../../pages/Websites/WebSiteCreateForm");

const renderAt = (path, route, element) =>
  render(
    <Routes>
      <Route path={route} element={element} />
    </Routes>,
    { initialEntries: [path] }
  );

describe("T2: editar instituição", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.mocked(api.get).mockImplementation(async (url) => {
      if (url === "/institutions/12") return { status: 200, data: { data: { id: 12, shortName: "AMA", longName: "Agencia" } } };
      return { status: 200, data: { data: [] } };
    });
  });

  it("faz PATCH /institutions/12 sem institutionId no corpo e fica com os valores devolvidos", async () => {
    vi.mocked(api.patch).mockResolvedValue({
      status: 200,
      data: { data: { id: 12, shortName: "ARTE", longName: "Agencia Renovada" } },
    });
    renderAt("/dashboard/entities/edit/12", "/dashboard/entities/edit/:id", <EntitiesCreateForm />);
    const shortName = await screen.findByLabelText(/ENTITIES_PAGE.ADD.short_name_label/);
    await waitFor(() => expect(shortName).toHaveValue("AMA"));

    fireEvent.change(shortName, { target: { value: "ARTE" } });
    fireEvent.click(screen.getByRole("button", { name: "Atualizar e Sair" }));

    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    const [url, body] = vi.mocked(api.patch).mock.calls[0];
    expect(url).toBe("/institutions/12");
    expect(body).toEqual({ shortName: "ARTE", longName: "Agencia" });
    expect(body).not.toHaveProperty("institutionId");
    expect(await screen.findByText("Instituição atualizada com sucesso!")).toBeInTheDocument();
    // O formulário fica com o que o backend devolveu, não com o que foi enviado.
    await waitFor(() => expect(screen.getByLabelText(/ENTITIES_PAGE.ADD.long_name_label/)).toHaveValue("Agencia Renovada"));
    expect(screen.getByLabelText(/ENTITIES_PAGE.ADD.short_name_label/)).toHaveValue("ARTE");
  });
});

describe("T3: equipas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.get).mockImplementation(async (url) => {
      if (url === "/teams/5") return { status: 200, data: { data: { id: 5, teamName: "Equipa A", websites: [], users: [] } } };
      return { status: 200, data: { data: [] } };
    });
    vi.mocked(api.patch).mockResolvedValue({ status: 200, data: {} });
    vi.mocked(api.post).mockResolvedValue({ status: 201, data: { data: { id: 77 } } });
  });

  const teamNameInput = () => screen.getByPlaceholderText("Nome da equipa");

  it("criar equipa envia POST /teams só com { teamName }, sem userIds nem websiteIds", async () => {
    renderAt("/dashboard/teams/create", "/dashboard/teams/create", <TeamsCreateForm />);
    fireEvent.change(teamNameInput(), { target: { value: "Nova equipa" } });
    fireEvent.click(screen.getByRole("button", { name: "ADMIN_CONSOLE.save_and_exit" }));

    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledWith("/teams", { teamName: "Nova equipa" });
    // Sem associações escolhidas não há PATCH de websites/members.
    expect(api.patch).not.toHaveBeenCalled();
  });

  it("editar sem mudar o nome não faz PATCH /teams/:id", async () => {
    renderAt("/dashboard/teams/edit/5", "/dashboard/teams/edit/:id", <TeamsCreateForm />);
    await waitFor(() => expect(teamNameInput()).toHaveValue("Equipa A"));
    fireEvent.click(screen.getByRole("button", { name: "ADMIN_CONSOLE.update_and_exit" }));

    expect(await screen.findByText("Equipa atualizada com sucesso!")).toBeInTheDocument();
    expect(vi.mocked(api.patch).mock.calls.filter(([url]) => url === "/teams/5")).toHaveLength(0);
    expect(api.post).not.toHaveBeenCalled();
  });

  it("editar com nome novo faz PATCH /teams/5 { teamName } e o campo está ativo", async () => {
    renderAt("/dashboard/teams/edit/5", "/dashboard/teams/edit/:id", <TeamsCreateForm />);
    await waitFor(() => expect(teamNameInput()).toHaveValue("Equipa A"));
    expect(teamNameInput()).toBeEnabled();

    fireEvent.change(teamNameInput(), { target: { value: "Equipa B" } });
    fireEvent.click(screen.getByRole("button", { name: "ADMIN_CONSOLE.update_and_exit" }));

    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/teams/5", { teamName: "Equipa B" }));
    expect(vi.mocked(api.patch).mock.calls.filter(([url]) => url === "/teams/5")).toHaveLength(1);
  });

  it("um 409 ao renomear mostra que o nome já existe", async () => {
    vi.mocked(api.patch).mockRejectedValue({ response: { status: 409 } });
    renderAt("/dashboard/teams/edit/5", "/dashboard/teams/edit/:id", <TeamsCreateForm />);
    await waitFor(() => expect(teamNameInput()).toHaveValue("Equipa A"));
    fireEvent.change(teamNameInput(), { target: { value: "Repetida" } });
    fireEvent.click(screen.getByRole("button", { name: "ADMIN_CONSOLE.update_and_exit" }));
    expect(await screen.findByText("Já existe uma equipa com este nome.")).toBeInTheDocument();
  });
});

describe("T3: selo e declaração do sítio web", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.get).mockImplementation(async (url) => {
      if (url === "/websites/12") {
        return { status: 200, data: { data: { id: 12, title: "Exemplo", baseUrl: "https://www.exemplo.pt", institutionId: null } } };
      }
      if (url === "/websites/12/stamp") {
        return {
          status: 200,
          data: { data: { id: 1, websiteId: 12, stamp: "gold", stampDate: "2026-03-01", createdAt: "2025-01-01", updatedAt: "2026-12-01" } },
        };
      }
      if (url === "/websites/12/declaration") {
        return {
          status: 200,
          data: { data: { id: 2, websiteId: 12, declaration: "full", declarationDate: "2026-04-15", createdAt: "2025-01-01", updatedAt: "2026-12-02" } },
        };
      }
      return { status: 200, data: { data: [] } };
    });
  });

  it("preenche as datas com stampDate e declarationDate e não com updatedAt", async () => {
    renderAt("/dashboard/websites/edit/12", "/dashboard/websites/edit/:id", <WebSiteCreateForm />);
    await waitFor(() => expect(screen.getByTestId("stamp-date")).toHaveTextContent("2026-03-01"));
    expect(screen.getByTestId("stamp-level")).toHaveTextContent("gold");
    expect(screen.getByTestId("decl-date")).toHaveTextContent("2026-04-15");
    expect(screen.getByTestId("decl-level")).toHaveTextContent("full");
  });
});
