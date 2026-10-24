import { type ReactNode, useEffect } from "react";

export interface DrawerProps {
  open: boolean;
  side?: "left" | "right";
  title: string;
  onClose: () => void;
  children: ReactNode;
}

export function Drawer({ open, side = "right", title, onClose, children }: DrawerProps) {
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
    <>
      <div className="ps-drawer-overlay" aria-hidden onClick={onClose} />
      <aside
        className={`ps-drawer ps-drawer-${side}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header className="ps-drawer-header">
          <h2>{title}</h2>
          <button className="ps-icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <div className="ps-drawer-body">{children}</div>
      </aside>
    </>
  );
}
