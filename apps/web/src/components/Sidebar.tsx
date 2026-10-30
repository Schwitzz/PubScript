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

export function Sidebar({ nav }: SidebarProps) {
  const navigate = useNavigate();
  const projects = useProjectStore((s) => s.projects);
  const project = useProjectStore((s) => s.project);
  const openProject = useProjectStore((s) => s.openProject);
  const chapters = useProjectStore((s) => s.chapters);
  const navCollapsed = useSettings((s) => s.navCollapsed);
  const setSettings = useSettings((s) => s.set);

  const title = project?.title ?? "Untitled project";
  const wordCount = totalWords(chapters);

  const handleSelectProject = async (id: string) => {
    if (!id || id === project?.id) return;
    await openProject(id);
    const next = useProjectStore.getState().project;
    if (next) {
      toast.info(`Switched to "${next.title}"`);
    }
  };

  return (
    <aside className={`ps-sidebar${navCollapsed ? " is-collapsed" : ""}`}>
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
        <button
          type="button"
          className="ps-sidebar-toggle"
          title={navCollapsed ? "Expand navigation sidebar" : "Collapse navigation sidebar (icons only)"}
          aria-label={navCollapsed ? "Expand navigation sidebar" : "Collapse navigation sidebar"}
          aria-expanded={!navCollapsed}
          onClick={() => setSettings({ navCollapsed: !navCollapsed })}
        >
          {navCollapsed ? "»" : "«"}
        </button>
      </div>

      {!navCollapsed && <div className="ps-nav-section-title">Project</div>}
      {navCollapsed ? (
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

      {!navCollapsed && (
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
            {!navCollapsed && <span className="ps-nav-label">{item.label}</span>}
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}
