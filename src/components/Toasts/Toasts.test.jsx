import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import Toasts from "./index";
import { handleGlobalEvaluationEvent } from "../../utils/globalEvaluationEvents";

vi.mock("../../hooks/useNotificationStream.js", () => ({ useNotificationStream: () => {} }));
vi.mock("../../i18n", () => ({ default: { t: (key) => key } }));

// T6: o tempo do toast pára em hover/focus e o foco não se perde ao fechar.
const region = () => screen.getByRole("status");
const started = () => act(() => handleGlobalEvaluationEvent({ event: "global-evaluation:started" }));
const finished = () => act(() => handleGlobalEvaluationEvent({ event: "global-evaluation:finished" }));

describe("Toasts", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("fecha sozinho ao fim de 8 s", () => {
    render(<Toasts />);
    started();
    act(() => vi.advanceTimersByTime(7999));
    expect(region()).not.toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(1));
    expect(region()).toBeEmptyDOMElement();
  });

  it("retoma com o tempo que faltava quando o rato sai", () => {
    render(<Toasts />);
    started();
    act(() => vi.advanceTimersByTime(5000));
    const toast = region().querySelector(".toast");
    fireEvent.mouseEnter(toast);
    act(() => vi.advanceTimersByTime(20000));
    expect(region()).not.toBeEmptyDOMElement();
    fireEvent.mouseLeave(toast);
    act(() => vi.advanceTimersByTime(2999));
    expect(region()).not.toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(1));
    expect(region()).toBeEmptyDOMElement();
  });

  it("ao fechar com o teclado, o foco passa para o botão do toast seguinte", () => {
    render(<Toasts />);
    started();
    finished();
    const [first, second] = within(region()).getAllByRole("button", { name: "Fechar notificação" });
    first.focus();
    fireEvent.click(first);
    expect(second).toHaveFocus();
  });

  it("ao fechar o último, o foco volta ao conteúdo principal quando existe", () => {
    render(
      <>
        <main id="main-content">conteúdo</main>
        <Toasts />
      </>
    );
    started();
    const close = within(region()).getByRole("button", { name: "Fechar notificação" });
    close.focus();
    fireEvent.click(close);
    expect(document.getElementById("main-content")).toHaveFocus();
  });
});
