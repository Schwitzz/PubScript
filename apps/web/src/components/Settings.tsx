import { useSettings, FONT_FAMILIES, type Density, type FontFamily, type AppSettings } from "../store/settings.js";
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
      </div>

      <div className="ps-settings-group">
        <h3>Typography</h3>

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Font</div>
            <div className="ps-settings-desc">Body typeface for the writing column.</div>
          </div>
          <Select
            value={s.fontFamily}
            onChange={(e) => set({ fontFamily: e.target.value as FontFamily })}
            options={FONT_FAMILIES.map((f) => ({ value: f.value, label: f.label }))}
          />
        </div>

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Font size</div>
            <div className="ps-settings-desc">Body text size in the writing column.</div>
          </div>
          <Select
            value={String(s.fontSize)}
            onChange={(e) => set({ fontSize: Number(e.target.value) })}
            options={[14, 15, 16, 17, 18, 19, 20, 21, 22].map((n) => ({ value: String(n), label: `${n}px` }))}
          />
        </div>

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Line spacing</div>
            <div className="ps-settings-desc">Leading between body lines.</div>
          </div>
          <Select
            value={String(s.leading)}
            onChange={(e) => set({ leading: Number(e.target.value) })}
            options={[1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2.0].map((n) => ({ value: String(n), label: n.toFixed(1) }))}
          />
        </div>

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Column width</div>
            <div className="ps-settings-desc">Max width of the writing column.</div>
          </div>
          <Select
            value={String(s.measure)}
            onChange={(e) => set({ measure: Number(e.target.value) })}
            options={[600, 660, 720, 780, 840].map((n) => ({ value: String(n), label: `${n}px` }))}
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

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Focus mode</div>
            <div className="ps-settings-desc">Dim everything but the block under the cursor. Toggle with F2.</div>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={s.focusMode}
              onChange={(e) => set({ focusMode: e.target.checked })}
            />
          </label>
        </div>

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Typewriter mode</div>
            <div className="ps-settings-desc">Keep the active block centered as you type. Toggle with ⌘⇧T.</div>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={s.typewriterMode}
              onChange={(e) => set({ typewriterMode: e.target.checked })}
            />
          </label>
        </div>

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Spellcheck</div>
            <div className="ps-settings-desc">Underline misspelled words as you write. Uses a bundled English dictionary locally.</div>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={s.enableSpellcheck}
              onChange={(e) => set({ enableSpellcheck: e.target.checked })}
            />
          </label>
        </div>

        {s.enableSpellcheck && (
          <div className="ps-settings-row">
            <label className="ps-settings-field">
              <span className="ps-settings-label">Language</span>
              <select
                value={s.spellcheckLanguage}
                onChange={(e) => set({ spellcheckLanguage: e.target.value })}
              >
                <option value="en_US">English (US)</option>
                <option value="en_GB">English (UK)</option>
                <option value="ca_ES">Català (Espanya)</option>
              </select>
            </label>
          </div>
        )}

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Grammar checking</div>
            <div className="ps-settings-desc">Suggest grammar and style fixes inline.</div>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={s.enableGrammarCheck}
              onChange={(e) => set({ enableGrammarCheck: e.target.checked })}
            />
          </label>
        </div>

        {s.enableGrammarCheck && s.grammarProvider === "languagetool" && (
          <div className="ps-settings-row">
            <label className="ps-settings-field">
              <span className="ps-settings-label">LanguageTool API key</span>
              <input
                type="password"
                placeholder="Optional — uses the public endpoint without a key"
                value={s.grammarApiKey}
                onChange={(e) => set({ grammarApiKey: e.target.value })}
              />
            </label>
          </div>
        )}

        {s.enableGrammarCheck && (
          <div className="ps-settings-row">
            <label className="ps-settings-field">
              <span className="ps-settings-label">Grammar provider</span>
              <select
                value={s.grammarProvider}
                onChange={(e) => set({ grammarProvider: e.target.value as AppSettings["grammarProvider"] })}
              >
                <option value="local">Built-in (local)</option>
                <option value="languagetool">LanguageTool (cloud)</option>
              </select>
            </label>
          </div>
        )}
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
