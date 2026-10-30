/**
 * Theme engine — CSS-variable token map. See PLAN.md §4.7 and CHUNK #1 step 3.
 *
 * Four themes ship as token objects; `applyTheme(id)` sets
 * `document.documentElement.dataset.theme`. Accent color and density are
 * runtime overrides layered on top.
 */

export type ThemeId = "ink" | "parchment" | "nocturne" | "terminal";

export const THEME_IDS: ThemeId[] = ["ink", "parchment", "nocturne", "terminal"];

export const THEME_LABELS: Record<ThemeId, string> = {
  ink: "Ink",
  parchment: "Parchment",
  nocturne: "Nocturne",
  terminal: "Terminal",
};

export interface ThemeTokens {
  label: string;
  /** CSS custom properties applied to :root when this theme is active. */
  css: Record<string, string>;
}

/**
 * The four themes. Ink is the default (dark). Parchment is warm light,
 * Nocturne is deep indigo, Terminal is monochrome monospace.
 */
export const THEME_TOKENS: Record<ThemeId, ThemeTokens> = {
  ink: {
    label: "Ink",
    css: {
      "--ps-bg": "#0e0f13",
      "--ps-surface": "#17181f",
      "--ps-surface-2": "#20222c",
      "--ps-border": "#2a2d3a",
      "--ps-text": "#e6e8ee",
      "--ps-text-muted": "#9aa0b0",
      "--ps-accent": "#7c8bf5",
      "--ps-accent-contrast": "#0e0f13",
      "--ps-danger": "#f16d7a",
      "--ps-success": "#5fd08a",
      "--ps-warning": "#f0b754",
    },
  },
  parchment: {
    label: "Parchment",
    css: {
      "--ps-bg": "#f6f1e7",
      "--ps-surface": "#fffdf7",
      "--ps-surface-2": "#f2ead8",
      "--ps-border": "#e2d6bd",
      "--ps-text": "#2c2720",
      "--ps-text-muted": "#6f6656",
      "--ps-accent": "#b5793a",
      "--ps-accent-contrast": "#fffdf7",
      "--ps-danger": "#c0392b",
      "--ps-success": "#2e7d4f",
      "--ps-warning": "#b8860b",
    },
  },
  nocturne: {
    label: "Nocturne",
    css: {
      "--ps-bg": "#0c0b1e",
      "--ps-surface": "#171533",
      "--ps-surface-2": "#221f4a",
      "--ps-border": "#2e2a5e",
      "--ps-text": "#e8e6ff",
      "--ps-text-muted": "#a49fcf",
      "--ps-accent": "#9d7bff",
      "--ps-accent-contrast": "#0c0b1e",
      "--ps-danger": "#ff7b9c",
      "--ps-success": "#6ee7a8",
      "--ps-warning": "#ffd27b",
    },
  },
  terminal: {
    label: "Terminal",
    css: {
      "--ps-bg": "#05070a",
      "--ps-surface": "#0a0f14",
      "--ps-surface-2": "#0f1720",
      "--ps-border": "#16232e",
      "--ps-text": "#33ff9b",
      "--ps-text-muted": "#2c8a63",
      "--ps-accent": "#33ff9b",
      "--ps-accent-contrast": "#05070a",
      "--ps-danger": "#ff6b6b",
      "--ps-success": "#33ff9b",
      "--ps-warning": "#ffd93d",
    },
  },
};

/** The active theme id, persisted by the settings store. */
let activeTheme: ThemeId = "ink";

/** Return the token map for a theme id (throws on unknown). */
export function getThemeTokens(id: ThemeId): ThemeTokens {
  const t = THEME_TOKENS[id];
  if (!t) {
    throw new Error(`Unknown theme: ${id}`);
  }
  return t;
}

/**
 * Apply a theme by setting the data attribute and writing its CSS variables to
 * :root. Returns the applied id. Safe to call before the DOM exists (no-op).
 */
export function applyTheme(id: ThemeId): ThemeId {
  if (!THEME_TOKENS[id]) {
    throw new Error(`Unknown theme: ${id}`);
  }
  activeTheme = id;
  const root = typeof document !== "undefined" ? document.documentElement : undefined;
  if (root) {
    root.dataset.theme = id;
    const { css } = THEME_TOKENS[id]!;
    for (const [k, v] of Object.entries(css)) {
      root.style.setProperty(k, v);
    }
  }
  return id;
}

/** The currently active theme id. */
export function getActiveTheme(): ThemeId {
  return activeTheme;
}

/**
 * Runtime font overrides for the writing surface. See PLAN.md §4.1/§4.7.
 * These layer on top of the theme's base font families.
 */
export interface FontSettings {
  /** Body font family override (falls back to the theme's body font). */
  family: string;
  /** Base body font size in px. */
  size: number;
  /** Line height as a unitless multiplier. */
  leading: number;
  /** Prose column max width (measure) in px. */
  measure: number;
}

export const DEFAULT_FONT_SETTINGS: FontSettings = {
  family: "",
  size: 18,
  leading: 1.7,
  measure: 720,
};

/**
 * Apply font settings by writing CSS variables to :root. The prose column
 * (`.ps-content`) reads these; an empty `family` leaves the theme's body font
 * in place. Safe to call before the DOM exists (no-op).
 */
export function applyFontSettings(s: Partial<FontSettings>): void {
  const root = typeof document !== "undefined" ? document.documentElement : undefined;
  if (!root) return;
  if (s.size != null) root.style.setProperty("--ps-font-size", `${s.size}px`);
  if (s.leading != null) root.style.setProperty("--ps-font-leading", String(s.leading));
  if (s.measure != null) root.style.setProperty("--ps-font-measure", `${s.measure}px`);
  if (s.family != null && s.family !== "") root.style.setProperty("--ps-font-body", s.family);
}

/**
 * Apply UI density ("compact" | "comfortable") by setting `data-density` on
 * `:root` and updating `--ps-density` and `--ps-topbar-h`.
 */
export function applyDensity(density: "compact" | "comfortable"): void {
  const root = typeof document !== "undefined" ? document.documentElement : undefined;
  if (!root) return;
  root.dataset.density = density;
  root.style.setProperty("--ps-density", density === "compact" ? "8px" : "14px");
  root.style.setProperty("--ps-topbar-h", density === "compact" ? "40px" : "48px");
}
