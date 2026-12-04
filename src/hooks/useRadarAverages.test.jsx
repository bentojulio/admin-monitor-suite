import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useRadarAverages } from "./useRadarAverages";

const listResponse = (rows) => ({ data: { data: rows, pagination: { totalItems: rows.length } } });

const makeDeps = (overrides = {}) => ({
  listDirectories: vi.fn(async () => listResponse([{ id: 1, name: "Saúde" }])),
  listWebsites: vi.fn(async () => listResponse([])),
  listPages: vi.fn(async () => listResponse([{ id: 3, url: "https://x.pt", evaluation: { score: 6.66 } }])),
  getDirectoryAnalytics: vi.fn(async () => ({ data: { data: { ams: { score: 8.04 }, observatory: null } } })),
  getWebsiteAnalytics: vi.fn(),
  isDirectoryInObservatory: () => true,
  isPageInObservatory: () => true,
  ...overrides,
});

describe("useRadarAverages", () => {
  it("começa em loading e devolve os itens do nível global", async () => {
    const deps = makeDeps();
    const { result } = renderHook(() => useRadarAverages("global", null, "ams", { deps }));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeNull();
    expect(result.current.items).toEqual([
      { key: "1", label: "Saúde", value: 8, href: "/dashboard/directories/view/Sa%C3%BAde" },
    ]);
    expect(result.current.total).toBe(1);
  });

  it("fica em loading sem pedidos enquanto o id não existe", async () => {
    const deps = makeDeps();
    const { result, rerender } = renderHook(({ id }) => useRadarAverages("website", id, "ams", { deps }), {
      initialProps: { id: null },
    });
    expect(result.current.loading).toBe(true);
    expect(deps.listPages).not.toHaveBeenCalled();

    rerender({ id: 5 });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items.map((i) => i.value)).toEqual([6.7]);
  });

  it("expõe o erro quando a listagem falha", async () => {
    const failure = Object.assign(new Error("forbidden"), { response: { status: 403 } });
    const deps = makeDeps({ listDirectories: vi.fn(async () => { throw failure; }) });
    const { result } = renderHook(() => useRadarAverages("global", null, "ams", { deps }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe(failure);
    expect(result.current.items).toEqual([]);
  });
});
