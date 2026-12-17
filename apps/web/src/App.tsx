import { useState, useEffect } from "react";
import { Routes, Route, useLocation } from "react-router-dom";
import { Sidebar, Topbar, CommandPalette, SplashScreen } from "./components/index.js";
import { AuthGate, useAuth } from "./components/AuthGate.js";
import { ExportDialog } from "./features/export/ExportDialog.js";
import { ImportDialog } from "./features/import/ImportDialog.js";
import { AISidebar } from "./features/ai/AISidebar.js";
import { ToastViewport } from "@pubscript/ui";
import { useSettings } from "./store/settings.js";
import { api } from "./api.js";
import Write from "./routes/Write.js";
import { Characters } from "./routes/Characters.js";
import { Plot } from "./routes/Plot.js";
import { Timeline } from "./routes/Timeline.js";
import { Whiteboard } from "./routes/Whiteboard.js";
import { AI } from "./routes/AI.js";
import { Projects } from "./routes/Projects.js";
import { Settings } from "./routes/Settings.js";
import { Admin } from "./routes/Admin.js";

const NAV = [
  { to: "/", label: "Write", icon: "✎", iconName: "write" as const, section: "studio" as const, end: true },
  { to: "/characters", label: "Entities", icon: "👥", iconName: "entities" as const, section: "studio" as const, end: false },
  { to: "/plot", label: "Plot", icon: "🗺", iconName: "plot" as const, section: "studio" as const, end: false },
  { to: "/timeline", label: "Timeline", icon: "📅", iconName: "timeline" as const, section: "studio" as const, end: false },
  { to: "/whiteboard", label: "Whiteboard", icon: "🧩", iconName: "whiteboard" as const, section: "studio" as const, end: false },
  { to: "/projects", label: "Projects", icon: "📁", iconName: "projects" as const, section: "workspace" as const, end: false },
  { to: "/settings", label: "Settings", icon: "⚙", iconName: "settings" as const, section: "workspace" as const, end: false },
  { to: "/admin", label: "Admin", icon: "🛠", iconName: "admin" as const, section: "workspace" as const, end: false },
];

const COMPACT_MEDIA_QUERY = "(max-width: 1024px)";

function getIsCompactViewport(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    return window.matchMedia(COMPACT_MEDIA_QUERY).matches;
  }
  return window.innerWidth <= 1024;
}

