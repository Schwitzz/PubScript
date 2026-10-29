import { describe, expect, it } from "vitest";

import { SuggestionMutation } from "./index.js";
import type { AISuggestion } from "@pubscript/core";

function suggestion(overrides: Partial<AISuggestion> = {}): AISuggestion {
  return {
    id: "s1",
    sessionId: "sess-1",
    kind: "expand",
    title: "Expand scene",
    text: "expanded text",
    summary: "summary",
    status: "pending",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("SuggestionMutation", () => {
  it("inserts new text at the anchor when there is no original span", () => {
    const doc = "The sky was blue.";
    const mut = new SuggestionMutation(suggestion({
      originalText: "",
      newText: " bright",
      anchorIndex: 11,
      spanLength: 0,
    }));
    const result = mut.apply(doc);
    expect(result.success).toBe(true);
    expect(result.newDoc).toBe("The sky was bright blue.");
  });

  it("replaces an original text span with the new text", () => {
    const doc = "She walked slowly down the path.";
    const mut = new SuggestionMutation(suggestion({
      originalText: "slowly",
      newText: "cautiously",
      anchorIndex: 11,
      spanLength: 6,
    }));
    const result = mut.apply(doc);
    expect(result.success).toBe(true);
    expect(result.newDoc).toBe("She walked cautiously down the path.");
  });

  it("rejects when the original span is not present at the anchor", () => {
    const doc = "She walked quickly down the path.";
    const mut = new SuggestionMutation(suggestion({
      originalText: "slowly",
      newText: "cautiously",
      anchorIndex: 11,
      spanLength: 6,
    }));
    const result = mut.apply(doc);
    expect(result.success).toBe(false);
    expect(result.reason).toBe("not-found");
  });

  it("rejects when the anchor is out of bounds", () => {
    const doc = "short";
    const mut = new SuggestionMutation(suggestion({
      originalText: "x",
      newText: "y",
      anchorIndex: 100,
      spanLength: 1,
    }));
    expect(mut.apply(doc).success).toBe(false);
  });

  it("rejects empty suggestions", () => {
    const mut = new SuggestionMutation(suggestion({ originalText: "   ", newText: "" }));
    expect(mut.apply("anything").success).toBe(false);
  });

  it("falls back to text-based replacement when no anchor is given", () => {
    const doc = "The cat sat. The cat ran.";
    const mut = new SuggestionMutation(suggestion({
      originalText: "The cat sat",
      newText: "The dog barked",
      anchorIndex: undefined,
      spanLength: undefined,
    }));
    const result = mut.apply(doc);
    expect(result.success).toBe(true);
    expect(result.newDoc).toBe("The dog barked. The cat ran.");
  });

  it("falls back to the first occurrence when the original appears multiple times", () => {
    const doc = "The cat sat. The cat ran.";
    const mut = new SuggestionMutation(suggestion({
      originalText: "cat",
      newText: "dog",
      anchorIndex: undefined,
      spanLength: 3,
    }));
    const result = mut.apply(doc);
    expect(result.success).toBe(true);
    expect(result.newDoc).toBe("The dog sat. The cat ran.");
  });

  it("reverts an applied suggestion by restoring the original text", () => {
    const doc = "The sky was blue.";
    const mut = new SuggestionMutation(suggestion({
      originalText: "",
      newText: " bright ",
      anchorIndex: 11,
      spanLength: 0,
    }));
    const applied = mut.apply(doc);
    expect(applied.success).toBe(true);
    const reverted = mut.revert(applied.newDoc!, applied);
    expect(reverted.success).toBe(true);
    expect(reverted.newDoc).toBe("The sky was blue.");
  });

  it("reports the inserted text and replaced length on apply", () => {
    const doc = "Hello world";
    const mut = new SuggestionMutation(suggestion({
      originalText: "world",
      newText: "there",
      anchorIndex: 6,
      spanLength: 5,
    }));
    const result = mut.apply(doc);
    expect(result.insertedText).toBe("there");
    expect(result.replacedLength).toBe(5);
  });
});
