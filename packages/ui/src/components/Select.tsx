import { type SelectHTMLAttributes } from "react";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  options: SelectOption[];
}

export function Select({ label, options, id, className = "", ...rest }: SelectProps) {
  const selectId = id ?? `select-${Math.random().toString(36).slice(2, 8)}`;
  return (
    <div className="ps-field">
      {label && <label htmlFor={selectId} className="ps-field-label">{label}</label>}
      <select id={selectId} className={`ps-select ${className}`.trim()} {...rest}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  );
}
