import { useMemo, useRef, useState, useEffect } from "react";
import { useLocation, NavLink, useNavigate } from "react-router-dom";
import { useSettings } from "../store/settings.js";
import { useProjectStore } from "../store/project-store.js";
import { useAuth } from "./AuthGate.js";
import { Badge } from "@pubscript/ui";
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
}

function entityName(e: Entity): string {
  if ("name" in e) return e.name || "Untitled";
  return (e.body || "Untitled note").slice(0, 48);
}

export function Topbar({ onOpenExport, onOpenImport }: TopbarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const autoSave = useSettings((s) => s.autoSave);
  const aiSidebarOpen = useSettings((s) => s.aiSidebarOpen);
  const setSettings = useSettings((s) => s.set);

  const chapters = useProjectStore((s) => s.chapters);
  const selectChapter = useProjectStore((s) => s.selectChapter);
  const entities = useProjectStore((s) => s.entities);
  const plotBeats = useProjectStore((s) => s.plotBeats);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement>(null);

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

  return (
    <header className="ps-topbar">
      <h1 style={{ margin: 0, fontSize: 15, fontWeight: 600, display: "inline-flex", verticalAlign: "middle" }}>
        {title}
      </h1>

      {autoSave && <Badge variant="success">✓ autosave on</Badge>}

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
        className={`ps-nav-item${aiSidebarOpen ? " is-active" : ""}`}
        onClick={() => setSettings({ aiSidebarOpen: !aiSidebarOpen })}
        style={{ width: "auto", padding: "6px 10px" }}
        title="Toggle AI Chat Sidebar"
      >
        <span>✨ AI</span>
      </button>

      {onOpenImport && (
        <button
          type="button"
          className="ps-nav-item"
          onClick={onOpenImport}
          style={{ width: "auto", padding: "6px 10px" }}
          title="Import manuscript (.docx, .odt, .epub, .md, .txt, .html, .rtf, .json)"
        >
          <span>Import</span>
        </button>
      )}

      <button
        type="button"
        className="ps-nav-item"
        onClick={onOpenExport}
        style={{ width: "auto", padding: "6px 10px" }}
      >
        <span>Export</span>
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
    </header>
  );
}
