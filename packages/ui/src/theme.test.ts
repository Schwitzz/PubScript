import { describe, it, expect } from "vitest";
import { THEME_IDS, THEME_LABELS, THEME_TOKENS, getThemeTokens, applyTheme, getActiveTheme } from "./theme.js";

describe("theme token map", () => {
  it("defines ten themes including the core four", () => {
    expect(THEME_IDS).toEqual([
      "ink",
      "parchment",
      "nocturne",
      "terminal",
      "espresso",
      "forest",
      "nordic",
      "paperback",
      "sepia",
      "synthwave",
    ]);
    expect(Object.keys(THEME_TOKENS)).toHaveLength(10);
  });

  it("labels every theme", () => {
    for (const id of THEME_IDS) {
      expect(THEME_LABELS[id]).toBeTruthy();
    }
  });

  it("each theme has a full set of color tokens", () => {
    const required = [
      "--ps-bg",
      "--ps-surface",
      "--ps-surface-2",
      "--ps-border",
      "--ps-text",
      "--ps-text-muted",
      "--ps-accent",
      "--ps-accent-contrast",
      "--ps-danger",
      "--ps-success",
      "--ps-warning",
    ];
    for (const id of THEME_IDS) {
      const css = THEME_TOKENS[id]!.css;
      for (const key of required) {
        expect(css[key], `${id} missing ${key}`).toBeTruthy();
      }
    }
  });

  it("getThemeTokens throws on unknown id", () => {
    expect(() => getThemeTokens("nope" as never)).toThrow(/Unknown theme/);
  });

  it("applyTheme sets the active theme and returns it", () => {
    expect(applyTheme("parchment")).toBe("parchment");
    expect(getActiveTheme()).toBe("parchment");
    // reset for other tests
    applyTheme("ink");
    expect(getActiveTheme()).toBe("ink");
  });
});
