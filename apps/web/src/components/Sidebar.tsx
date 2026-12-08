import { NavLink, useNavigate } from "react-router-dom";
import { toast } from "@pubscript/ui";
import { useProjectStore } from "../store/project-store.js";
import { useSettings } from "../store/settings.js";
import {
  BookIcon,
  CloseIcon,
  HistoryIcon,
  NavIcon,
  PanelLeftCloseIcon,
  type NavIconName,
} from "./Icons.js";

export interface NavItem {
  to: string;
  label: string;
  icon: string;
  iconName?: NavIconName;
  section?: "studio" | "workspace";
  end?: boolean;
}

export interface SidebarProps {
  nav: NavItem[];
  isDrawerMode?: boolean;
  isOpen?: boolean;
  onClose?: () => void;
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
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function Sidebar({
  nav,
  isDrawerMode = false,
  isOpen = true,
  onClose,
}: SidebarProps) {
  const navigate = useNavigate();
  const projects = useProjectStore((s) => s.projects);
  const project = useProjectStore((s) => s.project);
  const openProject = useProjectStore((s) => s.openProject);
  const chapters = useProjectStore((s) => s.chapters);
  const activeChapterId = useProjectStore((s) => s.activeChapterId);
  const revisionsByChapter = useProjectStore((s) => s.revisionsByChapter);
  const restoreRevision = useProjectStore((s) => s.restoreRevision);
  const surfaceSuggestions = useProjectStore((s) => s.surfaceSuggestions);
  const autoSave = useSettings((s) => s.autoSave);

  const badgeCountForRoute = (to: string): number => {
    const surface =
      to === "/characters"
        ? "entities"
        : to === "/plot"
          ? "plot"
          : to === "/timeline"
            ? "timeline"
            : to === "/whiteboard"
              ? "whiteboard"
              : null;
    if (!surface) return 0;
    return surfaceSuggestions.filter((s) => s.surface === surface).length;
  };

  const wordCount = totalWords(chapters);
  const activeChapter =
    chapters.find((c) => c.id === activeChapterId) ?? chapters[0] ?? null;
  const activeRevisions = activeChapter
    ? (revisionsByChapter[activeChapter.id] ?? [])
    : [];

  const studioNav = nav.filter((item) => item.section !== "workspace");
  const workspaceNav = nav.filter((item) => item.section === "workspace");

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

  const renderNavLink = (item: NavItem) => {
    const badgeCount = badgeCountForRoute(item.to);
    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.end ?? false}
        title={item.label}
        className={({ isActive }) => `ps-nav-item${isActive ? " is-active" : ""}`}
      >
        <span className="ps-nav-icon">
          {item.iconName ? <NavIcon name={item.iconName} size={17} /> : item.icon}
        </span>
        <span className="ps-nav-label">{item.label}</span>
        {badgeCount > 0 && (
          <span
            className="ps-tab-badge"
            style={{ marginLeft: "auto" }}
            title={`${badgeCount} pending AI suggestion${badgeCount === 1 ? "" : "s"}`}
          >
            {badgeCount}
          </span>
        )}
      </NavLink>
    );
  };

  return (
    <aside
      className={`ps-sidebar${isOpen ? " is-open" : " is-hidden"}`}
      aria-label="Primary navigation"
      aria-hidden={!isOpen}
    >
      <div className="ps-sidebar-header">
        <button
          type="button"
          className="ps-logo"
          onClick={() => {
            navigate("/");
            if (isDrawerMode) onClose?.();
          }}
          title="PubScript Home"
        >
          <img
            src="/logo.svg"
            alt=""
            className="ps-sidebar-logo-mark"
          />
          <span className="ps-logo-wordmark">PubScript</span>
        </button>

        {onClose && (
          <button
            type="button"
            className="ps-sidebar-toggle"
            title={isDrawerMode ? "Close navigation menu" : "Hide sidebar"}
            aria-label={isDrawerMode ? "Close navigation menu" : "Hide sidebar"}
            onClick={onClose}
          >
            {isDrawerMode ? <CloseIcon size={16} /> : <PanelLeftCloseIcon size={16} />}
          </button>
        )}
      </div>

      <div className="ps-sidebar-scroll">
        <div className="ps-nav-section-title">Project</div>
        <div className="ps-sidebar-project-box">
          <div className="ps-sidebar-project-row">
            <span className="ps-sidebar-project-icon">
              <BookIcon size={15} />
            </span>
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
            <span>
              {chapters.length} chapter{chapters.length === 1 ? "" : "s"}
            </span>
            <span className="ps-meta-dot" aria-hidden="true">·</span>
            <span>{wordCount.toLocaleString()} words</span>
          </div>
        </div>

        <div className="ps-nav-section-title" style={{ marginTop: 16 }}>
          Studio
        </div>
        <nav className="ps-sidebar-nav" aria-label="Studio views">
          {studioNav.map(renderNavLink)}
        </nav>

        {workspaceNav.length > 0 && (
          <>
            <div className="ps-nav-section-title" style={{ marginTop: 16 }}>
              Workspace
            </div>
            <nav className="ps-sidebar-nav" aria-label="Workspace settings">
              {workspaceNav.map(renderNavLink)}
            </nav>
          </>
        )}

        {autoSave && activeChapter && (
          <div className="ps-sidebar-revisions">
            <div className="ps-sidebar-revisions-head">
              <span className="ps-sidebar-revisions-title">
                <HistoryIcon size={13} />
                <span>Revisions</span>
              </span>
              <span className="ps-sidebar-revisions-badge">
                rev #{activeChapter.rev || 1}
              </span>
            </div>
            <div className="ps-sidebar-revisions-sub" title={activeChapter.title}>
              {activeChapter.title}
            </div>
            <div className="ps-sidebar-revisions-list">
              {activeRevisions.length === 0 ? (
                <div className="ps-sidebar-rev-empty">
                  No autosave revisions yet.
                </div>
              ) : (
                activeRevisions.slice(0, 6).map((rev, idx) => (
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
                        Restore
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
