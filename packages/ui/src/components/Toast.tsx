import { useState, useEffect } from "react";

export type ToastVariant = "info" | "success" | "error" | "warning";
export type Toast = { id: string; message: string; variant: ToastVariant };

type Listener = (toasts: Toast[]) => void;
const listeners = new Set<Listener>();
let toasts: Toast[] = [];

function notify(): void {
  for (const l of listeners) l(toasts);
}

function push(message: string, variant: ToastVariant = "info", durationMs = 3500): string {
  const id = `toast-${Math.random().toString(36).slice(2, 9)}`;
  toasts = [...toasts, { id, message, variant }];
  notify();
  if (durationMs > 0) {
    setTimeout(() => toast.dismiss(id), durationMs);
  }
  return id;
}

export const toast = {
  info: (m: string, d?: number) => push(m, "info", d),
  success: (m: string, d?: number) => push(m, "success", d),
  error: (m: string, d?: number) => push(m, "error", d),
  warning: (m: string, d?: number) => push(m, "warning", d),
  dismiss(id: string) {
    toasts = toasts.filter((t) => t.id !== id);
    notify();
  },
};

/** React hook subscribing to the global toast store. */
export function useToasts(): Toast[] {
  const [list, setList] = useState<Toast[]>(toasts);
  useEffect(() => {
    const l: Listener = (next) => setList(next);
    listeners.add(l);
    l(toasts);
    return () => {
      listeners.delete(l);
    };
  }, []);
  return list;
}

/** Render the live toast container. Mount once near the app root. */
export function ToastViewport() {
  const items = useToasts();
  if (items.length === 0) return null;
  return (
    <div className="ps-toast-viewport" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`ps-toast ps-toast-${t.variant}`}>
          {t.message}
        </div>
      ))}
    </div>
  );
}
