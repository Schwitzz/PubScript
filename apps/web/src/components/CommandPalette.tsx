import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { NavItem } from "./Sidebar.js";

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  nav: NavItem[];
}

export function CommandPalette({ open, onClose, nav }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  const commands = useMemo(
    () =>
      nav.map((n) => ({
        id: n.to,
        label: n.label,
        icon: n.icon,
        path: n.to,
        kbd: "",
      })),
    [nav],
  );

  const filtered = useMemo(
    () =>
      query
        ? commands.filter((c) => c.label.toLowerCase().includes(query.toLowerCase()))
        : commands,
    [commands, query],
  );

  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActive((a) => Math.min(a + 1, filtered.length - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActive((a) => Math.max(a - 1, 0));
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, filtered, onClose]);

  if (!open) return null;

  const run = (id: string) => {
    navigate(id);
    onClose();
  };

  return (
    <div className="ps-command-palette-overlay" onClick={onClose}>
      <div
        className="ps-command-palette"
        role="dialog"
        aria-label="Command palette"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          className="ps-command-input"
          placeholder="Type a command or search…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
        />
        <div className="ps-command-list">
          {filtered.length === 0 ? (
            <div className="ps-command-empty">No matches</div>
          ) : (
            filtered.map((c, i) => (
              <button
                key={c.id}
                className={`ps-command-item${i === active ? " is-active" : ""}`}
                onClick={() => run(c.id)}
                onMouseEnter={() => setActive(i)}
              >
                <span className="ps-command-icon">{c.icon}</span>
                <span style={{ flex: 1, textAlign: "left" }}>{c.label}</span>
                <span className="ps-command-kbd">{c.path}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
