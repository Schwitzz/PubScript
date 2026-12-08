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
    .replace(/^\s*\[?\s*line\s+\d+\s*\]?\s*[:\-–—]?\s*/i, "")
    .trim();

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

  return s.trim();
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

  return findWordSequenceSpan(haystack, cleaned);
}
