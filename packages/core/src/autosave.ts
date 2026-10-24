import type { StorageAdapter } from "./storage.js";
import type { DocumentRef } from "./types.js";
import { clockLabel } from "./time.js";

export type AutosaveStatus = "saved" | "saving" | "unsaved";

export interface AutosaveState {
  dirty: boolean;
  saving: boolean;
  status: AutosaveStatus;
  lastSavedAt: string | null;
}

export type AutosaveListener = (state: AutosaveState) => void;

export interface AutosaveOptions {
  /** Debounce window in ms. Defaults to 800. */
  intervalMs?: number;
}

/**
 * Debounced autosave engine. Tracks dirty/saving/saved state and exposes an
 * `onStatus` listener for the top-bar indicator (● unsaved / ◌ saving / ✓ saved).
 * See CHUNK #2 step 6.
 */
export function createAutosave(
  adapter: StorageAdapter,
  options: AutosaveOptions = {},
) {
  const intervalMs = options.intervalMs ?? 800;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let current: DocumentRef | null = null;
  let lastSavedAt: string | null = null;
  const listeners = new Set<AutosaveListener>();

  function emit(): void {
    const state = currentState();
    for (const l of listeners) l(state);
  }

  function currentState(): AutosaveState {
    return {
      dirty: current !== null,
      saving: timer !== null,
      status: timer !== null ? "saving" : current !== null ? "unsaved" : "saved",
      lastSavedAt,
    };
  }

  function schedule(doc: DocumentRef): void {
    current = doc;
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      timer = null;
      const doc = current;
      emit();
      try {
        if (doc) {
          await adapter.saveDocument(doc);
          lastSavedAt = new Date().toISOString();
          current = null;
        }
      } catch (err) {
        // Persist failure: keep dirty so the next tick retries.
        console.error("Autosave failed:", err);
      }
      emit();
    }, intervalMs);
    emit();
  }

  return {
    /** Live view of the current dirty/saving/saved state. */
    get state(): AutosaveState {
      return currentState();
    },
    /** Queue (or re-queue) a document for autosave. */
    save(doc: DocumentRef): void {
      schedule(doc);
    },
    /** Flush immediately if there is pending work. */
    async flush(): Promise<void> {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (current) {
        await adapter.saveDocument(current);
        lastSavedAt = new Date().toISOString();
        current = null;
        emit();
      }
    },
    onStatus(cb: AutosaveListener): () => void {
      listeners.add(cb);
      cb(currentState());
      return () => listeners.delete(cb);
    },
    /** Render the top-bar indicator label, e.g. "✓ saved 14:03". */
    indicatorLabel(): string {
      const s = currentState();
      if (s.saving) return "◌ saving";
      if (s.dirty) return "● unsaved";
      return lastSavedAt ? `✓ saved ${clockLabel(new Date(lastSavedAt))}` : "✓ saved";
    },
  };
}
