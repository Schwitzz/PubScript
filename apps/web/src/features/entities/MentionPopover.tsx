/**
 * MentionPopover — a hover popover for `@` mention chips inside the editor.
 *
 * The editor renders each mention as `<span class="mention mention-character"
 * data-id="...">`. This component delegates mouse events on the editor content
 * container: hovering a chip looks up the entity and shows a small popover with
 * a one-line preview and an "Open sheet" action. Clicking the chip itself is
 * left to the editor (atoms are inert), so the only click target is the button.
 */
import React from "react";
import type { Entity } from "@pubscript/core";

interface MentionPopoverProps {
  /** All entities, used to resolve a hovered chip's `data-id`. */
  entities: Entity[];
  /** Called when the user opens the sheet for a mention. */
  onOpen: (id: string) => void;
  /** Ref to the editor content container that hosts the mention chips. */
  containerRef: React.RefObject<HTMLElement | null>;
}

/** A one-line preview for an entity, regardless of kind. */
function preview(e: Entity): string {
  if ("fields" in e) {
    const d = (e.fields.description ?? e.fields.bio ?? "") as string;
    return d.replace(/\s+/g, " ").trim().slice(0, 120);
  }
  if ("body" in e) {
    return e.body.replace(/\s+/g, " ").trim().slice(0, 120);
  }
  // character
  return (e as { bio?: string }).bio?.replace(/\s+/g, " ").trim().slice(0, 120) ?? "";
}

/** A short display label for an entity, regardless of kind. */
function label(e: Entity): string {
  if ("body" in e) {
    return e.body.trim().slice(0, 40) || "(untitled note)";
  }
  return e.name;
}

export function MentionPopover({ entities, onOpen, containerRef }: MentionPopoverProps) {
  const [state, setState] = React.useState<{
    id: string;
    x: number;
    y: number;
  } | null>(null);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onOver = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      const chip = target?.closest?.("span.mention-character") as HTMLElement | null;
      if (!chip) return;
      const id = chip.getAttribute("data-id");
      if (!id) return;
      const rect = chip.getBoundingClientRect();
      setState({ id, x: rect.left, y: rect.bottom + 6 });
    };

    const onOut = (ev: MouseEvent) => {
      const related = ev.relatedTarget as HTMLElement | null;
      if (related?.closest?.("span.mention-character")) return;
      setState(null);
    };

    el.addEventListener("mouseover", onOver);
    el.addEventListener("mouseout", onOut);
    return () => {
      el.removeEventListener("mouseover", onOver);
      el.removeEventListener("mouseout", onOut);
    };
  }, [containerRef]);

  if (!state) return null;

  const entity = entities.find((e) => e.id === state.id) ?? null;
  // Guard against hovering a chip whose entity no longer exists.
  if (!entity) return null;

  const style: React.CSSProperties = {
    position: "fixed",
    left: `${Math.min(state.x, window.innerWidth - 240)}px`,
    top: `${Math.min(state.y, window.innerHeight - 120)}px`,
    zIndex: 1000,
  };

  return (
    <div className="ps-mention-popover" style={style}>
      <div className="ps-mention-popover-name">{label(entity)}</div>
      <div className="ps-mention-popover-preview">{preview(entity)}</div>
      <button
        type="button"
        className="ps-mention-popover-open"
        onClick={() => onOpen(entity.id)}
      >
        Open sheet
      </button>
    </div>
  );
}

export default MentionPopover;
