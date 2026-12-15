/**
 * Resilient text-span matching shared by AISidebar, project-store.applyLineEdit,
 * and WritingView highlighting. Maps normalized matches back to exact character
 * indices in the raw manuscript string so edits and DOM Ranges land on the
 * exact original characters even when an LLM alters dashes, quotes, ellipses,
 * whitespace, or wraps words in Markdown emphasis.
 */

export interface TextSpanMatch {
  index: number;
  length: number;
}

/**
 * Clean LLM-emitted ORIGINAL/REPLACEMENT text: strip leading `[Line N]:`,
 * surrounding quotes/backticks/asterisks, leading/trailing ellipses, and
 * inline Markdown emphasis wrappers (`**bold**`, `*italic*`, `_italic_`).
 */
export function cleanSuggestionNeedle(raw: string): string {
  let s = raw
    .replace(/\r\n?/g, "\n")
    .replace(/^\s*(?:>\s*)+/, "")
    .replace(/^\s*[*_`]+\s*(?=["“”'‘’A-Za-z0-9\[])/, "")
    .replace(/^\s*[\[(]?\s*(?:line|para(?:graph)?|¶)\s*\d+\s*[\])]?\s*[:\-–—]?\s*/i, "")
    .trim();

  // Strip trailing line/paragraph citations like "(Line 2)", "[Line 4]", "— Line 3"
  let prevCite = "";
  while (s !== prevCite) {
    prevCite = s;
    s = s
      .replace(/\s*(?:[-–—]\s*)?[\[(]\s*(?:line|para(?:graph)?|¶)\s*\d+(?:\s*[-–—]\s*\d+)?\s*[\])]\s*$/i, "")
      .replace(/\s*[-–—]\s*(?:line|para(?:graph)?)\s*\d+\s*$/i, "")
      .trim();
  }

  // Strip surrounding quotation marks / backticks / ellipses repeatedly
  let prev = "";
  while (s !== prev) {
    prev = s;
    s = s
      .replace(/^["“”'‘’`]+|["“”'‘’`]+$/g, "")
      .replace(/^(?:\.{3}|…)+\s*|\s*(?:\.{3}|…)+$/g, "")
      .trim();
  }

  // Strip inline Markdown emphasis wrappers while preserving inner text
  s = s
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(^|[\s([{"'“‘])\*([^*\n]+)\*(?=$|[\s.,!?;:)\]}"'”’])/g, "$1$2")
    .replace(/(^|[\s([{"'“‘])_([^_\n]+)_(?=$|[\s.,!?;:)\]}"'”’])/g, "$1$2");

  // Re-strip trailing citations if they were inside/outside quotes
  s = s
    .replace(/\s*(?:[-–—]\s*)?[\[(]\s*(?:line|para(?:graph)?|¶)\s*\d+(?:\s*[-–—]\s*\d+)?\s*[\])]\s*$/i, "")
    .trim();

  return s;
}

interface NormalizedMap {
  text: string;
  /** For each char in `text`, the raw index in the source string where it starts. */
  rawStarts: number[];
  /** For each char in `text`, the raw exclusive end index in the source string. */
  rawEnds: number[];
}

/**
 * Normalize a string for comparison while preserving an exact character-level
 * map back to the raw string indices.
 */
function buildNormalizedMap(raw: string): NormalizedMap {
  const chars: string[] = [];
  const rawStarts: number[] = [];
  const rawEnds: number[] = [];

  let i = 0;
  let lastWasSpace = false;

  while (i < raw.length) {
    const ch = raw[i]!;

    // Collapse all whitespace (including NBSP, tabs, newlines) into single space
    if (/[\s\u00A0]/.test(ch)) {
      const start = i;
      while (i < raw.length && /[\s\u00A0]/.test(raw[i]!)) i += 1;
      if (chars.length > 0 && !lastWasSpace) {
        chars.push(" ");
        rawStarts.push(start);
        rawEnds.push(i);
        lastWasSpace = true;
      }
      continue;
    }

    lastWasSpace = false;

    // Normalize curly double quotes
    if (ch === "\u201C" || ch === "\u201D") {
      chars.push('"');
      rawStarts.push(i);
      rawEnds.push(i + 1);
      i += 1;
      continue;
    }

    // Normalize curly single quotes / apostrophes
    if (ch === "\u2018" || ch === "\u2019") {
      chars.push("'");
      rawStarts.push(i);
      rawEnds.push(i + 1);
      i += 1;
      continue;
    }

    // Normalize em-dash, en-dash, and double/triple hyphens to single '-'
    if (ch === "\u2014" || ch === "\u2013" || (ch === "-" && raw[i + 1] === "-")) {
      const start = i;
      if (ch === "-") {
        while (i < raw.length && raw[i] === "-") i += 1;
      } else {
        i += 1;
      }
      chars.push("-");
      rawStarts.push(start);
      rawEnds.push(i);
      continue;
    }

    // Normalize ellipsis '…' or '...' to a single '…' token so both match equally
    if (ch === "\u2026" || (ch === "." && raw[i + 1] === "." && raw[i + 2] === ".")) {
      const start = i;
      i += ch === "\u2026" ? 1 : 3;
      chars.push("\u2026");
      rawStarts.push(start);
      rawEnds.push(i);
      continue;
    }

    chars.push(ch.toLowerCase());
    rawStarts.push(i);
    rawEnds.push(i + 1);
    i += 1;
  }

  // Trim trailing space
  if (chars.length > 0 && chars[chars.length - 1] === " ") {
    chars.pop();
    rawStarts.pop();
    rawEnds.pop();
  }

  return { text: chars.join(""), rawStarts, rawEnds };
}

/**
 * Word-sequence fallback: matches the exact sequence of alphanumeric words
 * ignoring punctuation/dash/spacing discrepancies, and maps back to exact
 * raw character boundaries in `haystack`.
 */
function findWordSequenceSpan(haystack: string, needle: string): TextSpanMatch | null {
  const extractWords = (s: string) => {
    const words: Array<{ word: string; start: number; end: number }> = [];
    const re = /[a-z0-9]+(?:'[a-z0-9]+)*/gi;
    const norm = s.replace(/[\u2018\u2019]/g, "'");
    let m: RegExpExecArray | null;
    while ((m = re.exec(norm)) !== null) {
      words.push({
        word: m[0].toLowerCase(),
        start: m.index,
        end: m.index + m[0].length,
      });
    }
    return words;
  };

  const nWords = extractWords(needle);
  // Require at least 3 words so we never accidentally match a single common word
  if (nWords.length < 3) return null;

  const hWords = extractWords(haystack);
  if (hWords.length < nWords.length) return null;

  for (let i = 0; i <= hWords.length - nWords.length; i++) {
    let allMatch = true;
    for (let j = 0; j < nWords.length; j++) {
      if (hWords[i + j]!.word !== nWords[j]!.word) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) {
      const rawStart = hWords[i]!.start;
      let rawEnd = hWords[i + nWords.length - 1]!.end;
      // Preserve trailing sentence punctuation if the needle ended with the same punctuation
      const needleTrimmed = needle.trim();
      const lastNeedleChar = needleTrimmed[needleTrimmed.length - 1];
      if (
        lastNeedleChar &&
        /[.!?,"'”’]/.test(lastNeedleChar) &&
        haystack[rawEnd] === lastNeedleChar
      ) {
        rawEnd += 1;
      }
      return { index: rawStart, length: rawEnd - rawStart };
    }
  }
  return null;
}

/**
 * Find `needle` inside `haystack` with exact, normalized, and word-sequence
 * fallback matching—always returning exact raw indices inside `haystack`.
 */
export function findFlexibleSpan(haystack: string, rawNeedle: string): TextSpanMatch | null {
  if (!haystack || !rawNeedle) return null;

  const trimmed = rawNeedle.trim();
  if (trimmed) {
    const exactIdx = haystack.indexOf(trimmed);
    if (exactIdx !== -1) {
      return { index: exactIdx, length: trimmed.length };
    }
    const hMapRaw = buildNormalizedMap(haystack);
    const nMapRaw = buildNormalizedMap(trimmed);
    if (nMapRaw.text.length > 0) {
      const normRawIdx = hMapRaw.text.indexOf(nMapRaw.text);
      if (normRawIdx !== -1) {
        const rawStart = hMapRaw.rawStarts[normRawIdx]!;
        const rawEnd = hMapRaw.rawEnds[normRawIdx + nMapRaw.text.length - 1]!;
        return { index: rawStart, length: rawEnd - rawStart };
      }
    }
  }

  const cleaned = cleanSuggestionNeedle(rawNeedle);
  if (!cleaned) return null;

  const cleanedIdx = haystack.indexOf(cleaned);
  if (cleanedIdx !== -1) {
    return { index: cleanedIdx, length: cleaned.length };
  }

  const hMap = buildNormalizedMap(haystack);
  const nMap = buildNormalizedMap(cleaned);
  if (nMap.text.length > 0) {
    const normIdx = hMap.text.indexOf(nMap.text);
    if (normIdx !== -1) {
      const rawStart = hMap.rawStarts[normIdx]!;
      const rawEnd = hMap.rawEnds[normIdx + nMap.text.length - 1]!;
      return { index: rawStart, length: rawEnd - rawStart };
    }
  }

  return findWordSequenceSpan(haystack, cleaned) ??
    findEllipsisBridgedSpan(haystack, cleaned) ??
    findFuzzyWordWindowSpan(haystack, cleaned);
}

/**
 * Match an abridged quote containing an interior ellipsis (`"start ... end"` or
 * `"start … end"`) by anchoring both ends in order within the same paragraph.
 */
function findEllipsisBridgedSpan(haystack: string, needle: string): TextSpanMatch | null {
  const parts = needle
    .split(/\s*(?:\.{3}|…)\s*/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 4);
  if (parts.length < 2) return null;

  const firstPart = parts[0]!;
  const lastPart = parts[parts.length - 1]!;
  const startMatch = findDirectOrWordSpan(haystack, firstPart);
  if (!startMatch) return null;

  const restOffset = startMatch.index + startMatch.length;
  const restHaystack = haystack.slice(restOffset);
  const endMatch = findDirectOrWordSpan(restHaystack, lastPart);
  if (!endMatch) return null;

  const rawStart = startMatch.index;
  const rawEnd = restOffset + endMatch.index + endMatch.length;
  if (rawEnd - rawStart > 600) return null;
  return { index: rawStart, length: rawEnd - rawStart };
}

function findDirectOrWordSpan(haystack: string, needle: string): TextSpanMatch | null {
  const exactIdx = haystack.indexOf(needle);
  if (exactIdx !== -1) return { index: exactIdx, length: needle.length };
  const hMap = buildNormalizedMap(haystack);
  const nMap = buildNormalizedMap(needle);
  if (nMap.text.length > 0) {
    const normIdx = hMap.text.indexOf(nMap.text);
    if (normIdx !== -1) {
      const rawStart = hMap.rawStarts[normIdx]!;
      const rawEnd = hMap.rawEnds[normIdx + nMap.text.length - 1]!;
      return { index: rawStart, length: rawEnd - rawStart };
    }
  }
  return findWordSequenceSpan(haystack, needle);
}

/**
 * Resilient word-window match for longer quotes (>= 5 words) where the model
 * accidentally dropped, added, or tweaked 1 word. Anchors on the first 2 words
 * and last 2 words and verifies >= 80% ordered word overlap.
 */
function findFuzzyWordWindowSpan(haystack: string, needle: string): TextSpanMatch | null {
  const extract = (s: string) => {
    const words: Array<{ word: string; start: number; end: number }> = [];
    const re = /[a-z0-9]+(?:'[a-z0-9]+)*/gi;
    const norm = s.replace(/[\u2018\u2019]/g, "'");
    let m: RegExpExecArray | null;
    while ((m = re.exec(norm)) !== null) {
      words.push({ word: m[0].toLowerCase(), start: m.index, end: m.index + m[0].length });
    }
    return words;
  };

  const nWords = extract(needle);
  if (nWords.length < 5) return null;
  const hWords = extract(haystack);
  if (hWords.length < 4) return null;

  const first0 = nWords[0]!.word;
  const first1 = nWords[1]!.word;
  const last0 = nWords[nWords.length - 2]!.word;
  const last1 = nWords[nWords.length - 1]!.word;

  const maxSpanWords = Math.ceil(nWords.length * 1.35) + 2;
  const minSpanWords = Math.max(4, Math.floor(nWords.length * 0.7));

  let best: { start: number; end: number; score: number } | null = null;

  for (let i = 0; i < hWords.length - 1; i++) {
    if (hWords[i]!.word !== first0 || hWords[i + 1]!.word !== first1) continue;
    const maxJ = Math.min(hWords.length - 1, i + maxSpanWords - 1);
    for (let j = i + minSpanWords - 1; j <= maxJ; j++) {
      if (hWords[j - 1]!.word !== last0 || hWords[j]!.word !== last1) continue;

      // Count ordered subsequence overlap
      let ni = 0;
      let matched = 0;
      for (let hi = i; hi <= j && ni < nWords.length; hi++) {
        const hw = hWords[hi]!.word;
        for (let look = ni; look < Math.min(nWords.length, ni + 3); look++) {
          if (nWords[look]!.word === hw) {
            matched += 1;
            ni = look + 1;
            break;
          }
        }
      }
      const ratio = matched / nWords.length;
      if (ratio >= 0.8 && (!best || ratio > best.score)) {
        let rawEnd = hWords[j]!.end;
        const needleTrimmed = needle.trim();
        const lastNeedleChar = needleTrimmed[needleTrimmed.length - 1];
        if (
          lastNeedleChar &&
          /[.!?,"'”’]/.test(lastNeedleChar) &&
          haystack[rawEnd] === lastNeedleChar
        ) {
          rawEnd += 1;
        }
        best = { start: hWords[i]!.start, end: rawEnd, score: ratio };
      }
    }
  }

  return best ? { index: best.start, length: best.end - best.start } : null;
}

/**
 * Context-anchored span lookup: first tries `findFlexibleSpan`, and if the
 * author manually edited words *inside* the target phrase between review and
 * clicking the suggestion, falls back to bracketing the edited span using the
 * surviving surrounding `prefixContext` and `suffixContext`.
 */
export function findAnchoredSpan(
  haystack: string,
  rawNeedle: string,
  anchors?: { prefixContext?: string | undefined; suffixContext?: string | undefined },
): TextSpanMatch | null {
  if (!haystack) return null;

  const direct = findFlexibleSpan(haystack, rawNeedle);
  if (direct) return direct;

  const prefix = anchors?.prefixContext?.trim() ?? "";
  const suffix = anchors?.suffixContext?.trim() ?? "";
  if (!prefix && !suffix) return null;

  const findAnchor = (ctx: string, preferEnd: boolean): TextSpanMatch | null => {
    if (!ctx) return null;
    const full = findFlexibleSpan(haystack, ctx);
    if (full) return full;
    if (ctx.length > 18) {
      const slice = preferEnd ? ctx.slice(-18).trim() : ctx.slice(0, 18).trim();
      if (slice.length >= 6) return findFlexibleSpan(haystack, slice);
    }
    return null;
  };

  const preMatch = prefix ? findAnchor(prefix, true) : null;
  const sufMatch = suffix ? findAnchor(suffix, false) : null;

  const cleanedLen = cleanSuggestionNeedle(rawNeedle).length || 40;
  const maxBracketLen = Math.max(cleanedLen * 2.5, 240);

  if (preMatch && sufMatch) {
    let start = preMatch.index + preMatch.length;
    let end = sufMatch.index;
    while (start < end && /\s/.test(haystack[start]!)) start += 1;
    while (end > start && /\s/.test(haystack[end - 1]!)) end -= 1;
    if (end > start && end - start <= maxBracketLen) {
      return { index: start, length: end - start };
    }
  }

  // If the target was at the very start of the paragraph (no prefix) and suffix survived:
  if (!prefix && sufMatch) {
    let end = sufMatch.index;
    while (end > 0 && /\s/.test(haystack[end - 1]!)) end -= 1;
    if (end > 0 && end <= maxBracketLen) {
      return { index: 0, length: end };
    }
  }

  // If the target was at the very end of the paragraph (no suffix) and prefix survived:
  if (!suffix && preMatch) {
    let start = preMatch.index + preMatch.length;
    while (start < haystack.length && /\s/.test(haystack[start]!)) start += 1;
    const len = haystack.length - start;
    if (len > 0 && len <= maxBracketLen) {
      return { index: start, length: len };
    }
  }

  return null;
}
