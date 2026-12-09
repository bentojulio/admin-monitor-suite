/**
 * T4 (changelog API v2 2026-12-09): fluxo completo do upload de relatórios da extensão,
 * validado pelo arte-tester-funcional. Ao contrário de EvaluationUploads.test.jsx, aqui os
 * serviços são os reais: o axios responde por um adapter falso e o PUT ao S3 por um fetch falso.
 *
 * Contrato:
 *  1. POST /v2/evaluations/website/:w/page/:p/uploads (Idempotency-Key, uma por ficheiro) -> 201 { uploadId, url }
 *  2. PUT {url} sem Authorization, Content-Type: application/json, corpo = ficheiro (máx. 15 MB)
 *  3. POST .../uploads/:uploadId/complete -> 202 { uploadId, status, ... }; 400 com mensagem do backend
 *  4. GET .../uploads -> lista; evento SSE evaluation-upload:finished
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { api } from "../../config/api";
import EvaluationUploads from "../../pages/Pages/components/EvaluationUploads";
import { MAX_UPLOAD_BYTES, uploadEvaluationFile } from "../../services/evaluationUploads";
import { handleUploadEvent } from "../../utils/evaluationUploadEvents";

vi.mock("../../context/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../../i18n", () => ({ default: { t: (key) => key } }));

const BASE = "/evaluations/website/3/page/9/uploads";
const jsonFile = (name = "r.json", content = '{"a":1}') => new File([content], name, { type: "application/json" });
const bigJsonFile = (name = "grande.json") => {
  const f = jsonFile(name);
  Object.defineProperty(f, "size", { value: MAX_UPLOAD_BYTES + 1 });
  return f;
};

let requests;
let reply;
let originalAdapter;
let fetchMock;

const installHttp = () => {
  requests = [];
  originalAdapter = api.defaults.adapter;
  api.defaults.adapter = async (config) => {
    requests.push(config);
    const { data, status } = reply(config);
    if (status >= 400) {
      const error = new Error(`HTTP ${status}`);
      error.response = { status, data };
      throw error;
    }
    return { data, status, statusText: "OK", headers: {}, config };
  };
  fetchMock = vi.fn(async () => ({ ok: true, status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
};

const restoreHttp = () => {
  api.defaults.adapter = originalAdapter;
  vi.unstubAllGlobals();
  localStorage.removeItem("@AMS:token");
};

// Servidor falso: cada POST de criação devolve um uploadId novo; complete responde 202.
const fakeServer = ({ list = [], complete } = {}) => {
  let n = 0;
  return (config) => {
    if (config.method === "get" && config.url === BASE) return { data: list, status: 200 };
    if (config.method === "post" && config.url === BASE) {
      n += 1;
      return { data: { uploadId: `u${n}`, url: `https://s3.example/put/u${n}?sig=1` }, status: 201 };
    }
    const match = config.method === "post" && config.url.match(/\/uploads\/(u\d+)\/complete$/);
    if (match) return complete ? complete(match[1]) : { data: { uploadId: match[1], status: "PENDING" }, status: 202 };
    return { data: {}, status: 404 };
  };
};

const createCalls = () => requests.filter((r) => r.method === "post" && r.url === BASE);
const completeCalls = () => requests.filter((r) => r.method === "post" && r.url.endsWith("/complete"));
const listCalls = () => requests.filter((r) => r.method === "get" && r.url === BASE);
const pick = (files) => fireEvent.change(screen.getByLabelText("EVALUATION_UPLOADS.file_label"), { target: { files } });
const send = () => fireEvent.click(screen.getByRole("button", { name: "EVALUATION_UPLOADS.send_button" }));
const alertRegion = () => screen.getAllByRole("alert").find((el) => el.tagName === "DIV");

describe("T4 serviços: os três passos do upload", () => {
  beforeEach(() => {
    installHttp();
    localStorage.setItem("@AMS:token", "token-secreto");
  });
  afterEach(restoreHttp);

  it("POST com Idempotency-Key, PUT ao url devolvido sem Authorization (fetch global) e POST complete com 202", async () => {
    reply = fakeServer();
    const file = jsonFile();

    const result = await uploadEvaluationFile(3, 9, file);

    expect(result).toEqual({ uploadId: "u1", status: "PENDING" });
    expect(requests.map((r) => [r.method, r.url])).toEqual([
      ["post", BASE],
      ["post", `${BASE}/u1/complete`],
    ]);
    expect(requests[0].headers["Idempotency-Key"]).toEqual(expect.any(String));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://s3.example/put/u1?sig=1");
    expect(init.method).toBe("PUT");
    expect(init.body).toBe(file);
    const headerNames = Object.keys(init.headers).map((h) => h.toLowerCase());
    expect(headerNames).toEqual(["content-type"]);
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(JSON.stringify(init)).not.toContain("token-secreto");
  });

  it("cada ficheiro leva uma Idempotency-Key diferente", async () => {
    reply = fakeServer();
    await uploadEvaluationFile(3, 9, jsonFile("a.json"));
    await uploadEvaluationFile(3, 9, jsonFile("b.json"));
    const keys = createCalls().map((r) => r.headers["Idempotency-Key"]);
    expect(keys).toHaveLength(2);
    expect(keys[0]).not.toBe(keys[1]);
  });

  it("se o PUT falhar, não confirma o upload", async () => {
    reply = fakeServer();
    fetchMock.mockResolvedValueOnce({ ok: false, status: 403 });
    await expect(uploadEvaluationFile(3, 9, jsonFile())).rejects.toMatchObject({ uploadStatus: 403 });
    expect(completeCalls()).toHaveLength(0);
  });
});

describe("T4 ecrã: EvaluationUploads com os serviços reais", () => {
  beforeEach(installHttp);
  afterEach(restoreHttp);

  it("envia vários ficheiros, um fluxo completo por ficheiro, com chaves distintas, e volta a pedir a lista", async () => {
    reply = fakeServer();
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");

    pick([jsonFile("a.json"), jsonFile("b.json"), jsonFile("c.json")]);
    send();

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("EVALUATION_UPLOADS.sent"));
    expect(createCalls()).toHaveLength(3);
    expect(new Set(createCalls().map((r) => r.headers["Idempotency-Key"])).size).toBe(3);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "https://s3.example/put/u1?sig=1",
      "https://s3.example/put/u2?sig=1",
      "https://s3.example/put/u3?sig=1",
    ]);
    expect(completeCalls().map((r) => r.url)).toEqual([`${BASE}/u1/complete`, `${BASE}/u2/complete`, `${BASE}/u3/complete`]);
    await waitFor(() => expect(listCalls()).toHaveLength(2));
    expect(alertRegion()).toHaveTextContent("");
  });

  it("um 400 no complete mostra a mensagem do backend com o nome do ficheiro", async () => {
    reply = fakeServer({
      complete: () => ({ data: { statusCode: 400, message: "O relatório não corresponde a esta página" }, status: 400 }),
    });
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");

    pick([jsonFile("x.json")]);
    send();

    await waitFor(() => expect(alertRegion()).toHaveTextContent("x.json: O relatório não corresponde a esta página"));
    expect(screen.getByRole("status")).not.toHaveTextContent("EVALUATION_UPLOADS.sent");
  });

  it("recusa no cliente um ficheiro acima de 15 MB, sem nenhum pedido de upload", async () => {
    reply = fakeServer();
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");

    pick([bigJsonFile()]);
    const input = screen.getByLabelText("EVALUATION_UPLOADS.file_label");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription(/grande\.json: EVALUATION_UPLOADS\.errors\.too_large/);

    send();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(createCalls()).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("aceita um ficheiro com exatamente 15 MB", async () => {
    reply = fakeServer();
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");
    const limit = jsonFile("limite.json");
    Object.defineProperty(limit, "size", { value: MAX_UPLOAD_BYTES });
    pick([limit]);
    send();
    await waitFor(() => expect(completeCalls()).toHaveLength(1));
  });

  it("um ficheiro grande no meio de vários bloqueia o envio de todos", async () => {
    reply = fakeServer();
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");
    pick([jsonFile("a.json"), bigJsonFile("b.json")]);
    send();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(createCalls()).toHaveLength(0);
  });

  it("lista os uploads com os estados PENDING, PROCESSING, COMPLETED e FAILED, a mensagem de erro e a avaliação", async () => {
    reply = fakeServer({
      list: [
        { uploadId: "a", status: "PENDING", errorMessage: null, evaluationId: null, createdAt: "2026-12-09T10:00:00Z" },
        { uploadId: "b", status: "PROCESSING", errorMessage: null, evaluationId: null, createdAt: "2026-12-09T09:00:00Z" },
        { uploadId: "c", status: "COMPLETED", errorMessage: null, evaluationId: 321, createdAt: "2026-12-09T08:00:00Z" },
        { uploadId: "d", status: "FAILED", errorMessage: "JSON inválido", evaluationId: null, createdAt: "2026-12-09T07:00:00Z" },
      ],
    });
    render(<EvaluationUploads websiteId={3} pageId={9} />);

    const table = await screen.findByRole("table", { name: "EVALUATION_UPLOADS.list_caption" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(4);
    expect(rows.map((row) => within(row).getAllByRole("cell")[1].textContent)).toEqual([
      "EVALUATION_UPLOADS.status.PENDING",
      "EVALUATION_UPLOADS.status.PROCESSING",
      "EVALUATION_UPLOADS.status.COMPLETED",
      "EVALUATION_UPLOADS.status.FAILED",
    ]);
    expect(within(rows[2]).getByText("321")).toBeInTheDocument();
    expect(within(rows[3]).getByText("JSON inválido")).toBeInTheDocument();
    expect(listCalls()).toHaveLength(1);
  });

  it("evaluation-upload:finished FAILED atualiza a linha, anuncia o motivo e não recarrega as avaliações", async () => {
    const onCompleted = vi.fn();
    const processing = { uploadId: "u7", status: "PROCESSING", errorMessage: null, evaluationId: null, createdAt: "2026-12-09T10:00:00Z" };
    reply = fakeServer({ list: [processing] });
    render(<EvaluationUploads websiteId={3} pageId={9} onCompleted={onCompleted} />);
    await screen.findByText("EVALUATION_UPLOADS.status.PROCESSING");

    reply = fakeServer({ list: [{ ...processing, status: "FAILED", errorMessage: "Relatório corrompido" }] });
    act(() => {
      handleUploadEvent({ event: "evaluation-upload:finished", uploadId: "u7", pageId: 9, status: "FAILED", errorMessage: "Relatório corrompido", evaluationId: null });
    });

    expect(await screen.findByText("EVALUATION_UPLOADS.status.FAILED")).toBeInTheDocument();
    expect(alertRegion()).toHaveTextContent("EVALUATION_UPLOADS.live_failed");
    expect(screen.getByText("Relatório corrompido")).toBeInTheDocument();
    await waitFor(() => expect(listCalls()).toHaveLength(2));
    expect(onCompleted).not.toHaveBeenCalled();
  });

  it("evaluation-upload:finished COMPLETED volta a pedir a lista e recarrega as avaliações", async () => {
    const onCompleted = vi.fn();
    reply = fakeServer({ list: [] });
    render(<EvaluationUploads websiteId={3} pageId={9} onCompleted={onCompleted} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");

    // O evento chega antes de o upload aparecer na lista: a lista é pedida de novo.
    reply = fakeServer({ list: [{ uploadId: "u8", status: "COMPLETED", errorMessage: null, evaluationId: 77, createdAt: "2026-12-09T10:00:00Z" }] });
    act(() => {
      handleUploadEvent({ event: "evaluation-upload:finished", uploadId: "u8", pageId: "9", status: "COMPLETED", errorMessage: null, evaluationId: 77 });
    });

    expect(await screen.findByText("EVALUATION_UPLOADS.status.COMPLETED")).toBeInTheDocument();
    expect(onCompleted).toHaveBeenCalledTimes(1);
    expect(listCalls()).toHaveLength(2);
  });

  it("se o complete já devolver COMPLETED, recarrega as avaliações no fim do envio", async () => {
    const onCompleted = vi.fn();
    reply = fakeServer({ complete: (id) => ({ data: { uploadId: id, status: "COMPLETED", evaluationId: 5 }, status: 202 }) });
    render(<EvaluationUploads websiteId={3} pageId={9} onCompleted={onCompleted} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");
    pick([jsonFile()]);
    send();
    await waitFor(() => expect(onCompleted).toHaveBeenCalledTimes(1));
  });
});

describe("T4 defeito: reenvio depois de uma falha parcial", () => {
  beforeEach(installHttp);
  afterEach(restoreHttp);

  // Defeito T4-D1 (arte-tester-funcional): depois de um envio com falhas, a seleção mantém os
  // ficheiros que já foram enviados com sucesso; ao carregar outra vez em Enviar, esses ficheiros
  // são enviados de novo com uma Idempotency-Key nova, o que cria uploads (e avaliações) duplicados.
  // Fica it.fails até a correção chegar.
  it.fails("ao reenviar, só os ficheiros que falharam voltam a ser enviados", async () => {
    let completes = 0;
    reply = fakeServer({
      complete: (id) => {
        completes += 1;
        return completes === 2
          ? { data: { message: "Relatório inválido" }, status: 400 }
          : { data: { uploadId: id, status: "PENDING" }, status: 202 };
      },
    });
    render(<EvaluationUploads websiteId={3} pageId={9} />);
    await screen.findByText("EVALUATION_UPLOADS.list_empty");

    pick([jsonFile("ok.json"), jsonFile("falha.json")]);
    send();
    await waitFor(() => expect(alertRegion()).toHaveTextContent("falha.json: Relatório inválido"));
    expect(createCalls()).toHaveLength(2);

    send();
    await waitFor(() => expect(completeCalls()).toHaveLength(3));
    // Esperado: só falha.json é reenviado (3 criações no total). Obtido: 4, ok.json vai outra vez.
    expect(createCalls()).toHaveLength(3);
  });
});
