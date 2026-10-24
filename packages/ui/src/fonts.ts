/**
 * Font families per theme. See PLAN.md §4.7.
 * System fonts only — no network fetches.
 */

export interface FontSet {
  /** UI chrome font. */
  ui: string;
  /** Body / prose font. */
  body: string;
  /** Monospace for code / terminal theme. */
  mono: string;
}

export const FONTS: Record<string, FontSet> = {
  ink: {
    ui: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    body: "Georgia, 'Times New Roman', serif",
    mono: "'SFMono-Regular', ui-monospace, 'Cascadia Code', Consolas, monospace",
  },
  parchment: {
    ui: "Georgia, 'Times New Roman', serif",
    body: "Georgia, 'Times New Roman', serif",
    mono: "'SFMono-Regular', ui-monospace, Consolas, monospace",
  },
  nocturne: {
    ui: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    body: "Georgia, 'Times New Roman', serif",
    mono: "'SFMono-Regular', ui-monospace, 'Cascadia Code', Consolas, monospace",
  },
  terminal: {
    ui: "'SFMono-Regular', ui-monospace, 'Cascadia Code', Consolas, monospace",
    body: "'SFMono-Regular', ui-monospace, Consolas, monospace",
    mono: "'SFMono-Regular', ui-monospace, Consolas, monospace",
  },
};
