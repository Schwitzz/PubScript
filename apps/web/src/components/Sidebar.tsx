import { NavLink } from "react-router-dom";
import { useProjectStore } from "../store/project-store.js";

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
  doc: { content?: Array<{ text?: string }> };
}

/** Total word count across every chapter document in the active project. */
function totalWords(chapters: ChapterDoc[]): number {
  let total = 0;
  for (const chapter of chapters) {
    for (const node of chapter.doc.content ?? []) {
      if (node.text) total += node.text.trim().split(/\s+/).filter(Boolean).length;
    }
  }
  return total;
}

export function Sidebar({ nav }: SidebarProps) {
  const project = useProjectStore((s) => s.project);
  const chapters = useProjectStore((s) => s.chapters);
  const title = project?.title ?? "Untitled project";
  const wordCount = totalWords(chapters);

  return (
    <aside className="ps-sidebar">
      <div className="ps-logo">
        <svg className="ps-logo-mark" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M4 16c1.5-1.5 3-2 4.5-1.5L16 6l3 3-6.5 6.5c.5 1.5 0 3-1.5 4-.5.5-1.2.7-1.8.5-.6-.2-1-.7-1-1.4 0-.6.2-1.2.8-1.8L14 9l-2-2-3.5 3.5C7.5 9.5 5 10 4 16Z"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path d="M14.5 6.5l3 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        PubScript
      </div>

      <div className="ps-nav-section-title">Project</div>
      <button className="ps-nav-item" title={title}>
        <span className="ps-nav-icon">📖</span>
        <span>
          <div>{title}</div>
          <div style={{ fontSize: 12, opacity: 0.6 }}>
            {chapters.length} chapter{chapters.length === 1 ? "" : "s"} · {(Math.round(wordCount / 100) * 100).toLocaleString()} words
          </div>
        </span>
      </button>

      <div className="ps-nav-section-title" style={{ marginTop: 16 }}>Navigate</div>
      {nav.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end ?? false}
          className={({ isActive }) => `ps-nav-item${isActive ? " is-active" : ""}`}
        >
          <span className="ps-nav-icon">{item.icon}</span>
          <span>{item.label}</span>
        </NavLink>
      ))}
    </aside>
  );
}
