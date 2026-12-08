import { describe, it, expect } from "vitest";
import {
  parseSurfaceSuggestionBlocks,
  buildAutoEntityPromptRules,
  buildFallbackSurfaceSuggestions,
} from "./auto-entity.js";

describe("Auto-Entity surface suggestions", () => {
  it("parses <<<SURFACE_SUGGESTION>>> blocks across entities, plot, timeline, and whiteboard", () => {
    const raw = `Scanned your chapter and prepared 3 suggestions.

<<<SURFACE_SUGGESTION
TARGET: location
ACTION: add
TITLE: North Quay Lighthouse
SUMMARY: A weathered stone tower overlooking black harbor chop.
RATIONALE: Central recurring setting in Chapter 1.
TAGS: coastal, landmark
SURFACE_SUGGESTION>>>

<<<SURFACE_SUGGESTION
TARGET: plot
ACTION: add
TITLE: Mara Returns to the Harbor
SUMMARY: Mara arrives on the dawn ferry to confront Tomas.
RATIONALE: Establishes the inciting encounter.
ACT: 1
BEAT_TYPE: setup
SURFACE_SUGGESTION>>>

<<<SURFACE_SUGGESTION
TARGET: whiteboard
ACTION: add
TITLE: Harbor Tension Map
SUMMARY: Connect Mara, Tomas, and the Lighthouse mystery.
RATIONALE: Visual anchor for Act I relationships.
SURFACE_SUGGESTION>>>`;

    const { cleanText, suggestions } = parseSurfaceSuggestionBlocks(raw, "ch_1");
    expect(cleanText).toBe("Scanned your chapter and prepared 3 suggestions.");
    expect(suggestions).toHaveLength(3);
    expect(suggestions[0]).toMatchObject({
      surface: "entities",
      targetType: "location",
      action: "add",
      title: "North Quay Lighthouse",
    });
    expect(suggestions[1]).toMatchObject({
      surface: "plot",
      targetType: "plot",
      payload: { act: 1, beatType: "setup", chapterId: "ch_1" },
    });
    expect(suggestions[2]).toMatchObject({
      surface: "whiteboard",
      targetType: "whiteboard",
    });
  });

  it("parses Markdown headings + bullet lists when local LLMs skip delimiter blocks", () => {
    const md = `Here are suggested updates from Chapter 1:

### Characters
- **Tomas**: Harbor watchman waiting at the quay in oilskin.
- **Elena**: Arrives on the dawn ferry carrying a brass lantern.

### Plot
- **Dawn Arrival**: Mara steps off the ferry into a cold confrontation.

### Whiteboard
- **Harbor Mystery**: Link Tomas, Mara, and the darkened lighthouse.`;

    const { suggestions } = parseSurfaceSuggestionBlocks(md, "ch_1", [
      "character",
      "plot",
      "whiteboard",
    ]);
    expect(suggestions.some((s) => s.surface === "entities" && s.title === "Tomas")).toBe(true);
    expect(suggestions.some((s) => s.surface === "entities" && s.title === "Elena")).toBe(true);
    expect(suggestions.some((s) => s.surface === "plot" && s.title === "Dawn Arrival")).toBe(true);
    expect(suggestions.some((s) => s.surface === "whiteboard" && s.title === "Harbor Mystery")).toBe(
      true,
    );
  });

  it("parses JSON array responses from local LLMs", () => {
    const jsonReply = `\`\`\`json
[
  { "target": "location", "action": "add", "title": "Salt Quay", "summary": "Stone jetty lashed by black chop." },
  { "target": "timeline", "action": "add", "title": "Ferry Docking", "summary": "Dawn ferry reaches the island.", "act": 1 }
]
\`\`\``;
    const { suggestions } = parseSurfaceSuggestionBlocks(jsonReply, "ch_1");
    expect(suggestions).toHaveLength(2);
    expect(suggestions[0]).toMatchObject({ surface: "entities", targetType: "location", title: "Salt Quay" });
    expect(suggestions[1]).toMatchObject({ surface: "timeline", targetType: "timeline", title: "Ferry Docking" });
  });

  it("generates targeted prompt rules only for selected scopes", () => {
    const rules = buildAutoEntityPromptRules(["character", "plot"]);
    expect(rules).toContain("character, plot");
    expect(rules).not.toContain("whiteboard");
  });

  it("builds offline fallback suggestions for selected scopes", () => {
    const out = buildFallbackSurfaceSuggestions({
      chapterTitle: "Chapter 1",
      chapterText: 'Mara stepped ashore. "You are late," said Tomas. Tomas frowned at the fog.',
      chapterId: "ch_1",
      targets: ["character", "plot", "whiteboard"],
      entities: [],
      plotBeats: [],
    });
    expect(out.some((s) => s.surface === "entities" && s.title === "Tomas")).toBe(true);
    expect(out.some((s) => s.surface === "plot")).toBe(true);
    expect(out.some((s) => s.surface === "whiteboard")).toBe(true);
  });
});
