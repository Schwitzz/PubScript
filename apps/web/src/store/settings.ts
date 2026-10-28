import { create } from "zustand";
import { applyFontSettings, applyTheme, type ThemeId } from "@pubscript/ui";

export type Density = "compact" | "comfortable";

/** Body typeface for the writing column. All are system stacks (no web fonts). */
export type FontFamily = "serif" | "sans" | "mono";

export const FONT_FAMILIES: { value: FontFamily; label: string; css: string }[] = [
  { value: "serif", label: "Georgia Serif", css: 'Georgia, "Times New Roman", serif' },
  { value: "sans", label: "System Sans", css: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif' },
  { value: "mono", label: "Mono", css: '"SFMono-Regular", ui-monospace, "Cascadia Code", Consolas, monospace' },
];

/** Resolve a stored font-family enum to its CSS font-family string. */
export function fontFamilyCss(value: FontFamily): string {
  const found = FONT_FAMILIES.find((f) => f.value === value);
  return found?.css ?? FONT_FAMILIES.at(0)?.css ?? "";
}

export type GrammarProvider = "local" | "languagetool";

export interface AppSettings {
  theme: ThemeId;
  accentColor: string;
  density: Density;
  fontFamily: FontFamily;
  fontSize: number;
  leading: number;
  measure: number;
  showLineNumbers: boolean;
  wordCountGoal: number;
  autoSave: boolean;
  focusMode: boolean;
  typewriterMode: boolean;
  // Spell & grammar (Chunk #7)
  enableSpellcheck: boolean;
  enableGrammarCheck: boolean;
  spellcheckLanguage: string;
  grammarProvider: GrammarProvider;
  grammarApiKey: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "ink",
  accentColor: "#7c8bf5",
  density: "comfortable",
  fontFamily: "serif",
  fontSize: 15,
  leading: 1.7,
  measure: 720,
  showLineNumbers: true,
  wordCountGoal: 80_000,
  autoSave: true,
  focusMode: false,
  typewriterMode: false,
  // Spell & grammar (Chunk #7)
  enableSpellcheck: true,
  enableGrammarCheck: false,
  spellcheckLanguage: "en_US",
  grammarProvider: "local",
  grammarApiKey: "",
};

const STORAGE_KEY = "pubscript.settings.v1";

function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export interface SettingsStore extends AppSettings {
  set: (patch: Partial<AppSettings>) => void;
  setTheme: (theme: ThemeId) => void;
  reset: () => void;
}

export const useSettings = create<SettingsStore>((set, get) => {
  const initial = loadSettings();
  // Apply the persisted theme + font on boot.
  applyTheme(initial.theme);
  applyFontSettings({
    size: initial.fontSize,
    leading: initial.leading,
    measure: initial.measure,
    family: fontFamilyCss(initial.fontFamily),
  });

  return {
    ...initial,
    set: (patch) => {
      const next = { ...get(), ...patch };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      if (
        patch.fontSize != null ||
        patch.leading != null ||
        patch.measure != null ||
        patch.fontFamily != null
      ) {
        applyFontSettings({
          size: next.fontSize,
          leading: next.leading,
          measure: next.measure,
          family: fontFamilyCss(next.fontFamily),
        });
      }
      set(next);
    },
    setTheme: (theme) => {
      applyTheme(theme);
      get().set({ theme });
    },
    reset: () => {
      localStorage.removeItem(STORAGE_KEY);
      applyTheme(DEFAULT_SETTINGS.theme);
      applyFontSettings({
        size: DEFAULT_SETTINGS.fontSize,
        leading: DEFAULT_SETTINGS.leading,
        measure: DEFAULT_SETTINGS.measure,
        family: fontFamilyCss(DEFAULT_SETTINGS.fontFamily),
      });
      set({ ...DEFAULT_SETTINGS });
    },
  };
});
