import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Fluxo de uma ação em lote que precisa de confirmação (ex.: eliminar as páginas de vários sítios web).
 *
 * - open() abre a confirmação; close() fecha-a, exceto enquanto a ação corre.
 * - confirm() corre `run()` uma única vez de cada vez (isRunning serve para desativar os botões),
 *   converte o resultado com `getFeedback(result)` em { key, params, role } e, se `run` rejeitar,
 *   usa { key: errorKey, role: "alert" }.
 * - No fim chama sempre `onSettled(result)` (refrescar a lista, limpar a seleção dos sucessos) e depois
 *   `onFeedback(feedback)`. Uma falha em onSettled não esconde a mensagem.
 *
 * As opções são lidas no momento da confirmação, por isso podem fechar sobre a seleção atual.
 */
export function useConfirmedBulkAction({ run, getFeedback, onSettled, onFeedback, errorKey }) {
  const optionsRef = useRef({ run, getFeedback, onSettled, onFeedback, errorKey });
  useEffect(() => {
    optionsRef.current = { run, getFeedback, onSettled, onFeedback, errorKey };
  });

  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const runningRef = useRef(false);

  const open = useCallback(() => setIsConfirmOpen(true), []);
  const close = useCallback(() => {
    if (!runningRef.current) setIsConfirmOpen(false);
  }, []);

  const confirm = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setIsRunning(true);
    const options = optionsRef.current;
    let result = null;
    let feedback;
    try {
      result = await options.run();
      feedback = options.getFeedback(result);
    } catch {
      feedback = { key: options.errorKey, params: {}, role: "alert" };
    }
    runningRef.current = false;
    setIsRunning(false);
    setIsConfirmOpen(false);
    try {
      await options.onSettled?.(result);
    } catch {
      // O refresh falhou; a mensagem do resultado continua a ser a informação mais útil.
    }
    options.onFeedback(feedback);
  }, []);

  return { isConfirmOpen, isRunning, open, close, confirm };
}

export default useConfirmedBulkAction;
