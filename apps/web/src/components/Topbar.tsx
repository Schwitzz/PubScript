import { useMemo, useRef, useState, useEffect } from "react";
import { useLocation, NavLink, useNavigate } from "react-router-dom";
import { useSettings, type UIPreset } from "../store/settings.js";
import { useProjectStore } from "../store/project-store.js";
import { useAuth } from "./AuthGate.js";
import { Badge, toast } from "@pubscript/ui";
import type { Entity } from "@pubscript/core";
import {
  CloseIcon,
  ExportIcon,
  ImportIcon,
  LogOutIcon,
  PanelLeftIcon,
  SearchIcon,
  SettingsIcon,
  SparklesIcon,
} from "./Icons.js";

const TITLES: Record<string, string> = {
  "/": "Write",
  "/characters": "Entities",
  "/plot": "Plot",
  "/timeline": "Timeline",
  "/whiteboard": "Whiteboard",
  "/ai": "AI Studio",
  "/projects": "Projects",
  "/settings": "Settings",
  "/admin": "Admin",
};

export interface TopbarProps {
  sidebarOpen?: boolean;
  onOpenPalette?: () => void;
  onOpenExport: () => void;
  onOpenImport?: () => void;
  onToggleSidebar?: () => void;
}

function entityName(e: Entity): string {
  if ("name" in e) return e.name || "Untitled";
  return (e.body || "Untitled note").slice(0, 48);
}

