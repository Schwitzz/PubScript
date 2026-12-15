/**
 * Resilient parser for granular text-anchored AI suggestion blocks.
 *
 * Handles standard `<<<SUGGESTION ... SUGGESTION>>>` blocks across model
 * families (Gemma, Qwen, Claude, GPT, Llama, DeepSeek) including:
 * - Multi-line ORIGINAL / REPLACEMENT / SUMMARY fields
 * - Markdown bold/italic field labels (`**ORIGINAL:**`, `**REPLACEMENT**:`)
 * - CRLF line endings and fenced code blocks around suggestion blocks
 * - Trailing `(Line N)` / `[Line N]` annotations on ORIGINAL
 * - Unclosed final `<<<SUGGESTION` block when a model hits max_tokens
 * - Loose `ORIGINAL:` / `REPLACEMENT:` and `"orig" -> "new"` fallback formats
 *
 * Critically: never fabricates `lineNumber: 1` for unmatched suggestions so
 * unmatched items never hijack line-1 highlighting or jump to the top of the
 * Suggestions tab.
 */

import type { SuggestionKind } from "@pubscript/core";
import { cleanSuggestionNeedle, findFlexibleSpan } from "./text-match.js";

export interface ChapterLine {
  lineNumber: number;
  text: string;
}

export interface ParsedLineSuggestion {
  lineNumber?: number;
  kind: SuggestionKind;
  title: string;
  originalText: string;
  newText: string;
  prefixContext?: string;
  suffixContext?: string;
  summary: string;
}

export function extractChapterLines(
  doc: { content?: Array<Record<string, unknown>> } | undefined,
): ChapterLine[] {
  if (!doc || !Array.isArray(doc.content)) return [];
  const out: ChapterLine[] = [];
  for (const block of doc.content) {
    const parts: string[] = [];
    const walk = (node: Record<string, unknown>) => {
      if (typeof node.text === "string") parts.push(node.text);
      else if (node.type === "hardBreak") parts.push(" ");
      if (Array.isArray(node.content)) {
        for (const c of node.content) {
          if (c && typeof c === "object") {
            const child = c as Record<string, unknown>;
            // Preserve word separation between nested block elements (e.g. listItem / blockquote paragraphs)
            if (
              parts.length > 0 &&
              (child.type === "paragraph" || child.type === "listItem") &&
              !/\s$/.test(parts[parts.length - 1]!)
            ) {
              parts.push(" ");
            }
            walk(child);
          }
        }
      }
    };
    walk(block);
    const trimmed = parts.join("").trim();
    if (trimmed.length > 0) {
      out.push({
        lineNumber: out.length + 1,
        text: trimmed,
      });
    }
  }
  return out;
}

type FieldKey = "title" | "line" | "original" | "replacement" | "summary";

const FIELD_HEADER_RE =
  /^\s*(?:[-*•]\s+|\d+\.\s+)?[*_`]*?(TITLE|LABEL|LINE|PARAGRAPH|ORIGINAL|BEFORE|FROM|CURRENT|TARGET|REPLACEMENT|NEW|SUGGESTED|REVISED|AFTER|TO|SUMMARY|RATIONALE|REASON|WHY)[*_`]*?\s*:\s*[*_`]*?\s*(.*)$/i;

function mapFieldName(rawName: string): FieldKey {
  switch (rawName.toUpperCase()) {
    case "TITLE":
    case "LABEL":
      return "title";
    case "LINE":
    case "PARAGRAPH":
      return "line";
    case "ORIGINAL":
    case "BEFORE":
    case "FROM":
    case "CURRENT":
    case "TARGET":
      return "original";
    case "REPLACEMENT":
    case "NEW":
    case "SUGGESTED":
    case "REVISED":
    case "AFTER":
    case "TO":
      return "replacement";
    default:
      return "summary";
  }
}

function parseBlockFields(body: string): Partial<Record<FieldKey, string>> {
  const fields: Partial<Record<FieldKey, string[]>> = {};
  let current: FieldKey | null = null;

  for (const rawLine of body.replace(/\r\n?/g, "\n").split("\n")) {
    const trimmedLine = rawLine.trim();
    // Skip accidental markdown fence lines inside a block
    if (/^```/.test(trimmedLine)) continue;

    const m = rawLine.match(FIELD_HEADER_RE);
    if (m) {
      current = mapFieldName(m[1]!);
      const rest = (m[2] ?? "").trim();
      if (!fields[current]) fields[current] = [];
      if (rest) fields[current]!.push(rest);
    } else if (current && trimmedLine.length > 0) {
      fields[current]!.push(trimmedLine);
    }
  }

  const out: Partial<Record<FieldKey, string>> = {};
  for (const [k, lines] of Object.entries(fields) as Array<[FieldKey, string[]]>) {
    out[k] = lines.join(" ").trim();
  }
  return out;
}