export default function App() {
  const location = useLocation();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(getIsCompactViewport);

  const { user } = useAuth();
  const navCollapsed = useSettings((s) => s.navCollapsed);
  const aiSidebarOpen = useSettings((s) => s.aiSidebarOpen);
  const focusMode = useSettings((s) => s.focusMode);
  const uiPreset = useSettings((s) => s.uiPreset);
  const setSettings = useSettings((s) => s.set);

  // Auto-pull host settings & policies on login/boot (Issues #14, #20, #23)
  useEffect(() => {
    const st = useSettings.getState();
    if (!st.serverEnabled) return;
    let cancelled = false;
    const isAdmin = user?.role === "admin";
    void api.getHostSettings(st.serverPort).then((res) => {
      if (cancelled || !res.online || res.error) return;
      const policyPatch: Partial<ReturnType<typeof useSettings.getState>> = {
        hostAllowLocalAI: res.allowLocalAI,
        hostAllowLocalFiles: res.allowLocalFiles,
        ...(res.runtimeMode ? { hostRuntimeMode: res.runtimeMode } : {}),
      };
      if (!isAdmin) {
        if (!res.allowLocalAI) policyPatch.keepHostAISettings = true;
        if (!res.allowLocalFiles) policyPatch.keepFilesOnHost = true;
      }
      useSettings.getState().set(policyPatch);

      if (!res.shareWithClients) return;
      const latest = useSettings.getState();
      const shouldApplyAI = latest.keepHostAISettings || (!isAdmin && !res.allowLocalAI);
      const shouldApplyGeneral = latest.syncHostSettingsOnClient;
      if (!shouldApplyAI && !shouldApplyGeneral) return;
      latest.applyHostSettingsSnapshot({
        general: res.general,
        ai: res.ai,
        applyGeneral: shouldApplyGeneral,
        applyAI: shouldApplyAI,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id, user?.role]);

  // Synchronize responsive drawer mode strictly with CSS @media (max-width: 1024px).
  // This prevents User-Agent sniffing from diverging from viewport width on foldables
  // (e.g. Pixel 11 Pro Fold unfolded) and tablets.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (typeof window.matchMedia === "function") {
      const mql = window.matchMedia(COMPACT_MEDIA_QUERY);
      const onChange = (e: MediaQueryListEvent) => {
        setIsCompactViewport(e.matches);
        if (!e.matches) setDrawerOpen(false);
      };
      setIsCompactViewport(mql.matches);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    }
    const onResize = () => {
      const compact = window.innerWidth <= 1024;
      setIsCompactViewport(compact);
      if (!compact) setDrawerOpen(false);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Automatically close the slide-over navigation drawer when navigating to a route
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  // Close the slide-over navigation drawer on Escape
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrawerOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  const handleToggleSidebar = () => {
    if (isCompactViewport) {
      setDrawerOpen((o) => !o);
    } else {
      setSettings({ navCollapsed: !navCollapsed });
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && typeof e.key === "string") {
        const key = e.key.toLowerCase();
        if (key === "k") {
          e.preventDefault();
          setPaletteOpen((o) => !o);
        } else if (key === "b" && !e.shiftKey && !e.altKey) {
          // Only intercept Ctrl/Cmd+B for sidebar when not inside an editable input/ProseMirror
          const target = e.target as HTMLElement | null;
          const inEditor =
            target?.isContentEditable ||
            target?.tagName === "INPUT" ||
            target?.tagName === "TEXTAREA" ||
            target?.closest(".ProseMirror");
          if (!inEditor) {
            e.preventDefault();
            if (isCompactViewport) {
              setDrawerOpen((o) => !o);
            } else {
              setSettings({ navCollapsed: !useSettings.getState().navCollapsed });
            }
          }
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isCompactViewport, setSettings]);

  const sidebarVisible = isCompactViewport ? drawerOpen : !navCollapsed;

  return (
    <AuthGate>
      <div
        className={`ps-app ps-ui-${uiPreset}${navCollapsed ? " is-nav-collapsed" : ""}${aiSidebarOpen ? " is-ai-open" : ""}${focusMode ? " is-focus-mode" : ""}${isCompactViewport ? " is-mobile" : ""}${drawerOpen ? " is-mobile-nav-open" : ""}`}
        data-mobile={isCompactViewport ? "true" : "false"}
        data-ui-preset={uiPreset}
      >
        <SplashScreen />
        <div
          className="ps-mobile-nav-backdrop"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
        <Sidebar
          nav={NAV}
          isDrawerMode={isCompactViewport}
          isOpen={sidebarVisible}
          onClose={() => {
            if (isCompactViewport) {
              setDrawerOpen(false);
            } else {
              setSettings({ navCollapsed: true });
            }
          }}
        />
        <Topbar
          sidebarOpen={sidebarVisible}
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenExport={() => setExportOpen(true)}
          onOpenImport={() => setImportOpen(true)}
          onToggleSidebar={handleToggleSidebar}
        />
        <div className="ps-workspace-row">
          <main className="ps-main">
            <Routes>
              <Route path="/" element={<Write />} />
              <Route path="/characters" element={<Characters />} />
              <Route path="/plot" element={<Plot />} />
              <Route path="/timeline" element={<Timeline />} />
              <Route path="/whiteboard" element={<Whiteboard />} />
              <Route path="/ai" element={<AI />} />
              <Route path="/projects" element={<Projects />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/admin" element={<Admin />} />
              <Route path="*" element={<Write />} />
            </Routes>
          </main>
          {aiSidebarOpen && (
            <>
              <div
                className="ps-mobile-ai-backdrop"
                onClick={() => setSettings({ aiSidebarOpen: false })}
                aria-hidden="true"
              />
              <AISidebar />
            </>
          )}
        </div>

        {/* Dedicated bottom-of-screen AI launch bar for compact/mobile viewports */}
        {isCompactViewport && !aiSidebarOpen && (
          <div className="ps-mobile-ai-bar">
            <button
              type="button"
              className="ps-mobile-ai-bar-btn"
              onClick={() => setSettings({ aiSidebarOpen: true })}
            >
              <span className="ps-mobile-ai-bar-label">AI Studio · Chat, Inline Edits &amp; Notes</span>
              <span className="ps-mobile-ai-bar-pill">Open</span>
            </button>
          </div>
        )}

        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} nav={NAV} />
        <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} />
        <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} />
        <ToastViewport />
      </div>
    </AuthGate>
  );
}
