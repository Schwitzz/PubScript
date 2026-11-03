import { NavLink, useNavigate } from "react-router-dom";
import { toast } from "@pubscript/ui";
import { useProjectStore } from "../store/project-store.js";
import { useSettings } from "../store/settings.js";

export interface NavItem {
  to: string;
  label: string;
  icon: string;
  end?: boolean;
}

export interface SidebarProps {
  nav: NavItem[];
  isMobile?: boolean;
}

/** A minimal view of a chapter document for word counting. */
interface ChapterDoc {
  doc: { content?: Array<{ text?: string; content?: Array<{ text?: string }> }> };
}

/** Total word count across every chapter document in the active project. */
function totalWords(chapters: ChapterDoc[]): number {
  let total = 0;
  const walk = (node: { text?: string; content?: Array<{ text?: string }> }) => {
    if (node.text) {
      total += node.text.trim().split(/\s+/).filter(Boolean).length;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) walk(child);
    }
  };
  for (const chapter of chapters) {
    for (const node of chapter.doc.content ?? []) {
      walk(node);
    }
  }
  return total;
}

function formatRevTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return "";
  }
}

export function Sidebar({ nav, isMobile = false }: SidebarProps) {
  const navigate = useNavigate();
  const projects = useProjectStore((s) => s.projects);
  const project = useProjectStore((s) => s.project);
  const openProject = useProjectStore((s) => s.openProject);
  const chapters = useProjectStore((s) => s.chapters);
  const activeChapterId = useProjectStore((s) => s.activeChapterId);
  const revisionsByChapter = useProjectStore((s) => s.revisionsByChapter);
  const restoreRevision = useProjectStore((s) => s.restoreRevision);
  const navCollapsed = useSettings((s) => s.navCollapsed);
  const autoSave = useSettings((s) => s.autoSave);
  const setSettings = useSettings((s) => s.set);

  // On mobile devices (Issue #8), the left sidebar is always icons-only.
  const collapsed = isMobile || navCollapsed;

  const title = project?.title ?? "Untitled project";
  const wordCount = totalWords(chapters);
  const activeChapter =
    chapters.find((c) => c.id === activeChapterId) ?? chapters[0] ?? null;
  const activeRevisions = activeChapter
    ? (revisionsByChapter[activeChapter.id] ?? [])
    : [];

  const handleSelectProject = async (id: string) => {
    if (!id || id === project?.id) return;
    await openProject(id);
    const next = useProjectStore.getState().project;
    if (next) {
      toast.info(`Switched to "${next.title}"`);
    }
  };

  const handleRestoreRev = async (revId: string, revNum: number) => {
    if (!activeChapter) return;
    const ok = await restoreRevision(activeChapter.id, revId);
    if (ok) {
      toast.success(`Restored autosave rev #${revNum} for "${activeChapter.title}"`);
    }
  };

  return (
    <aside className={`ps-sidebar${collapsed ? " is-collapsed" : ""}`}>
      <div className="ps-sidebar-header">
        <div
          className="ps-logo"
          onClick={() => navigate("/")}
          style={{ cursor: "pointer" }}
          title="PubScript"
        >
          <img
            src="/logo.svg"
            alt="PubScript"
            className="ps-sidebar-logo-only"
          />
        </div>
        {!isMobile && (
          <button
            type="button"
            className="ps-sidebar-toggle"
            title={collapsed ? "Expand navigation sidebar" : "Collapse navigation sidebar (icons only)"}
            aria-label={collapsed ? "Expand navigation sidebar" : "Collapse navigation sidebar"}
            aria-expanded={!collapsed}
            onClick={() => setSettings({ navCollapsed: !navCollapsed })}
          >
            {collapsed ? "»" : "«"}
          </button>
        )}
      </div>

      {!collapsed && <div className="ps-nav-section-title">Project</div>}
      {collapsed ? (
        <label
          className="ps-nav-item ps-project-switcher-collapsed"
          title={`Select Project — Current: ${title} (${chapters.length} chapters · ${wordCount.toLocaleString()} words)`}
        >
          <span className="ps-nav-icon">📖</span>
          <select
            aria-label="Select Project"
            className="ps-project-switcher-native-overlay"
            value={project?.id ?? ""}
            onChange={(e) => void handleSelectProject(e.target.value)}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <div className="ps-sidebar-project-box">
          <div className="ps-sidebar-project-row">
            <span className="ps-nav-icon">📖</span>
            <select
              aria-label="Select Project"
              className="ps-select ps-sidebar-project-select"
              value={project?.id ?? ""}
              onChange={(e) => void handleSelectProject(e.target.value)}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </div>
          <div className="ps-sidebar-project-meta">
            {chapters.length} chapter{chapters.length === 1 ? "" : "s"} · {wordCount.toLocaleString()} words
          </div>
        </div>
      )}

      {!collapsed && (
        <div className="ps-nav-section-title" style={{ marginTop: 12 }}>
          Navigate
        </div>
      )}
      <nav className="ps-sidebar-nav">
        {nav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end ?? false}
            title={item.label}
            className={({ isActive }) => `ps-nav-item${isActive ? " is-active" : ""}`}
          >
            <span className="ps-nav-icon">{item.icon}</span>
            {!collapsed && <span className="ps-nav-label">{item.label}</span>}
          </NavLink>
        ))}
      </nav>

      {!collapsed && autoSave && activeChapter && (
        <div className="ps-sidebar-revisions">
          <div className="ps-nav-section-title" style={{ marginTop: 14, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Autosave Revisions</span>
            <span style={{ fontFamily: "var(--ps-font-mono)", fontSize: 10 }}>
              rev #{activeChapter.rev || 1}
            </span>
          </div>
          <div className="ps-sidebar-revisions-sub">
            {activeChapter.title}
          </div>
          <div className="ps-sidebar-revisions-list">
            {activeRevisions.length === 0 ? (
              <div style={{ fontSize: 11, color: "var(--ps-text-muted)", padding: "4px 2px" }}>
                No autosave revisions yet.
              </div>
            ) : (
              activeRevisions.slice(0, 8).map((rev, idx) => (
                <div key={rev.id} className="ps-sidebar-rev-item">
                  <div className="ps-sidebar-rev-info">
                    <span className="ps-sidebar-rev-num">rev #{rev.rev}</span>
                    <span className="ps-sidebar-rev-meta">
                      {rev.wordCount}w · {formatRevTime(rev.savedAt)}
                    </span>
                  </div>
                  {idx === 0 ? (
                    <span className="ps-sidebar-rev-current" title={rev.label}>
                      Current
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="ps-sidebar-rev-restore"
                      title={`Restore ${activeChapter.title} to autosave rev #${rev.rev} (${rev.wordCount} words)`}
                      onClick={() => void handleRestoreRev(rev.id, rev.rev)}
                    >
                      ↺ Restore rev #{rev.rev}
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
