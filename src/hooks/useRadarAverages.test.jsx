import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useRadarAverages, createSharedRadarDeps, RADAR_ID_STATUS } from "./useRadarAverages";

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

describe("useRadarAverages, resolução do id (T8-B1)", () => {
  it("idStatus pending: fica em loading sem pedidos", () => {
    const deps = makeDeps();
    const { result } = renderHook(() =>
      useRadarAverages("directory", null, "ams", { deps, idStatus: RADAR_ID_STATUS.PENDING })
    );
    expect(result.current.loading).toBe(true);
    expect(deps.listWebsites).not.toHaveBeenCalled();
  });

  it("idStatus resolved sem id: devolve o estado vazio sem pedidos", async () => {
    const deps = makeDeps();
    const { result } = renderHook(() =>
      useRadarAverages("directory", null, "ams", { deps, idStatus: RADAR_ID_STATUS.RESOLVED })
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toMatchObject({ items: [], total: 0, error: null });
    expect(deps.listWebsites).not.toHaveBeenCalled();
  });

  it("idStatus error: devolve o erro da resolução sem pedidos", async () => {
    const deps = makeDeps();
    const failure = Object.assign(new Error("boom"), { response: { status: 500 } });
    const { result } = renderHook(() =>
      useRadarAverages("directory", null, "ams", { deps, idStatus: RADAR_ID_STATUS.ERROR, idError: failure })
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe(failure);
    expect(deps.listWebsites).not.toHaveBeenCalled();
  });

  it("idStatus error sem idError: devolve um erro genérico", async () => {
    const deps = makeDeps();
    const { result } = renderHook(() =>
      useRadarAverages("directory", null, "ams", { deps, idStatus: RADAR_ID_STATUS.ERROR })
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeInstanceOf(Error);
  });

  it("passa de pending para resolved com id e carrega os itens", async () => {
    const deps = makeDeps({
      listWebsites: vi.fn(async () => listResponse([{ id: 9, title: "Sítio" }])),
      getWebsiteAnalytics: vi.fn(async () => ({ data: { data: { ams: { score: 7 } } } })),
    });
    const { result, rerender } = renderHook(
      ({ id, idStatus }) => useRadarAverages("directory", id, "ams", { deps, idStatus }),
      { initialProps: { id: null, idStatus: RADAR_ID_STATUS.PENDING } }
    );
    expect(result.current.loading).toBe(true);
    rerender({ id: 4, idStatus: RADAR_ID_STATUS.RESOLVED });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items.map((i) => i.label)).toEqual(["Sítio"]);
    expect(deps.listWebsites).toHaveBeenCalledTimes(1);
  });
});

describe("createSharedRadarDeps", () => {
  it("dois radares globais montados ao mesmo tempo pedem cada /analytics/directory/{id} uma só vez", async () => {
    const base = makeDeps({
      listDirectories: vi.fn(async () =>
        listResponse([
          { id: 1, name: "A" },
          { id: 2, name: "B" },
        ])
      ),
      getDirectoryAnalytics: vi.fn(async () => ({ data: { data: { ams: { score: 5 }, observatory: { score: 6 } } } })),
    });
    const deps = createSharedRadarDeps(base);
    const { result } = renderHook(() => ({
      ams: useRadarAverages("global", null, "ams", { deps }),
      observatory: useRadarAverages("global", null, "observatory", { deps }),
    }));
    await waitFor(() => {
      expect(result.current.ams.loading).toBe(false);
      expect(result.current.observatory.loading).toBe(false);
    });
    expect(result.current.ams.items.map((i) => i.value)).toEqual([5, 5]);
    expect(result.current.observatory.items.map((i) => i.value)).toEqual([6, 6]);
    expect(base.listDirectories).toHaveBeenCalledTimes(1);
    expect(base.getDirectoryAnalytics.mock.calls.map(([id]) => id)).toEqual([1, 2]);
  });

  it("um pedido que falha sai da cache e pode ser repetido", async () => {
    const failure = new Error("falhou");
    const getDirectoryAnalytics = vi
      .fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValue({ data: { data: { ams: { score: 5 } } } });
    const deps = createSharedRadarDeps(makeDeps({ getDirectoryAnalytics }));
    await expect(deps.getDirectoryAnalytics(1)).rejects.toBe(failure);
    await expect(deps.getDirectoryAnalytics(1)).resolves.toMatchObject({ data: { data: { ams: { score: 5 } } } });
    await deps.getDirectoryAnalytics(1);
    expect(getDirectoryAnalytics).toHaveBeenCalledTimes(2);
  });
});
