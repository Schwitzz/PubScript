import { useState } from "react";
import { Button, Select } from "@pubscript/ui";
import {
  DEFAULT_TOOLBAR_ITEMS,
  TOOLBAR_CATALOG,
  useSettings,
  type FontFamily,
  type GrammarProvider,
  type IndentStyle,
  type ToolbarItemId,
} from "../../../store/settings.js";
import {
  ZenCard,
  ZenDisclosure,
  ZenDrillRow,
  ZenHeader,
  ZenRow,
  ZenSegmented,
  ZenSwitch,
} from "../SettingsControls.js";

const TOOLBAR_GROUPS = [
  "Typography",
  "Character",
  "Alignment & Lists",
  "Layout & Insert",
  "History & View",
] as const;

export function WritingSection({
  canConfigureHost,
  projectDir,
  savingProjectDir,
  onBrowseProjectDir,
  onSaveProjectDir,
  initialSubView = null,
  initialProofingOpen = false,
}: {
  canConfigureHost: boolean;
  projectDir: string;
  savingProjectDir: boolean;
  onBrowseProjectDir: () => void;
  onSaveProjectDir: (dir: string) => Promise<void>;
  initialSubView?: "toolbar" | null;
  initialProofingOpen?: boolean;
}) {
  const s = useSettings();
  const set = useSettings((st) => st.set);
  const [subView, setSubView] = useState<"toolbar" | null>(initialSubView);
  const [dirDraft, setDirDraft] = useState(projectDir);

  const toggleToolbarItem = (id: ToolbarItemId, enabled: boolean) => {
    const next = enabled
      ? Array.from(new Set([...s.toolbarItems, id]))
      : s.toolbarItems.filter((item) => item !== id);
    set({ toolbarItems: next });
  };

  if (subView === "toolbar") {
    return (
      <div className="ps-zen-inner">
        <ZenHeader
          title="Formatting Toolbar"
          subtitle="Choose which controls stay within reach while you write."
          backLabel="Back to Writing"
          onBack={() => setSubView(null)}
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => set({ toolbarItems: DEFAULT_TOOLBAR_ITEMS })}
            >
              Restore Defaults
            </Button>
          }
        />

        {TOOLBAR_GROUPS.map((group) => {
          const items = TOOLBAR_CATALOG.filter((item) => item.group === group);
          if (items.length === 0) return null;
          return (
            <ZenCard key={group} title={group}>
              {items.map((item) => {
                const enabled = s.toolbarItems.includes(item.id);
                return (
                  <ZenRow key={item.id} label={item.label}>
                    <ZenSwitch
                      ariaLabel={item.label}
                      checked={enabled}
                      onChange={(checked) => toggleToolbarItem(item.id, checked)}
                    />
                  </ZenRow>
                );
              })}
            </ZenCard>
          );
        })}
      </div>
    );
  }

  return (
    <div className="ps-zen-inner">
      <ZenHeader
        title="Writing"
        subtitle="Typography, pacing, and gentle proofing tailored to your manuscript."
      />

      <ZenCard title="Page & Typography">
        <ZenRow label="Font Style" description="Choose the voice of your manuscript page.">
          <ZenSegmented<FontFamily>
            ariaLabel="Manuscript font style"
            value={s.fontFamily}
            onChange={(fontFamily) => set({ fontFamily })}
            options={[
              { value: "serif", label: "Serif" },
              { value: "sans", label: "Sans" },
              { value: "mono", label: "Mono" },
            ]}
          />
        </ZenRow>

        <ZenRow label="Text Size" description="Comfortable reading scale for long sessions.">
          <Select
            value={String(s.fontSize)}
            onChange={(e) => set({ fontSize: Number(e.target.value) })}
            options={[
              { value: "14", label: "14 px" },
              { value: "15", label: "15 px" },
              { value: "16", label: "16 px" },
              { value: "17", label: "17 px" },
              { value: "18", label: "18 px" },
              { value: "20", label: "20 px" },
            ]}
          />
        </ZenRow>

        <ZenRow label="Paragraph Indentation" description="First-line indent for fiction paragraphs.">
          <Select
            value={s.indentStyle}
            onChange={(e) => set({ indentStyle: e.target.value as IndentStyle })}
            options={[
              { value: "none", label: "None" },
              { value: "minimal", label: "Minimal" },
              { value: "standard", label: "Standard" },
              { value: "deep", label: "Deep" },
            ]}
          />
        </ZenRow>

        <ZenDrillRow
          label="Formatting Toolbar"
          description="Show or hide individual buttons above the editor."
          summary={`${s.toolbarItems.length} active`}
          onClick={() => setSubView("toolbar")}
        />
      </ZenCard>

      <ZenCard title="Pacing & Saving">
        <ZenRow label="Manuscript Word Goal" description="Target length for progress tracking.">
          <input
            type="number"
            className="ps-zen-input"
            style={{ width: 120, textAlign: "right" }}
            min={500}
            step={1000}
            value={s.wordCountGoal}
            onChange={(e) => {
              const n = parseInt(e.target.value, 10);
              if (!Number.isNaN(n) && n >= 0) set({ wordCountGoal: n });
            }}
            aria-label="Word count goal"
          />
        </ZenRow>

        <ZenRow
          label="Auto-save"
          description="Quietly save revisions as you pause between sentences."
        >
          <ZenSwitch
            ariaLabel="Auto-save"
            checked={s.autoSave}
            onChange={(autoSave) => set({ autoSave })}
          />
        </ZenRow>
      </ZenCard>

      <ZenCard title="Proofing">
        <ZenRow label="Spellcheck" description="Highlight misspelled words using the offline dictionary.">
          <ZenSwitch
            ariaLabel="Spellcheck"
            checked={s.enableSpellcheck}
            onChange={(enableSpellcheck) => set({ enableSpellcheck })}
          />
        </ZenRow>

        <ZenRow label="Grammar Check" description="Catch repeated words, spacing slips, and style notes.">
          <ZenSwitch
            ariaLabel="Grammar Check"
            checked={s.enableGrammarCheck}
            onChange={(enableGrammarCheck) => set({ enableGrammarCheck })}
          />
        </ZenRow>

        <ZenDisclosure
          label="Proofing & Language Options"
          description="Dictionary locale and external LanguageTool server."
          defaultOpen={initialProofingOpen}
          summary={s.spellcheckLanguage}
        >
          <ZenRow label="Dictionary Language">
            <Select
              value={s.spellcheckLanguage}
              onChange={(e) => set({ spellcheckLanguage: e.target.value })}
              options={[
                { value: "en_US", label: "English (US)" },
                { value: "en_GB", label: "English (UK)" },
                { value: "en_CA", label: "English (Canada)" },
                { value: "en_AU", label: "English (Australia)" },
              ]}
            />
          </ZenRow>

          <ZenRow label="Grammar Engine">
            <Select
              value={s.grammarProvider}
              onChange={(e) => set({ grammarProvider: e.target.value as GrammarProvider })}
              options={[
                { value: "local", label: "Built-in (Offline)" },
                { value: "languagetool", label: "LanguageTool Server" },
              ]}
            />
          </ZenRow>

          {s.grammarProvider === "languagetool" && (
            <>
              <ZenRow label="LanguageTool Server URL" stacked>
                <input
                  type="text"
                  className="ps-zen-input ps-zen-input--mono"
                  value={s.grammarServerUrl}
                  onChange={(e) => set({ grammarServerUrl: e.target.value })}
                  placeholder="http://localhost:8010/v2/check"
                  aria-label="LanguageTool server URL"
                />
              </ZenRow>
              <ZenRow label="API Key (optional)" stacked>
                <input
                  type="password"
                  className="ps-zen-input ps-zen-input--mono"
                  value={s.grammarApiKey}
                  onChange={(e) => set({ grammarApiKey: e.target.value })}
                  placeholder="Leave blank for self-hosted"
                  aria-label="LanguageTool API key"
                />
              </ZenRow>
            </>
          )}
        </ZenDisclosure>
      </ZenCard>

      {canConfigureHost && (
        <ZenCard title="Local Manuscript Folder">
          <ZenRow
            label="Default Export & Project Folder"
            description="Where manuscripts and exports are saved on this machine."
            stacked
          >
            <div style={{ display: "flex", gap: 8, width: "100%", flexWrap: "wrap" }}>
              <input
                type="text"
                className="ps-zen-input ps-zen-input--mono"
                style={{ flex: 1, minWidth: 200 }}
                value={dirDraft}
                onChange={(e) => setDirDraft(e.target.value)}
                placeholder="~/Documents/PubScript"
                aria-label="Main project directory"
              />
              <Button variant="secondary" size="sm" onClick={onBrowseProjectDir}>
                Browse…
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={savingProjectDir}
                onClick={() => void onSaveProjectDir(dirDraft)}
              >
                Save
              </Button>
            </div>
          </ZenRow>
        </ZenCard>
      )}
    </div>
  );
}
