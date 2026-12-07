/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import { Sidebar, type NavItem } from "./Sidebar.js";
import { Topbar } from "./Topbar.js";

const TEST_NAV: NavItem[] = [
  { to: "/", label: "Write", icon: "✎", iconName: "write", section: "studio", end: true },
  { to: "/characters", label: "Entities", icon: "👥", iconName: "entities", section: "studio" },
  { to: "/settings", label: "Settings", icon: "⚙", iconName: "settings", section: "workspace" },
];

describe("Sidebar & Topbar navigation shell", () => {
  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    document.body.innerHTML = "";
  });

  it("renders full labels and invokes onClose when hiding on desktop or closing drawer on foldable/mobile", async () => {
    const onClose = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <Sidebar nav={TEST_NAV} isDrawerMode={true} isOpen={true} onClose={onClose} />
        </MemoryRouter>,
      );
    });

    const aside = container.querySelector("aside.ps-sidebar");
    expect(aside).toBeTruthy();
    expect(aside?.classList.contains("is-open")).toBe(true);
    expect(aside?.getAttribute("aria-hidden")).toBe("false");
    expect(container.textContent).toContain("Write");
    expect(container.textContent).toContain("Entities");
    expect(container.textContent).toContain("Settings");

    const closeBtn = container.querySelector<HTMLButtonElement>("button.ps-sidebar-toggle");
    expect(closeBtn).toBeTruthy();
    expect(closeBtn?.getAttribute("aria-label")).toBe("Close navigation menu");

    await act(async () => {
      closeBtn?.click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <Sidebar nav={TEST_NAV} isDrawerMode={true} isOpen={false} onClose={onClose} />
        </MemoryRouter>,
      );
    });

    expect(aside?.classList.contains("is-hidden")).toBe(true);
    expect(aside?.getAttribute("aria-hidden")).toBe("true");

    await act(async () => {
      root.unmount();
    });
  });

  it("exposes a persistent sidebar toggle button in Topbar with accurate aria-expanded state", async () => {
    const onToggleSidebar = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <Topbar
            sidebarOpen={false}
            onToggleSidebar={onToggleSidebar}
            onOpenExport={() => {}}
          />
        </MemoryRouter>,
      );
    });

    const toggleBtn = container.querySelector<HTMLButtonElement>("button.ps-sidebar-menu-btn");
    expect(toggleBtn).toBeTruthy();
    expect(toggleBtn?.getAttribute("aria-expanded")).toBe("false");

    await act(async () => {
      toggleBtn?.click();
    });
    expect(onToggleSidebar).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <Topbar
            sidebarOpen={true}
            onToggleSidebar={onToggleSidebar}
            onOpenExport={() => {}}
          />
        </MemoryRouter>,
      );
    });
    expect(toggleBtn?.getAttribute("aria-expanded")).toBe("true");

    await act(async () => {
      root.unmount();
    });
  });
});
