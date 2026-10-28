import { describe, it, expect } from "vitest";
import { findSpellErrors, type WordChecker } from "./spell.js";

describe("findSpellErrors", () => {
  const correctWords = new Set([
    "hello", "world", "the", "quick", "brown", "fox",
    "stop", "fact",
  ]);

  const checker: WordChecker = (word) => {
    if (correctWords.has(word.toLowerCase())) return null;
    return [{ word: word + "d", weight: 1 }];
  };

  it("returns no errors when all words are correct", () => {
    const result = findSpellErrors("hello world the quick brown fox", checker);
    expect(result).toEqual([]);
  });

  it("flags a single misspelled word with correct offset", () => {
    const result = findSpellErrors("helo world", checker);
    expect(result).toHaveLength(1);
    expect(result[0]!.word).toBe("helo");
    expect(result[0]!.offset).toBe(0);
    expect(result[0]!.length).toBe(4);
    expect(result[0]!.candidates).toEqual([{ word: "helod", weight: 1 }]);
  });

  it("flags multiple misspelled words", () => {
    const result = findSpellErrors("helo wrld", checker);
    expect(result).toHaveLength(2);
    expect(result[0]!.word).toBe("helo");
    expect(result[0]!.offset).toBe(0);
    expect(result[1]!.word).toBe("wrld");
    expect(result[1]!.offset).toBe(5);
  });

  it("skips words shorter than minWordLength", () => {
    const result = findSpellErrors("a b c hello", checker, { minWordLength: 2 });
    expect(result).toEqual([]);
  });

  it("handles words with apostrophes", () => {
    const result = findSpellErrors("don't stop", checker);
    expect(result).toHaveLength(1);
    expect(result[0]!.word).toBe("don't");
    expect(result[0]!.offset).toBe(0);
    expect(result[0]!.length).toBe(5);
  });

  it("handles words with hyphens", () => {
    const result = findSpellErrors("well-known fact", checker);
    expect(result).toHaveLength(1);
    expect(result[0]!.word).toBe("well-known");
    expect(result[0]!.offset).toBe(0);
    expect(result[0]!.length).toBe(10);
  });

  it("deduplicates repeated words", () => {
    const result = findSpellErrors("helo helo helo", checker);
    expect(result).toHaveLength(1);
    expect(result[0]!.offset).toBe(0);
  });

  it("returns empty array for empty text", () => {
    const result = findSpellErrors("", checker);
    expect(result).toEqual([]);
  });

  it("handles unicode words", () => {
    const result = findSpellErrors("café résumé", checker);
    expect(result).toHaveLength(2);
    expect(result[0]!.word).toBe("café");
    expect(result[1]!.word).toBe("résumé");
  });
});
