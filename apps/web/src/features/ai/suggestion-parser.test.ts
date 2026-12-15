import { describe, it, expect } from "vitest";
import { parseSuggestionBlocks, type ChapterLine } from "./suggestion-parser.js";

const chapterLines: ChapterLine[] = [
  {
    lineNumber: 1,
    text: "The ferry that carried Mara Vell to the Glass Harbor left the mainland before dawn, its iron hull shuddering against the black chop.",
  },
  {
    lineNumber: 2,
    text: "She pressed her palm against the cold window and watched the lighthouse appear out of the mist.",
  },
  {
    lineNumber: 3,
    text: "Tomas stood on the quay wrapped in oilskin against a wind that did not so much blow as insist.",
  },
];

describe("parseSuggestionBlocks (Issue #13 hardened parser)", () => {
  it("parses multi-line ORIGINAL and REPLACEMENT without truncating at the first newline", () => {
    const raw = `Here are my edits:

<<<SUGGESTION
TITLE: Tighten Opening
ORIGINAL: The ferry that carried Mara Vell to the Glass Harbor
left the mainland before dawn, its iron hull shuddering
REPLACEMENT: Mara's ferry cleared the mainland before dawn,
its iron hull shuddering
SUMMARY: Tighter subject-verb flow
across the opening clause.
SUGGESTION>>>`;

    const { cleanText, parsed } = parseSuggestionBlocks(raw, chapterLines);
    expect(cleanText).toBe("Here are my edits:");
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      lineNumber: 1,
      title: "Tighten Opening",
      originalText:
        "The ferry that carried Mara Vell to the Glass Harbor left the mainland before dawn, its iron hull shuddering",
      newText: "Mara's ferry cleared the mainland before dawn, its iron hull shuddering",
      summary: "Tighter subject-verb flow across the opening clause.",
    });
  });

  it("handles Markdown bold field labels (**ORIGINAL:**) without leaking asterisks into values", () => {
    const raw = `<<<SUGGESTION
**TITLE:** Cut Filter Verb
**ORIGINAL:** "watched the lighthouse appear out of the mist"
**REPLACEMENT:** saw the lighthouse break through the mist
**SUMMARY:** Removes the distancing filter verb.
SUGGESTION>>>`;

    const { parsed } = parseSuggestionBlocks(raw, chapterLines);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      lineNumber: 2,
      title: "Cut Filter Verb",
      originalText: "watched the lighthouse appear out of the mist",
      newText: "saw the lighthouse break through the mist",
      summary: "Removes the distancing filter verb.",
    });
  });

  it("strips trailing (Line N) annotations on ORIGINAL and anchors to the right line", () => {
    const raw = `<<<SUGGESTION
TITLE: Condense Quay Clause
ORIGINAL: wrapped in oilskin against a wind that did not so much blow as insist (Line 3)
REPLACEMENT: cinched in salt-stiff oilskin against an insistent wind
SUMMARY: Sharper sensory texture.
SUGGESTION>>>`;

    const { parsed } = parseSuggestionBlocks(raw, chapterLines);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.lineNumber).toBe(3);
    expect(parsed[0]?.originalText).toBe(
      "wrapped in oilskin against a wind that did not so much blow as insist",
    );
  });

  it("never fabricates lineNumber = 1 when ORIGINAL cannot be matched to any paragraph", () => {
    const raw = `<<<SUGGESTION
TITLE: Unmatched Paraphrase
ORIGINAL: a completely fabricated sentence not in this chapter
REPLACEMENT: a revised fabricated sentence
SUMMARY: Test unmatched behavior.
SUGGESTION>>>

<<<SUGGESTION
TITLE: Real Line 3 Edit
ORIGINAL: Tomas stood on the quay
REPLACEMENT: Tomas waited on the quay
SUMMARY: Stronger verb.
SUGGESTION>>>`;

    const { parsed } = parseSuggestionBlocks(raw, chapterLines);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.lineNumber).toBeUndefined();
    expect(parsed[1]?.lineNumber).toBe(3);
  });

  it("handles fenced code blocks around suggestion blocks, CRLF, and unclosed final block", () => {
    const raw =
      "Editorial notes.\r\n\r\n```text\r\n<<<SUGGESTION\r\nTITLE: First\r\nORIGINAL: watched the lighthouse\r\nREPLACEMENT: saw the lighthouse\r\nSUMMARY: Direct perception.\r\nSUGGESTION>>>\r\n```\r\n\r\n<<<SUGGESTION\r\nTITLE: Truncated Final\r\nORIGINAL: Tomas stood on the quay\r\nREPLACEMENT: Tomas waited on the quay\r\nSUMMARY: Active stance.";

    const { cleanText, parsed } = parseSuggestionBlocks(raw, chapterLines);
    expect(cleanText).toBe("Editorial notes.");
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.lineNumber).toBe(2);
    expect(parsed[1]?.lineNumber).toBe(3);
  });

  it("anchors abridged ellipsis quotes and minor 1-word model drift to the exact manuscript span", () => {
    const raw = `<<<SUGGESTION
TITLE: Abridged Quote
ORIGINAL: "She pressed her palm ... appear out of the mist."
REPLACEMENT: She pressed her palm to the cold glass as the lighthouse broke through the mist.
SUMMARY: Cuts filter verb.
SUGGESTION>>>

<<<SUGGESTION
TITLE: Minor Word Drift
ORIGINAL: Tomas stood on quay wrapped in oilskin against a wind
REPLACEMENT: Tomas waited on the quay in salt-stiff oilskin against the wind
SUMMARY: Tighter cadence.
SUGGESTION>>>`;

    const { parsed } = parseSuggestionBlocks(raw, chapterLines);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.lineNumber).toBe(2);
    expect(parsed[0]?.originalText).toBe(
      "She pressed her palm against the cold window and watched the lighthouse appear out of the mist.",
    );
    expect(parsed[1]?.lineNumber).toBe(3);
    expect(parsed[1]?.originalText).toBe("Tomas stood on the quay wrapped in oilskin against a wind");
  });

  it("parses loose bold ORIGINAL/REPLACEMENT fallback without <<<SUGGESTION delimiters", () => {
    const raw = `- **ORIGINAL:** "Tomas stood on the quay"\n- **REPLACEMENT:** "Tomas waited on the quay"\n- **SUMMARY:** More active verb.`;
    const { parsed } = parseSuggestionBlocks(raw, chapterLines);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.lineNumber).toBe(3);
    expect(parsed[0]?.originalText).toBe("Tomas stood on the quay");
  });
});
