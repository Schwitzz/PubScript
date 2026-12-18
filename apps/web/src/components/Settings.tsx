import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "@pubscript/ui";
import { api } from "../api.js";
import { useSettings } from "../store/settings.js";
import { useAuth } from "./AuthGate.js";
import { DirectoryBrowserModal } from "./DirectoryBrowserModal.js";
import {
  IconChevronRight,
  IconFeather,
  IconPalette,
  IconSearch,
  IconServer,
  IconSparkles,
  ZenCard,
  ZenHeader,
} from "../features/settings/SettingsControls.js";
import { AppearanceSection } from "../features/settings/sections/AppearanceSection.js";
import { WritingSection } from "../features/settings/sections/WritingSection.js";
import { AISection, type AISubView } from "../features/settings/sections/AISection.js";
import { WorkspaceSection } from "../features/settings/sections/WorkspaceSection.js";
import type { ServerAboutInfo } from "../features/settings/sections/AboutSection.js";

type SectionId = "appearance" | "writing" | "ai" | "host";

interface SearchEntry {
  id: string;
  label: string;
  keywords: string;
  section: SectionId;
  sectionLabel: string;
  openColors?: boolean;
  writingSubView?: "toolbar" | null;
  openProofing?: boolean;
  aiSubView?: AISubView;
  openNetwork?: boolean;
  openAbout?: boolean;
  requiresProviders?: boolean;
  requiresHostNetwork?: boolean;
}

const SEARCH_INDEX: SearchEntry[] = [
  { id: "theme", label: "Theme & Color Palette", keywords: "theme dark light ink parchment palette", section: "appearance", sectionLabel: "Appearance" },
  { id: "density", label: "Layout Spacing & Density", keywords: "density spacing compact comfortable", section: "appearance", sectionLabel: "Appearance" },
  { id: "colors", label: "Custom Accent & Text Colors", keywords: "accent color text ink custom", section: "appearance", sectionLabel: "Appearance", openColors: true },
  { id: "font", label: "Manuscript Font & Text Size", keywords: "font serif sans mono size typography", section: "writing", sectionLabel: "Writing" },
  { id: "indent", label: "Paragraph Indentation", keywords: "indent paragraph fiction first line", section: "writing", sectionLabel: "Writing" },
  { id: "toolbar", label: "Formatting Toolbar Buttons", keywords: "toolbar buttons bold italic heading", section: "writing", sectionLabel: "Writing", writingSubView: "toolbar" },
  { id: "goal", label: "Word Count Goal & Auto-save", keywords: "word count goal autosave save", section: "writing", sectionLabel: "Writing" },
  { id: "spell", label: "Spellcheck & Grammar Check", keywords: "spellcheck spelling grammar dictionary", section: "writing", sectionLabel: "Writing" },
  { id: "languagetool", label: "LanguageTool & Proofing Language", keywords: "languagetool language locale proofing url api key", section: "writing", sectionLabel: "Writing", openProofing: true },
  { id: "folder", label: "Local Manuscript Folder", keywords: "folder directory export path project", section: "writing", sectionLabel: "Writing", requiresHostNetwork: true },
  { id: "model", label: "Default AI Model", keywords: "ai model llm default refresh", section: "ai", sectionLabel: "AI Studio" },
  { id: "providers", label: "Manage AI Providers & API Keys", keywords: "provider ollama llamacpp openai anthropic gemini api key endpoint url vision", section: "ai", sectionLabel: "AI Studio", aiSubView: "providers", requiresProviders: true },
  { id: "agents", label: "Writing Assistants & System Prompts", keywords: "agent assistant editor reader publisher co-author prompt temperature tokens reasoning thinking", section: "ai", sectionLabel: "AI Studio", aiSubView: "agents" },
  { id: "craft", label: "Craft Library (Local RAG)", keywords: "craft rag library guides bookmarks writing", section: "ai", sectionLabel: "AI Studio", aiSubView: "craft" },
  { id: "connection", label: "Host Server Status & Storage", keywords: "server connection status online offline storage host", section: "host", sectionLabel: "Host" },
  { id: "network", label: "Network, Ports, Allowed Hosts & Startup", keywords: "port bind ip 0.0.0.0 127.0.0.1 reverse proxy allowed hosts startup boot systemd", section: "host", sectionLabel: "Host", openNetwork: true, requiresHostNetwork: true },
  { id: "about", label: "About PubScript, Version & Diagnostics", keywords: "about version build diagnostics github gitea", section: "host", sectionLabel: "Host", openAbout: true },
  { id: "reset", label: "Reset Preferences", keywords: "reset defaults restore", section: "host", sectionLabel: "Host" },
];

