/**
 * T4: a secção de upload em ViewPages só aparece a quem pode editar e, quando um upload
 * termina COMPLETED, as avaliações da página voltam a ser pedidas.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { render } from "../utils/test-utils";

let permissions = { canView: true, canCreate: true, canEdit: true, canDelete: true };

vi.mock("../../config/api", () => ({ api: { get: vi.fn(), post: vi.fn() } }));
vi.mock("../../context/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../../i18n", () => ({ default: { t: (key) => key } }));
vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ authorizationLevel: "editor" }),
  usePermissions: () => permissions,
}));

const { api } = await import("../../config/api");
const { default: ViewPages } = await import("../../pages/Pages/ViewPages");
const { handleUploadEvent } = await import("../../utils/evaluationUploadEvents");

const PAGE_URL = "https://www.exemplo.pt/servicos";
const evaluationCalls = () =>
  vi.mocked(api.get).mock.calls.filter(([url]) => url.startsWith("/evaluations/website/3/page/9?"));
const uploadListCalls = () =>
  vi.mocked(api.get).mock.calls.filter(([url]) => url === "/evaluations/website/3/page/9/uploads");

const renderPage = () =>
  render(
    <Routes>
      <Route path="/dashboard/pages/view/:pageUrl" element={<ViewPages />} />
    </Routes>,
    { initialEntries: [`/dashboard/pages/view/${encodeURIComponent(PAGE_URL)}`] }
  );

describe("ViewPages: upload de relatórios (T4)", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(api.get).mockReset().mockImplementation(async (url) => {
      if (url.startsWith("/pages?")) return { data: { data: [{ id: 9, websiteId: 3, url: PAGE_URL }] } };
      if (url.endsWith("/uploads")) return { data: [] };
      if (url.startsWith("/evaluations/website/3/page/9?")) return { data: { data: { data: [] } } };
      return { data: { data: [] } };
    });
  });

  it("com canEdit mostra a secção e pede a lista de uploads da página aberta", async () => {
    permissions = { canView: true, canCreate: true, canEdit: true, canDelete: true };
    renderPage();
    expect(await screen.findByRole("heading", { name: "EVALUATION_UPLOADS.title" })).toBeInTheDocument();
    await waitFor(() => expect(uploadListCalls()).toHaveLength(1));
  });

  it("sem canEdit não mostra a secção nem pede a lista de uploads", async () => {
    permissions = { canView: true, canCreate: false, canEdit: false, canDelete: false };
    renderPage();
    await waitFor(() => expect(evaluationCalls()).toHaveLength(1));
    expect(screen.queryByRole("heading", { name: "EVALUATION_UPLOADS.title" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("EVALUATION_UPLOADS.file_label")).not.toBeInTheDocument();
    expect(uploadListCalls()).toHaveLength(0);
  });

  it("um upload COMPLETED desta página volta a pedir as avaliações", async () => {
    permissions = { canView: true, canCreate: true, canEdit: true, canDelete: true };
    renderPage();
    await screen.findByRole("heading", { name: "EVALUATION_UPLOADS.title" });
    await waitFor(() => expect(evaluationCalls()).toHaveLength(1));

    act(() => {
      handleUploadEvent({ event: "evaluation-upload:finished", uploadId: "u1", pageId: 9, status: "COMPLETED", errorMessage: null, evaluationId: 10 });
    });

    await waitFor(() => expect(evaluationCalls()).toHaveLength(2));
  });
});
