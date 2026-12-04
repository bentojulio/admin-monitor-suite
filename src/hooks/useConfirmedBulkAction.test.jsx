import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useConfirmedBulkAction } from "./useConfirmedBulkAction";

describe("useConfirmedBulkAction", () => {
  it("corre a ação uma vez, refresca e só depois mostra a mensagem", async () => {
    const calls = [];
    let release;
    const run = vi.fn(() => new Promise((resolve) => { release = resolve; }));
    const { result } = renderHook(() =>
      useConfirmedBulkAction({
        run,
        getFeedback: (r) => ({ key: "OK", params: { n: r.n }, role: "status" }),
        onSettled: async (r) => calls.push(["settled", r.n]),
        onFeedback: (f) => calls.push(["feedback", f.key, f.role]),
        errorKey: "ERR",
      })
    );

    act(() => result.current.open());
    expect(result.current.isConfirmOpen).toBe(true);

    let pending;
    act(() => { pending = result.current.confirm(); });
    expect(result.current.isRunning).toBe(true);
    // Um segundo clique durante a operação é ignorado e não fecha a confirmação.
    act(() => { result.current.confirm(); result.current.close(); });
    expect(run).toHaveBeenCalledTimes(1);
    expect(result.current.isConfirmOpen).toBe(true);

    await act(async () => { release({ n: 3 }); await pending; });
    expect(result.current.isRunning).toBe(false);
    expect(result.current.isConfirmOpen).toBe(false);
    expect(calls).toEqual([["settled", 3], ["feedback", "OK", "status"]]);
  });

  it("usa a chave de erro quando a ação rejeita e refresca na mesma", async () => {
    const onSettled = vi.fn();
    const onFeedback = vi.fn();
    const { result } = renderHook(() =>
      useConfirmedBulkAction({
        run: () => Promise.reject(new Error("x")),
        getFeedback: () => ({ key: "OK" }),
        onSettled,
        onFeedback,
        errorKey: "ERR",
      })
    );
    await act(async () => { await result.current.confirm(); });
    expect(onSettled).toHaveBeenCalledWith(null);
    expect(onFeedback).toHaveBeenCalledWith({ key: "ERR", params: {}, role: "alert" });
  });
});
