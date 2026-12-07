import { describe, it, expect } from "vitest";
import { BUILTIN_CRAFT_CATALOG } from "./catalog.js";
import {
  retrieveCraftResources,
  formatCraftReferencesForPrompt,
  isSafeCraftUrl,
} from "./retriever.js";
import type { CraftResource } from "./types.js";

describe("Writing Craft Local RAG", () => {
  it("has a rich, valid built-in catalog with safe HTTPS URLs and unique IDs", () => {
    expect(BUILTIN_CRAFT_CATALOG.length).toBeGreaterThanOrEqual(45);
    const ids = new Set<string>();
    for (const item of BUILTIN_CRAFT_CATALOG) {
      expect(ids.has(item.id), `duplicate id: ${item.id}`).toBe(false);
      ids.add(item.id);
      expect(item.title.length).toBeGreaterThan(3);
      expect(item.summary.length).toBeGreaterThan(20);
      expect(isSafeCraftUrl(item.url), `unsafe url: ${item.url}`).toBe(true);
      expect(item.topics.length).toBeGreaterThan(0);
      expect(item.roles.length).toBeGreaterThan(0);
    }
  });

  it("retrieves line-editing and show-don't-tell resources for Editor queries", () => {
    const results = retrieveCraftResources(
      "My prose feels too wordy with filter words and telling instead of showing",
      { role: "editor", limit: 3 },
    );
    expect(results.length).toBeGreaterThan(0);
    const ids = results.map((r) => r.resource.id);
    expect(
      ids.some((id) =>
        ["purdue-owl-concision", "diane-callahan-show-dont-tell", "shaelin-top-12-tips"].includes(id),
      ),
    ).toBe(true);
  });

  it("retrieves query letter and publishing resources for Publisher queries", () => {
    const results = retrieveCraftResources(
      "How do I write a query letter with comp titles for a literary agent?",
      { role: "publisher", limit: 3 },
    );
    expect(results.length).toBeGreaterThan(0);
    expect(
      results.some((r) => r.resource.roles.includes("publisher")),
    ).toBe(true);
  });

  it("retrieves dialogue and blocking resources for dialogue queries", () => {
    const results = retrieveCraftResources(
      "My characters sound like talking heads during dialogue scenes",
      { role: "editor", limit: 3 },
    );
    expect(results.length).toBeGreaterThan(0);
    expect(
      results.some((r) => r.resource.topics.includes("dialogue")),
    ).toBe(true);
  });

  it("retrieves pacing and midpoint resources when the author says their middle drags", () => {
    const results = retrieveCraftResources(
      "The middle of my novel drags and feels slow",
      { role: "co-author", limit: 3 },
    );
    expect(results.length).toBeGreaterThan(0);
    expect(
      results.some(
        (r) =>
          r.resource.topics.includes("pacing") ||
          r.resource.topics.includes("midpoint"),
      ),
    ).toBe(true);
  });

  it("merges custom user resources and filters out unsafe URLs", () => {
    const custom: CraftResource[] = [
      {
        id: "custom-1",
        title: "Noir Detective Dialogue Rhythms",
        creator: "My Bookmark",
        kind: "article",
        url: "https://example.com/noir-dialogue",
        topics: ["noir", "detective", "hardboiled", "dialogue"],
        roles: ["editor", "co-author"],
        summary: "Hardboiled noir dialogue relies on crisp clipped cadence and subtext.",
        custom: true,
      },
      {
        id: "custom-unsafe",
        title: "XSS Attempt Noir",
        creator: "Bad",
        kind: "article",
        url: "javascript:alert(1)",
        topics: ["noir", "detective"],
        roles: ["editor"],
        summary: "Should be ignored",
        custom: true,
      },
    ];

    const results = retrieveCraftResources("hardboiled noir detective dialogue", {
      role: "editor",
      customResources: custom,
      limit: 3,
    });

    expect(results[0]?.resource.id).toBe("custom-1");
    expect(results.some((r) => r.resource.id === "custom-unsafe")).toBe(false);
  });

  it("excludes individually disabled built-in and custom resource IDs", () => {
    const initial = retrieveCraftResources("sanderson laws of magic worldbuilding", {
      role: "co-author",
      limit: 3,
    });
    expect(initial.length).toBeGreaterThan(0);
    const firstId = initial[0]!.resource.id;

    const filtered = retrieveCraftResources("sanderson laws of magic worldbuilding", {
      role: "co-author",
      limit: 3,
      disabledResourceIds: [firstId],
    });
    expect(filtered.some((r) => r.resource.id === firstId)).toBe(false);
  });

  it("formats a grounded prompt block with exact Markdown links", () => {
    const results = retrieveCraftResources("sanderson laws of magic worldbuilding", {
      role: "co-author",
      limit: 2,
    });
    const block = formatCraftReferencesForPrompt(results);
    expect(block).toContain("VERIFIED WRITING CRAFT REFERENCES");
    expect(block).toContain("NEVER invent, guess, or modify external URLs");
    expect(block).toContain("https://");
  });
});
