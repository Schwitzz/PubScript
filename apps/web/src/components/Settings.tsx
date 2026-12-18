import { useState, useEffect } from "react";
import {
  useSettings,
  DEFAULT_AI_AGENTS,
  DEFAULT_TOOLBAR_ITEMS,
  TOOLBAR_CATALOG,
  extractHostAISettings,
  extractHostGeneralSettings,
  type Density,
  type IndentStyle,
  type ToolbarItemId,
  type AppSettings,
  type UIPreset,
} from "../store/settings.js";
import { useProjectStore } from "../store/project-store.js";
import { api } from "../api.js";
import { useAuth } from "./AuthGate.js";
import { DirectoryBrowserModal } from "./DirectoryBrowserModal.js";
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
import {
  BUILTIN_CRAFT_CATALOG,
  isSafeCraftUrl,
  type CraftResourceKind,
  type ProviderKind,
  type ThinkingEffort,
} from "@pubscript/ai";

type SettingsTab = "appearance" | "writing" | "providers" | "agents" | "server" | "about";

const ACCENT_PRESETS = [
  "#7c8bf5",
  "#9d7bff",
  "#3b6ef6",
  "#88c0d0",
  "#52c48c",
  "#33ff9b",
  "#d98a4e",
  "#b5793a",
  "#ff4fd8",
  "#f16d7a",
  "#f0b754",
];

const TEXT_COLOR_PRESETS = [
  { label: "Soft White", color: "#e6e8ee" },
  { label: "Pure White", color: "#ffffff" },
  { label: "Warm Cream", color: "#f2e8df" },
  { label: "Lavender Mist", color: "#e8e6ff" },
  { label: "Terminal Green", color: "#33ff9b" },
  { label: "Amber Phosphor", color: "#ffb84d" },
  { label: "Charcoal Ink", color: "#2c2720" },
  { label: "Deep Slate", color: "#1a202c" },
  { label: "Vintage Sepia", color: "#362819" },
];

