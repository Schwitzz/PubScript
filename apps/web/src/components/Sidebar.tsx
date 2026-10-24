import { NavLink } from "react-router-dom";

export interface NavItem {
  to: string;
  label: string;
  icon: string;
  end?: boolean;
}

export interface SidebarProps {
  nav: NavItem[];
}

export function Sidebar({ nav }: SidebarProps) {
  return (
    <aside className="ps-sidebar">
      <div className="ps-logo">
        <span className="ps-logo-mark">✒</span> PubScript
      </div>

      <div className="ps-nav-section-title">Project</div>
      <button className="ps-nav-item">
        <span className="ps-nav-icon">📖</span>
        <span>
          <div>The Silent Cartographer</div>
          <div style={{ fontSize: 12, opacity: 0.6 }}>12 chapters · 47k words</div>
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
