/**
 * Built-in local offline grammar engine.
 *
 * Detects high-signal prose & mechanical grammar issues locally with zero
 * network calls: repeated consecutive words, a/an article mismatches,
 * lowercase standalone "i", redundant ASCII spacing, and common modal typos.
 */
import type { GrammarEngine, GrammarError } from "./grammar.js";

const VOWEL_CONSONANT_EXCEPTIONS = /^(uni|use|user|usual|eu|one|once|utensil|ukulele|uranium)/i;
const SILENT_H_EXCEPTIONS = /^(hour|honest|honor|honour|heir)/i;

export class LocalGrammarEngine implements GrammarEngine {
  async check(text: string, _language = "en-US"): Promise<GrammarError[]> {
    if (!text.trim()) return [];
    const errors: GrammarError[] = [];

    // 1. Repeated consecutive words (e.g. "the the", "and and")
    const repeatedRe = /\b([A-Za-z]+)[ \t]+(\1)\b/gi;
    for (const m of text.matchAll(repeatedRe)) {
      const idx = m.index ?? -1;
      if (idx < 0) continue;
      const first = m[1]!;
      errors.push({
        offset: idx,
        length: m[0].length,
        message: `Repeated word "${first}".`,
        replacements: [first],
        ruleId: "LOCAL_REPEATED_WORD",
        category: "TYPOS",
      });
    }

    // 2. "a" before vowel sound / "an" before consonant sound
    const aAnRe = /\b(a|an)[ \t]+([A-Za-z]{2,})\b/gi;
    for (const m of text.matchAll(aAnRe)) {
      const idx = m.index ?? -1;
      if (idx < 0) continue;
      const article = m[1]!;
      const nextWord = m[2]!;
      const lowerArt = article.toLowerCase();
      const startsVowelLetter = /^[aeiou]/i.test(nextWord);
      const isVowelSound = startsVowelLetter
        ? !VOWEL_CONSONANT_EXCEPTIONS.test(nextWord)
        : SILENT_H_EXCEPTIONS.test(nextWord);

      if (lowerArt === "a" && isVowelSound) {
        const replacement = article[0] === "A" ? "An" : "an";
        errors.push({
          offset: idx,
          length: article.length,
          message: `Use "${replacement}" before "${nextWord}".`,
          replacements: [replacement],
          ruleId: "LOCAL_A_VS_AN",
          category: "GRAMMAR",
        });
      } else if (lowerArt === "an" && !isVowelSound) {
        const replacement = article[0] === "A" ? "A" : "a";
        errors.push({
          offset: idx,
          length: article.length,
          message: `Use "${replacement}" before "${nextWord}".`,
          replacements: [replacement],
          ruleId: "LOCAL_A_VS_AN",
          category: "GRAMMAR",
        });
      }
    }

    // 3. Lowercase standalone pronoun "i"
    const lowercaseIRe = /(^|[\s"'(])(i)(?=[\s.,!?;:'")])/g;
    for (const m of text.matchAll(lowercaseIRe)) {
      const idx = m.index ?? -1;
      if (idx < 0) continue;
      const prefixLen = m[1]!.length;
      errors.push({
        offset: idx + prefixLen,
        length: 1,
        message: 'Capitalize the pronoun "I".',
        replacements: ["I"],
        ruleId: "LOCAL_LOWERCASE_I",
        category: "CASING",
      });
    }

    // 4. Common modal/spelling phrasing ("could of", "should of", "would of", "alot")
    const couldOfRe = /\b(could|should|would)[ \t]+of\b/gi;
    for (const m of text.matchAll(couldOfRe)) {
      const idx = m.index ?? -1;
      if (idx < 0) continue;
      const modal = m[1]!;
      errors.push({
        offset: idx,
        length: m[0].length,
        message: `Did you mean "${modal} have"?`,
        replacements: [`${modal} have`],
        ruleId: "LOCAL_MODAL_OF",
        category: "GRAMMAR",
      });
    }

    const alotRe = /\balot\b/gi;
    for (const m of text.matchAll(alotRe)) {
      const idx = m.index ?? -1;
      if (idx < 0) continue;
      const fixed = m[0][0] === "A" ? "A lot" : "a lot";
      errors.push({
        offset: idx,
        length: m[0].length,
        message: `Use "${fixed}" (two words).`,
        replacements: [fixed],
        ruleId: "LOCAL_ALOT",
        category: "GRAMMAR",
      });
    }

    // 5. Multiple consecutive ASCII spaces between words (ignoring manual NBSP tabs)
    const multiSpaceRe = /(\S)( {2,})(\S)/g;
    for (const m of text.matchAll(multiSpaceRe)) {
      const idx = m.index ?? -1;
      if (idx < 0) continue;
      errors.push({
        offset: idx + m[1]!.length,
        length: m[2]!.length,
        message: "Multiple consecutive spaces.",
        replacements: [" "],
        ruleId: "LOCAL_DOUBLE_SPACE",
        category: "TYPOGRAPHY",
      });
    }

    errors.sort((a, b) => a.offset - b.offset);
    return errors;
  }
}
