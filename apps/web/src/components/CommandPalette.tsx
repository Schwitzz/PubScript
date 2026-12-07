import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useProjectStore } from "../store/project-store.js";
import type { NavItem } from "./Sidebar.js";
import type { Entity } from "@pubscript/core";
import { NavIcon, type NavIconName } from "./Icons.js";

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  nav: NavItem[];
}

/** A short label for an entity in the palette. */
function entityLabel(e: Entity): string {
  if ("fields" in e) return e.name;
  if ("body" in e) return e.body.trim().slice(0, 40) || "(untitled note)";
  return e.name;
}

/** A short snippet for an entity in the palette. */
function entitySnippet(e: Entity): string {
  if ("fields" in e) {
    const kind = e.kind;
    const region = e.fields.region;
    return kind === "location" ? `Location · ${Array.isArray(region) ? region[0] ?? "" : region ?? ""}` : kind;
  }
  if ("body" in e) return e.body.trim().slice(0, 60);
  return e.role || e.status || "character";
}

type PaletteEntry =
  | { kind: "command"; item: { id: string; label: string; icon: string; iconName?: NavIconName; path: string; kbd: string } }
  | { kind: "chapter"; item: { id: string; title: string } }
  | { kind: "entity"; item: Entity };

export function CommandPalette({ open, onClose, nav }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const { entities, chapters } = useProjectStore();

  const commands = useMemo(
    () =>
      nav.map((n) => ({
        id: n.to,
        label: n.label,
        icon: n.icon,
        ...(n.iconName ? { iconName: n.iconName } : {}),
        path: n.to,
        kbd: "",
      })),
    [nav],
  );

  const entityResults = useMemo(() => {
    if (!query.trim()) return [];
    const q = query.toLowerCase();
    return entities.filter((e) => entityLabel(e).toLowerCase().includes(q));
  }, [query, entities]);

  const chapterResults = useMemo(() => {
    if (!query.trim()) return [];
    const q = query.toLowerCase();
    return chapters.filter((c) => c.title.toLowerCase().includes(q));
  }, [query, chapters]);

  const groups = useMemo(() => {
    const sections: { title?: string; items: PaletteEntry[] }[] = [];
    if (query.trim()) {
      if (chapterResults.length) {
        sections.push({
          title: "Chapters",
          items: chapterResults.map((c) => ({ kind: "chapter", item: { id: c.id, title: c.title } })),
        });
      }
      if (entityResults.length) {
        sections.push({ title: "Entities", items: entityResults.map((e) => ({ kind: "entity", item: e })) });
      }
    }
    sections.push({
      items: commands.map((c) => ({ kind: "command" as const, item: c })),
    });
    return sections;
  }, [query, chapterResults, entityResults, commands]);

  // Flatten for arrow-key navigation.
  const flat = useMemo(
    () => groups.flatMap((g) => g.items),
    [groups],
  );

  useEffect(() => {
    setActive(0);
  }, [query]);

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
        setActive((a) => Math.min(a + 1, flat.length - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActive((a) => Math.max(a - 1, 0));
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (flat[active]) run((flat[active] as { kind: "command"; item: { id: string } }).item);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, flat, active, onClose]);

  if (!open) return null;

  const run = (item: { id: string }) => {
    navigate(item.id);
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
          placeholder="Search chapters, characters, notes…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
        />
        <div className="ps-command-list">
          {flat.length === 0 ? (
            <div className="ps-command-empty">No matches</div>
          ) : (
            groups.map((g, gi) => (
              <div key={gi}>
                {g.title ? (
                  <div className="ps-command-group-title">{g.title}</div>
                ) : null}
                {g.items.map((entry) => {
                  const idx = flat.indexOf(entry);
                  if (entry.kind === "command") {
                    const c = entry.item;
                    return (
                      <button
                        key={c.id}
                        className={`ps-command-item${idx === active ? " is-active" : ""}`}
                        onClick={() => run(c)}
                        onMouseEnter={() => setActive(idx)}
                      >
                        <span className="ps-command-icon" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                          {c.iconName ? <NavIcon name={c.iconName} size={16} /> : c.icon}
                        </span>
                        <span style={{ flex: 1, textAlign: "left" }}>{c.label}</span>
                        <span className="ps-command-kbd">{c.path}</span>
                      </button>
                    );
                  }
                  if (entry.kind === "chapter") {
                    const ch = entry.item;
                    return (
                      <button
                        key={ch.id}
                        className={`ps-command-item${idx === active ? " is-active" : ""}`}
                        onClick={() => run({ id: `/` })}
                        onMouseEnter={() => setActive(idx)}
                      >
                        <span className="ps-command-icon">📖</span>
                        <span style={{ flex: 1, textAlign: "left" }}>{ch.title}</span>
                      </button>
                    );
                  }
                  const e = entry.item;
                  return (
                    <button
                      key={e.id}
                      className={`ps-command-item${idx === active ? " is-active" : ""}`}
                      onClick={() => run({ id: `/characters?entity=${encodeURIComponent(e.id)}` })}
                      onMouseEnter={() => setActive(idx)}
                    >
                      <span className="ps-command-icon">
                        {"fields" in e ? "🌍" : "body" in e ? "📝" : "👤"}
                      </span>
                      <span style={{ flex: 1, textAlign: "left" }}>
                        <div>{entityLabel(e)}</div>
                        <div className="ps-command-subtitle">{entitySnippet(e)}</div>
                      </span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
