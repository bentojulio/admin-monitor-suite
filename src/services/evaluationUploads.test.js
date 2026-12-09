import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../config/api";
import {
  MAX_UPLOAD_BYTES,
  completeUpload,
  createUpload,
  getUploadErrorMessage,
  listUploads,
  newIdempotencyKey,
  putUploadFile,
  uploadEvaluationFile,
  validateUploadFile,
} from "./evaluationUploads";

// T4 (changelog API v2 2026-12-09): upload de relatórios da extensão por página.
const BASE = "/evaluations/website/3/page/9/uploads";
const jsonFile = (content = '{"a":1}', name = "relatorio.json") => new File([content], name, { type: "application/json" });

describe("services/evaluationUploads", () => {
  let originalAdapter;
  let requests;
  let reply;

  beforeEach(() => {
    requests = [];
    reply = () => ({ data: {}, status: 200 });
    originalAdapter = api.defaults.adapter;
    localStorage.setItem("@AMS:token", "tok");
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
  });

  afterEach(() => {
    api.defaults.adapter = originalAdapter;
    localStorage.removeItem("@AMS:token");
  });

  it("valida o ficheiro no cliente: .json, não vazio e até 15 MB", () => {
    expect(validateUploadFile(jsonFile())).toBeNull();
    expect(validateUploadFile(undefined)).toBe("EVALUATION_UPLOADS.errors.no_file");
    expect(validateUploadFile(new File(["x"], "a.txt", { type: "text/plain" }))).toBe("EVALUATION_UPLOADS.errors.not_json");
    expect(validateUploadFile(jsonFile(""))).toBe("EVALUATION_UPLOADS.errors.empty");
    expect(validateUploadFile({ name: "grande.json", size: MAX_UPLOAD_BYTES + 1 })).toBe("EVALUATION_UPLOADS.errors.too_large");
    expect(validateUploadFile({ name: "limite.json", size: MAX_UPLOAD_BYTES })).toBeNull();
  });

  it("cria o upload com POST {base} e o header Idempotency-Key", async () => {
    reply = () => ({ data: { uploadId: "u1", url: "https://s3.example/put" }, status: 201 });

    await expect(createUpload(3, 9, { idempotencyKey: "k-1" })).resolves.toEqual({ uploadId: "u1", url: "https://s3.example/put" });
    expect(requests[0].method).toBe("post");
    expect(requests[0].url).toBe(BASE);
    expect(requests[0].headers["Idempotency-Key"]).toBe("k-1");
  });

  it("faz o PUT direto ao URL com fetch, sem Authorization e com Content-Type application/json", async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 200 }));
    const file = jsonFile();

    await putUploadFile("https://s3.example/put", file, { fetchImpl });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://s3.example/put");
    expect(init.method).toBe("PUT");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(init.body).toBe(file);
    expect(requests).toHaveLength(0);

    const failing = vi.fn(async () => ({ ok: false, status: 403 }));
    await expect(putUploadFile("https://s3.example/put", file, { fetchImpl: failing })).rejects.toMatchObject({ uploadStatus: 403 });
  });

  it("confirma com POST {base}/:uploadId/complete e lista com GET {base}", async () => {
    const upload = { uploadId: "u1", status: "PROCESSING", errorMessage: null, evaluationId: null, createdAt: "c", updatedAt: "u" };
    reply = (config) => (config.method === "get" ? { data: [upload], status: 200 } : { data: upload, status: 202 });

    await expect(completeUpload(3, 9, "u1")).resolves.toEqual(upload);
    await expect(listUploads(3, 9)).resolves.toEqual([upload]);
    expect(requests.map((r) => [r.method, r.url])).toEqual([
      ["post", `${BASE}/u1/complete`],
      ["get", BASE],
    ]);

    reply = () => ({ data: { data: [upload] }, status: 200 });
    await expect(listUploads(3, 9)).resolves.toEqual([upload]);
  });

  it("envia um ficheiro de ponta a ponta com uma chave de idempotência nova", async () => {
    reply = (config) =>
      config.url === BASE
        ? { data: { uploadId: "u2", url: "https://s3.example/u2" }, status: 201 }
        : { data: { uploadId: "u2", status: "PENDING" }, status: 202 };
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 200 }));

    await expect(uploadEvaluationFile(3, 9, jsonFile(), { fetchImpl })).resolves.toEqual({ uploadId: "u2", status: "PENDING" });
    expect(requests.map((r) => r.url)).toEqual([BASE, `${BASE}/u2/complete`]);
    expect(requests[0].headers["Idempotency-Key"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(fetchImpl).toHaveBeenCalledWith("https://s3.example/u2", expect.objectContaining({ method: "PUT" }));
    expect(newIdempotencyKey()).not.toBe(newIdempotencyKey());
  });

  it("não faz pedidos com um ficheiro inválido", async () => {
    const error = await uploadEvaluationFile(3, 9, new File(["x"], "a.csv")).catch((e) => e);
    expect(error.i18nKey).toBe("EVALUATION_UPLOADS.errors.not_json");
    expect(requests).toHaveLength(0);
  });

  it("mostra a mensagem do backend num 400 e chaves i18n nos outros casos", () => {
    const t = (key) => key;
    expect(getUploadErrorMessage({ response: { status: 400, data: { message: "Relatório inválido" } } }, t)).toBe("Relatório inválido");
    expect(getUploadErrorMessage({ response: { status: 400, data: { message: ["a", "b"] } } }, t)).toBe("a b");
    expect(getUploadErrorMessage({ response: { status: 400, data: {} } }, t)).toBe("EVALUATION_UPLOADS.errors.rejected");
    expect(getUploadErrorMessage({ response: { status: 403 } }, t)).toBe("EVALUATION_UPLOADS.errors.forbidden");
    expect(getUploadErrorMessage({ uploadStatus: 403 }, t)).toBe("EVALUATION_UPLOADS.errors.storage");
    expect(getUploadErrorMessage(new Error("x"), t)).toBe("EVALUATION_UPLOADS.errors.generic");
  });
});
