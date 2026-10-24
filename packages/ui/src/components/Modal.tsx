import { type ReactNode, useEffect } from "react";

export interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}

/** Simple focus-trapping modal. */
export function Modal({ open, title, onClose, children, footer }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="ps-modal-root" role="presentation" aria-hidden>
      <div
        className="ps-modal-overlay"
        onClick={onClose}
        aria-hidden
      />
      <div
        className="ps-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header className="ps-modal-header">
          <h2>{title}</h2>
          <button className="ps-icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <div className="ps-modal-body">{children}</div>
        {footer && <footer className="ps-modal-footer">{footer}</footer>}
      </div>
    </div>
  );
}
