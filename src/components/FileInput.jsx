// TODO(T5): substituir pelo FileInput do DS
import { forwardRef } from "react";
import PropTypes from "prop-types";

/**
 * Campo de ficheiro acessível, temporário até o @a12e/accessmonitor-ds ter um FileInput.
 * Label associado ao input, dica e erro ligados por aria-describedby, aria-invalid quando há erro.
 * É um <input type="file"> nativo, por isso é operável por teclado (Tab, Enter/Espaço).
 */
const FileInput = forwardRef(function FileInput(
  { id, label, hint, error, accept, multiple = false, disabled = false, onChange, darkTheme },
  ref
) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={`ama field ${darkTheme === "dark" ? "dark" : ""} mb-3`}>
      <label htmlFor={id} className="form-label">{label}</label>
      {hint && <p id={hintId} className="form-text mt-0 mb-2">{hint}</p>}
      <input
        ref={ref}
        id={id}
        type="file"
        className={`form-control${error ? " is-invalid" : ""}`}
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={describedBy}
        onChange={(event) => onChange?.(Array.from(event.target.files || []), event)}
      />
      {/* O contentor do erro existe sempre e é uma região viva: o erro é anunciado quando aparece. */}
      <div id={`${id}-error`} className="invalid-feedback d-block" aria-live="polite">
        {error || null}
      </div>
    </div>
  );
});

FileInput.propTypes = {
  id: PropTypes.string.isRequired,
  label: PropTypes.node.isRequired,
  hint: PropTypes.node,
  error: PropTypes.node,
  accept: PropTypes.string,
  multiple: PropTypes.bool,
  disabled: PropTypes.bool,
  onChange: PropTypes.func,
  darkTheme: PropTypes.string,
};

export default FileInput;