function cleanFieldValue(raw: string): string {
  return raw
    .replace(/^\s*[*_`]+\s*(?=\S)/, "")
    .replace(/(?<=\S)\s*[*_`]+\s*$/, "")
    .trim();
}

function cleanReplacementValue(raw: string): string {
  return raw
    .replace(/^\s*[*_`]+\s*/, "")
    .replace(/\s*[*_`]+\s*$/, "")
    .replace(/^\s*[\[(]?\s*(?:line|para(?:graph)?|¶)\s*\d+\s*[\])]?\s*[:\-–—]?\s*/i, "")
    .replace(/^["“'`]+|["”'`]+$/g, "")
    .trim();
}

function parseOptionalLineHint(raw: string | undefined, maxLine: number): number | undefined {
  if (!raw) return undefined;
  const m = raw.match(/\d+/);
  if (!m) return undefined;
  const n = parseInt(m[0], 10);
  if (!Number.isFinite(n) || n < 1 || (maxLine > 0 && n > maxLine)) return undefined;
  return n;
}

export function parseSuggestionBlocks(
  rawText: string,
  chapterLines: ChapterLine[],
): { cleanText: string; parsed: ParsedLineSuggestion[] } {
  const normalized = rawText.replace(/\r\n?/g, "\n");
  const parsed: ParsedLineSuggestion[] = [];
  const normKey = (s: string) => cleanSuggestionNeedle(s).toLowerCase();

  const addParsed = (
    rawOrig: string,
    newText: string,
    title?: string,
    summary?: string,
    rawLineHint?: string,
  ) => {
    const cleanOrig = cleanSuggestionNeedle(rawOrig);
    const cleanNew = cleanReplacementValue(newText);
    if (!cleanOrig || !cleanNew || cleanOrig === cleanNew) return;
    if (parsed.some((p) => normKey(p.originalText) === normKey(cleanOrig))) return;

    const lineHint = parseOptionalLineHint(rawLineHint, chapterLines.length);

    // Search all chapter lines; if multiple lines match the same phrase, prefer
    // the one closest to the model's LINE hint (if provided).
    const matches: Array<{ line: ChapterLine; span: { index: number; length: number } }> = [];
    for (const line of chapterLines) {
      const span = findFlexibleSpan(line.text, cleanOrig);
      if (span) {
        matches.push({ line, span });
      }
    }

    let matchedLine: ChapterLine | undefined;
    let canonicalOrig = cleanOrig;
    let prefixContext: string | undefined;
    let suffixContext: string | undefined;
    if (matches.length > 0) {
      if (lineHint !== undefined && matches.length > 1) {
        matches.sort(
          (a, b) =>
            Math.abs(a.line.lineNumber - lineHint) - Math.abs(b.line.lineNumber - lineHint),
        );
      }
      const best = matches[0]!;
      matchedLine = best.line;
      canonicalOrig = best.line.text.slice(best.span.index, best.span.index + best.span.length);
      const rawPre = best.line.text.slice(Math.max(0, best.span.index - 32), best.span.index).trim();
      const rawSuf = best.line.text
        .slice(best.span.index + best.span.length, best.span.index + best.span.length + 32)
        .trim();
      if (rawPre) prefixContext = rawPre;
      if (rawSuf) suffixContext = rawSuf;
    }

    // Never fabricate lineNumber = 1 when unmatched! Only attach lineNumber when
    // anchored to an actual chapter line or an explicit in-range LINE hint.
    const resolvedLineNumber = matchedLine?.lineNumber ?? lineHint;

    const cleanTitle = cleanFieldValue(title ?? "") || "Granular Prose Edit";
    const cleanSummary =
      cleanFieldValue(summary ?? "") ||
      "Targeted phrase-level revision pegged to manuscript text.";

    parsed.push({
      ...(resolvedLineNumber !== undefined ? { lineNumber: resolvedLineNumber } : {}),
      kind: "review",
      title: cleanTitle,
      originalText: canonicalOrig,
      newText: cleanNew,
      ...(prefixContext ? { prefixContext } : {}),
      ...(suffixContext ? { suffixContext } : {}),
      summary: cleanSummary,
    });
  };

  // 1. Standard <<<SUGGESTION ... SUGGESTION>>> or <<<SUGGESTION ... >>> blocks
  //    (also tolerates an unclosed final <<<SUGGESTION block if truncated at EOF)
  const blockRegex = /<<<SUGGESTION\b([\s\S]*?)(?:SUGGESTION>>>|>>>|(?=\n\s*<<<SUGGESTION\b)|$)/gi;
  let cleanText = normalized
    .replace(blockRegex, (_match, body: string) => {
      const fields = parseBlockFields(body);
      addParsed(
        fields.original ?? "",
        fields.replacement ?? "",
        fields.title,
        fields.summary,
        fields.line,
      );
      return "";
    })
    // Clean up empty markdown code fences left behind when blocks were fenced
    .replace(/```[a-z]*\s*```/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  // 2. Fallback parser for models that emit ORIGINAL: ... / REPLACEMENT: ... without <<<SUGGESTION delimiters
  if (parsed.length === 0) {
    const looseRegex =
      /(?:^|\n)\s*(?:[-*•]\s+|\d+\.\s+)?(?:[*_`]*TITLE[*_`]*\s*:\s*[*_`]*([^\n]+)\n\s*)?(?:[-*•]\s+)?[*_`]*?(?:ORIGINAL|BEFORE|FROM|CURRENT)[*_`]*?\s*:\s*[*_`]*?([^\n]+)\n\s*(?:[-*•]\s+)?[*_`]*?(?:REPLACEMENT|NEW|SUGGESTED|REVISED|AFTER|TO)[*_`]*?\s*:\s*[*_`]*?([^\n]+)(?:\n\s*(?:[-*•]\s+)?[*_`]*?(?:SUMMARY|RATIONALE|REASON|WHY)[*_`]*?\s*:\s*[*_`]*?([^\n]+))?/gi;
    let m: RegExpExecArray | null;
    while ((m = looseRegex.exec(normalized)) !== null) {
      addParsed(m[2] ?? "", m[3] ?? "", m[1], m[4]);
    }
  }

  // 3. Fallback parser for models that emit `"original phrase" -> "replacement phrase"`
  if (parsed.length === 0) {
    const arrowRegex = /["“]([^"”\n]{10,160})["”]\s*(?:->|→|=>)\s*["“]([^"”\n]{4,200})["”]/g;
    let m: RegExpExecArray | null;
    while ((m = arrowRegex.exec(normalized)) !== null) {
      const candidateOrig = (m[1] ?? "").trim();
      if (chapterLines.some((l) => findFlexibleSpan(l.text, candidateOrig) !== null)) {
        addParsed(candidateOrig, m[2] ?? "", "Inline Phrase Revision");
      }
    }
  }

  if (!cleanText && parsed.length > 0) {
    cleanText = `Generated ${parsed.length} inline edit suggestion${parsed.length === 1 ? "" : "s"} in the Suggestions tab.`;
  }

  return { cleanText, parsed };
}
