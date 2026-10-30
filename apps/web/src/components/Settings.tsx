import { useState, useEffect } from "react";
import {
  useSettings,
  DEFAULT_AI_AGENTS,
  type Density,
  type AppSettings,
} from "../store/settings.js";
import { api } from "../api.js";
import {
  Select,
  Button,
  Input,
  Badge,
  toast,
  THEME_IDS,
  THEME_LABELS,
  THEME_TOKENS,
  type ThemeId,
} from "@pubscript/ui";
import type { ProviderKind, ThinkingEffort } from "@pubscript/ai";

export function Settings() {
  const s = useSettings();
  const set = useSettings((st) => st.set);
  const setTheme = useSettings((st) => st.setTheme);
  const updateProvider = useSettings((st) => st.updateProvider);
  const addProvider = useSettings((st) => st.addProvider);
  const deleteProvider = useSettings((st) => st.deleteProvider);
  const updateAgent = useSettings((st) => st.updateAgent);
  const addAgent = useSettings((st) => st.addAgent);
  const deleteAgent = useSettings((st) => st.deleteAgent);
  const probeProviderModels = useSettings((st) => st.probeProviderModels);
  const reset = useSettings((st) => st.reset);

  const [selectedProviderId, setSelectedProviderId] = useState<string>(s.activeProviderId);
  const [selectedAgentId, setSelectedAgentId] = useState<string>(s.activeAgentId);
  const [probing, setProbing] = useState(false);

  // Server settings state
  const [portDraft, setPortDraft] = useState<string>(String(s.serverPort));
  const [serverOnline, setServerOnline] = useState<boolean>(false);
  const [activeRunningPort, setActiveRunningPort] = useState<number | null>(null);
  const [savingServerCfg, setSavingServerCfg] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    void api.getServerConfig(s.serverPort).then((res) => {
      if (cancelled) return;
      setServerOnline(res.online);
      setActiveRunningPort(res.activePort ?? res.port);
      if (res.online) {
        setPortDraft(String(res.port));
        set({
          serverEnabled: res.enabled,
          serverPort: res.port,
          serverStartOnBoot: res.startOnBoot,
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleToggleServerEnabled = async (enabled: boolean) => {
    set({ serverEnabled: enabled });
    setSavingServerCfg(true);
    try {
      const res = await api.updateServerConfig({ enabled }, s.serverPort);
      setServerOnline(res.online && enabled);
      toast.success(
        enabled
          ? `Server enabled (port ${s.serverPort})`
          : "Server toggled off — using Local Offline Storage mode",
      );
    } finally {
      setSavingServerCfg(false);
    }
  };

  const handleApplyServerPort = async () => {
    const parsed = parseInt(portDraft.trim(), 10);
    if (Number.isNaN(parsed) || parsed < 1024 || parsed > 65535) {
      toast.error("Please enter a valid port between 1024 and 65535");
      return;
    }
    set({ serverPort: parsed });
    setSavingServerCfg(true);
    try {
      const res = await api.updateServerConfig({ port: parsed }, s.serverPort);
      setServerOnline(res.online);
      setActiveRunningPort(res.activePort ?? parsed);
      toast.success(`Server port saved (${parsed})`);
    } finally {
      setSavingServerCfg(false);
    }
  };

  const handleToggleStartOnBoot = async (startOnBoot: boolean) => {
    set({ serverStartOnBoot: startOnBoot });
    setSavingServerCfg(true);
    try {
      const res = await api.updateServerConfig({ startOnBoot }, s.serverPort);
      setServerOnline(res.online);
      toast.success(
        startOnBoot
          ? "Enabled Start on System Start (systemd user service & desktop autostart)"
          : "Disabled Start on System Start",
      );
    } finally {
      setSavingServerCfg(false);
    }
  };

  const currentProvider =
    s.aiProviders.find((p) => p.id === selectedProviderId) ?? s.aiProviders[0]!;
  const currentAgent =
    s.aiAgents.find((a) => a.id === selectedAgentId) ?? s.aiAgents[0]!;

  const handleProbeModels = async () => {
    if (!currentProvider) return;
    setProbing(true);
    try {
      const models = await probeProviderModels(currentProvider.id);
      toast.success(
        `Loaded ${models.length} model${models.length === 1 ? "" : "s"} for ${currentProvider.name}`,
      );
    } catch {
      toast.error("Could not reach provider endpoint");
    } finally {
      setProbing(false);
    }
  };

  const handleAddProvider = () => {
    const created = addProvider({
      name: `Custom Provider ${s.aiProviders.length + 1}`,
      kind: "openai-compatible",
      baseUrl: "http://localhost:11434/v1",
      apiKey: "",
      defaultModel: "llama3.2",
      models: ["llama3.2"],
    });
    setSelectedProviderId(created.id);
    toast.success(`Added provider "${created.name}"`);
  };

  const handleAddAgent = () => {
    const created = addAgent({
      name: `Custom Agent ${s.aiAgents.length + 1}`,
      role: "custom",
      temperature: 0.6,
      contextWindow: 32768,
      maxTokens: 2048,
      thinkingEnabled: false,
      thinkingEffort: "medium",
      systemPrompt:
        "You are a specialized writing assistant for this manuscript. Provide constructive, story-aware feedback and suggestions.",
    });
    setSelectedAgentId(created.id);
    toast.success(`Created agent "${created.name}"`);
  };

  const handleResetAgentPrompt = () => {
    if (!currentAgent) return;
    const def = DEFAULT_AI_AGENTS.find((a) => a.id === currentAgent.id);
    if (def) {
      updateAgent(currentAgent.id, {
        systemPrompt: def.systemPrompt,
        temperature: def.temperature,
        contextWindow: def.contextWindow,
        maxTokens: def.maxTokens,
        thinkingEnabled: def.thinkingEnabled,
      });
      toast.info(`Reset ${currentAgent.name} to default settings`);
    }
  };

  return (
    <div className="ps-page-container">
      <div style={{ marginBottom: 24 }}>
        <h1 className="heading">Settings</h1>
        <p className="muted">
          Configure appearance, UI density, AI providers &amp; agents, and writing preferences.
          Typography, line numbers, and formatting are managed directly on the Write toolbar.
        </p>
      </div>

      {/* APPEARANCE */}
      <div className="ps-settings-group">
        <h3>Appearance &amp; Layout</h3>

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Theme</div>
            <div className="ps-settings-desc">
              Choose a color theme for the studio. UI typography is locked to System Sans.
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
            <Select
              aria-label="Theme"
              value={s.theme}
              onChange={(e) => setTheme(e.target.value as ThemeId)}
              options={THEME_IDS.map((id) => ({ value: id, label: THEME_LABELS[id] }))}
            />
            <div className="ps-swatches">
              {THEME_IDS.map((id) => {
                const tokens = THEME_TOKENS[id].css;
                const isActive = s.theme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`ps-swatch${isActive ? " is-active" : ""}`}
                    style={{
                      background: tokens["--ps-bg"],
                      borderColor: isActive ? tokens["--ps-accent"] : tokens["--ps-border"],
                      color: tokens["--ps-text"],
                    }}
                    title={THEME_LABELS[id]}
                    onClick={() => setTheme(id)}
                  >
                    <span
                      className="ps-swatch-accent"
                      style={{ background: tokens["--ps-accent"] }}
                    />
                    <span className="ps-swatch-label">{THEME_LABELS[id]}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">UI Density</div>
            <div className="ps-settings-desc">
              Adjust padding, row height, and control spacing across all panels.
            </div>
          </div>
          <Select
            aria-label="Density"
            value={s.density}
            onChange={(e) => set({ density: e.target.value as Density })}
            options={[
              { value: "compact", label: "Compact (High density)" },
              { value: "comfortable", label: "Comfortable (Standard spacing)" },
            ]}
          />
        </div>
      </div>

      {/* AI PROVIDERS & AGENTS */}
      <div className="ps-settings-group">
        <h3>AI Providers &amp; Connection</h3>

        <div className="ps-ai-settings-card">
          <div className="ps-ai-settings-top">
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <Select
                label="Select Provider to Configure"
                value={currentProvider.id}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedProviderId(id);
                  const prov = s.aiProviders.find((p) => p.id === id);
                  if (prov) {
                    set({ activeProviderId: prov.id, activeModel: prov.defaultModel });
                  }
                }}
                options={s.aiProviders.map((p) => ({
                  value: p.id,
                  label: `${p.name} (${p.kind})`,
                }))}
              />
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <Button variant="secondary" size="sm" onClick={() => void handleProbeModels()} disabled={probing}>
                {probing ? "Loading…" : "↻ Load / Detect Models"}
              </Button>
              <Button variant="secondary" size="sm" onClick={handleAddProvider}>
                + Add Provider
              </Button>
              {s.aiProviders.length > 1 && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    deleteProvider(currentProvider.id);
                    toast.info("Provider removed");
                  }}
                >
                  Delete
                </Button>
              )}
            </div>
          </div>

          <div className="ps-ai-settings-grid">
            <Input
              label="Provider Display Name"
              value={currentProvider.name}
              onChange={(e) => updateProvider(currentProvider.id, { name: e.target.value })}
            />
            <Select
              label="Adapter Protocol"
              value={currentProvider.kind}
              onChange={(e) =>
                updateProvider(currentProvider.id, { kind: e.target.value as ProviderKind })
              }
              options={[
                { value: "openai-compatible", label: "OpenAI-Compatible (Ollama, llama.cpp, LM Studio, OpenAI)" },
                { value: "anthropic", label: "Anthropic (Claude)" },
                { value: "google", label: "Google (Gemini)" },
                { value: "openrouter", label: "OpenRouter" },
              ]}
            />
            <Input
              label="API Base URL"
              placeholder="http://localhost:11434/v1"
              value={currentProvider.baseUrl}
              onChange={(e) => updateProvider(currentProvider.id, { baseUrl: e.target.value })}
            />
            <Input
              label="API Key (optional for local servers)"
              type="password"
              placeholder="sk-..."
              value={currentProvider.apiKey}
              onChange={(e) => updateProvider(currentProvider.id, { apiKey: e.target.value })}
            />
            <Input
              label="Default Model ID"
              placeholder="e.g. llama3.2, gpt-4o, claude-3-7-sonnet-latest"
              value={currentProvider.defaultModel}
              onChange={(e) => {
                const model = e.target.value;
                const models = currentProvider.models.includes(model)
                  ? currentProvider.models
                  : [model, ...currentProvider.models].filter(Boolean);
                updateProvider(currentProvider.id, { defaultModel: model, models });
                if (s.activeProviderId === currentProvider.id) {
                  set({ activeModel: model });
                }
              }}
            />
            <Input
              label="Available Models (comma-separated)"
              value={currentProvider.models.join(", ")}
              onChange={(e) => {
                const models = e.target.value
                  .split(",")
                  .map((m) => m.trim())
                  .filter(Boolean);
                updateProvider(currentProvider.id, {
                  models: models.length > 0 ? models : [currentProvider.defaultModel],
                });
              }}
            />
          </div>
        </div>
      </div>

      {/* AI AGENTS */}
      <div className="ps-settings-group">
        <h3>AI Agents &amp; Role Prompts</h3>

        <div className="ps-ai-settings-card">
          <div className="ps-ai-settings-top">
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <Select
                label="Select Agent to Edit"
                value={currentAgent.id}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedAgentId(id);
                  set({ activeAgentId: id });
                }}
                options={s.aiAgents.map((a) => ({
                  value: a.id,
                  label: `${a.name} (${a.role})`,
                }))}
              />
              <Badge variant="accent">{`Temp: ${currentAgent.temperature}`}</Badge>
              <Badge variant="neutral">{`Ctx: ${currentAgent.contextWindow.toLocaleString()} tok`}</Badge>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              {DEFAULT_AI_AGENTS.some((a) => a.id === currentAgent.id) && (
                <Button variant="secondary" size="sm" onClick={handleResetAgentPrompt}>
                  Reset Defaults
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={handleAddAgent}>
                + New Agent
              </Button>
              {!DEFAULT_AI_AGENTS.some((a) => a.id === currentAgent.id) && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    deleteAgent(currentAgent.id);
                    toast.info("Agent deleted");
                  }}
                >
                  Delete Agent
                </Button>
              )}
            </div>
          </div>

          <div className="ps-ai-settings-grid">
            <Input
              label="Agent Name"
              value={currentAgent.name}
              onChange={(e) => updateAgent(currentAgent.id, { name: e.target.value })}
            />
            <div className="ps-field">
              <label className="ps-field-label">
                Temperature ({currentAgent.temperature.toFixed(2)})
              </label>
              <input
                type="range"
                min="0"
                max="2"
                step="0.05"
                value={currentAgent.temperature}
                onChange={(e) =>
                  updateAgent(currentAgent.id, { temperature: Number(e.target.value) })
                }
              />
              <span className="ps-field-hint">
                Lower (0.2) = precise editing · Higher (0.8+) = creative brainstorming
              </span>
            </div>
            <Select
              label="Context Window (ctx tokens)"
              value={String(currentAgent.contextWindow)}
              onChange={(e) =>
                updateAgent(currentAgent.id, { contextWindow: Number(e.target.value) })
              }
              options={[
                { value: "4096", label: "4,096 tokens (4K)" },
                { value: "8192", label: "8,192 tokens (8K)" },
                { value: "16384", label: "16,384 tokens (16K)" },
                { value: "32768", label: "32,768 tokens (32K)" },
                { value: "65536", label: "65,536 tokens (64K)" },
                { value: "131072", label: "131,072 tokens (128K)" },
              ]}
            />
            <Select
              label="Max Output Tokens"
              value={String(currentAgent.maxTokens)}
              onChange={(e) =>
                updateAgent(currentAgent.id, { maxTokens: Number(e.target.value) })
              }
              options={[
                { value: "512", label: "512 tokens" },
                { value: "1024", label: "1,024 tokens" },
                { value: "2048", label: "2,048 tokens" },
                { value: "4096", label: "4,096 tokens" },
                { value: "8192", label: "8,192 tokens" },
              ]}
            />
            <div className="ps-field">
              <label className="ps-field-label">Extended Thinking / Reasoning</label>
              <label style={{ display: "flex", alignItems: "center", gap: 8, paddingTop: 6 }}>
                <input
                  type="checkbox"
                  checked={currentAgent.thinkingEnabled}
                  onChange={(e) =>
                    updateAgent(currentAgent.id, { thinkingEnabled: e.target.checked })
                  }
                />
                <span>Enable reasoning tokens for supported models</span>
              </label>
            </div>
            {currentAgent.thinkingEnabled && (
              <Select
                label="Reasoning Effort"
                value={currentAgent.thinkingEffort}
                onChange={(e) =>
                  updateAgent(currentAgent.id, {
                    thinkingEffort: e.target.value as ThinkingEffort,
                  })
                }
                options={[
                  { value: "low", label: "Low" },
                  { value: "medium", label: "Medium" },
                  { value: "high", label: "High" },
                ]}
              />
            )}
          </div>

          <div className="ps-field" style={{ marginTop: 12, marginBottom: 0 }}>
            <label className="ps-field-label">System Prompt &amp; Instructions</label>
            <textarea
              className="ps-input"
              rows={5}
              value={currentAgent.systemPrompt}
              onChange={(e) => updateAgent(currentAgent.id, { systemPrompt: e.target.value })}
              placeholder="System instructions for this agent role…"
            />
          </div>
        </div>
      </div>

      {/* SERVER & SYSTEM STARTUP */}
      <div className="ps-settings-group">
        <h3>Server &amp; System Startup</h3>

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span>PubScript Server</span>
              <Badge
                variant={!s.serverEnabled ? "neutral" : serverOnline ? "success" : "warning"}
              >
                {!s.serverEnabled
                  ? "Off (Local Mode)"
                  : serverOnline
                    ? `Online · Port ${activeRunningPort ?? s.serverPort}`
                    : `Standby · Port ${s.serverPort}`}
              </Badge>
            </div>
            <div className="ps-settings-desc">
              Toggle the PubScript API &amp; SQLite server on or off. When toggled off, PubScript runs in local offline storage mode.
            </div>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={s.serverEnabled}
              disabled={savingServerCfg}
              onChange={(e) => void handleToggleServerEnabled(e.target.checked)}
            />
            <span style={{ fontSize: 13, fontWeight: 600 }}>
              {s.serverEnabled ? "Server On" : "Server Off"}
            </span>
          </label>
        </div>

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Server port</div>
            <div className="ps-settings-desc">
              TCP port for the local/self-hosted PubScript server (1024–65535). Default: 8081 (web) / 18081 (desktop).
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <input
              type="number"
              className="ps-input"
              min={1024}
              max={65535}
              style={{ width: 110 }}
              value={portDraft}
              onChange={(e) => setPortDraft(e.target.value)}
              aria-label="Server port"
            />
            <Button
              variant="secondary"
              size="sm"
              disabled={savingServerCfg}
              onClick={() => void handleApplyServerPort()}
            >
              Apply Port
            </Button>
          </div>
        </div>

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Start on system start</div>
            <div className="ps-settings-desc">
              Automatically launch the PubScript server when you log in or boot the system (configures systemd user service &amp; XDG autostart).
            </div>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={s.serverStartOnBoot}
              disabled={savingServerCfg}
              onChange={(e) => void handleToggleStartOnBoot(e.target.checked)}
            />
            <span style={{ fontSize: 13 }}>
              {s.serverStartOnBoot ? "Enabled" : "Disabled"}
            </span>
          </label>
        </div>
      </div>

      {/* WRITING & PROOFING */}
      <div className="ps-settings-group">
        <h3>Writing &amp; Proofing</h3>

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Word count goal</div>
            <div className="ps-settings-desc">Target length for your manuscript.</div>
          </div>
          <Select
            value={String(s.wordCountGoal)}
            onChange={(e) => set({ wordCountGoal: Number(e.target.value) })}
            options={[20_000, 40_000, 60_000, 80_000, 100_000, 120_000, 150_000].map((n) => ({
              value: String(n),
              label: `${(n / 1000).toFixed(0)},000 words`,
            }))}
          />
        </div>

        <div className="ps-settings-row">
          <div>
            <div className="ps-settings-label">Auto-save</div>
            <div className="ps-settings-desc">Persist manuscript changes automatically.</div>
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
            <div className="ps-settings-label">Spellcheck</div>
            <div className="ps-settings-desc">
              Underline misspelled words as you write using the bundled offline dictionary.
            </div>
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
            <div>
              <div className="ps-settings-label">Spellcheck Language</div>
              <div className="ps-settings-desc">Active dictionary for spelling checks.</div>
            </div>
            <Select
              value={s.spellcheckLanguage}
              onChange={(e) => set({ spellcheckLanguage: e.target.value })}
              options={[
                { value: "en_US", label: "English (US)" },
                { value: "en_GB", label: "English (UK)" },
                { value: "ca_ES", label: "Català (Espanya)" },
              ]}
            />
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

        {s.enableGrammarCheck && (
          <div className="ps-settings-row">
            <div>
              <div className="ps-settings-label">Grammar provider</div>
              <div className="ps-settings-desc">Local built-in rules or LanguageTool server.</div>
            </div>
            <Select
              value={s.grammarProvider}
              onChange={(e) =>
                set({ grammarProvider: e.target.value as AppSettings["grammarProvider"] })
              }
              options={[
                { value: "local", label: "Built-in (Local)" },
                { value: "languagetool", label: "LanguageTool (Self-hosted / Cloud)" },
              ]}
            />
          </div>
        )}

        {s.enableGrammarCheck && s.grammarProvider === "languagetool" && (
          <div className="ps-settings-row">
            <div style={{ flex: 1 }}>
              <div className="ps-settings-label">LanguageTool API key</div>
              <div className="ps-settings-desc">Optional — uses the public or local endpoint without a key.</div>
            </div>
            <Input
              type="password"
              placeholder="Optional API key"
              value={s.grammarApiKey}
              onChange={(e) => set({ grammarApiKey: e.target.value })}
            />
          </div>
        )}
      </div>

      <div className="ps-settings-row">
        <div>
          <div className="ps-settings-label">Reset to defaults</div>
          <div className="ps-settings-desc">Restore default theme, providers, agents, and preferences.</div>
        </div>
        <Button
          variant="danger"
          size="sm"
          onClick={() => {
            reset();
            toast.info("Settings reset to defaults");
          }}
        >
          Reset All Settings
        </Button>
      </div>
    </div>
  );
}
