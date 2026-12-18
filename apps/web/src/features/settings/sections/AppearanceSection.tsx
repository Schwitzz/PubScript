import { THEME_IDS, THEME_TOKENS, type ThemeId } from "@pubscript/ui";
import { useSettings, type Density } from "../../../store/settings.js";
import {
  IconCheck,
  ZenCard,
  ZenColorSwatches,
  ZenDisclosure,
  ZenHeader,
  ZenRow,
  ZenSegmented,
} from "../SettingsControls.js";

const ACCENT_PRESETS = [
  { color: "#7c8bf5", label: "Indigo" },
  { color: "#9d7bff", label: "Lavender" },
  { color: "#3b6ef6", label: "Cobalt" },
  { color: "#88c0d0", label: "Frost" },
  { color: "#52c48c", label: "Sage" },
  { color: "#33ff9b", label: "Phosphor" },
  { color: "#d98a4e", label: "Amber" },
  { color: "#b5793a", label: "Ochre" },
  { color: "#f16d7a", label: "Rose" },
  { color: "#f0b754", label: "Gold" },
];

const TEXT_COLOR_PRESETS = [
  { color: "#e6e8ee", label: "Soft White" },
  { color: "#ffffff", label: "Pure White" },
  { color: "#f2e8df", label: "Warm Cream" },
  { color: "#e8e6ff", label: "Lavender Mist" },
  { color: "#33ff9b", label: "Terminal Green" },
  { color: "#ffb84d", label: "Amber Phosphor" },
  { color: "#2c2720", label: "Charcoal Ink" },
  { color: "#1a202c", label: "Deep Slate" },
  { color: "#362819", label: "Vintage Sepia" },
];

export function AppearanceSection({
  initialColorsOpen = false,
}: {
  initialColorsOpen?: boolean;
}) {
  const s = useSettings();
  const set = useSettings((st) => st.set);
  const setTheme = useSettings((st) => st.setTheme);

  const activeThemeToken = THEME_TOKENS[s.theme];
  const defaultAccent = activeThemeToken?.css["--ps-accent"] ?? "#7c8bf5";
  const defaultText = activeThemeToken?.css["--ps-text"] ?? "#e6e8ee";

  return (
    <div className="ps-zen-inner">
      <ZenHeader
        title="Appearance"
        subtitle="Shape the light, ink, and rhythm of your writing space."
      />

      <ZenCard title="Theme" meta={activeThemeToken?.label ?? s.theme}>
        <div className="ps-zen-theme-grid" role="radiogroup" aria-label="Color Theme">
          {THEME_IDS.map((id: ThemeId) => {
            const tok = THEME_TOKENS[id]!;
            const isActive = s.theme === id;
            const bg = tok.css["--ps-bg"] ?? "#14161b";
            const surface = tok.css["--ps-surface"] ?? "#1c1f26";
            const surface2 = tok.css["--ps-surface-2"] ?? surface;
            const text = tok.css["--ps-text"] ?? "#e6e8ee";
            const accent = tok.css["--ps-accent"] ?? "#7c8bf5";
            const border = tok.css["--ps-border"] ?? "rgba(128,128,128,0.25)";

            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={isActive}
                aria-label={tok.label}
                title={tok.label}
                className={`ps-zen-theme-tile${isActive ? " is-active" : ""}`}
                onClick={() => setTheme(id)}
                style={{
                  background: `linear-gradient(155deg, ${bg} 0%, ${surface} 100%)`,
                  borderColor: isActive ? accent : border,
                }}
              >
                {isActive && (
                  <span
                    className="ps-zen-theme-check"
                    style={{ background: accent }}
                    aria-hidden="true"
                  >
                    <IconCheck />
                  </span>
                )}
                <span className="ps-zen-theme-sample" style={{ color: text }}>
                  abcd
                </span>
                <div className="ps-zen-theme-dots" aria-hidden="true">
                  <span className="ps-zen-theme-dot" style={{ background: bg }} />
                  <span className="ps-zen-theme-dot" style={{ background: surface2 }} />
                  <span className="ps-zen-theme-dot" style={{ background: accent }} />
                </div>
                <span
                  className="ps-zen-theme-hover-label"
                  style={{
                    background: `color-mix(in srgb, ${bg} 86%, transparent)`,
                    color: text,
                    border: `1px solid ${border}`,
                  }}
                >
                  {tok.label}
                </span>
              </button>
            );
          })}
        </div>
      </ZenCard>

      <ZenCard title="Layout & Colors">
        <ZenRow
          label="Spacing"
          description="Choose a roomier studio layout or a tighter view for smaller screens."
        >
          <ZenSegmented<Density>
            ariaLabel="Layout density"
            value={s.density}
            onChange={(density) => set({ density })}
            options={[
              { value: "comfortable", label: "Comfortable" },
              { value: "compact", label: "Compact" },
            ]}
          />
        </ZenRow>

        <ZenDisclosure
          label="Customize Colors"
          description="Fine-tune your accent highlight and manuscript ink color."
          defaultOpen={initialColorsOpen}
          summary={
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span
                className="ps-zen-theme-dot"
                style={{ background: s.accentColor || defaultAccent }}
              />
              <span
                className="ps-zen-theme-dot"
                style={{ background: s.textColor || defaultText }}
              />
            </span>
          }
        >
          <ZenRow label="Accent Color" stacked>
            <ZenColorSwatches
              ariaLabel="Accent color"
              value={s.accentColor}
              fallbackColor={defaultAccent}
              presets={ACCENT_PRESETS}
              onChange={(accentColor) => set({ accentColor })}
              onReset={() => set({ accentColor: defaultAccent })}
            />
          </ZenRow>
          <ZenRow label="Text Color" stacked>
            <ZenColorSwatches
              ariaLabel="Text color"
              value={s.textColor}
              fallbackColor={defaultText}
              presets={TEXT_COLOR_PRESETS}
              onChange={(textColor) => set({ textColor })}
              onReset={() => set({ textColor: "" })}
            />
          </ZenRow>
        </ZenDisclosure>
      </ZenCard>
    </div>
  );
}
