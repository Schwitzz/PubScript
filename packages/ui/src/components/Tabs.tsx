import { type ReactNode, useState } from "react";

export interface TabDef {
  id: string;
  label: string;
  content: ReactNode;
  /** Optional badge count. */
  badge?: number;
}

export interface TabsProps {
  tabs: TabDef[];
  /** Controlled initial/active tab id. */
  defaultActive?: string;
  onTabChange?: (id: string) => void;
}

export function Tabs({ tabs, defaultActive, onTabChange }: TabsProps) {
  const [active, setActive] = useState(defaultActive ?? tabs[0]?.id ?? "");

  const select = (id: string) => {
    setActive(id);
    onTabChange?.(id);
  };

  return (
    <div className="ps-tabs">
      <nav className="ps-tabs-nav" role="tablist" aria-orientation="horizontal">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={t.id === active}
            aria-controls={`panel-${t.id}`}
            id={`tab-${t.id}`}
            className={`ps-tab${t.id === active ? " is-active" : ""}`}
            onClick={() => select(t.id)}
          >
            {t.label}
            {t.badge !== undefined && <span className="ps-tab-badge">{t.badge}</span>}
          </button>
        ))}
      </nav>
      {tabs.map((t) => (
        <div
          key={t.id}
          role="tabpanel"
          id={`panel-${t.id}`}
          aria-labelledby={`tab-${t.id}`}
          hidden={t.id !== active}
          className="ps-tabs-panel"
        >
          {t.content}
        </div>
      ))}
    </div>
  );
}
