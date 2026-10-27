import { useLocation, NavLink } from "react-router-dom";
import { useSettings } from "../store/settings.js";
import { Select, Badge } from "@pubscript/ui";
import { THEME_IDS, THEME_LABELS } from "@pubscript/ui";

const TITLES: Record<string, string> = {
  "/": "Write",
  "/characters": "Characters",
  "/plot": "Plot",
  "/whiteboard": "Whiteboard",
  "/ai": "AI",
  "/projects": "Projects",
  "/settings": "Settings",
  "/admin": "Admin",
};

export interface TopbarProps {
  onOpenPalette: () => void;
  onOpenExport: () => void;
}

export function Topbar({ onOpenPalette, onOpenExport }: TopbarProps) {
  const location = useLocation();
  const theme = useSettings((s) => s.theme);
  const setTheme = useSettings((s) => s.setTheme);
  const autoSave = useSettings((s) => s.autoSave);

  const title = TITLES[location.pathname] ?? "PubScript";

  return (
    <header className="ps-topbar">
      <img
        src="/logo-mark.svg"
        alt="PubScript"
        className="ps-topbar-logo"
        style={{ height: 26, width: "auto", marginRight: 12, display: "inline-block", verticalAlign: "middle" }}
      />

      <h1 style={{ margin: 0, fontSize: 15, fontWeight: 600, display: "inline-flex", verticalAlign: "middle" }}>{title}</h1>

      {autoSave && <Badge variant="success">✓ autosave on</Badge>}

      <div style={{ flex: 1 }} />

      <button
        className="ps-nav-item"
        onClick={onOpenPalette}
        style={{ width: "auto", padding: "6px 10px" }}
      >
        <span>Search</span>
        <span className="ps-command-kbd" style={{ marginLeft: 8 }}>⌘K</span>
      </button>

      <button
        className="ps-nav-item"
        onClick={onOpenExport}
        style={{ width: "auto", padding: "6px 10px" }}
      >
        <span>Export</span>
      </button>

      <Select
        value={theme}
        onChange={(e) => setTheme(e.target.value as never)}
        aria-label="Theme"
        options={THEME_IDS.map((id) => ({ value: id, label: THEME_LABELS[id] }))}
      />

      <NavLink to="/settings" className="ps-icon-btn" style={{ fontSize: 18 }} aria-label="Settings">
        ⚙
      </NavLink>
    </header>
  );
}
