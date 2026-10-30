import { NavLink, useNavigate } from "react-router-dom";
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
  const project = useProjectStore((s) => s.project);
  const chapters = useProjectStore((s) => s.chapters);
  const navCollapsed = useSettings((s) => s.navCollapsed);
  const aiSidebarOpen = useSettings((s) => s.aiSidebarOpen);
  const setSettings = useSettings((s) => s.set);

  const title = project?.title ?? "Untitled project";
  const wordCount = totalWords(chapters);

  return (
    <aside className={`ps-sidebar${navCollapsed ? " is-collapsed" : ""}`}>
      <div className="ps-sidebar-header">
        <div
          className="ps-logo"
          onClick={() => navigate("/")}
          style={{ cursor: "pointer" }}
          title="PubScript"
        >
          {navCollapsed ? (
            <img
              src="/logo.svg"
              alt="PubScript"
              className="ps-sidebar-logo-icon"
            />
          ) : (
            <div className="ps-sidebar-brand">
              <img
                src="/logo.svg"
                alt="PubScript"
                className="ps-sidebar-logo-img"
              />
              <img
                src="/logo-lockup.svg"
                alt="PubScript"
                className="ps-sidebar-logo-lockup"
              />
            </div>
          )}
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
      <button
        type="button"
        className="ps-nav-item"
        title={`${title} (${chapters.length} chapters · ${wordCount.toLocaleString()} words)`}
        onClick={() => navigate("/projects")}
      >
        <span className="ps-nav-icon">📖</span>
        {!navCollapsed && (
          <span className="ps-nav-label">
            <div style={{ fontWeight: 600 }}>{title}</div>
            <div style={{ fontSize: 12, opacity: 0.65 }}>
              {chapters.length} chapter{chapters.length === 1 ? "" : "s"} · {wordCount.toLocaleString()} words
            </div>
          </span>
        )}
      </button>

      {!navCollapsed && (
        <div className="ps-nav-section-title" style={{ marginTop: 12 }}>
          Navigate
        </div>
      )}
      <nav className="ps-sidebar-nav">
        {nav.map((item) => {
          if (item.to === "/ai") {
            return (
              <button
                key={item.to}
                type="button"
                title={`${item.label} (Toggle AI Sidebar)`}
                className={`ps-nav-item${aiSidebarOpen ? " is-active" : ""}`}
                onClick={() => setSettings({ aiSidebarOpen: !aiSidebarOpen })}
              >
                <span className="ps-nav-icon">{item.icon}</span>
                {!navCollapsed && <span className="ps-nav-label">{item.label}</span>}
              </button>
            );
          }
          return (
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
          );
        })}
      </nav>
    </aside>
  );
}
