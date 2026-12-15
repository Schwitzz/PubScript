import { describe, it, expect } from "vitest";
import { findSpellErrors, type WordChecker } from "./spell.js";
import { HunspellSpellEngine } from "./hunspell-engine.js";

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

  it("strips leading/trailing single quotes and splits double hyphens", () => {
    expect(findSpellErrors("'hello' world--stop", checker)).toEqual([]);
  });
});

describe("HunspellSpellEngine (upgraded 79k dictionary + fiction prose rules)", () => {
  it("accepts hyphenated compounds, single-quoted dialogue, possessives, and custom entities while still catching real typos", async () => {
    const engine = new HunspellSpellEngine();
    engine.addWord("Mara");
    engine.addWord("Kaelen");
    try {
      const clean = await engine.check(
        "'Hello,' she said. Mara's salt-stiff coat and Kaelen’s half-asleep gaze met at the café--twenty-four steps away.",
      );
      expect(clean).toEqual([]);

      const withTypos = await engine.check("She ran across teh salt-stifff pier.");
      expect(withTypos.map((e) => e.word)).toEqual(["teh", "salt-stifff"]);
    } finally {
      engine.dispose();
    }
  });
});