export function Settings() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const s = useSettings();
  const isDocker = s.hostRuntimeMode === "docker";
  const canConfigureAI = isAdmin || s.hostAllowLocalAI;
  // Localhost access (Desktop .deb/Windows app or local host browser, excluding Docker)
  const isLocalhost =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1" ||
      window.location.hostname === "::1" ||
      window.location.hostname === "[::1]" ||
      window.location.hostname === "0.0.0.0");
  const canConfigureHostNetwork = !isDocker && isLocalhost;
  const canConfigureServer = isAdmin || canConfigureHostNetwork;
  const set = useSettings((st) => st.set);
  const setTheme = useSettings((st) => st.setTheme);
  const setUIPreset = useSettings((st) => st.setUIPreset);
  const applyHostSettingsSnapshot = useSettings((st) => st.applyHostSettingsSnapshot);
  const updateProvider = useSettings((st) => st.updateProvider);
  const addProvider = useSettings((st) => st.addProvider);
  const deleteProvider = useSettings((st) => st.deleteProvider);
  const updateAgent = useSettings((st) => st.updateAgent);
  const addAgent = useSettings((st) => st.addAgent);
  const deleteAgent = useSettings((st) => st.deleteAgent);
  const probeProviderModels = useSettings((st) => st.probeProviderModels);
  const reset = useSettings((st) => st.reset);

  const [activeTab, setActiveTab] = useState<SettingsTab>("appearance");
  const [selectedProviderId, setSelectedProviderId] = useState<string>(s.activeProviderId);
  const [selectedAgentId, setSelectedAgentId] = useState<string>(s.activeAgentId);
  const [probing, setProbing] = useState(false);

  // Server & Project Directory state
  const [hostDraft, setHostDraft] = useState<string>(s.serverHost || "127.0.0.1");
  const [allowedHostsDraft, setAllowedHostsDraft] = useState<string>(
    s.allowedHosts || "localhost, 127.0.0.1",
  );
  const [webPortDraft, setWebPortDraft] = useState<string>(String(s.webPort || 5173));
  const [portDraft, setPortDraft] = useState<string>(String(s.serverPort));
  const [projectDirDraft, setProjectDirDraft] = useState<string>(
    s.projectDirectory || "~/Documents/PubScript",
  );
  const [browseProjectDirOpen, setBrowseProjectDirOpen] = useState<boolean>(false);
  const [serverOnline, setServerOnline] = useState<boolean>(false);
  const [serverAuthError, setServerAuthError] = useState<string | null>(null);
  const [activeRunningHost, setActiveRunningHost] = useState<string>(s.serverHost || "127.0.0.1");
  const [activeRunningPort, setActiveRunningPort] = useState<number | null>(null);
  const [activeRunningWebPort, setActiveRunningWebPort] = useState<number | null>(null);
  const [savingServerCfg, setSavingServerCfg] = useState<boolean>(false);
  const [syncingHost, setSyncingHost] = useState<boolean>(false);
  const [hostSettingsUpdatedAt, setHostSettingsUpdatedAt] = useState<string | null>(null);
  const [serverAbout, setServerAbout] = useState<{
    online: boolean;
    status?: number;
    error?: string;
    version?: string;
    gitSha?: string;
    gitBranch?: string;
    buildTime?: string;
    runtimeMode?: "desktop" | "docker" | "web";
    nodeVersion?: string;
  } | null>(null);

  const clientBuild =
    typeof __PUBSCRIPT_BUILD__ !== "undefined"
      ? __PUBSCRIPT_BUILD__
      : { version: "0.3.5", gitSha: "dev", gitBranch: "main", buildTime: "" };

  const handlePushHostSettings = async (overrides?: {
    shareWithClients?: boolean;
    allowLocalAI?: boolean;
    allowLocalFiles?: boolean;
  }) => {
    setSyncingHost(true);
    try {
      const st = useSettings.getState();
      const share = overrides?.shareWithClients ?? st.shareHostSettingsToClients;
      const allowLocalAI = overrides?.allowLocalAI ?? st.hostAllowLocalAI;
      const allowLocalFiles = overrides?.allowLocalFiles ?? st.hostAllowLocalFiles;
      const res = await api.saveHostSettings(
        {
          shareWithClients: share,
          allowLocalAI,
          allowLocalFiles,
          general: extractHostGeneralSettings(st),
          ai: extractHostAISettings(st),
        },
        st.serverPort,
      );
      if (res.online && res.ok) {
        setHostSettingsUpdatedAt(res.updatedAt);
        toast.success("Published current settings & policies to host server");
      } else if (res.status === 403) {
        toast.warning("Admin permissions are required to publish host settings");
      } else if (res.status === 401) {
        toast.warning("Session expired — please sign in again to publish host settings");
      } else if (res.online && res.error) {
        toast.warning(`Host server returned an error (${res.error})`);
      } else {
        toast.warning("Host server is offline — could not publish settings");
      }
    } finally {
      setSyncingHost(false);
    }
  };

  const handlePullHostSettings = async (opts: { general: boolean; ai: boolean }) => {
    setSyncingHost(true);
    try {
      const st = useSettings.getState();
      const res = await api.getHostSettings(st.serverPort);
      if (!res.online) {
        toast.warning("Host server is offline — could not fetch host settings");
        return;
      }
      if (res.status === 401) {
        toast.warning("Session expired — please sign in again to sync host settings");
        return;
      }
      if (res.error) {
        toast.warning(`Could not sync host settings (${res.error})`);
        return;
      }
      set({
        hostAllowLocalAI: res.allowLocalAI,
        hostAllowLocalFiles: res.allowLocalFiles,
        ...(res.runtimeMode ? { hostRuntimeMode: res.runtimeMode } : {}),
      });
      if (!res.shareWithClients) {
        toast.info("Host is not sharing settings with clients (enable 'Pass host settings to clients' on host)");
        return;
      }
      setHostSettingsUpdatedAt(res.updatedAt);
      const applied = applyHostSettingsSnapshot({
        general: res.general,
        ai: res.ai,
        applyGeneral: opts.general,
        applyAI: opts.ai,
      });
      if (applied) {
        toast.success(
          opts.general && opts.ai
            ? "Synced general & AI settings from host"
            : opts.ai
              ? "Synced AI provider & model settings from host"
              : "Synced general settings from host",
        );
      } else {
        toast.info("No published settings found on host yet — push from host first");
      }
    } finally {
      setSyncingHost(false);
    }
  };

  const handleToggleKeepFilesOnHost = async (enabled: boolean) => {
    set({ keepFilesOnHost: enabled });
    await useProjectStore.getState().init({ force: true });
    toast.success(
      enabled
        ? "Switched workspace storage to Host Server"
        : "Switched workspace storage to Local Browser",
    );
  };

  const handleToggleKeepHostAI = async (enabled: boolean) => {
    set({ keepHostAISettings: enabled });
    if (enabled) {
      await handlePullHostSettings({ general: false, ai: true });
    } else {
      toast.info("AI Assistant now uses local client provider settings");
    }
  };

  const refreshServerStatus = async (showToast = false) => {
    const portHint = useSettings.getState().serverPort;
    const [cfgRes, hostRes, aboutRes] = await Promise.all([
      api.getServerConfig(portHint),
      api.getHostSettings(portHint),
      api.getAbout(portHint),
    ]);

    setServerAbout(aboutRes);
    const reachable = cfgRes.online || aboutRes.online || hostRes.online;
    setServerOnline(reachable);

    if (cfgRes.online && cfgRes.ok) {
      setServerAuthError(null);
      setActiveRunningHost(cfgRes.activeHost ?? cfgRes.host ?? useSettings.getState().serverHost);
      setActiveRunningPort(cfgRes.activePort ?? cfgRes.port);
      setActiveRunningWebPort(cfgRes.activeWebPort ?? cfgRes.webPort ?? useSettings.getState().webPort);
      if (cfgRes.host) setHostDraft(cfgRes.host);
      if (cfgRes.allowedHosts) setAllowedHostsDraft(cfgRes.allowedHosts);
      setPortDraft(String(cfgRes.port));
      if (cfgRes.webPort) setWebPortDraft(String(cfgRes.webPort));
      if (cfgRes.projectDirectory) setProjectDirDraft(cfgRes.projectDirectory);
      set({
        serverEnabled: cfgRes.enabled,
        ...(cfgRes.host ? { serverHost: cfgRes.host } : {}),
        ...(cfgRes.allowedHosts ? { allowedHosts: cfgRes.allowedHosts } : {}),
        serverPort: cfgRes.port,
        ...(cfgRes.webPort ? { webPort: cfgRes.webPort } : {}),
        serverStartOnBoot: cfgRes.startOnBoot,
        ...(cfgRes.projectDirectory ? { projectDirectory: cfgRes.projectDirectory } : {}),
        ...(cfgRes.runtimeMode ? { hostRuntimeMode: cfgRes.runtimeMode } : {}),
      });
    } else if (cfgRes.online && cfgRes.status === 401) {
      setServerAuthError("Session not authenticated with host server — please sign out and sign in again.");
    } else if (cfgRes.online && cfgRes.error) {
      setServerAuthError(`Host server returned ${cfgRes.error} (HTTP ${cfgRes.status ?? ""}).`);
    } else {
      setServerAuthError(null);
    }

    if (hostRes.online && !hostRes.error) {
      setHostSettingsUpdatedAt(hostRes.updatedAt);
      set({
        hostAllowLocalAI: hostRes.allowLocalAI,
        hostAllowLocalFiles: hostRes.allowLocalFiles,
        ...(hostRes.runtimeMode ? { hostRuntimeMode: hostRes.runtimeMode } : {}),
      });
    } else if (aboutRes.online && aboutRes.runtimeMode) {
      set({ hostRuntimeMode: aboutRes.runtimeMode });
    }

    if (showToast) {
      if (reachable) {
        const verLabel = aboutRes.version ? `v${aboutRes.version}` : "online";
        const shaLabel = aboutRes.gitSha ? ` (${aboutRes.gitSha})` : "";
        toast.info(`Host server ${verLabel}${shaLabel} reachable`);
      } else {
        toast.warning("Host server unreachable");
      }
    }
  };

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (cancelled) return;
      await refreshServerStatus(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  useEffect(() => {
    if (!canConfigureServer && activeTab === "server") {
      setActiveTab("appearance");
    } else if (!canConfigureAI && (activeTab === "providers" || activeTab === "agents")) {
      setActiveTab("appearance");
    }
  }, [canConfigureServer, canConfigureAI, activeTab]);

  const currentProvider =
    s.aiProviders.find((p) => p.id === selectedProviderId) ?? s.aiProviders[0]!;
  const currentAgent =
    s.aiAgents.find((a) => a.id === selectedAgentId) ?? s.aiAgents[0]!;

  const addCraftResource = useSettings((st) => st.addCraftResource);
  const deleteCraftResource = useSettings((st) => st.deleteCraftResource);
  const toggleCraftResource = useSettings((st) => st.toggleCraftResource);
  const setCraftResourceGroupEnabled = useSettings((st) => st.setCraftResourceGroupEnabled);
  const [craftTitle, setCraftTitle] = useState("");
  const [craftUrl, setCraftUrl] = useState("");
  const [craftCreator, setCraftCreator] = useState("");
  const [craftKind, setCraftKind] = useState<CraftResourceKind>("article");
  const [craftTopics, setCraftTopics] = useState("");
  const [craftSummary, setCraftSummary] = useState("");
  const [craftCatalogOpen, setCraftCatalogOpen] = useState(false);
  const [craftFilter, setCraftFilter] = useState("");

  const handleAddCraftResource = () => {
    const title = craftTitle.trim();
    const url = craftUrl.trim();
    if (!title) {
      toast.warning("Enter a title for the craft resource.");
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
    toast.success(`Added "${title}" to your Craft RAG library.`);
  };

  const activeThemeDefaultText =
    THEME_TOKENS[s.theme]?.css["--ps-text"] ?? "#e6e8ee";
  const activeThemeDefaultAccent =
    THEME_TOKENS[s.theme]?.css["--ps-accent"] ?? "#7c8bf5";

  const reportServerConfigResult = (
    res: { online: boolean; ok?: boolean; status?: number; error?: string },
    successMsg: string,
    onlineOverride?: boolean,
  ): boolean => {
    if (res.online && res.ok) {
      setServerOnline(onlineOverride ?? true);
      setServerAuthError(null);
      toast.success(successMsg);
      return true;
    }
    if (res.status === 403) {
      setServerOnline(true);
      toast.warning("Admin permissions are required to change server settings");
      return false;
    }
    if (res.status === 401) {
      setServerOnline(true);
      setServerAuthError("Session not authenticated with host server — please sign out and sign in again.");
      toast.warning("Session expired — please sign in again to save server settings");
      return false;
    }
    if (res.online && res.error) {
      setServerOnline(true);
      toast.warning(`Host server returned an error (${res.error})`);
      return false;
    }
    setServerOnline(false);
    toast.warning("Host server is offline — saved locally, will apply when server is reachable");
    return false;
  };

  const handleSaveProjectDirectory = async (dirPath?: string) => {
    const target = (dirPath ?? projectDirDraft).trim() || "~/Documents/PubScript";
    setProjectDirDraft(target);
    set({ projectDirectory: target });
    setSavingServerCfg(true);
    try {
      const res = await api.updateServerConfig({ projectDirectory: target }, s.serverPort);
      reportServerConfigResult(res, `Main project directory set to ${target}`);
    } finally {
      setSavingServerCfg(false);
    }
  };

  const handleToggleServerEnabled = async (enabled: boolean) => {
    set({ serverEnabled: enabled });
    setSavingServerCfg(true);
    try {
      const res = await api.updateServerConfig({ enabled }, s.serverPort);
      reportServerConfigResult(
        res,
        enabled
          ? `Server enabled (port ${s.serverPort})`
          : "Server toggled off — using Local Offline Storage mode",
        res.online && enabled,
      );
    } finally {
      setSavingServerCfg(false);
    }
  };

  const handleApplyHostAndAllowed = async (overrideHost?: string, overrideAllowed?: string) => {
    const nextHost = (overrideHost ?? hostDraft).trim() || "127.0.0.1";
    const nextAllowed = (overrideAllowed ?? allowedHostsDraft).trim() || "localhost, 127.0.0.1";
    setHostDraft(nextHost);
    setAllowedHostsDraft(nextAllowed);
    set({ serverHost: nextHost, allowedHosts: nextAllowed });
    setSavingServerCfg(true);
    try {
      const res = await api.updateServerConfig(
        { host: nextHost, allowedHosts: nextAllowed },
        s.serverPort,
      );
      if (reportServerConfigResult(res, `Host (${nextHost}) & Allowed Hosts updated`)) {
        setActiveRunningHost(res.activeHost ?? nextHost);
      }
    } finally {
      setSavingServerCfg(false);
    }
  };

  const handleApplyWebPort = async () => {
    const parsed = parseInt(webPortDraft.trim(), 10);
    if (Number.isNaN(parsed) || parsed < 1024 || parsed > 65535) {
      toast.error("Please enter a valid web app port between 1024 and 65535");
      return;
    }
    set({ webPort: parsed });
    setSavingServerCfg(true);
    try {
      const res = await api.updateServerConfig({ webPort: parsed }, s.serverPort);
      if (reportServerConfigResult(res, `Web App port saved and active on http://localhost:${parsed}`)) {
        setActiveRunningWebPort(res.activeWebPort ?? parsed);
      }
    } finally {
      setSavingServerCfg(false);
    }
  };

  const handleApplyServerPort = async () => {
    const parsed = parseInt(portDraft.trim(), 10);
    if (Number.isNaN(parsed) || parsed < 1024 || parsed > 65535) {
      toast.error("Please enter a valid API server port between 1024 and 65535");
      return;
    }
    set({ serverPort: parsed });
    setSavingServerCfg(true);
    try {
      const res = await api.updateServerConfig({ port: parsed }, s.serverPort);
      if (reportServerConfigResult(res, `API Server port saved (${parsed})`)) {
        setActiveRunningPort(res.activePort ?? parsed);
      }
    } finally {
      setSavingServerCfg(false);
    }
  };

  const handleToggleStartOnBoot = async (startOnBoot: boolean) => {
    set({ serverStartOnBoot: startOnBoot });
    setSavingServerCfg(true);
    try {
      const res = await api.updateServerConfig({ startOnBoot }, s.serverPort);
      reportServerConfigResult(
        res,
        startOnBoot
          ? "Enabled Start on System Start (systemd user service & desktop autostart)"
          : "Disabled Start on System Start",
      );
    } finally {
      setSavingServerCfg(false);
    }
  };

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
        temperature: def.temperature,
        contextWindow: def.contextWindow,
        maxTokens: def.maxTokens,
        thinkingEnabled: def.thinkingEnabled,
        thinkingEffort: def.thinkingEffort,
        systemPrompt: def.systemPrompt,
      });
      toast.info(`Reset ${def.name} to default settings`);
    }
  };

  return (
    <section className="ps-content ps-page-container" aria-label="Settings">
      <div
        style={{
          position: "sticky",
          top: 0,
          zIndex: 20,
          background: "var(--ps-bg)",
          paddingBottom: 12,
          marginBottom: 20,
          borderBottom: "1px solid var(--ps-border)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
            marginBottom: 12,
          }}
        >
          <h2 style={{ margin: 0 }}>Settings</h2>
          <div
            role="group"
            aria-label="Interface Complexity Preset"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: 3,
              borderRadius: 10,
              border: "1px solid var(--ps-border)",
              background: "var(--ps-surface)",
            }}
          >
            {(
              [
                { id: "simple", label: "Simple", desc: "Minimal distraction-free controls" },
                { id: "standard", label: "Standard", desc: "Balanced writing studio" },
                { id: "advanced", label: "Advanced", desc: "All power-user & host controls" },
              ] as Array<{ id: UIPreset; label: string; desc: string }>
            ).map((preset) => {
              const active = s.uiPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.desc}
                  aria-pressed={active}
                  onClick={() => {
                    setUIPreset(preset.id);
                    toast.info(`Switched UI view to ${preset.label} preset`);
                  }}
                  style={{
                    padding: "5px 12px",
                    borderRadius: 7,
                    border: "none",
                    background: active
                      ? "color-mix(in srgb, var(--ps-accent) 22%, var(--ps-surface-2))"
                      : "transparent",
                    color: active ? "var(--ps-accent)" : "var(--ps-text-muted)",
                    fontWeight: active ? 600 : 500,
                    fontSize: 12.5,
                    cursor: "pointer",
                  }}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
        <div
          role="tablist"
          aria-label="Settings Categories"
          style={{
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
            width: "100%",
          }}
        >
          {(
            [
              { id: "appearance" as const, label: "🎨 Appearance & Themes", visible: true },
              { id: "writing" as const, label: "📁 Projects & Writing", visible: true },
              { id: "providers" as const, label: "🔌 AI Providers", visible: canConfigureAI },
              { id: "agents" as const, label: "🤖 AI Agents", visible: canConfigureAI },
              { id: "server" as const, label: "🖧 Server & System", visible: canConfigureServer },
              { id: "about" as const, label: "ℹ About", visible: true },
            ]
          )
            .filter((tab) => tab.visible)
            .map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "8px 16px",
                  borderRadius: 8,
                  border: isActive
                    ? "1.5px solid var(--ps-accent)"
                    : "1px solid var(--ps-border)",
                  background: isActive
                    ? "color-mix(in srgb, var(--ps-accent) 18%, var(--ps-surface-2))"
                    : "var(--ps-surface)",
                  color: "var(--ps-text)",
                  fontWeight: isActive ? 600 : 500,
                  fontSize: 13.5,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: APPEARANCE & THEMES */}
      {activeTab === "appearance" && (
        <div className="ps-settings-group">
          <h3>Appearance &amp; Themes</h3>

          <div className="ps-settings-row">
            <div>
              <div className="ps-settings-label">Theme</div>
            </div>
            <Select
              value={s.theme}
              onChange={(e) => setTheme(e.target.value as ThemeId)}
              options={THEME_IDS.map((id) => ({
                value: id,
                label: THEME_LABELS[id],
              }))}
            />
          </div>

          <div className="ps-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
            <div>
              <div className="ps-settings-label">Theme Palettes</div>
            </div>
            <div className="ps-theme-swatch-grid">
              {THEME_IDS.map((id) => {
                const tok = THEME_TOKENS[id]!;
                const isActive = s.theme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`ps-theme-swatch-card${isActive ? " is-active" : ""}`}
                    onClick={() => setTheme(id)}
                    style={{
                      background: tok.css["--ps-surface"],
                      color: tok.css["--ps-text"],
                      borderColor: isActive
                        ? tok.css["--ps-accent"]
                        : tok.css["--ps-border"],
                    }}
                  >
                    <div className="ps-theme-swatch-title">
                      <span>{tok.label}</span>
                      {isActive && <span>✓</span>}
                    </div>
                    <div className="ps-theme-swatch-dots">
                      <span
                        title="Background"
                        style={{ background: tok.css["--ps-bg"] }}
                      />
                      <span
                        title="Surface"
                        style={{ background: tok.css["--ps-surface-2"] }}
                      />
                      <span
                        title="Accent"
                        style={{ background: tok.css["--ps-accent"] }}
                      />
                      <span
                        title="Text"
                        style={{ background: tok.css["--ps-text"] }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* ACCENT & TEXT COLOR PICKERS (Standard & Advanced presets) */}
          {s.uiPreset !== "simple" && (
            <>
          <div className="ps-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <div>
                <div className="ps-settings-label">Accent Color</div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input
                  type="color"
                  aria-label="Custom accent color picker"
                  value={s.accentColor.startsWith("#") && s.accentColor.length === 7 ? s.accentColor : activeThemeDefaultAccent}
                  onChange={(e) => set({ accentColor: e.target.value })}
                  style={{
                    width: 36,
                    height: 32,
                    padding: 2,
                    borderRadius: 6,
                    border: "1px solid var(--ps-border)",
                    background: "var(--ps-surface-2)",
                    cursor: "pointer",
                  }}
                />
                <input
                  type="text"
                  className="ps-input"
                  value={s.accentColor}
                  onChange={(e) => set({ accentColor: e.target.value })}
                  style={{ width: 100, fontFamily: "var(--ps-font-mono)", fontSize: 12.5 }}
                  placeholder="#7c8bf5"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => set({ accentColor: activeThemeDefaultAccent })}
                >
                  Theme Default
                </Button>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {ACCENT_PRESETS.map((color) => {
                const selected = s.accentColor.toLowerCase() === color.toLowerCase();
                return (
                  <button
                    key={color}
                    type="button"
                    title={`Accent ${color}`}
                    onClick={() => set({ accentColor: color })}
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: "50%",
                      background: color,
                      border: selected ? "3px solid var(--ps-text)" : "2px solid var(--ps-border)",
                      cursor: "pointer",
                      boxShadow: selected ? "0 0 0 2px var(--ps-bg)" : "none",
                    }}
                  />
                );
              })}
            </div>
          </div>

          {/* TEXT COLOR PICKER */}
          <div className="ps-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <div>
                <div className="ps-settings-label">Text Color</div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input
                  type="color"
                  aria-label="Custom text color picker"
                  value={
                    s.textColor && s.textColor.startsWith("#") && s.textColor.length === 7
                      ? s.textColor
                      : activeThemeDefaultText
                  }
                  onChange={(e) => set({ textColor: e.target.value })}
                  style={{
                    width: 36,
                    height: 32,
                    padding: 2,
                    borderRadius: 6,
                    border: "1px solid var(--ps-border)",
                    background: "var(--ps-surface-2)",
                    cursor: "pointer",
                  }}
                />
                <input
                  type="text"
                  className="ps-input"
                  value={s.textColor || activeThemeDefaultText}
                  onChange={(e) => set({ textColor: e.target.value })}
                  style={{ width: 100, fontFamily: "var(--ps-font-mono)", fontSize: 12.5 }}
                  placeholder={activeThemeDefaultText}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => set({ textColor: "" })}
                >
                  Theme Default
                </Button>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {TEXT_COLOR_PRESETS.map((preset) => {
                const effectiveText = (s.textColor || activeThemeDefaultText).toLowerCase();
                const selected = effectiveText === preset.color.toLowerCase();
                return (
                  <button
                    key={preset.color}
                    type="button"
                    title={`${preset.label} (${preset.color})`}
                    onClick={() => set({ textColor: preset.color })}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      padding: "4px 10px",
                      borderRadius: 999,
                      background: "var(--ps-surface-2)",
                      color: "var(--ps-text)",
                      border: selected ? "2px solid var(--ps-accent)" : "1px solid var(--ps-border)",
                      fontSize: 12,
                      cursor: "pointer",
                    }}
                  >
                    <span
                      style={{
                        width: 14,
                        height: 14,
                        borderRadius: "50%",
                        background: preset.color,
                        border: "1px solid var(--ps-border)",
                      }}
                    />
                    <span>{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
            </>
          )}

          <div className="ps-settings-row">
            <div>
              <div className="ps-settings-label">Density</div>
            </div>
            <Select
              value={s.density}
              onChange={(e) => set({ density: e.target.value as Density })}
              options={[
                { value: "comfortable", label: "Comfortable" },
                { value: "compact", label: "Compact" },
              ]}
            />
          </div>
        </div>
      )}

      {/* TAB 2: PROJECTS & WRITING */}
      {activeTab === "writing" && (
        <div className="ps-settings-group">
          <h3>Projects &amp; Writing</h3>

          {canConfigureServer && (
            <div className="ps-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
              <div>
                <div className="ps-settings-label">Main Project Directory</div>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <input
                  type="text"
                  className="ps-input"
                  style={{ flex: 1, minWidth: 240, fontFamily: "var(--ps-font-mono)", fontSize: 12.5 }}
                  value={projectDirDraft}
                  onChange={(e) => setProjectDirDraft(e.target.value)}
                  placeholder="~/Documents/PubScript"
                  aria-label="Main project directory"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setBrowseProjectDirOpen(true)}
                >
                  📁 Browse…
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={savingServerCfg}
                  onClick={() => void handleSaveProjectDirectory()}
                >
                  Save Directory
                </Button>
              </div>
            </div>
          )}

          {!isAdmin && s.hostAllowLocalFiles && (
            <div className="ps-settings-row">
              <div>
                <div className="ps-settings-label" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span>Keep Files on Host</span>
                  <Badge variant={s.keepFilesOnHost ? "success" : "neutral"}>
                    {s.keepFilesOnHost ? "Host Storage" : "Local Browser Storage"}
                  </Badge>
                </div>
                <div className="ps-settings-desc">
                  Store manuscripts on the PubScript host server (default), or disable to keep files solely in this browser&apos;s local storage.
                </div>
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={s.keepFilesOnHost}
                  onChange={(e) => void handleToggleKeepFilesOnHost(e.target.checked)}
                />
                <span style={{ fontSize: 13, fontWeight: 600 }}>
                  {s.keepFilesOnHost ? "Host Files" : "Local Only"}
                </span>
              </label>
            </div>
          )}

          <div className="ps-settings-row">
            <div>
              <div className="ps-settings-label">Paragraph Indentation</div>
            </div>
            <Select
              value={s.indentStyle}
              onChange={(e) => set({ indentStyle: e.target.value as IndentStyle })}
              options={[
                { value: "none", label: "None (Manual Tab Only)" },
                { value: "minimal", label: "Minimal (1.25 em)" },
                { value: "standard", label: "Standard (2.25 em)" },
                { value: "deep", label: "Deep (3.50 em)" },
              ]}
            />
          </div>

          {s.uiPreset !== "simple" && (
          <div className="ps-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <div>
                <div className="ps-settings-label">Formatting Toolbar</div>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  set({ toolbarItems: DEFAULT_TOOLBAR_ITEMS });
                  toast.info("Reset formatting toolbar to default buttons");
                }}
              >
                Reset Toolbar to Defaults
              </Button>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
                gap: 8,
                padding: 12,
                background: "var(--ps-surface)",
                border: "1px solid var(--ps-border)",
                borderRadius: 8,
              }}
            >
              {TOOLBAR_CATALOG.map((item) => {
                const enabled = s.toolbarItems.includes(item.id);
                return (
                  <label
                    key={item.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "6px 8px",
                      borderRadius: 6,
                      background: enabled
                        ? "color-mix(in srgb, var(--ps-accent) 12%, var(--ps-surface-2))"
                        : "var(--ps-surface-2)",
                      border: enabled
                        ? "1px solid color-mix(in srgb, var(--ps-accent) 45%, var(--ps-border))"
                        : "1px solid var(--ps-border)",
                      fontSize: 12.5,
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) => {
                        const next: ToolbarItemId[] = e.target.checked
                          ? [...s.toolbarItems, item.id]
                          : s.toolbarItems.filter((id) => id !== item.id);
                        set({ toolbarItems: next });
                      }}
                    />
                    <span style={{ fontWeight: enabled ? 600 : 400 }}>{item.label}</span>
                  </label>
                );
              })}
            </div>
          </div>
          )}

          <div className="ps-settings-row">
            <div>
              <div className="ps-settings-label">Word Count Goal</div>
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
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                type="checkbox"
                checked={s.autoSave}
                onChange={(e) => set({ autoSave: e.target.checked })}
              />
              <span style={{ fontSize: 13 }}>{s.autoSave ? "Enabled" : "Disabled"}</span>
            </label>
          </div>

          <div className="ps-settings-row">
            <div>
              <div className="ps-settings-label">Spellcheck</div>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                type="checkbox"
                checked={s.enableSpellcheck}
                onChange={(e) => set({ enableSpellcheck: e.target.checked })}
              />
              <span style={{ fontSize: 13 }}>{s.enableSpellcheck ? "Enabled" : "Disabled"}</span>
            </label>
          </div>

          {s.enableSpellcheck && (
            <div className="ps-settings-row">
              <div>
                <div className="ps-settings-label">Spellcheck Language</div>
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
              <div className="ps-settings-label">Grammar Checking</div>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                type="checkbox"
                checked={s.enableGrammarCheck}
                onChange={(e) => set({ enableGrammarCheck: e.target.checked })}
              />
              <span style={{ fontSize: 13 }}>{s.enableGrammarCheck ? "Enabled" : "Disabled"}</span>
            </label>
          </div>

          {s.enableGrammarCheck && (
            <div className="ps-settings-row">
              <div>
                <div className="ps-settings-label">Grammar Provider</div>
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
            <>
              <div className="ps-settings-row">
                <div style={{ flex: 1 }}>
                  <div className="ps-settings-label">LanguageTool Server URL</div>
                  <div className="ps-settings-desc">
                    Defaults to https://api.languagetool.org — or enter http://localhost:8010 for self-hosted Docker.
                  </div>
                </div>
                <Input
                  type="text"
                  placeholder="https://api.languagetool.org"
                  value={s.grammarServerUrl}
                  onChange={(e) => set({ grammarServerUrl: e.target.value })}
                />
              </div>
              <div className="ps-settings-row">
                <div style={{ flex: 1 }}>
                  <div className="ps-settings-label">LanguageTool API key</div>
                  <div className="ps-settings-desc">
                    Optional — uses the public or local endpoint without a key.
                  </div>
                </div>
                <Input
                  type="password"
                  placeholder="Optional API key"
                  value={s.grammarApiKey}
                  onChange={(e) => set({ grammarApiKey: e.target.value })}
                />
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 3: AI PROVIDERS */}
      {activeTab === "providers" && (
        <div className="ps-settings-group">
          <h3>AI Providers &amp; Connection</h3>
          <p className="ps-settings-desc" style={{ marginBottom: 12 }}>
            Connect local servers (Ollama, llama.cpp, LM Studio) or cloud APIs (OpenAI, Anthropic, Gemini, OpenRouter).
          </p>

          <div
            className="ps-settings-row"
            style={{
              marginBottom: 14,
              padding: "10px 14px",
              borderRadius: 10,
              border: "1px solid var(--ps-border)",
              background: "var(--ps-surface)",
            }}
          >
            <div>
              <div className="ps-settings-label" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span>Keep Host AI Settings</span>
                <Badge variant={s.keepHostAISettings ? "accent" : "neutral"}>
                  {s.keepHostAISettings ? "Host Synced" : "Client Local"}
                </Badge>
              </div>
              <div className="ps-settings-desc">
                Inherit AI provider API keys, server URLs, default model, and agent configs from the PubScript host automatically.
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={s.keepHostAISettings}
                  disabled={syncingHost}
                  onChange={(e) => void handleToggleKeepHostAI(e.target.checked)}
                />
                <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                  {s.keepHostAISettings ? "On" : "Off"}
                </span>
              </label>
              <Button
                variant="secondary"
                size="sm"
                disabled={syncingHost}
                onClick={() => void handlePullHostSettings({ general: false, ai: true })}
              >
                Pull AI from Host
              </Button>
            </div>
          </div>

          <div className="ps-ai-settings-card">
            <div className="ps-ai-settings-card-head">
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <Select
                  value={currentProvider.id}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedProviderId(id);
                    const found = s.aiProviders.find((p) => p.id === id);
                    if (found) {
                      set({
                        activeProviderId: id,
                        activeModel: found.defaultModel || found.models[0] || "",
                      });
                    }
                  }}
                  options={s.aiProviders.map((p) => ({
                    value: p.id,
                    label: `${p.name} (${p.kind})`,
                  }))}
                />
                {s.activeProviderId === currentProvider.id ? (
                  <Badge variant="success">Active Provider</Badge>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      set({
                        activeProviderId: currentProvider.id,
                        activeModel: currentProvider.defaultModel || currentProvider.models[0] || "",
                      })
                    }
                  >
                    Set Active
                  </Button>
                )}
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleProbeModels()}
                  disabled={probing}
                >
                  {probing ? "Detecting…" : "↻ Load / Detect Models"}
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
                label="Provider Name"
                value={currentProvider.name}
                onChange={(e) => updateProvider(currentProvider.id, { name: e.target.value })}
              />
              <Select
                label="Provider API Type"
                value={currentProvider.kind}
                onChange={(e) =>
                  updateProvider(currentProvider.id, { kind: e.target.value as ProviderKind })
                }
                options={[
                  { value: "openai-compatible", label: "OpenAI-Compatible (Ollama / llama.cpp / LM Studio / OpenAI)" },
                  { value: "anthropic", label: "Anthropic (Claude)" },
                  { value: "google", label: "Google (Gemini)" },
                  { value: "openrouter", label: "OpenRouter" },
                ]}
              />
              <Input
                label="Base URL / Endpoint"
                value={currentProvider.baseUrl}
                placeholder="http://localhost:11434/v1"
                onChange={(e) => updateProvider(currentProvider.id, { baseUrl: e.target.value })}
              />
              <Input
                label="API Key (leave blank for local Ollama / llama.cpp)"
                type="password"
                value={currentProvider.apiKey}
                placeholder="sk-..."
                onChange={(e) => updateProvider(currentProvider.id, { apiKey: e.target.value })}
              />
              <Select
                label="Default Model"
                value={currentProvider.defaultModel}
                onChange={(e) => {
                  const model = e.target.value;
                  updateProvider(currentProvider.id, { defaultModel: model });
                  if (s.activeProviderId === currentProvider.id) {
                    set({ activeModel: model });
                  }
                }}
                options={currentProvider.models.map((m) => ({ value: m, label: m }))}
              />
              <Input
                label="Custom Model ID (comma-separated list)"
                value={currentProvider.models.join(", ")}
                onChange={(e) => {
                  const list = e.target.value
                    .split(",")
                    .map((x) => x.trim())
                    .filter(Boolean);
                  if (list.length > 0) {
                    updateProvider(currentProvider.id, {
                      models: list,
                      defaultModel: list.includes(currentProvider.defaultModel)
                        ? currentProvider.defaultModel
                        : list[0]!,
                    });
                  }
                }}
              />
            </div>

            <div className="ps-settings-toggle-row" style={{ marginTop: 12 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={Boolean(currentProvider.visionEnabled)}
                  onChange={(e) =>
                    updateProvider(currentProvider.id, { visionEnabled: e.target.checked })
                  }
                />
                <span>
                  <strong>Enable vision (image attachments)</strong>
                </span>
              </label>
              <div className="ps-hint" style={{ marginTop: 4 }}>
                Show the image attachment button (plus paste &amp; drag-and-drop) in the AI sidebar
                for models with vision / mmproj support (e.g. Qwen4 with mmproj, GPT-4o, Claude, Gemini).
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: AI AGENTS */}
      {activeTab === "agents" && (
        <div className="ps-settings-group">
          <h3>AI Agents &amp; Role Prompts</h3>
          <p className="ps-settings-desc" style={{ marginBottom: 12 }}>
            Tune temperature, context window, output length, reasoning effort, and system prompts for each role.
          </p>

          <div className="ps-ai-settings-card">
            <div className="ps-ai-settings-card-head">
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <Select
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

          {/* Writing Craft Local RAG Library */}
          <div className="ps-settings-card" style={{ marginTop: 18 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
              <div>
                <div className="ps-settings-label" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span>Writing Craft Library (Local RAG)</span>
                  <Badge variant={s.enableCraftRag ? "success" : "neutral"}>
                    {`${BUILTIN_CRAFT_CATALOG.filter((r) => !s.disabledCraftResourceIds.includes(r.id)).length}/${BUILTIN_CRAFT_CATALOG.length} built-in · ${s.customCraftResources.filter((r) => !s.disabledCraftResourceIds.includes(r.id)).length}/${s.customCraftResources.length} custom active`}
                  </Badge>
                </div>
                <div className="ps-settings-desc" style={{ marginTop: 3 }}>
                  Grounds AI responses with verified writing craft resources via local BM25 retrieval (offline, no embedding model required).
                </div>
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={s.enableCraftRag}
                  onChange={(e) => set({ enableCraftRag: e.target.checked })}
                />
                <span style={{ fontSize: 13, fontWeight: 600 }}>
                  {s.enableCraftRag ? "Enabled" : "Disabled"}
                </span>
              </label>
            </div>

            <div className="ps-settings-grid-2" style={{ marginTop: 12 }}>
              <Input
                label="Resource Title"
                value={craftTitle}
                onChange={(e) => setCraftTitle(e.target.value)}
                placeholder="e.g. Writing Dialogue With Subtext"
              />
              <Input
                label="URL (https://...)"
                value={craftUrl}
                onChange={(e) => setCraftUrl(e.target.value)}
                placeholder="https://youtube.com/watch?v=..."
              />
              <Input
                label="Creator / Source"
                value={craftCreator}
                onChange={(e) => setCraftCreator(e.target.value)}
                placeholder="e.g. Brandon Sanderson, Reedsy, Podcast"
              />
              <Select
                label="Resource Type"
                value={craftKind}
                onChange={(e) => setCraftKind(e.target.value as CraftResourceKind)}
                options={[
                  { value: "video", label: "Video" },
                  { value: "course", label: "Course" },
                  { value: "article", label: "Article / Blog" },
                  { value: "podcast", label: "Podcast" },
                  { value: "book", label: "Open Book / Guide" },
                ]}
              />
            </div>

            <div className="ps-field" style={{ marginTop: 8 }}>
              <Input
                label="Topics (comma-separated)"
                value={craftTopics}
                onChange={(e) => setCraftTopics(e.target.value)}
                placeholder="e.g. dialogue, subtext, pacing, show don't tell"
              />
            </div>

            <div className="ps-field" style={{ marginBottom: 10 }}>
              <label className="ps-field-label">Key Principle / Summary (indexed by RAG)</label>
              <textarea
                className="ps-input"
                rows={2}
                value={craftSummary}
                onChange={(e) => setCraftSummary(e.target.value)}
                placeholder="1–2 sentences summarizing the writing advice so AI agents know when to cite it…"
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <Button variant="primary" size="sm" onClick={handleAddCraftResource}>
                + Add Custom Craft Resource
              </Button>
            </div>

            {s.customCraftResources.length > 0 && (
              <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 6 }}>
                <div className="ps-field-label">Your Custom Craft Bookmarks</div>
                {s.customCraftResources.map((item) => {
                  const enabled = !s.disabledCraftResourceIds.includes(item.id);
                  return (
                    <div
                      key={item.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                        padding: "8px 10px",
                        borderRadius: 8,
                        background: "var(--ps-surface-2)",
                        border: "1px solid var(--ps-border)",
                        opacity: enabled ? 1 : 0.55,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={enabled}
                        aria-label={`Toggle ${item.title}`}
                        onChange={() => toggleCraftResource(item.id)}
                        style={{ flexShrink: 0, cursor: "pointer" }}
                      />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <Badge variant="accent">{item.kind}</Badge>
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ps-ai-craft-link"
                            style={{ fontSize: 13 }}
                          >
                            {item.title} ↗
                          </a>
                          <span style={{ fontSize: 11.5, color: "var(--ps-text-muted)" }}>
                            · {item.creator}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, color: "var(--ps-text-muted)", marginTop: 3 }}>
                          {item.summary}
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          deleteCraftResource(item.id);
                          toast.info(`Removed "${item.title}"`);
                        }}
                      >
                        Remove
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Toggleable Built-In Sources Browser */}
            <div style={{ marginTop: 16, paddingTop: 12, borderTop: "1px solid var(--ps-border)" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setCraftCatalogOpen((v) => !v)}
                >
                  {craftCatalogOpen
                    ? "Hide Built-In Craft Sources"
                    : `Manage Built-In Sources (${BUILTIN_CRAFT_CATALOG.filter((r) => !s.disabledCraftResourceIds.includes(r.id)).length}/${BUILTIN_CRAFT_CATALOG.length} active)`}
                </Button>
                {craftCatalogOpen && (
                  <div style={{ display: "flex", gap: 6 }}>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setCraftResourceGroupEnabled(
                          BUILTIN_CRAFT_CATALOG.map((r) => r.id),
                          true,
                        )
                      }
                    >
                      Enable All
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setCraftResourceGroupEnabled(
                          BUILTIN_CRAFT_CATALOG.map((r) => r.id),
                          false,
                        )
                      }
                    >
                      Disable All
                    </Button>
                  </div>
                )}
              </div>

              {craftCatalogOpen && (
                <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                  <input
                    type="search"
                    className="ps-input"
                    placeholder="Filter built-in sources by title, creator, or topic…"
                    value={craftFilter}
                    onChange={(e) => setCraftFilter(e.target.value)}
                  />
                  <div
                    style={{
                      maxHeight: 340,
                      overflowY: "auto",
                      display: "flex",
                      flexDirection: "column",
                      gap: 5,
                      paddingRight: 4,
                    }}
                  >
                    {BUILTIN_CRAFT_CATALOG.filter((item) => {
                      const q = craftFilter.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        item.title.toLowerCase().includes(q) ||
                        item.creator.toLowerCase().includes(q) ||
                        item.kind.toLowerCase().includes(q) ||
                        item.topics.some((t) => t.toLowerCase().includes(q))
                      );
                    }).map((item) => {
                      const enabled = !s.disabledCraftResourceIds.includes(item.id);
                      return (
                        <label
                          key={item.id}
                          style={{
                            display: "flex",
                            alignItems: "flex-start",
                            gap: 9,
                            padding: "7px 10px",
                            borderRadius: 8,
                            background: "var(--ps-surface-2)",
                            border: "1px solid var(--ps-border)",
                            cursor: "pointer",
                            opacity: enabled ? 1 : 0.52,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={enabled}
                            onChange={() => toggleCraftResource(item.id)}
                            style={{ marginTop: 3, flexShrink: 0 }}
                          />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              <Badge variant="neutral">{item.kind}</Badge>
                              <a
                                href={item.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="ps-ai-craft-link"
                                style={{ fontSize: 12.5 }}
                                onClick={(e) => e.stopPropagation()}
                              >
                                {item.title} ↗
                              </a>
                              <span style={{ fontSize: 11, color: "var(--ps-text-muted)" }}>
                                · {item.creator}
                              </span>
                            </div>
                            <div style={{ fontSize: 11.5, color: "var(--ps-text-muted)", marginTop: 2 }}>
                              {item.summary}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: SERVER & SYSTEM (Desktop/Localhost or Admin — Issues #20 & #23) */}
      {activeTab === "server" && canConfigureServer && (
        <div className="ps-settings-group">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <h3 style={{ margin: 0 }}>Server &amp; System</h3>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void refreshServerStatus(true)}
            >
              Refresh Status
            </Button>
          </div>

          {serverAuthError && (
            <div
              className="ps-settings-row"
              style={{
                borderColor: "color-mix(in srgb, var(--ps-warning) 50%, var(--ps-border))",
                background: "color-mix(in srgb, var(--ps-warning) 10%, var(--ps-surface))",
              }}
            >
              <div>
                <div className="ps-settings-label">Host Server Notice</div>
                <div className="ps-settings-desc">{serverAuthError}</div>
              </div>
            </div>
          )}

          {canConfigureHostNetwork && (
            <div className="ps-settings-row">
              <div>
                <div className="ps-settings-label" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span>PubScript Server</span>
                  <Badge
                    variant={
                      !s.serverEnabled
                        ? "neutral"
                        : serverOnline && !serverAuthError
                          ? "success"
                          : "warning"
                    }
                  >
                    {!s.serverEnabled
                      ? "Off (Local Mode)"
                      : serverOnline && serverAuthError
                        ? "Online · Auth Required"
                        : serverOnline
                          ? `Online · Port ${activeRunningPort ?? s.serverPort}`
                          : `Offline · Port ${s.serverPort}`}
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
          )}

          <div className="ps-settings-row">
            <div>
              <div className="ps-settings-label" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span>Keep Files on Host</span>
                <Badge variant={s.keepFilesOnHost && s.serverEnabled ? "success" : "neutral"}>
                  {s.keepFilesOnHost && s.serverEnabled ? "Host Storage" : "Local Browser Storage"}
                </Badge>
              </div>
              <div className="ps-settings-desc">
                Store projects, chapters, entities, and revisions on the PubScript host server (default for Web App). Turn off to keep manuscripts solely in this browser&apos;s local storage.
              </div>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={s.keepFilesOnHost}
                disabled={!s.serverEnabled}
                onChange={(e) => void handleToggleKeepFilesOnHost(e.target.checked)}
              />
              <span style={{ fontSize: 13, fontWeight: 600 }}>
                {s.keepFilesOnHost ? "Host Files" : "Local Only"}
              </span>
            </label>
          </div>

          <div className="ps-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <div>
                <div className="ps-settings-label" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span>Host Settings Sync &amp; Client Policies</span>
                  {hostSettingsUpdatedAt && (
                    <Badge variant="neutral">
                      {`Updated ${new Date(hostSettingsUpdatedAt).toLocaleTimeString()}`}
                    </Badge>
                  )}
                </div>
                <div className="ps-settings-desc">
                  Web clients assume host AI settings and host file storage by default. Publish host defaults here and control whether non-admin users may opt into localized AI or local browser files.
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={syncingHost || !s.serverEnabled}
                  onClick={() => void handlePushHostSettings()}
                >
                  Push Settings to Host
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={syncingHost || !s.serverEnabled}
                  onClick={() => void handlePullHostSettings({ general: true, ai: true })}
                >
                  Pull All from Host
                </Button>
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingTop: 4 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={s.shareHostSettingsToClients}
                  disabled={syncingHost}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    set({ shareHostSettingsToClients: checked });
                    void handlePushHostSettings({ shareWithClients: checked });
                  }}
                />
                <span>
                  <strong>Pass host settings to clients</strong> — allow connected clients to pull settings published from this host
                </span>
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={s.hostAllowLocalAI}
                  disabled={syncingHost}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    set({ hostAllowLocalAI: checked });
                    void handlePushHostSettings({ allowLocalAI: checked });
                  }}
                />
                <span>
                  <strong>Allow non-admin users to configure local AI</strong> — when disabled, AI Settings are locked to Admin and all users inherit host AI providers
                </span>
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={s.hostAllowLocalFiles}
                  disabled={syncingHost}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    set({ hostAllowLocalFiles: checked });
                    void handlePushHostSettings({ allowLocalFiles: checked });
                  }}
                />
                <span>
                  <strong>Allow non-admin users to use local browser files</strong> — when disabled, all users store manuscripts on the host server
                </span>
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={s.syncHostSettingsOnClient}
                  disabled={syncingHost}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    set({ syncHostSettingsOnClient: checked });
                    if (checked) {
                      void handlePullHostSettings({ general: true, ai: false });
                    }
                  }}
                />
                <span>
                  <strong>Auto-sync general settings from host</strong> — inherit theme, writing defaults, and UI preset on startup
                </span>
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={s.keepHostAISettings}
                  disabled={syncingHost}
                  onChange={(e) => void handleToggleKeepHostAI(e.target.checked)}
                />
                <span>
                  <strong>Keep host settings on AI Assistant</strong> — sync API keys, provider URLs, default model, and agents from host
                </span>
              </label>
            </div>
          </div>

          {!canConfigureHostNetwork ? (
            <div className="ps-settings-row">
              <div>
                <div className="ps-settings-label" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span>Host Network &amp; Startup Settings</span>
                  <Badge variant="neutral">
                    {s.hostRuntimeMode === "docker" ? "Docker Managed" : "Host Managed"}
                  </Badge>
                </div>
                <div className="ps-settings-desc">
                  Host bind IP, ports, allowed origins, and system startup are configured via Docker environment variables or the PubScript Desktop app and are hidden in the Web App.
                </div>
              </div>
            </div>
          ) : s.uiPreset !== "advanced" ? (
            <div className="ps-settings-row">
              <div>
                <div className="ps-settings-label">Advanced Network &amp; Startup Settings</div>
                <div className="ps-settings-desc">
                  Bind Host IP, Allowed Hosts / Reverse Proxy domains, Web &amp; API ports, and system autostart are hidden in{" "}
                  <strong style={{ textTransform: "capitalize" }}>{s.uiPreset}</strong> view.
                </div>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setUIPreset("advanced")}
              >
                Switch to Advanced View
              </Button>
            </div>
          ) : (
            <>
          <div className="ps-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <div>
                <div className="ps-settings-label" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span>Bind Host IP</span>
                  <Badge variant={!s.serverEnabled ? "neutral" : "accent"}>
                    {`${activeRunningHost || s.serverHost}:${activeRunningWebPort ?? s.webPort}`}
                  </Badge>
                </div>
                <div className="ps-settings-desc">
                  IP address the server listens on. Default is <code>127.0.0.1</code> (localhost only). Set to <code>0.0.0.0</code> to expose on all network interfaces for a reverse proxy or LAN.
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <Button
                  variant={hostDraft === "127.0.0.1" ? "primary" : "secondary"}
                  size="sm"
                  onClick={() => void handleApplyHostAndAllowed("127.0.0.1", allowedHostsDraft)}
                >
                  127.0.0.1 (Localhost)
                </Button>
                <Button
                  variant={hostDraft === "0.0.0.0" ? "primary" : "secondary"}
                  size="sm"
                  onClick={() =>
                    void handleApplyHostAndAllowed(
                      "0.0.0.0",
                      allowedHostsDraft.includes("0.0.0.0")
                        ? allowedHostsDraft
                        : `${allowedHostsDraft}, 0.0.0.0`,
                    )
                  }
                >
                  0.0.0.0 (All Interfaces)
                </Button>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <input
                type="text"
                className="ps-input"
                style={{ width: 200, fontFamily: "var(--ps-font-mono)", fontSize: 12.5 }}
                value={hostDraft}
                onChange={(e) => setHostDraft(e.target.value)}
                placeholder="127.0.0.1 or 0.0.0.0"
                aria-label="Bind host IP"
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={savingServerCfg}
                onClick={() => void handleApplyHostAndAllowed()}
              >
                Apply Host IP
              </Button>
            </div>
          </div>

          <div className="ps-settings-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
            <div>
              <div className="ps-settings-label">Allowed Hosts / Reverse Proxy Domain URLs</div>
              <div className="ps-settings-desc">
                Comma-separated list of allowable hostnames, IPs, or domain URLs (e.g. <code>localhost, 127.0.0.1, https://pubscript.mydomain.com, *.mydomain.com, 0.0.0.0</code>).
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <input
                type="text"
                className="ps-input"
                style={{ flex: 1, minWidth: 260, fontFamily: "var(--ps-font-mono)", fontSize: 12.5 }}
                value={allowedHostsDraft}
                onChange={(e) => setAllowedHostsDraft(e.target.value)}
                placeholder="localhost, 127.0.0.1, https://write.example.com"
                aria-label="Allowed hosts and domains"
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={savingServerCfg}
                onClick={() =>
                  void handleApplyHostAndAllowed(
                    hostDraft,
                    allowedHostsDraft.includes("*")
                      ? allowedHostsDraft
                      : `${allowedHostsDraft}, 0.0.0.0, *`,
                  )
                }
              >
                + Allow All (0.0.0.0 / *)
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={savingServerCfg}
                onClick={() => void handleApplyHostAndAllowed()}
              >
                Save Allowed Hosts
              </Button>
            </div>
          </div>

          <div className="ps-settings-row">
            <div>
              <div className="ps-settings-label" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span>Web App Port</span>
                <Badge variant={!s.serverEnabled ? "neutral" : "accent"}>
                  {`http://${activeRunningHost || s.serverHost}:${activeRunningWebPort ?? s.webPort}`}
                </Badge>
              </div>
              <div className="ps-settings-desc">
                TCP port where the PubScript Web App UI is served (1024–65535). Default: 5173. Changing this immediately binds the web UI on the selected port.
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <input
                type="number"
                className="ps-input"
                min={1024}
                max={65535}
                style={{ width: 110 }}
                value={webPortDraft}
                onChange={(e) => setWebPortDraft(e.target.value)}
                aria-label="Web app port"
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={savingServerCfg}
                onClick={() => void handleApplyWebPort()}
              >
                Apply Web Port
              </Button>
            </div>
          </div>

          <div className="ps-settings-row">
            <div>
              <div className="ps-settings-label" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span>API Server Port</span>
                <Badge variant={!s.serverEnabled ? "neutral" : serverOnline ? "success" : "warning"}>
                  {`Port ${activeRunningPort ?? s.serverPort}`}
                </Badge>
              </div>
              <div className="ps-settings-desc">
                TCP port for the PubScript API &amp; SQLite server (1024–65535). Default: 8081 (web) / 18081 (desktop).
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
                aria-label="API server port"
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={savingServerCfg}
                onClick={() => void handleApplyServerPort()}
              >
                Apply API Port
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
            </>
          )}

          <div className="ps-settings-row">
            <div>
              <div className="ps-settings-label">Reset to defaults</div>
              <div className="ps-settings-desc">
                Restore default theme, colors, project directory, providers, agents, and preferences.
              </div>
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
      )}

      {/* TAB 5: ABOUT (Issue #22 — Version, Revision ID, Runtime & Control) */}
      {activeTab === "about" && (
        <div className="ps-settings-group">
          <h3>About PubScript</h3>

          <div className="ps-settings-row">
            <div>
              <div className="ps-settings-label" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span>Client Build</span>
                <Badge variant="accent">{`v${clientBuild.version}`}</Badge>
                <Badge variant="neutral">{`rev ${clientBuild.gitSha}`}</Badge>
              </div>
              <div className="ps-settings-desc">
                Branch: <code>{clientBuild.gitBranch}</code>
                {clientBuild.buildTime ? ` · Built ${new Date(clientBuild.buildTime).toLocaleString()}` : ""}
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                const info = [
                  `PubScript Client: v${clientBuild.version} (${clientBuild.gitSha}, ${clientBuild.gitBranch})`,
                  serverAbout?.online
                    ? `PubScript Server: v${serverAbout.version ?? "unknown"} (${serverAbout.gitSha ?? "unknown"}, ${serverAbout.runtimeMode ?? "web"}, Node ${serverAbout.nodeVersion ?? ""})`
                    : "PubScript Server: offline",
                ].join("\n");
                void navigator.clipboard?.writeText(info);
                toast.success("Copied version & revision info to clipboard");
              }}
            >
              Copy Rev Info
            </Button>
          </div>

          <div className="ps-settings-row">
            <div>
              <div className="ps-settings-label" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span>Host Server</span>
                <Badge variant={serverAbout?.online ? "success" : "warning"}>
                  {serverAbout?.online ? "Online" : "Offline"}
                </Badge>
                {serverAbout?.online && serverAbout.version && (
                  <Badge variant="accent">{`v${serverAbout.version}`}</Badge>
                )}
                {serverAbout?.online && serverAbout.gitSha && (
                  <Badge variant="neutral">{`rev ${serverAbout.gitSha}`}</Badge>
                )}
              </div>
              <div className="ps-settings-desc">
                {serverAbout?.online && !serverAbout.error ? (
                  <>
                    Runtime:{" "}
                    <strong style={{ textTransform: "capitalize" }}>
                      {serverAbout.runtimeMode ?? "web"}
                    </strong>
                    {serverAbout.nodeVersion ? ` · Node ${serverAbout.nodeVersion}` : ""}
                    {serverAbout.gitBranch ? ` · Branch ${serverAbout.gitBranch}` : ""}
                  </>
                ) : serverAbout?.online && serverAbout.error ? (
                  `Host server reachable, but returned: ${serverAbout.error}`
                ) : (
                  "Unable to reach the PubScript host server."
                )}
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void refreshServerStatus(true)}
            >
              Refresh Status
            </Button>
          </div>

          <div className="ps-settings-row">
            <div>
              <div className="ps-settings-label">Version Control &amp; Links</div>
              <div className="ps-settings-desc">
                Self-hostable, multi-user writing studio for novelists · Licensed under GPL-3.0-only.
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <a
                href="https://github.com/Schwitzz/PubScript/releases"
                target="_blank"
                rel="noreferrer"
                className="ps-btn ps-btn--secondary ps-btn--sm"
                style={{ textDecoration: "none" }}
              >
                Releases
              </a>
              <a
                href="https://git.abkc.xyz/Schwitz/PubScript/issues"
                target="_blank"
                rel="noreferrer"
                className="ps-btn ps-btn--secondary ps-btn--sm"
                style={{ textDecoration: "none" }}
              >
                Issue Tracker
              </a>
            </div>
          </div>
        </div>
      )}

      <DirectoryBrowserModal
        open={browseProjectDirOpen}
        initialPath={projectDirDraft}
        title="Choose Main Project Directory"
        onSelect={(dir) => {
          void handleSaveProjectDirectory(dir);
        }}
        onClose={() => setBrowseProjectDirOpen(false)}
      />
    </section>
  );
}
