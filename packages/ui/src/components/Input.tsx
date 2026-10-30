import { useId, type InputHTMLAttributes } from "react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
}

export function Input({ label, hint, error, id, className = "", ...rest }: InputProps) {
  const reactId = useId();
  const inputId = id ?? `input-${reactId}`;
  return (
    <div className="ps-field">
      {label && <label htmlFor={inputId} className="ps-field-label">{label}</label>}
      <input
        id={inputId}
        className={`ps-input${error ? " is-error" : ""}${className ? " " + className : ""}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={hint ? `${inputId}-hint` : undefined}
        {...rest}
      />
      {(hint || error) && (
        <p className="ps-field-hint" id={`${inputId}-hint`} aria-live="polite">
          {error ?? hint}
        </p>
      )}
    </div>
  );
}