export function Topbar({
  sidebarOpen = true,
  onOpenPalette,
  onOpenExport,
  onOpenImport,
  onToggleSidebar,
}: TopbarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const autoSave = useSettings((s) => s.autoSave);
  const aiSidebarOpen = useSettings((s) => s.aiSidebarOpen);
  const focusMode = useSettings((s) => s.focusMode);
  const uiPreset = useSettings((s) => s.uiPreset);
  const setSettings = useSettings((s) => s.set);
  const setUIPreset = useSettings((s) => s.setUIPreset);

  const project = useProjectStore((s) => s.project);
  const chapters = useProjectStore((s) => s.chapters);
  const activeChapterId = useProjectStore((s) => s.activeChapterId);
  const selectChapter = useProjectStore((s) => s.selectChapter);
  const entities = useProjectStore((s) => s.entities);
  const plotBeats = useProjectStore((s) => s.plotBeats);
  const autosave = useProjectStore((s) => s.autosave);
  const saveChapterNow = useProjectStore((s) => s.saveChapterNow);
  const saveChapterAs = useProjectStore((s) => s.saveChapterAs);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [saveAsMode, setSaveAsMode] = useState<"chapter" | "project" | "file">("chapter");
  const [saveAsTitle, setSaveAsTitle] = useState("");
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const menuWrapRef = useRef<HTMLDivElement>(null);

  const activeChapter = useMemo(
    () => chapters.find((c) => c.id === activeChapterId) ?? chapters[0] ?? null,
    [chapters, activeChapterId],
  );

  const title = TITLES[location.pathname] ?? "PubScript";

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const items: Array<{
      id: string;
      kind: "Chapter" | "Entity" | "Beat";
      label: string;
      onSelect: () => void;
    }> = [];

    for (const ch of chapters) {
      if (ch.title.toLowerCase().includes(q)) {
        items.push({
          id: `ch-${ch.id}`,
          kind: "Chapter",
          label: ch.title,
          onSelect: () => {
            void selectChapter(ch.id);
            navigate("/");
          },
        });
      }
    }
    for (const ent of entities) {
      const label = entityName(ent);
      if (label.toLowerCase().includes(q)) {
        items.push({
          id: `ent-${ent.id}`,
          kind: "Entity",
          label,
          onSelect: () => {
            navigate(`/characters?entity=${encodeURIComponent(ent.id)}`);
          },
        });
      }
    }
    for (const beat of plotBeats) {
      if (beat.title.toLowerCase().includes(q) || beat.body.toLowerCase().includes(q)) {
        items.push({
          id: `beat-${beat.id}`,
          kind: "Beat",
          label: `Act ${beat.act}: ${beat.title || "Untitled beat"}`,
          onSelect: () => {
            navigate("/plot");
          },
        });
      }
    }
    return items.slice(0, 10);
  }, [searchQuery, chapters, entities, plotBeats, selectChapter, navigate]);

  const handleManualSave = async () => {
    await saveChapterNow();
    toast.success("Chapter saved");
  };

  const openSaveAsModal = () => {
    setSaveAsMode("chapter");
    setSaveAsTitle(`${activeChapter?.title ?? "Chapter 1"} (Copy)`);
    setSaveAsOpen(true);
  };

  const handleConfirmSaveAs = async () => {
    if (saveAsMode === "file") {
      setSaveAsOpen(false);
      onOpenExport();
      return;
    }
    const clean = saveAsTitle.trim();
    if (!clean) return;
    await saveChapterAs(clean, saveAsMode === "project");
    setSaveAsOpen(false);
    toast.success(
      saveAsMode === "project"
        ? `Saved project copy as "${clean}"`
        : `Saved chapter copy as "${clean}"`,
    );
  };

  const userInitial = user?.displayName?.trim().charAt(0).toUpperCase() || "U";

  return (
    <header className="ps-topbar">
      <div className="ps-topbar-left">
        {onToggleSidebar && (
          <button
            type="button"
            className={`ps-icon-btn ps-sidebar-menu-btn${sidebarOpen ? " is-active" : ""}`}
            onClick={onToggleSidebar}
            aria-label={sidebarOpen ? "Hide navigation sidebar" : "Show navigation sidebar"}
            aria-expanded={sidebarOpen}
            title={sidebarOpen ? "Hide sidebar (Ctrl+B)" : "Show sidebar (Ctrl+B)"}
          >
            <PanelLeftIcon size={18} />
          </button>
        )}

        <h1 className="ps-topbar-title">{title}</h1>

        {autoSave ? (
          <span className="ps-topbar-status-pill ps-hide-xs" title="Autosave is active">
            <span className="ps-status-dot is-saved" aria-hidden="true" />
            <span>Autosave</span>
          </span>
        ) : (
          <div className="ps-topbar-manual-save">
            <button
              type="button"
              className={`ps-btn ps-btn-sm ${autosave.dirty ? "ps-btn-primary" : "ps-btn-secondary"}`}
              onClick={() => void handleManualSave()}
              disabled={autosave.saving}
              title="Manual Save (Ctrl+S)"
            >
              {autosave.saving ? "Saving…" : autosave.dirty ? "Save *" : "Save"}
            </button>
            <button
              type="button"
              className="ps-btn ps-btn-ghost ps-btn-sm ps-hide-xs"
              onClick={openSaveAsModal}
              title="Save As (New Chapter Copy, Project Copy, or File on Disk)"
            >
              Save As…
            </button>
            <Badge variant={autosave.dirty ? "warning" : "neutral"}>
              {autosave.dirty ? "unsaved" : "saved"}
            </Badge>
          </div>
        )}
      </div>

      <div className="ps-topbar-right">
        <div ref={searchWrapRef} className="ps-topbar-search">
          <span className="ps-topbar-search-icon" aria-hidden="true">
            <SearchIcon size={14} />
          </span>
          <input
            type="search"
            className="ps-input ps-topbar-search-input"
            placeholder="Search…"
            aria-label="Search manuscript"
            value={searchQuery}
            onFocus={() => setSearchFocused(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchFocused(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setSearchFocused(false);
              } else if (e.key === "Enter" && searchResults[0]) {
                e.preventDefault();
                searchResults[0].onSelect();
                setSearchQuery("");
                setSearchFocused(false);
              }
            }}
          />
          {onOpenPalette && !searchQuery && (
            <button
              type="button"
              className="ps-topbar-kbd ps-hide-sm"
              onClick={onOpenPalette}
              title="Open Command Palette (Ctrl+K)"
            >
              ⌘K
            </button>
          )}
          {searchFocused && searchQuery.trim() !== "" && (
            <div className="ps-topbar-search-results">
              {searchResults.length === 0 ? (
                <div className="ps-topbar-search-empty">No matches for “{searchQuery}”</div>
              ) : (
                searchResults.map((res) => (
                  <button
                    key={res.id}
                    type="button"
                    className="ps-topbar-search-item"
                    onClick={() => {
                      res.onSelect();
                      setSearchQuery("");
                      setSearchFocused(false);
                    }}
                  >
                    <span className="ps-badge ps-badge-neutral">{res.kind}</span>
                    <span className="ps-topbar-search-label">{res.label}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        <div className="ps-topbar-actions">
          <button
            type="button"
            className={`ps-topbar-ai-btn${aiSidebarOpen ? " is-active" : ""}`}
            onClick={() => setSettings({ aiSidebarOpen: !aiSidebarOpen })}
            aria-label="Toggle AI Studio"
            aria-pressed={aiSidebarOpen}
            title="Toggle AI Studio"
          >
            <SparklesIcon size={15} />
            <span className="ps-hide-sm">AI Studio</span>
          </button>

          {uiPreset === "advanced" && onOpenImport && (
            <button
              type="button"
              className="ps-icon-btn ps-hide-sm"
              onClick={onOpenImport}
              aria-label="Import manuscript"
              title="Import manuscript (.docx, .odt, .epub, .md, .txt, .html, .rtf, .json)"
            >
              <ImportIcon size={17} />
            </button>
          )}

          {uiPreset === "advanced" && (
            <button
              type="button"
              className="ps-icon-btn ps-hide-sm"
              onClick={onOpenExport}
              aria-label="Export manuscript"
              title="Export manuscript (.epub, .docx, .odt, .pdf, .html, .md)"
            >
              <ExportIcon size={17} />
            </button>
          )}

          <div ref={menuWrapRef} className="ps-topbar-menu-wrap" style={{ position: "relative" }}>
            <button
              type="button"
              className={`ps-icon-btn${menuOpen ? " is-active" : ""}`}
              onClick={() => setMenuOpen((o) => !o)}
              aria-label="Workspace & View Menu"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              title="Workspace, File & View Menu"
            >
              {user ? (
                <span className="ps-user-avatar" style={{ width: 22, height: 22, fontSize: 11 }}>
                  {userInitial}
                </span>
              ) : (
                <SettingsIcon size={17} />
              )}
            </button>

            {menuOpen && (
              <div
                role="menu"
                aria-label="Workspace Menu"
                className="ps-toolbar-dropdown-menu"
                style={{
                  right: 0,
                  left: "auto",
                  minWidth: 230,
                  padding: 6,
                }}
              >
                {user && (
                  <div
                    style={{
                      padding: "6px 10px 8px",
                      borderBottom: "1px solid var(--ps-border)",
                      marginBottom: 4,
                    }}
                  >
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{user.displayName}</div>
                    <div style={{ fontSize: 11.5, color: "var(--ps-text-muted)" }}>
                      {user.email} · {user.role}
                    </div>
                  </div>
                )}

                <div className="ps-toolbar-dropdown-group">View Preset</div>
                <div style={{ display: "flex", gap: 4, padding: "4px 6px 8px" }}>
                  {(["simple", "standard", "advanced"] as UIPreset[]).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={`ps-btn ps-btn-sm ${uiPreset === preset ? "ps-btn-primary" : "ps-btn-ghost"}`}
                      style={{ flex: 1, textTransform: "capitalize", fontSize: 11.5, padding: "4px 6px" }}
                      onClick={() => {
                        setUIPreset(preset);
                        toast.info(`View preset: ${preset}`);
                      }}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <div className="ps-toolbar-dropdown-group">Manuscript</div>
                {onOpenImport && (
                  <button
                    type="button"
                    role="menuitem"
                    className="ps-toolbar-dropdown-item"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenImport();
                    }}
                  >
                    <ImportIcon size={14} />
                    <span className="ps-toolbar-dropdown-label">Import Manuscript…</span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className="ps-toolbar-dropdown-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenExport();
                  }}
                >
                  <ExportIcon size={14} />
                  <span className="ps-toolbar-dropdown-label">Export Manuscript…</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="ps-toolbar-dropdown-item"
                  onClick={() => {
                    setMenuOpen(false);
                    openSaveAsModal();
                  }}
                >
                  <span style={{ width: 14, textAlign: "center" }}>💾</span>
                  <span className="ps-toolbar-dropdown-label">Save As…</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="ps-toolbar-dropdown-item"
                  onClick={() => {
                    setMenuOpen(false);
                    setSettings({ focusMode: !focusMode });
                  }}
                >
                  <span style={{ width: 14, textAlign: "center" }}>👁</span>
                  <span className="ps-toolbar-dropdown-label">
                    {focusMode ? "Exit Focus Mode (F2)" : "Focus Mode (F2)"}
                  </span>
                </button>

                <div className="ps-toolbar-dropdown-group">Workspace</div>
                <NavLink
                  to="/settings"
                  role="menuitem"
                  className="ps-toolbar-dropdown-item"
                  style={{ textDecoration: "none" }}
                  onClick={() => setMenuOpen(false)}
                >
                  <SettingsIcon size={14} />
                  <span className="ps-toolbar-dropdown-label">Settings</span>
                </NavLink>
                {user && (
                  <button
                    type="button"
                    role="menuitem"
                    className="ps-toolbar-dropdown-item"
                    onClick={() => {
                      setMenuOpen(false);
                      void logout();
                    }}
                  >
                    <LogOutIcon size={14} />
                    <span className="ps-toolbar-dropdown-label">Sign Out</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {saveAsOpen && (
        <div className="ps-modal-root">
          <div className="ps-modal-overlay" onClick={() => setSaveAsOpen(false)} />
          <div
            className="ps-modal"
            style={{ width: "min(440px, 92vw)" }}
            role="dialog"
            aria-modal="true"
            aria-label="Save As"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ps-modal-header">
              <h2>Save As…</h2>
              <button
                type="button"
                className="ps-icon-btn"
                onClick={() => setSaveAsOpen(false)}
                aria-label="Close"
              >
                <CloseIcon size={16} />
              </button>
            </div>
            <div className="ps-modal-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className={`ps-btn ps-btn-sm ${saveAsMode === "chapter" ? "ps-btn-primary" : "ps-btn-secondary"}`}
                  onClick={() => {
                    setSaveAsMode("chapter");
                    setSaveAsTitle(`${activeChapter?.title ?? "Chapter 1"} (Copy)`);
                  }}
                >
                  New Chapter Copy
                </button>
                <button
                  type="button"
                  className={`ps-btn ps-btn-sm ${saveAsMode === "project" ? "ps-btn-primary" : "ps-btn-secondary"}`}
                  onClick={() => {
                    setSaveAsMode("project");
                    setSaveAsTitle(`${project?.title ?? "Project"} (Copy)`);
                  }}
                >
                  New Project Copy
                </button>
                <button
                  type="button"
                  className={`ps-btn ps-btn-sm ${saveAsMode === "file" ? "ps-btn-primary" : "ps-btn-secondary"}`}
                  onClick={() => setSaveAsMode("file")}
                >
                  File on Disk…
                </button>
              </div>

              {saveAsMode !== "file" ? (
                <label className="ps-field" style={{ marginBottom: 0 }}>
                  <span className="ps-field-label">
                    {saveAsMode === "project" ? "New Project Title" : "New Chapter Title"}
                  </span>
                  <input
                    type="text"
                    className="ps-input"
                    value={saveAsTitle}
                    onChange={(e) => setSaveAsTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleConfirmSaveAs();
                      }
                    }}
                    autoFocus
                  />
                </label>
              ) : (
                <p style={{ margin: 0, fontSize: 13, color: "var(--ps-text-muted)" }}>
                  Choose the file format (`.docx`, `.odt`, `.epub`, `.pdf`, `.md`, `.html`), file name, and host folder to save a copy on disk.
                </p>
              )}
            </div>
            <div className="ps-modal-footer">
              <button
                type="button"
                className="ps-btn ps-btn-ghost ps-btn-sm"
                onClick={() => setSaveAsOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="ps-btn ps-btn-primary ps-btn-sm"
                onClick={() => void handleConfirmSaveAs()}
              >
                {saveAsMode === "file" ? "Choose File & Folder…" : "Save Copy"}
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
