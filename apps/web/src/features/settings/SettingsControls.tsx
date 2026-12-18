import React, { useState } from "react";

/* ---------- Monochrome Zen Icons ---------- */

export function IconPalette() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="13.5" cy="6.5" r="0.5" fill="currentColor" />
      <circle cx="17.5" cy="10.5" r="0.5" fill="currentColor" />
      <circle cx="8.5" cy="7.5" r="0.5" fill="currentColor" />
      <circle cx="6.5" cy="12.5" r="0.5" fill="currentColor" />
      <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.5-.67 1.5-1.5 0-.39-.15-.74-.39-1.01-.23-.26-.38-.61-.38-.99 0-.83.67-1.5 1.5-1.5H16c3.31 0 6-2.69 6-6 0-4.96-4.49-9-10-9z" />
    </svg>
  );
}

export function IconFeather() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z" />
      <line x1="16" y1="8" x2="2" y2="22" />
      <line x1="17.5" y1="15" x2="9" y2="15" />
    </svg>
  );
}

export function IconSparkles() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
      <path d="M19 3v4M21 5h-4M5 17v4M7 19H3" />
    </svg>
  );
}

export function IconServer() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="3" width="20" height="7" rx="2" />
      <rect x="2" y="14" width="20" height="7" rx="2" />
      <line x1="6" y1="6.5" x2="6.01" y2="6.5" />
      <line x1="6" y1="17.5" x2="6.01" y2="17.5" />
    </svg>
  );
}

export function IconInfo() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
  );
}

export function IconSearch() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  );
}

export function IconChevronRight({ open = false }: { open?: boolean }) {
  return (
    <span className={`ps-zen-chevron${open ? " is-open" : ""}`} aria-hidden="true">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="9 18 15 12 9 6" />
      </svg>
    </span>
  );
}

export function IconArrowLeft() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="19" y1="12" x2="5" y2="12" />
      <polyline points="12 19 5 12 12 5" />
    </svg>
  );
}

export function IconCheck() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

/* ---------- Zen Layout & Control Primitives ---------- */

export function ZenHeader({
  title,
  subtitle,
  backLabel,
  onBack,
  action,
}: {
  title: string;
  subtitle?: string;
  backLabel?: string;
  onBack?: () => void;
  action?: React.ReactNode;
}) {
  return (
    <div className="ps-zen-header">
      {backLabel && onBack && (
        <button type="button" className="ps-zen-back" onClick={onBack}>
          <IconArrowLeft />
          <span>{backLabel}</span>
        </button>
      )}
      <div className="ps-zen-header-top">
        <h2 className="ps-zen-title">{title}</h2>
        {action}
      </div>
      {subtitle && <p className="ps-zen-subtitle">{subtitle}</p>}
    </div>
  );
}

export function ZenCard({
  title,
  meta,
  children,
}: {
  title?: string;
  meta?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="ps-zen-section-block">
      {(title || meta) && (
        <div className="ps-zen-card-heading">
          {title && <span className="ps-zen-card-title">{title}</span>}
          {meta && <span className="ps-zen-card-meta">{meta}</span>}
        </div>
      )}
      <div className="ps-zen-card">{children}</div>
    </div>
  );
}

export function ZenRow({
  label,
  description,
  badge,
  stacked = false,
  children,
}: {
  label: React.ReactNode;
  description?: React.ReactNode;
  badge?: React.ReactNode;
  stacked?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className={`ps-zen-row${stacked ? " ps-zen-row--stacked" : ""}`}>
      <div className="ps-zen-row-info">
        <div className="ps-zen-row-label">
          <span>{label}</span>
          {badge}
        </div>
        {description && <div className="ps-zen-row-desc">{description}</div>}
      </div>
      {children && <div className="ps-zen-row-control">{children}</div>}
    </div>
  );
}

export function ZenSwitch({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      className={`ps-zen-switch${checked ? " is-on" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span className="ps-zen-switch-thumb" />
    </button>
  );
}

export function ZenSegmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (next: T) => void;
  ariaLabel: string;
}) {
  return (
    <div className="ps-zen-segmented" role="group" aria-label={ariaLabel}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          aria-pressed={value === opt.value}
          className={`ps-zen-segmented-btn${value === opt.value ? " is-active" : ""}`}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

export function ZenDisclosure({
  label,
  description,
  summary,
  defaultOpen = false,
  children,
}: {
  label: string;
  description?: string;
  summary?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button
        type="button"
        className="ps-zen-drill-btn"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <div className="ps-zen-row-info">
          <div className="ps-zen-row-label">{label}</div>
          {description && <div className="ps-zen-row-desc">{description}</div>}
        </div>
        <span className="ps-zen-drill-right">
          {summary}
          <IconChevronRight open={open} />
        </span>
      </button>
      {open && <div className="ps-zen-disclosure-body">{children}</div>}
    </div>
  );
}

export function ZenDrillRow({
  label,
  description,
  summary,
  onClick,
}: {
  label: string;
  description?: string;
  summary?: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" className="ps-zen-drill-btn" onClick={onClick}>
      <div className="ps-zen-row-info">
        <div className="ps-zen-row-label">{label}</div>
        {description && <div className="ps-zen-row-desc">{description}</div>}
      </div>
      <span className="ps-zen-drill-right">
        {summary}
        <IconChevronRight />
      </span>
    </button>
  );
}

export function ZenColorSwatches({
  value,
  presets,
  fallbackColor,
  onChange,
  onReset,
  ariaLabel,
}: {
  value: string;
  presets: Array<{ color: string; label?: string }>;
  fallbackColor: string;
  onChange: (color: string) => void;
  onReset?: () => void;
  ariaLabel: string;
}) {
  const activeHex = value || fallbackColor;
  return (
    <div className="ps-zen-swatch-row" role="group" aria-label={ariaLabel}>
      {presets.map((p) => {
        const isActive = activeHex.toLowerCase() === p.color.toLowerCase();
        return (
          <button
            key={p.color}
            type="button"
            title={p.label ?? p.color}
            aria-label={p.label ?? p.color}
            className={`ps-zen-swatch${isActive ? " is-active" : ""}`}
            style={{ background: p.color }}
            onClick={() => onChange(p.color)}
          />
        );
      })}
      <label className="ps-zen-color-picker" title="Custom color">
        <span>+</span>
        <input
          type="color"
          value={/^#[0-9a-fA-F]{6}$/.test(activeHex) ? activeHex : fallbackColor}
          onChange={(e) => onChange(e.target.value)}
          aria-label={`Custom ${ariaLabel}`}
        />
      </label>
      {onReset && value && (
        <button type="button" className="ps-zen-link-btn" onClick={onReset}>
          Reset
        </button>
      )}
    </div>
  );
}
