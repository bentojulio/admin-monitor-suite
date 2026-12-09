/**
 * T6: toasts dos eventos global-evaluation:* (arte-tester-acessibilidade), WCAG 2.2 AA.
 * Anúncio (4.1.3), tempo suficiente (2.2.1), possibilidade de fechar (2.1.1, 4.1.2),
 * foco depois de fechar (2.4.3) e idioma do nome do botão (3.1.2).
 *
 * O nome do botão de fechar deve passar para i18n com a chave TOASTS.close. O mock de
 * react-i18next em src/tests/setup.js devolve a chave, por isso o botão é procurado pela
 * chave ou, enquanto a mudança não chega, pelo texto atual.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import Toasts from "../../components/Toasts";
import { handleGlobalEvaluationEvent } from "../../utils/globalEvaluationEvents";
import pt from "../../i18n/locale/Portuguese.json";
import en from "../../i18n/locale/English.json";
import { defeito } from "./helpers";

vi.mock("../../hooks/useNotificationStream.js", () => ({ useNotificationStream: () => {} }));
vi.mock("../../i18n", () => ({ default: { t: (key) => key } }));

const CLOSE_KEY = "TOASTS.close";
const CLOSE_NAME = /^(TOASTS\.close|Fechar notificação)$/;

const region = () => screen.getByRole("status");
const closeButtons = () => within(region()).getAllByRole("button", { name: CLOSE_NAME });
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

  it("cada toast tem um botão de fechar com nome acessível, operável por teclado, que o remove", () => {
    render(<Toasts />);
    started();
    const [close] = closeButtons();
    expect(close).toHaveAccessibleName(CLOSE_NAME);
    expect(close.tagName).toBe("BUTTON");
    expect(close).toHaveAttribute("type", "button");
    fireEvent.click(close);
    expect(region()).toBeEmptyDOMElement();
  });

  defeito("3.1.2: o nome do botão de fechar vem do i18n (TOASTS.close, em pt e en)", () => {
    render(<Toasts />);
    started();
    expect(within(region()).getByRole("button", { name: CLOSE_KEY })).toBeInTheDocument();
    expect(pt.TOASTS?.close).toBeTruthy();
    expect(en.TOASTS?.close).toBeTruthy();
    expect(en.TOASTS.close).not.toBe(pt.TOASTS.close);
  });
});

describe("T6 a11y: tempo suficiente (2.2.1)", () => {
  it("sem interação o toast fecha aos 8 s", () => {
    render(<Toasts />);
    started();
    act(() => vi.advanceTimersByTime(8000));
    expect(region()).toBeEmptyDOMElement();
  });

  it("com o rato por cima não fecha; ao sair retoma só com o tempo que faltava", () => {
    render(<Toasts />);
    started();
    const toast = closeButtons()[0].closest(".toast");
    act(() => vi.advanceTimersByTime(5000));
    fireEvent.mouseEnter(toast);
    act(() => vi.advanceTimersByTime(60000));
    expect(region()).toHaveTextContent("GLOBAL_EVALUATION_EVENTS.started");
    fireEvent.mouseLeave(toast);
    act(() => vi.advanceTimersByTime(2900));
    expect(region()).toHaveTextContent("GLOBAL_EVALUATION_EVENTS.started");
    act(() => vi.advanceTimersByTime(200));
    expect(region()).toBeEmptyDOMElement();
  });

  it("com o foco dentro não fecha, mesmo sem rato", () => {
    render(<Toasts />);
    started();
    act(() => closeButtons()[0].focus());
    act(() => vi.advanceTimersByTime(60000));
    expect(region()).toHaveTextContent("GLOBAL_EVALUATION_EVENTS.started");
  });
});

describe("T6 a11y: foco depois de fechar (2.4.3)", () => {
  it("fechar pelo teclado não deixa o foco no body", () => {
    render(
      <>
        <button type="button">antes</button>
        <Toasts />
      </>
    );
    started();
    const [close] = closeButtons();
    act(() => close.focus());
    fireEvent.click(close);
    expect(document.activeElement).not.toBe(document.body);
  });

  it("com vários toasts, o foco passa para o botão de fechar do toast seguinte", () => {
    render(<Toasts />);
    started();
    finished();
    const [first, second] = closeButtons();
    act(() => first.focus());
    fireEvent.click(first);
    expect(second).toHaveFocus();
    expect(second.isConnected).toBe(true);
  });

  it("ao fechar o último, o foco volta ao elemento de onde veio", () => {
    render(
      <>
        <button type="button">origem</button>
        <Toasts />
      </>
    );
    started();
    const origin = screen.getByRole("button", { name: "origem" });
    act(() => origin.focus());
    const [close] = closeButtons();
    act(() => close.focus());
    fireEvent.click(close);
    expect(origin).toHaveFocus();
  });

  it("sem origem, o foco vai para o conteúdo principal (#main-content) e não para a região viva", () => {
    render(
      <>
        <main id="main-content">conteúdo</main>
        <Toasts />
      </>
    );
    started();
    const [close] = closeButtons();
    act(() => close.focus());
    fireEvent.click(close);
    expect(document.getElementById("main-content")).toHaveFocus();
  });

  it("fechar com o rato e o foco fora dos toasts não mexe no foco", () => {
    render(
      <>
        <input aria-label="pesquisa" />
        <Toasts />
      </>
    );
    started();
    const search = screen.getByRole("textbox", { name: "pesquisa" });
    act(() => search.focus());
    fireEvent.click(closeButtons()[0]);
    expect(search).toHaveFocus();
  });
});
