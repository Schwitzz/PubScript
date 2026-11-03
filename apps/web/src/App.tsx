import { useState, useEffect } from "react";
import { Routes, Route, useLocation } from "react-router-dom";
import { Sidebar, Topbar, CommandPalette, SplashScreen } from "./components/index.js";
import { AuthGate } from "./components/AuthGate.js";
import { ExportDialog } from "./features/export/ExportDialog.js";
import { ImportDialog } from "./features/import/ImportDialog.js";
import { AISidebar } from "./features/ai/AISidebar.js";
import { ToastViewport } from "@pubscript/ui";
import { useSettings } from "./store/settings.js";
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
  { to: "/", label: "Write", icon: "✎", end: true },
  { to: "/characters", label: "Entities", icon: "👥", end: false },
  { to: "/plot", label: "Plot", icon: "🗺", end: false },
  { to: "/timeline", label: "Timeline", icon: "📅", end: false },
  { to: "/whiteboard", label: "Whiteboard", icon: "🧩", end: false },
  { to: "/projects", label: "Projects", icon: "📁", end: false },
  { to: "/settings", label: "Settings", icon: "⚙", end: false },
  { to: "/admin", label: "Admin", icon: "🛠", end: false },
];

export default function App() {
  const location = useLocation();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    const cookieMobile =
      typeof document !== "undefined" && document.cookie.includes("ps_client_device=mobile");
    const uaMobile =
      typeof navigator !== "undefined" &&
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(
        navigator.userAgent,
      );
    return cookieMobile || uaMobile || window.innerWidth <= 768;
  });

  const navCollapsed = useSettings((s) => s.navCollapsed);
  const aiSidebarOpen = useSettings((s) => s.aiSidebarOpen);
  const focusMode = useSettings((s) => s.focusMode);
  const setSettings = useSettings((s) => s.set);

  // Detect mobile viewport changes + server ps_client_device cookie
  useEffect(() => {
    const updateMobile = () => {
      const cookieMobile =
        typeof document !== "undefined" && document.cookie.includes("ps_client_device=mobile");
      const uaMobile =
        typeof navigator !== "undefined" &&
        /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(
          navigator.userAgent,
        );
      setIsMobile(cookieMobile || uaMobile || window.innerWidth <= 768);
    };
    updateMobile();
    window.addEventListener("resize", updateMobile);
    return () => window.removeEventListener("resize", updateMobile);
  }, []);

  // Automatically close the mobile navigation drawer when navigating to a route
  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && typeof e.key === "string" && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <AuthGate>
      <div
        className={`ps-app${navCollapsed ? " is-nav-collapsed" : ""}${aiSidebarOpen ? " is-ai-open" : ""}${focusMode ? " is-focus-mode" : ""}${isMobile ? " is-mobile" : ""}${mobileNavOpen ? " is-mobile-nav-open" : ""}`}
        data-mobile={isMobile ? "true" : "false"}
      >
        <SplashScreen />
        {mobileNavOpen && (
          <div
            className="ps-mobile-nav-backdrop"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
        )}
        <Sidebar nav={NAV} isMobile={isMobile} />
        <Topbar
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenExport={() => setExportOpen(true)}
          onOpenImport={() => setImportOpen(true)}
          onToggleMobileNav={() => setMobileNavOpen((o) => !o)}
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

        {/* Dedicated bottom-of-screen AI home bar for mobile devices */}
        {isMobile && !aiSidebarOpen && (
          <div className="ps-mobile-ai-bar">
            <button
              type="button"
              className="ps-mobile-ai-bar-btn"
              onClick={() => setSettings({ aiSidebarOpen: true })}
            >
              <span>✨ AI Studio · Chat, Inline Edits &amp; Notes</span>
              <span style={{ fontSize: 11, opacity: 0.85 }}>▲ Open</span>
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
