import { useSettings, type Density } from "../store/settings.js";
import { Select, Button, toast } from "@pubscript/ui";
import { THEME_IDS, THEME_LABELS } from "@pubscript/ui";

export function Settings() {
  const s = useSettings();
  const set = useSettings((st) => st.set);
  const reset = useSettings((st) => st.reset);

  return (
    <div className="ps-content">
      <div className="ps-settings-group">
        <h3>Appearance</h3>

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Theme</div>
            <div className="ps-settings-desc">Four themes ship out of the box.</div>
          </div>
          <div className="ps-swatches">
            {THEME_IDS.map((id) => (
              <button
                key={id}
                className={`ps-swatch${s.theme === id ? " is-active" : ""}`}
                style={{ background: `var(--ps-${id === "ink" ? "accent" : "bg"})` }}
                title={THEME_LABELS[id]}
                onClick={() => set({ theme: id })}
              >
                {s.theme === id && <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--ps-accent-contrast)" }}>✓</span>}
              </button>
            ))}
          </div>
        </div>

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Density</div>
            <div className="ps-settings-desc">Spacing between UI elements.</div>
          </div>
          <Select
            value={s.density}
            onChange={(e) => set({ density: e.target.value as Density })}
            options={[
              { value: "compact", label: "Compact" },
              { value: "comfortable", label: "Comfortable" },
            ]}
          />
        </div>

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Font size</div>
            <div className="ps-settings-desc">Base UI font size in pixels.</div>
          </div>
          <Select
            value={String(s.fontSize)}
            onChange={(e) => set({ fontSize: Number(e.target.value) })}
            options={[13, 14, 15, 16, 17, 18].map((n) => ({ value: String(n), label: `${n}px` }))}
          />
        </div>
      </div>

      <div className="ps-settings-group">
        <h3>Writing</h3>

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Word count goal</div>
            <div className="ps-settings-desc">Target length for your manuscript.</div>
          </div>
          <Select
            value={String(s.wordCountGoal)}
            onChange={(e) => set({ wordCountGoal: Number(e.target.value) })}
            options={[20_000, 40_000, 60_000, 80_000, 100_000].map((n) => ({ value: String(n), label: `${(n / 1000).toFixed(0)}k` }))}
          />
        </div>

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Show line numbers</div>
            <div className="ps-settings-desc">Display line numbers in the editor gutter.</div>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={s.showLineNumbers}
              onChange={(e) => set({ showLineNumbers: e.target.checked })}
            />
          </label>
        </div>

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Auto-save</div>
            <div className="ps-settings-desc">Persist changes automatically.</div>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={s.autoSave}
              onChange={(e) => set({ autoSave: e.target.checked })}
            />
          </label>
        </div>
      </div>

      <div className="ps-settings-row">
        <div>
          <div className="ps-settings-label">Reset to defaults</div>
        </div>
        <Button variant="danger" size="sm" onClick={() => { reset(); toast.info("Settings reset"); }}>
          Reset
        </Button>
      </div>
    </div>
  );
}
