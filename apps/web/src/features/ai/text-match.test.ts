import { describe, it, expect } from "vitest";
import { cleanSuggestionNeedle, findFlexibleSpan } from "./text-match.js";

describe("findFlexibleSpan & cleanSuggestionNeedle", () => {
  it("matches exact phrases and curly quotes", () => {
    const hay = '“Nobody comes back here by accident,” Tomas said.';
    const match = findFlexibleSpan(hay, '"Nobody comes back here by accident,"');
    expect(match).not.toBeNull();
    expect(hay.slice(match!.index, match!.index + match!.length)).toBe(
      "“Nobody comes back here by accident,”",
    );
  });

  it("matches em-dash vs double-hyphen and maps back to exact raw indices", () => {
    const hay = "The tower had shrunk—or else she had outgrown it.";
    const match = findFlexibleSpan(hay, "The tower had shrunk--or else she had outgrown it.");
    expect(match).not.toBeNull();
    expect(hay.slice(match!.index, match!.index + match!.length)).toBe(hay);
  });

  it("matches unicode ellipsis vs three dots and strips surrounding ellipses", () => {
    const hay = "She hesitated… then stepped onto the quay.";
    const match = findFlexibleSpan(hay, "...hesitated... then stepped onto the quay...");
    expect(match).not.toBeNull();
    expect(hay.slice(match!.index, match!.index + match!.length)).toBe(
      "hesitated… then stepped onto the quay",
    );
  });

  it("strips Markdown italics/bold from LLM ORIGINAL text", () => {
    const hay = "The wind did not blow so much as insist.";
    const match = findFlexibleSpan(hay, "The wind did not *blow* so much as **insist**.");
    expect(match).not.toBeNull();
    expect(hay.slice(match!.index, match!.index + match!.length)).toBe(hay);
  });

  it("falls back to word-sequence matching when punctuation differs slightly", () => {
    const hay = "She pressed her palm against the cold window, and watched the lighthouse appear.";
    const match = findFlexibleSpan(
      hay,
      "She pressed her palm against the cold window and watched the lighthouse appear.",
    );
    expect(match).not.toBeNull();
    expect(hay.slice(match!.index, match!.index + match!.length)).toBe(hay);
  });

  it("cleans [Line N]: prefixes and surrounding quotes", () => {
    expect(cleanSuggestionNeedle('[Line 4]: "Hello there"')).toBe("Hello there");
  });
});
