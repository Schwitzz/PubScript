import { useState } from "react";
import {
  BUILTIN_CRAFT_CATALOG,
  isSafeCraftUrl,
  type CraftResourceKind,
  type ProviderKind,
  type ThinkingEffort,
} from "@pubscript/ai";
import { Badge, Button, Select, toast } from "@pubscript/ui";
import { DEFAULT_AI_AGENTS, useSettings } from "../../../store/settings.js";
import {
  ZenCard,
  ZenDrillRow,
  ZenHeader,
  ZenRow,
  ZenSwitch,
} from "../SettingsControls.js";

export type AISubView = "providers" | "agents" | "craft" | null;

export function AISection({
  canManageProviders,
  initialSubView = null,
}: {
  canManageProviders: boolean;
  initialSubView?: AISubView;
}) {
  const s = useSettings();
  const set = useSettings((st) => st.set);
  const updateProvider = useSettings((st) => st.updateProvider);
  const addProvider = useSettings((st) => st.addProvider);
  const deleteProvider = useSettings((st) => st.deleteProvider);
  const updateAgent = useSettings((st) => st.updateAgent);
  const addAgent = useSettings((st) => st.addAgent);
  const deleteAgent = useSettings((st) => st.deleteAgent);
  const probeProviderModels = useSettings((st) => st.probeProviderModels);
  const addCraftResource = useSettings((st) => st.addCraftResource);
  const deleteCraftResource = useSettings((st) => st.deleteCraftResource);
  const toggleCraftResource = useSettings((st) => st.toggleCraftResource);

  const [subView, setSubView] = useState<AISubView>(
    initialSubView === "providers" && !canManageProviders ? null : initialSubView,
  );
  const [selectedProviderId, setSelectedProviderId] = useState(s.activeProviderId);
  const [selectedAgentId, setSelectedAgentId] = useState(s.activeAgentId);
  const [probing, setProbing] = useState(false);

  // Craft library filter & custom bookmark form
  const [craftFilter, setCraftFilter] = useState("");
  const [craftTitle, setCraftTitle] = useState("");
  const [craftUrl, setCraftUrl] = useState("");
  const [craftCreator, setCraftCreator] = useState("");
  const [craftKind, setCraftKind] = useState<CraftResourceKind>("article");
  const [craftTopics, setCraftTopics] = useState("");
  const [craftSummary, setCraftSummary] = useState("");
  const [addingCraft, setAddingCraft] = useState(false);

  const activeProvider =
    s.aiProviders.find((p) => p.id === s.activeProviderId) ?? s.aiProviders[0]!;
  const editingProvider =
    s.aiProviders.find((p) => p.id === selectedProviderId) ?? activeProvider;
  const currentAgent =
    s.aiAgents.find((a) => a.id === selectedAgentId) ?? s.aiAgents[0]!;
  const activeAgent =
    s.aiAgents.find((a) => a.id === s.activeAgentId) ?? s.aiAgents[0]!;

  const availableModels = Array.from(
    new Set(
      [
        ...(activeProvider?.models ?? []),
        activeProvider?.defaultModel ?? "",
        s.activeModel ?? "",
      ].filter(Boolean),
    ),
  );

  const allCraftResources = [...BUILTIN_CRAFT_CATALOG, ...s.customCraftResources];
  const activeCraftCount = allCraftResources.filter(
    (r) => !s.disabledCraftResourceIds.includes(r.id),
  ).length;

  const handleProbeModels = async (providerId: string, providerName: string) => {
    setProbing(true);
    try {
      const models = await probeProviderModels(providerId);
      toast.success(
        `Loaded ${models.length} model${models.length === 1 ? "" : "s"} from ${providerName}`,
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
    toast.success(`Added "${created.name}"`);
  };

  const handleAddAgent = () => {
    const created = addAgent({
      name: `Custom Assistant ${s.aiAgents.length + 1}`,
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
    toast.success(`Created "${created.name}"`);
  };

  const handleResetAgentPrompt = () => {
    const def = DEFAULT_AI_AGENTS.find((a) => a.id === currentAgent.id);
    if (!def) return;
    updateAgent(currentAgent.id, {
      temperature: def.temperature,
      contextWindow: def.contextWindow,
      maxTokens: def.maxTokens,
      thinkingEnabled: def.thinkingEnabled,
      thinkingEffort: def.thinkingEffort,
      systemPrompt: def.systemPrompt,
    });
    toast.info(`Restored ${def.name} defaults`);
  };

  const handleAddCraft = () => {
    const title = craftTitle.trim();
    const url = craftUrl.trim();
    if (!title) {
      toast.warning("Enter a title for the craft guide.");
      return;
    }
    if (!isSafeCraftUrl(url)) {
      toast.warning("Enter a valid http:// or https:// URL.");
      return;
    }
    const topics = craftTopics
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    addCraftResource({
      title,
      url,
      creator: craftCreator.trim() || "Personal Bookmark",
      kind: craftKind,
      topics: topics.length > 0 ? topics : ["writing craft"],
      roles: ["editor", "reader", "publisher", "co-author"],
      summary:
        craftSummary.trim() ||
        `Author-curated writing craft reference on ${topics.join(", ") || title}.`,
    });
    setCraftTitle("");
    setCraftUrl("");
    setCraftCreator("");
    setCraftTopics("");
    setCraftSummary("");
    setAddingCraft(false);
    toast.success(`Added "${title}" to Craft Library`);
  };

  /* ---------- Sub-View 1: Manage AI Providers (Layer 3) ---------- */
  if (subView === "providers" && canManageProviders && editingProvider) {
    return (
      <div className="ps-zen-inner">
        <ZenHeader
          title="AI Providers"
          subtitle="Configure local or cloud endpoints used by your studio."
          backLabel="Back to AI Studio"
          onBack={() => setSubView(null)}
          action={
            <Button variant="secondary" size="sm" onClick={handleAddProvider}>
              + Add Provider
            </Button>
          }
        />

        <ZenCard title="Saved Providers">
          <div className="ps-zen-pill-list">
            {s.aiProviders.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`ps-zen-pill${p.id === editingProvider.id ? " is-active" : ""}`}
                onClick={() => setSelectedProviderId(p.id)}
              >
                <span>{p.name}</span>
                {p.id === s.activeProviderId && <Badge variant="accent">Active</Badge>}
              </button>
            ))}
          </div>
        </ZenCard>

        <ZenCard
          title={editingProvider.name}
          meta={
            editingProvider.id !== s.activeProviderId ? (
              <button
                type="button"
                className="ps-zen-link-btn"
                onClick={() => {
                  set({
                    activeProviderId: editingProvider.id,
                    activeModel: editingProvider.defaultModel || editingProvider.models[0] || "",
                  });
                  toast.success(`Switched active provider to ${editingProvider.name}`);
                }}
              >
                Set as Active
              </button>
            ) : (
              "Active Provider"
            )
          }
        >
          <div className="ps-zen-form-grid">
            <div className="ps-zen-field">
              <label htmlFor="zen-prov-name">Display Name</label>
              <input
                id="zen-prov-name"
                type="text"
                className="ps-zen-input"
                value={editingProvider.name}
                onChange={(e) => updateProvider(editingProvider.id, { name: e.target.value })}
              />
            </div>

            <div className="ps-zen-field">
              <label htmlFor="zen-prov-kind">Protocol</label>
              <Select
                value={editingProvider.kind}
                onChange={(e) =>
                  updateProvider(editingProvider.id, { kind: e.target.value as ProviderKind })
                }
                options={[
                  { value: "ollama", label: "Ollama" },
                  { value: "llamacpp", label: "llama.cpp Server" },
                  { value: "lmstudio", label: "LM Studio" },
                  { value: "openai-compatible", label: "OpenAI-Compatible" },
                  { value: "openai", label: "OpenAI" },
                  { value: "anthropic", label: "Anthropic" },
                  { value: "google", label: "Google Gemini" },
                ]}
              />
            </div>
          </div>

          <ZenRow label="Endpoint URL" stacked>
            <input
              type="text"
              className="ps-zen-input ps-zen-input--mono"
              value={editingProvider.baseUrl}
              onChange={(e) => updateProvider(editingProvider.id, { baseUrl: e.target.value })}
              placeholder="http://localhost:11434/v1"
              aria-label="Provider endpoint URL"
            />
          </ZenRow>

          <ZenRow
            label="API Key"
            description="Optional for local servers (Ollama, llama.cpp, LM Studio)."
            stacked
          >
            <input
              type="password"
              className="ps-zen-input ps-zen-input--mono"
              value={editingProvider.apiKey}
              onChange={(e) => updateProvider(editingProvider.id, { apiKey: e.target.value })}
              placeholder="sk-…"
              aria-label="Provider API key"
            />
          </ZenRow>

          <ZenRow label="Default Model" stacked>
            <div style={{ display: "flex", gap: 8, width: "100%", flexWrap: "wrap" }}>
              <input
                type="text"
                className="ps-zen-input ps-zen-input--mono"
                style={{ flex: 1, minWidth: 180 }}
                value={editingProvider.defaultModel}
                onChange={(e) => {
                  const model = e.target.value;
                  updateProvider(editingProvider.id, { defaultModel: model });
                  if (editingProvider.id === s.activeProviderId) {
                    set({ activeModel: model });
                  }
                }}
                placeholder="Model ID"
                aria-label="Default model ID"
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={probing}
                onClick={() => void handleProbeModels(editingProvider.id, editingProvider.name)}
              >
                {probing ? "Checking…" : "Fetch Models"}
              </Button>
            </div>
          </ZenRow>

          <ZenRow
            label="Vision Support"
            description="Allow image attachments when chatting with this provider."
          >
            <ZenSwitch
              ariaLabel="Enable vision support"
              checked={Boolean(editingProvider.visionEnabled)}
              onChange={(visionEnabled) => updateProvider(editingProvider.id, { visionEnabled })}
            />
          </ZenRow>

          {s.aiProviders.length > 1 && (
            <ZenRow label="Remove Provider" description="Delete this connection from your studio.">
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  deleteProvider(editingProvider.id);
                  const fallback = s.aiProviders.find((p) => p.id !== editingProvider.id);
                  if (fallback) setSelectedProviderId(fallback.id);
                  toast.info(`Removed "${editingProvider.name}"`);
                }}
              >
                Delete
              </Button>
            </ZenRow>
          )}
        </ZenCard>
      </div>
    );
  }

  /* ---------- Sub-View 2: Customize Assistants & Prompts (Layer 3) ---------- */
  if (subView === "agents" && currentAgent) {
    const isBuiltIn = DEFAULT_AI_AGENTS.some((a) => a.id === currentAgent.id);
    return (
      <div className="ps-zen-inner">
        <ZenHeader
          title="Writing Assistants"
          subtitle="Shape how each editorial partner reads, critiques, and co-writes with you."
          backLabel="Back to AI Studio"
          onBack={() => setSubView(null)}
          action={
            <Button variant="secondary" size="sm" onClick={handleAddAgent}>
              + New Assistant
            </Button>
          }
        />

        <ZenCard title="Assistants">
          <div className="ps-zen-pill-list">
            {s.aiAgents.map((a) => (
              <button
                key={a.id}
                type="button"
                className={`ps-zen-pill${a.id === currentAgent.id ? " is-active" : ""}`}
                onClick={() => setSelectedAgentId(a.id)}
              >
                <span>{a.name}</span>
                {a.id === s.activeAgentId && <Badge variant="accent">Active</Badge>}
              </button>
            ))}
          </div>
        </ZenCard>

        <ZenCard
          title={currentAgent.name}
          meta={
            isBuiltIn ? (
              <button type="button" className="ps-zen-link-btn" onClick={handleResetAgentPrompt}>
                Restore Default
              </button>
            ) : undefined
          }
        >
          <div className="ps-zen-form-grid">
            <div className="ps-zen-field">
              <label htmlFor="zen-agent-name">Name</label>
              <input
                id="zen-agent-name"
                type="text"
                className="ps-zen-input"
                value={currentAgent.name}
                onChange={(e) => updateAgent(currentAgent.id, { name: e.target.value })}
              />
            </div>

            <div className="ps-zen-field">
              <label htmlFor="zen-agent-temp">Creativity ({currentAgent.temperature.toFixed(2)})</label>
              <input
                id="zen-agent-temp"
                type="range"
                min={0}
                max={1.2}
                step={0.05}
                value={currentAgent.temperature}
                onChange={(e) =>
                  updateAgent(currentAgent.id, { temperature: parseFloat(e.target.value) })
                }
              />
            </div>

            <div className="ps-zen-field">
              <label htmlFor="zen-agent-ctx">Context Window</label>
              <input
                id="zen-agent-ctx"
                type="number"
                className="ps-zen-input"
                min={4096}
                step={4096}
                value={currentAgent.contextWindow}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (!Number.isNaN(v) && v >= 1024) {
                    updateAgent(currentAgent.id, { contextWindow: v });
                  }
                }}
              />
            </div>

            <div className="ps-zen-field">
              <label htmlFor="zen-agent-max">Max Reply Tokens</label>
              <input
                id="zen-agent-max"
                type="number"
                className="ps-zen-input"
                min={256}
                step={256}
                value={currentAgent.maxTokens}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (!Number.isNaN(v) && v >= 128) {
                    updateAgent(currentAgent.id, { maxTokens: v });
                  }
                }}
              />
            </div>
          </div>

          <ZenRow
            label="Deep Reasoning"
            description="Let reasoning models think through plot and character nuances before replying."
          >
            <ZenSwitch
              ariaLabel="Enable reasoning"
              checked={Boolean(currentAgent.thinkingEnabled)}
              onChange={(thinkingEnabled) => updateAgent(currentAgent.id, { thinkingEnabled })}
            />
          </ZenRow>

          {currentAgent.thinkingEnabled && (
            <ZenRow label="Reasoning Depth">
              <Select
                value={currentAgent.thinkingEffort ?? "medium"}
                onChange={(e) =>
                  updateAgent(currentAgent.id, {
                    thinkingEffort: e.target.value as ThinkingEffort,
                  })
                }
                options={[
                  { value: "low", label: "Light" },
                  { value: "medium", label: "Balanced" },
                  { value: "high", label: "Deep" },
                ]}
              />
            </ZenRow>
          )}

          <ZenRow label="Role Instructions (System Prompt)" stacked>
            <textarea
              className="ps-zen-textarea"
              value={currentAgent.systemPrompt}
              onChange={(e) => updateAgent(currentAgent.id, { systemPrompt: e.target.value })}
              aria-label="System prompt"
            />
          </ZenRow>

          {!isBuiltIn && (
            <ZenRow label="Delete Assistant" description="Remove this custom assistant.">
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  deleteAgent(currentAgent.id);
                  setSelectedAgentId(s.aiAgents[0]?.id ?? "editor");
                  toast.info(`Deleted "${currentAgent.name}"`);
                }}
              >
                Delete
              </Button>
            </ZenRow>
          )}
        </ZenCard>
      </div>
    );
  }

  /* ---------- Sub-View 3: Curate Craft Library (Layer 3) ---------- */
  if (subView === "craft") {
    const q = craftFilter.trim().toLowerCase();
    const filtered = allCraftResources.filter(
      (r) =>
        !q ||
        r.title.toLowerCase().includes(q) ||
        r.creator.toLowerCase().includes(q) ||
        r.topics.some((t) => t.toLowerCase().includes(q)),
    );

    return (
      <div className="ps-zen-inner">
        <ZenHeader
          title="Craft Library"
          subtitle="Verified writing craft guides retrieved locally to ground editorial feedback."
          backLabel="Back to AI Studio"
          onBack={() => setSubView(null)}
          action={
            <Button variant="secondary" size="sm" onClick={() => setAddingCraft((v) => !v)}>
              {addingCraft ? "Cancel" : "+ Add Bookmark"}
            </Button>
          }
        />

        {addingCraft && (
          <ZenCard title="New Craft Guide">
            <div className="ps-zen-form-grid">
              <div className="ps-zen-field">
                <label htmlFor="zen-craft-title">Title</label>
                <input
                  id="zen-craft-title"
                  type="text"
                  className="ps-zen-input"
                  value={craftTitle}
                  onChange={(e) => setCraftTitle(e.target.value)}
                  placeholder="On Dialogue Subtext"
                />
              </div>
              <div className="ps-zen-field">
                <label htmlFor="zen-craft-url">URL</label>
                <input
                  id="zen-craft-url"
                  type="url"
                  className="ps-zen-input"
                  value={craftUrl}
                  onChange={(e) => setCraftUrl(e.target.value)}
                  placeholder="https://…"
                />
              </div>
              <div className="ps-zen-field">
                <label htmlFor="zen-craft-creator">Author / Source</label>
                <input
                  id="zen-craft-creator"
                  type="text"
                  className="ps-zen-input"
                  value={craftCreator}
                  onChange={(e) => setCraftCreator(e.target.value)}
                  placeholder="Optional"
                />
              </div>
              <div className="ps-zen-field">
                <label htmlFor="zen-craft-kind">Format</label>
                <Select
                  value={craftKind}
                  onChange={(e) => setCraftKind(e.target.value as CraftResourceKind)}
                  options={[
                    { value: "article", label: "Article" },
                    { value: "book", label: "Book" },
                    { value: "lecture", label: "Lecture" },
                    { value: "podcast", label: "Podcast" },
                    { value: "video", label: "Video" },
                  ]}
                />
              </div>
            </div>
            <ZenRow label="Topics (comma-separated)" stacked>
              <input
                type="text"
                className="ps-zen-input"
                value={craftTopics}
                onChange={(e) => setCraftTopics(e.target.value)}
                placeholder="pacing, dialogue, scene structure"
              />
            </ZenRow>
            <ZenRow label="Short Note" stacked>
              <div style={{ display: "flex", gap: 8, width: "100%" }}>
                <input
                  type="text"
                  className="ps-zen-input"
                  style={{ flex: 1 }}
                  value={craftSummary}
                  onChange={(e) => setCraftSummary(e.target.value)}
                  placeholder="Key takeaway for your assistant"
                />
                <Button variant="primary" size="sm" onClick={handleAddCraft}>
                  Save
                </Button>
              </div>
            </ZenRow>
          </ZenCard>
        )}

        <ZenCard title={`Guides (${activeCraftCount} of ${allCraftResources.length} active)`}>
          <ZenRow label="Filter Guides" stacked>
            <input
              type="text"
              className="ps-zen-input"
              value={craftFilter}
              onChange={(e) => setCraftFilter(e.target.value)}
              placeholder="Search by title, author, or craft topic…"
              aria-label="Filter craft guides"
            />
          </ZenRow>

          <div style={{ maxHeight: 420, overflowY: "auto" }}>
            {filtered.map((item) => {
              const enabled = !s.disabledCraftResourceIds.includes(item.id);
              const isCustom = Boolean(item.custom);
              return (
                <ZenRow
                  key={item.id}
                  label={
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: "inherit", textDecoration: "none" }}
                    >
                      {item.title}
                    </a>
                  }
                  description={`${item.creator} · ${item.summary}`}
                >
                  {isCustom && (
                    <button
                      type="button"
                      className="ps-zen-link-btn"
                      onClick={() => deleteCraftResource(item.id)}
                    >
                      Remove
                    </button>
                  )}
                  <ZenSwitch
                    ariaLabel={`Toggle ${item.title}`}
                    checked={enabled}
                    onChange={() => toggleCraftResource(item.id)}
                  />
                </ZenRow>
              );
            })}
          </div>
        </ZenCard>
      </div>
    );
  }

  /* ---------- Layer 1: Calm AI Studio Hub ---------- */
  return (
    <div className="ps-zen-inner">
      <ZenHeader
        title="AI Studio"
        subtitle="Your quiet editorial partner, model choice, and writing craft library."
      />

      <ZenCard
        title="Model"
        meta={
          !canManageProviders ? (
            <Badge variant="neutral">Managed by Host</Badge>
          ) : (
            activeProvider?.name
          )
        }
      >
        <ZenRow
          label="Default Model"
          description="Model used when chatting, editing, or brainstorming in the AI Studio."
          stacked
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", minWidth: 0 }}>
            {availableModels.length > 0 ? (
              <Select
                style={{ flex: 1, minWidth: 0, maxWidth: "100%" }}
                value={s.activeModel || availableModels[0]!}
                onChange={(e) => {
                  const model = e.target.value;
                  set({ activeModel: model });
                  if (activeProvider) {
                    updateProvider(activeProvider.id, { defaultModel: model });
                  }
                }}
                options={availableModels.map((m) => ({ value: m, label: m }))}
              />
            ) : (
              <span style={{ fontSize: 12.5, color: "var(--ps-text-muted)", flex: 1 }}>
                No models loaded
              </span>
            )}
            {activeProvider && (
              <Button
                variant="secondary"
                size="sm"
                disabled={probing}
                onClick={() => void handleProbeModels(activeProvider.id, activeProvider.name)}
              >
                {probing ? "…" : "Refresh"}
              </Button>
            )}
          </div>
        </ZenRow>

        {canManageProviders && (
          <ZenDrillRow
            label="Manage AI Providers"
            description="Endpoints, local servers, API keys, and vision support."
            summary={activeProvider?.name ?? "None"}
            onClick={() => {
              if (activeProvider) setSelectedProviderId(activeProvider.id);
              setSubView("providers");
            }}
          />
        )}
      </ZenCard>

      <ZenCard title="Editorial Partner">
        <ZenRow
          label="Active Assistant"
          description="Choose which role greets you first in the AI Studio sidebar."
        >
          <Select
            value={activeAgent?.id ?? s.activeAgentId}
            onChange={(e) => set({ activeAgentId: e.target.value })}
            options={s.aiAgents.map((a) => ({ value: a.id, label: a.name }))}
          />
        </ZenRow>

        <ZenDrillRow
          label="Customize Assistants & Prompts"
          description="Adjust tone, creativity, reasoning depth, and role instructions."
          summary={`${s.aiAgents.length} roles`}
          onClick={() => {
            if (activeAgent) setSelectedAgentId(activeAgent.id);
            setSubView("agents");
          }}
        />
      </ZenCard>

      <ZenCard title="Craft Knowledge">
        <ZenRow
          label="Use Craft Library (Local RAG)"
          description="Grounds suggestions with verified fiction craft references—completely offline."
        >
          <ZenSwitch
            ariaLabel="Use Craft Library"
            checked={s.enableCraftRag}
            onChange={(enableCraftRag) => set({ enableCraftRag })}
          />
        </ZenRow>

        <ZenDrillRow
          label="Curate Craft Library"
          description="Enable or disable craft guides and save your own bookmarks."
          summary={`${activeCraftCount} active`}
          onClick={() => setSubView("craft")}
        />
      </ZenCard>
    </div>
  );
}
