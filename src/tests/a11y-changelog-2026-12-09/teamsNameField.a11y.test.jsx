/**
 * T2/T3: o campo "Nome da equipa" em TeamsCreateForm deixou de estar desativado na edição
 * (arte-tester-acessibilidade), WCAG 2.2 AA: label (1.3.1, 2.5.3, 4.1.2) e erro (3.3.1).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import TeamsCreateForm from "../../pages/Teams/TeamsCreateForm";
import { api } from "../../config/api";
import { defeito } from "./helpers";

vi.mock("../../config/api", () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
vi.mock("../../context/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../../services/teams", async (importOriginal) => ({
  ...(await importOriginal()),
  renameTeam: vi.fn(),
  createTeam: vi.fn(),
  updateTeamMembers: vi.fn(),
  updateTeamWebsites: vi.fn(),
}));

const renderEdit = () =>
  render(
    <MemoryRouter initialEntries={["/dashboard/teams/edit/7"]}>
      <Routes>
        <Route path="/dashboard/teams/edit/:id" element={<TeamsCreateForm />} />
      </Routes>
    </MemoryRouter>
  );

const nameField = () => screen.getByPlaceholderText("Nome da equipa");

beforeEach(() => {
  vi.mocked(api.get).mockReset().mockImplementation(async (url) =>
    url.startsWith("/teams/")
      ? { data: { data: { id: 7, teamName: "Equipa A", websites: [], users: [] } } }
      : { data: { data: [] } }
  );
});

describe("T2/T3 a11y: nome da equipa na edição", () => {
  it("o campo está ativo, preenchido e focável na edição", async () => {
    renderEdit();
    await waitFor(() => expect(nameField()).toHaveValue("Equipa A"));
    expect(nameField()).toBeEnabled();
    nameField().focus();
    expect(nameField()).toHaveFocus();
    expect(screen.queryByText(/não pode ser alterado/)).toBeNull();
  });

  defeito("o label visível 'Nome da equipa' está associado ao campo (for/id)", async () => {
    renderEdit();
    await waitFor(() => expect(nameField()).toHaveValue("Equipa A"));
    // Hoje o Input do DS recebe id undefined: <label> sem for e o nome vem só do placeholder.
    expect(nameField().labels).toHaveLength(1);
    expect(screen.getByLabelText("Nome da equipa")).toBe(nameField());
  });

  it("acima de 200 caracteres a mensagem de erro aparece ao submeter", async () => {
    renderEdit();
    await waitFor(() => expect(nameField()).toHaveValue("Equipa A"));
    fireEvent.change(nameField(), { target: { value: "x".repeat(201) } });
    fireEvent.click(screen.getByRole("button", { name: "ADMIN_CONSOLE.update_and_exit" }));
    expect(await screen.findByText("O nome não pode exceder 200 caracteres")).toBeInTheDocument();
  });

  defeito("o erro fica ligado ao campo: aria-invalid e aria-describedby com a mensagem", async () => {
    renderEdit();
    await waitFor(() => expect(nameField()).toHaveValue("Equipa A"));
    fireEvent.change(nameField(), { target: { value: "x".repeat(201) } });
    fireEvent.click(screen.getByRole("button", { name: "ADMIN_CONSOLE.update_and_exit" }));
    await screen.findByText("O nome não pode exceder 200 caracteres");
    expect(nameField()).toHaveAttribute("aria-invalid", "true");
    expect(nameField()).toHaveAccessibleDescription("O nome não pode exceder 200 caracteres");
  });

  defeito("o erro desaparece quando o nome volta a ser válido (validação ao escrever)", async () => {
    renderEdit();
    await waitFor(() => expect(nameField()).toHaveValue("Equipa A"));
    fireEvent.change(nameField(), { target: { value: "x".repeat(201) } });
    fireEvent.click(screen.getByRole("button", { name: "ADMIN_CONSOLE.update_and_exit" }));
    await screen.findByText("O nome não pode exceder 200 caracteres");
    // O onChange próprio chama setValue sem shouldValidate e anula o mode "onChange".
    fireEvent.change(nameField(), { target: { value: "Equipa B" } });
    await waitFor(() => expect(screen.queryByText("O nome não pode exceder 200 caracteres")).toBeNull());
  });
});
