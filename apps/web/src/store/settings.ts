import { create } from "zustand";
import { applyFontSettings, applyTheme, type ThemeId } from "@pubscript/ui";

export type Density = "compact" | "comfortable";

export interface AppSettings {
  theme: ThemeId;
  accentColor: string;
  density: Density;
  fontSize: number;
  showLineNumbers: boolean;
  wordCountGoal: number;
  autoSave: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "ink",
  accentColor: "#7c8bf5",
  density: "comfortable",
  fontSize: 15,
  showLineNumbers: true,
  wordCountGoal: 80_000,
  autoSave: true,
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
  applyFontSettings({ size: initial.fontSize });

  return {
    ...initial,
    set: (patch) => {
      const next = { ...get(), ...patch };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      if (patch.fontSize != null) applyFontSettings({ size: next.fontSize });
      set(next);
    },
    setTheme: (theme) => {
      applyTheme(theme);
      get().set({ theme });
    },
    reset: () => {
      localStorage.removeItem(STORAGE_KEY);
      applyTheme(DEFAULT_SETTINGS.theme);
      applyFontSettings({ size: DEFAULT_SETTINGS.fontSize });
      set({ ...DEFAULT_SETTINGS });
    },
  };
});
