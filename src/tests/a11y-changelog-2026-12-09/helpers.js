import { it } from "vitest";

/**
 * Defeito de acessibilidade aberto (arte-tester-acessibilidade). O teste descreve o
 * comportamento esperado; `it.fails` mantém a suite verde enquanto o defeito existir e
 * fica vermelho quando for corrigido, para ser trocado por `it(...)`.
 */
// Com A11Y_DEFEITOS=run os defeitos correm como testes normais, para ver o motivo da falha.
export const defeito = (name, fn, timeout) =>
  (process.env.A11Y_DEFEITOS === "run" ? it : it.fails)(`[DEFEITO ABERTO] ${name}`, fn, timeout);

/** Níveis dos cabeçalhos visíveis, pela ordem do documento. */
export const headingLevels = (root = document.body) =>
  [...root.querySelectorAll("h1, h2, h3, h4, h5, h6")].map((h) => Number(h.tagName[1]));

/** Saltos de nível na hierarquia (ex.: h2 seguido de h4). */
export const headingSkips = (levels) =>
  levels.flatMap((level, i) => (i > 0 && level > levels[i - 1] + 1 ? [`h${levels[i - 1]} -> h${level}`] : []));