export function Settings() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const s = useSettings();
  const set = useSettings((st) => st.set);

  const isDocker = s.hostRuntimeMode === "docker";
  const isLocalhost =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1" ||
      window.location.hostname === "::1" ||
      window.location.hostname === "[::1]" ||
      window.location.hostname === "0.0.0.0");

  // Desktop/localhost hosts can configure local network/ports & AI providers;
  // in Web App mode, providers are host-managed (only Admin can edit) while
  // every author can still choose models and customize assistants.
  const canConfigureHostNetwork = !isDocker && isLocalhost;
  const canManageProviders = canConfigureHostNetwork || isAdmin;

  const [activeSection, setActiveSection] = useState<SectionId>("appearance");
  const [sectionKey, setSectionKey] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [deepLink, setDeepLink] = useState<{
    openColors?: boolean;
    writingSubView?: "toolbar" | null;
    openProofing?: boolean;
    aiSubView?: AISubView;
    openNetwork?: boolean;
    openAbout?: boolean;
  }>({});

  // Server & host directory state
  const [hostDraft, setHostDraft] = useState(s.serverHost || "127.0.0.1");
  const [allowedHostsDraft, setAllowedHostsDraft] = useState(
    s.allowedHosts || "localhost, 127.0.0.1",
  );
  const [webPortDraft, setWebPortDraft] = useState(String(s.webPort || 5173));
  const [portDraft, setPortDraft] = useState(String(s.serverPort));
  const [projectDirDraft, setProjectDirDraft] = useState(
    s.projectDirectory || "~/Documents/PubScript",
  );
  const [browseProjectDirOpen, setBrowseProjectDirOpen] = useState(false);
  const [serverOnline, setServerOnline] = useState(false);
  const [serverAuthError, setServerAuthError] = useState<string | null>(null);
  const [activeRunningHost, setActiveRunningHost] = useState(s.serverHost || "127.0.0.1");
  const [activeRunningPort, setActiveRunningPort] = useState<number | null>(null);
  const [activeRunningWebPort, setActiveRunningWebPort] = useState<number | null>(null);
  const [savingServerCfg, setSavingServerCfg] = useState(false);
  const [serverAbout, setServerAbout] = useState<ServerAboutInfo | null>(null);

  const clientBuild =
    typeof __PUBSCRIPT_BUILD__ !== "undefined"
      ? __PUBSCRIPT_BUILD__
      : { version: "0.4.0", gitSha: "dev", gitBranch: "main", buildTime: "" };

  const refreshServerStatus = async (showToast = false) => {
    const portHint = useSettings.getState().serverPort;
    const [cfgRes, aboutRes] = await Promise.all([
      api.getServerConfig(portHint),
      api.getAbout(portHint),
    ]);

    setServerAbout(aboutRes);
    const reachable = cfgRes.online || aboutRes.online;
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

    if (aboutRes.online && aboutRes.runtimeMode && !(cfgRes.online && cfgRes.runtimeMode)) {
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
      toast.warning("Admin permissions are required to change host settings");
      return false;
    }
    if (res.status === 401) {
      setServerOnline(true);
      setServerAuthError("Session not authenticated with host server — please sign out and sign in again.");
      toast.warning("Session expired — please sign in again");
      return false;
    }
    if (res.online && res.error) {
      setServerOnline(true);
      toast.warning(`Host server returned an error (${res.error})`);
      return false;
    }
    setServerOnline(false);
    toast.warning("Host server is offline — saved locally, will apply when reachable");
    return false;
  };

  const handleSaveProjectDirectory = async (dirPath: string) => {
    const target = dirPath.trim() || "~/Documents/PubScript";
    setProjectDirDraft(target);
    set({ projectDirectory: target });
    setSavingServerCfg(true);
    try {
      const res = await api.updateServerConfig({ projectDirectory: target }, s.serverPort);
      reportServerConfigResult(res, `Manuscript folder set to ${target}`);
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
        enabled ? `Studio server enabled (port ${s.serverPort})` : "Studio server paused",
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
      toast.error("Enter a valid port between 1024 and 65535");
      return;
    }
    set({ webPort: parsed });
    setSavingServerCfg(true);
    try {
      const res = await api.updateServerConfig({ webPort: parsed }, s.serverPort);
      if (reportServerConfigResult(res, `Web App port saved (${parsed})`)) {
        setActiveRunningWebPort(res.activeWebPort ?? parsed);
      }
    } finally {
      setSavingServerCfg(false);
    }
  };

  const handleApplyServerPort = async () => {
    const parsed = parseInt(portDraft.trim(), 10);
    if (Number.isNaN(parsed) || parsed < 1024 || parsed > 65535) {
      toast.error("Enter a valid port between 1024 and 65535");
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
        startOnBoot ? "Enabled Start on System Start" : "Disabled Start on System Start",
      );
    } finally {
      setSavingServerCfg(false);
    }
  };

  const searchHits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return SEARCH_INDEX.filter((entry) => {
      if (entry.requiresProviders && !canManageProviders) return false;
      if (entry.requiresHostNetwork && !canConfigureHostNetwork) return false;
      return (
        entry.label.toLowerCase().includes(q) ||
        entry.keywords.includes(q) ||
        entry.sectionLabel.toLowerCase().includes(q)
      );
    });
  }, [searchQuery, canManageProviders, canConfigureHostNetwork]);

  const navigateToSection = (section: SectionId, nextDeepLink: typeof deepLink = {}) => {
    setActiveSection(section);
    setDeepLink(nextDeepLink);
    setSectionKey((k) => k + 1);
    setSearchQuery("");
  };

  const navGroups: Array<{
    group: string;
    items: Array<{ id: SectionId; label: string; icon: ReactNode }>;
  }> = [
    {
      group: "Studio",
      items: [
        { id: "appearance", label: "Appearance", icon: <IconPalette /> },
        { id: "writing", label: "Writing", icon: <IconFeather /> },
      ],
    },
    {
      group: "Intelligence",
      items: [{ id: "ai", label: "AI Studio", icon: <IconSparkles /> }],
    },
    {
      group: "Host",
      items: [{ id: "host", label: "Host", icon: <IconServer /> }],
    },
  ];

  return (
    <section className="ps-zen-settings" aria-label="Settings">
      <aside className="ps-zen-rail" aria-label="Settings Navigation">
        <div className="ps-zen-search-wrap">
          <span className="ps-zen-search-icon" aria-hidden="true">
            <IconSearch />
          </span>
          <input
            type="search"
            className="ps-zen-search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search settings…"
            aria-label="Search settings"
          />
          {searchQuery && (
            <button
              type="button"
              className="ps-zen-search-clear"
              aria-label="Clear search"
              onClick={() => setSearchQuery("")}
            >
              ×
            </button>
          )}
        </div>

        <div className="ps-zen-nav-groups" role="tablist" aria-label="Settings Categories">
          {navGroups.map((g) => (
            <div key={g.group} className="ps-zen-nav-group">
              <div className="ps-zen-nav-group-label">{g.group}</div>
              {g.items.map((item) => {
                const isActive = !searchQuery.trim() && activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`ps-zen-nav-item${isActive ? " is-active" : ""}`}
                    onClick={() => navigateToSection(item.id)}
                  >
                    <span className="ps-zen-nav-icon" aria-hidden="true">
                      {item.icon}
                    </span>
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </aside>

      <div className="ps-zen-canvas">
        {searchQuery.trim() ? (
          <div className="ps-zen-inner">
            <ZenHeader
              title="Search Settings"
              subtitle={
                searchHits.length > 0
                  ? `${searchHits.length} matching setting${searchHits.length === 1 ? "" : "s"}`
                  : `No settings matched "${searchQuery.trim()}"`
              }
            />
            {searchHits.length > 0 && (
              <ZenCard>
                <div className="ps-zen-search-results">
                  {searchHits.map((hit) => (
                    <button
                      key={hit.id}
                      type="button"
                      className="ps-zen-search-hit"
                      onClick={() =>
                        navigateToSection(hit.section, {
                          ...(hit.openColors ? { openColors: true } : {}),
                          ...(hit.writingSubView ? { writingSubView: hit.writingSubView } : {}),
                          ...(hit.openProofing ? { openProofing: true } : {}),
                          ...(hit.aiSubView ? { aiSubView: hit.aiSubView } : {}),
                          ...(hit.openNetwork ? { openNetwork: true } : {}),
                          ...(hit.openAbout ? { openAbout: true } : {}),
                        })
                      }
                    >
                      <div className="ps-zen-row-info">
                        <div className="ps-zen-row-label">{hit.label}</div>
                        <div className="ps-zen-row-desc">{hit.sectionLabel}</div>
                      </div>
                      <IconChevronRight />
                    </button>
                  ))}
                </div>
              </ZenCard>
            )}
          </div>
        ) : (
          <>
            {activeSection === "appearance" && (
              <AppearanceSection
                key={`appearance-${sectionKey}`}
                initialColorsOpen={Boolean(deepLink.openColors)}
              />
            )}

            {activeSection === "writing" && (
              <WritingSection
                key={`writing-${sectionKey}`}
                canConfigureHost={canConfigureHostNetwork}
                projectDir={projectDirDraft}
                savingProjectDir={savingServerCfg}
                onBrowseProjectDir={() => setBrowseProjectDirOpen(true)}
                onSaveProjectDir={handleSaveProjectDirectory}
                initialSubView={deepLink.writingSubView ?? null}
                initialProofingOpen={Boolean(deepLink.openProofing)}
              />
            )}

            {activeSection === "ai" && (
              <AISection
                key={`ai-${sectionKey}`}
                canManageProviders={canManageProviders}
                initialSubView={deepLink.aiSubView ?? null}
              />
            )}

            {activeSection === "host" && (
              <WorkspaceSection
                key={`host-${sectionKey}`}
                canConfigureHostNetwork={canConfigureHostNetwork}
                isDocker={isDocker}
                serverOnline={serverOnline}
                serverAuthError={serverAuthError}
                activeRunningHost={activeRunningHost}
                activeRunningPort={activeRunningPort}
                activeRunningWebPort={activeRunningWebPort}
                hostDraft={hostDraft}
                allowedHostsDraft={allowedHostsDraft}
                webPortDraft={webPortDraft}
                portDraft={portDraft}
                savingServerCfg={savingServerCfg}
                clientBuild={clientBuild}
                serverAbout={serverAbout}
                onHostDraftChange={setHostDraft}
                onAllowedHostsDraftChange={setAllowedHostsDraft}
                onWebPortDraftChange={setWebPortDraft}
                onPortDraftChange={setPortDraft}
                onRefreshStatus={() => void refreshServerStatus(true)}
                onToggleServerEnabled={handleToggleServerEnabled}
                onApplyHostAndAllowed={handleApplyHostAndAllowed}
                onApplyWebPort={handleApplyWebPort}
                onApplyServerPort={handleApplyServerPort}
                onToggleStartOnBoot={handleToggleStartOnBoot}
                initialNetworkOpen={Boolean(deepLink.openNetwork)}
                initialAboutOpen={Boolean(deepLink.openAbout)}
              />
            )}
          </>
        )}
      </div>

      <DirectoryBrowserModal
        open={browseProjectDirOpen}
        initialPath={projectDirDraft}
        title="Choose Manuscript Folder"
        onSelect={(dir) => {
          void handleSaveProjectDirectory(dir);
        }}
        onClose={() => setBrowseProjectDirOpen(false)}
      />
    </section>
  );
}
