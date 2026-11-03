import { useMemo, useRef, useState, useEffect } from "react";
import { useLocation, NavLink, useNavigate } from "react-router-dom";
import { useSettings } from "../store/settings.js";
import { useProjectStore } from "../store/project-store.js";
import { useAuth } from "./AuthGate.js";
import { Badge, toast } from "@pubscript/ui";
import type { Entity } from "@pubscript/core";

const TITLES: Record<string, string> = {
  "/": "Write",
  "/characters": "Entities",
  "/plot": "Plot",
  "/timeline": "Timeline",
  "/whiteboard": "Whiteboard",
  "/ai": "AI",
  "/projects": "Projects",
  "/settings": "Settings",
  "/admin": "Admin",
};

export interface TopbarProps {
  onOpenPalette?: () => void;
  onOpenExport: () => void;
  onOpenImport?: () => void;
  onToggleMobileNav?: () => void;
}

function entityName(e: Entity): string {
  if ("name" in e) return e.name || "Untitled";
  return (e.body || "Untitled note").slice(0, 48);
}

export function Topbar({ onOpenExport, onOpenImport, onToggleMobileNav }: TopbarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const autoSave = useSettings((s) => s.autoSave);
  const aiSidebarOpen = useSettings((s) => s.aiSidebarOpen);
  const setSettings = useSettings((s) => s.set);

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
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [saveAsMode, setSaveAsMode] = useState<"chapter" | "project" | "file">("chapter");
  const [saveAsTitle, setSaveAsTitle] = useState("");
  const searchWrapRef = useRef<HTMLDivElement>(null);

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

  return (
    <header className="ps-topbar">
      {onToggleMobileNav && (
        <button
          type="button"
          className="ps-icon-btn ps-mobile-nav-btn"
          onClick={onToggleMobileNav}
          aria-label="Toggle Navigation Menu"
          title="Navigation Menu"
        >
          <svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8">
            <line x1="2.5" y1="4.5" x2="15.5" y2="4.5" strokeLinecap="round" />
            <line x1="2.5" y1="9" x2="15.5" y2="9" strokeLinecap="round" />
            <line x1="2.5" y1="13.5" x2="15.5" y2="13.5" strokeLinecap="round" />
          </svg>
        </button>
      )}

      <h1 style={{ margin: 0, fontSize: 15, fontWeight: 600, display: "inline-flex", verticalAlign: "middle" }}>
        {title}
      </h1>

      {autoSave ? (
        <Badge variant="success">✓ autosave on</Badge>
      ) : (
        <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <button
            type="button"
            className={`ps-nav-item${autosave.dirty ? " is-active" : ""}`}
            onClick={() => void handleManualSave()}
            disabled={autosave.saving}
            style={{
              width: "auto",
              padding: "4px 10px",
              fontSize: 12.5,
              fontWeight: 600,
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
            }}
            title="Manual Save (Ctrl+S)"
          >
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M3 2.5h8.2L13.5 4.8v8.2a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5z" strokeLinejoin="round" />
              <path d="M5 2.5v3.5h5V2.5M4.5 13.5V9h7v4.5" strokeLinejoin="round" />
            </svg>
            <span>{autosave.saving ? "Saving…" : autosave.dirty ? "Save *" : "Save"}</span>
          </button>
          <button
            type="button"
            className="ps-nav-item"
            onClick={openSaveAsModal}
            style={{
              width: "auto",
              padding: "4px 9px",
              fontSize: 12.5,
              fontWeight: 600,
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
            }}
            title="Save As (New Chapter Copy, Project Copy, or File on Disk)"
          >
            <span>Save As…</span>
          </button>
          <Badge variant={autosave.dirty ? "warning" : "neutral"}>
            {autosave.dirty ? "unsaved" : "saved"}
          </Badge>
        </div>
      )}

      <div style={{ flex: 1 }} />

      <div ref={searchWrapRef} className="ps-topbar-search">
        <input
          type="search"
          className="ps-input ps-topbar-search-input"
          placeholder="Search chapters, entities, beats…"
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
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{res.label}</span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      <button
        type="button"
        className={`ps-icon-btn${aiSidebarOpen ? " is-active" : ""}`}
        onClick={() => setSettings({ aiSidebarOpen: !aiSidebarOpen })}
        aria-label="Toggle AI Sidebar"
        title="Toggle AI Sidebar"
      >
        <span style={{ fontSize: 16, lineHeight: 1 }}>✨</span>
      </button>

      {onOpenImport && (
        <button
          type="button"
          className="ps-icon-btn"
          onClick={onOpenImport}
          aria-label="Import manuscript"
          title="Import manuscript (.docx, .odt, .epub, .md, .txt, .html, .rtf, .json)"
        >
          <svg viewBox="0 0 18 18" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.65">
            <path d="M9 2.5v8.5M5.8 7.8L9 11l3.2-3.2" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M3 11.5v2.2a1.3 1.3 0 0 0 1.3 1.3h9.4a1.3 1.3 0 0 0 1.3-1.3v-2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}

      <button
        type="button"
        className="ps-icon-btn"
        onClick={onOpenExport}
        aria-label="Export manuscript"
        title="Export manuscript (.epub, .docx, .odt, .pdf, .html, .md)"
      >
        <svg viewBox="0 0 18 18" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.65">
          <path d="M9 11V2.5M5.8 5.7L9 2.5l3.2 3.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M3 11.5v2.2a1.3 1.3 0 0 0 1.3 1.3h9.4a1.3 1.3 0 0 0 1.3-1.3v-2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      <NavLink to="/settings" className="ps-icon-btn" style={{ fontSize: 18 }} aria-label="Settings" title="Settings">
        ⚙
      </NavLink>

      {user && (
        <div style={{ display: "inline-flex", alignItems: "center", gap: 6, marginLeft: 4 }}>
          <Badge variant="neutral" title={`${user.email} (${user.role})`}>
            {`👤 ${user.displayName}`}
          </Badge>
          <button
            type="button"
            className="ps-nav-item"
            onClick={() => void logout()}
            style={{ width: "auto", padding: "5px 9px", fontSize: 12.5 }}
            title="Sign out of PubScript"
          >
            Sign out
          </button>
        </div>
      )}

      {saveAsOpen && (
        <div
          className="ps-modal-backdrop"
          onClick={() => setSaveAsOpen(false)}
          style={{ zIndex: 400 }}
        >
          <div
            className="ps-modal"
            style={{ width: "min(440px, 92vw)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ps-modal-header">
              <h3 className="ps-modal-title">Save As…</h3>
              <button
                type="button"
                className="ps-modal-close"
                onClick={() => setSaveAsOpen(false)}
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <div className="ps-modal-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className={`ps-nav-item${saveAsMode === "chapter" ? " is-active" : ""}`}
                  style={{ width: "auto", padding: "6px 10px", fontSize: 12.5 }}
                  onClick={() => {
                    setSaveAsMode("chapter");
                    setSaveAsTitle(`${activeChapter?.title ?? "Chapter 1"} (Copy)`);
                  }}
                >
                  📄 New Chapter Copy
                </button>
                <button
                  type="button"
                  className={`ps-nav-item${saveAsMode === "project" ? " is-active" : ""}`}
                  style={{ width: "auto", padding: "6px 10px", fontSize: 12.5 }}
                  onClick={() => {
                    setSaveAsMode("project");
                    setSaveAsTitle(`${project?.title ?? "Project"} (Copy)`);
                  }}
                >
                  📚 New Project Copy
                </button>
                <button
                  type="button"
                  className={`ps-nav-item${saveAsMode === "file" ? " is-active" : ""}`}
                  style={{ width: "auto", padding: "6px 10px", fontSize: 12.5 }}
                  onClick={() => setSaveAsMode("file")}
                >
                  💾 File on Disk…
                </button>
              </div>

              {saveAsMode !== "file" ? (
                <label className="ps-field">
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
