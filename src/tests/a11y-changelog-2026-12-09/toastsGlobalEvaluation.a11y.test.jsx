/**
 * T6: toasts dos eventos global-evaluation:* (arte-tester-acessibilidade), WCAG 2.2 AA.
 * Anúncio (4.1.3), tempo suficiente (2.2.1) e possibilidade de fechar (2.1.1, 4.1.2).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import Toasts from "../../components/Toasts";
import { handleGlobalEvaluationEvent } from "../../utils/globalEvaluationEvents";
import { defeito } from "./helpers";

vi.mock("../../hooks/useNotificationStream.js", () => ({ useNotificationStream: () => {} }));
vi.mock("../../i18n", () => ({ default: { t: (key) => key } }));

const region = () => screen.getByRole("status");
const started = () => act(() => handleGlobalEvaluationEvent({ event: "global-evaluation:started" }));
const finished = () => act(() => handleGlobalEvaluationEvent({ event: "global-evaluation:finished" }));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("T6 a11y: toasts de avaliação global", () => {
  it("a região viva existe vazia antes do primeiro toast e recebe o texto de started e finished", () => {
    render(<Toasts />);
    expect(region()).toHaveAttribute("aria-live", "polite");
    expect(region()).toBeEmptyDOMElement();
    started();
    expect(region()).toHaveTextContent("GLOBAL_EVALUATION_EVENTS.started");
    finished();
    expect(region()).toHaveTextContent("GLOBAL_EVALUATION_EVENTS.finished");
  });

  it("cada evento gera um só toast (sem anúncio duplicado)", () => {
    render(<Toasts />);
    started();
    expect(within(region()).getAllByText("GLOBAL_EVALUATION_EVENTS.started")).toHaveLength(1);
  });

  it("cada toast tem um botão de fechar com nome, operável por teclado, que o remove", () => {
    render(<Toasts />);
    started();
    const close = within(region()).getByRole("button", { name: "Fechar notificação" });
    expect(close.tagName).toBe("BUTTON");
    expect(close).toHaveAttribute("type", "button");
    fireEvent.click(close);
    expect(region()).toBeEmptyDOMElement();
  });

  defeito("2.2.1: o toast não desaparece aos 8 s enquanto o rato está por cima ou o foco está dentro", () => {
    render(<Toasts />);
    started();
    const close = within(region()).getByRole("button", { name: "Fechar notificação" });
    fireEvent.mouseEnter(close.closest(".toast"));
    close.focus();
    act(() => vi.advanceTimersByTime(8000));
    expect(region()).toHaveTextContent("GLOBAL_EVALUATION_EVENTS.started");
  });

  defeito("2.4.3: ao fechar um toast com o teclado o foco não fica perdido no body", () => {
    render(
      <>
        <button type="button">antes</button>
        <Toasts />
      </>
    );
    started();
    const close = within(region()).getByRole("button", { name: "Fechar notificação" });
    close.focus();
    fireEvent.click(close);
    expect(document.activeElement).not.toBe(document.body);
  });
});
