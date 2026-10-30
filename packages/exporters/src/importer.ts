/**
 * PubScript Universal Manuscript Import & Conversion Pipeline.
 *
 * Converts external manuscript files into standard PubScript `ProseMirrorDoc`
 * chapters and project structures.
 *
 * Supported formats:
 *   - `.txt` (Plain Text)
 *   - `.md`, `.markdown` (Markdown / CommonMark)
 *   - `.docx` (Microsoft Word / OnlyOffice OOXML archive)
 *   - `.odt` (OpenOffice / LibreOffice / OnlyOffice OpenDocument Text archive)
 *   - `.epub` (EPUB 2 / EPUB 3 e-book archive)
 *   - `.html`, `.htm` (HTML document)
 *   - `.rtf` (Rich Text Format)
 *   - `.json` (PubScript project.json bundle or ProseMirror JSON)
 */
import JSZip from "jszip";
import type { Board, Entity, PlotBeat, ProseMirrorDoc } from "@pubscript/core";

export type ImportFormat =
  | "txt"
  | "md"
  | "docx"
  | "odt"
  | "epub"
  | "html"
  | "rtf"
  | "json";

export interface ImportedChapter {
  title: string;
  doc: ProseMirrorDoc;
  wordCount: number;
}

export interface ImportedManuscript {
  format: ImportFormat;
  formatLabel: string;
  title: string;
  author?: string | undefined;
  chapters: ImportedChapter[];
  totalWords: number;
  /** Present when importing a full PubScript project.json bundle */
  entities?: Entity[] | undefined;
  plotBeats?: PlotBeat[] | undefined;
  board?: Board | undefined;
}

export interface ImportOptions {
  /** Split into multiple chapters on H1 / "Chapter N" headings (default: true). */
  splitChapters?: boolean | undefined;
  /** Override the inferred manuscript title. */
  defaultTitle?: string | undefined;
}

type PMInlineNode = {
  type: "text";
  text: string;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
};

type PMBlockNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: Array<PMInlineNode | PMBlockNode>;
};

export const SUPPORTED_IMPORT_EXTENSIONS = [
  ".txt",
  ".md",
  ".markdown",
  ".docx",
  ".odt",
  ".epub",
  ".html",
  ".htm",
  ".rtf",
  ".json",
] as const;

export function detectImportFormat(fileName: string): ImportFormat {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith(".docx")) return "docx";
  if (lower.endsWith(".odt")) return "odt";
  if (lower.endsWith(".epub")) return "epub";
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "md";
  if (lower.endsWith(".html") || lower.endsWith(".htm")) return "html";
  if (lower.endsWith(".rtf")) return "rtf";
  if (lower.endsWith(".json")) return "json";
  return "txt";
}

export function formatLabelFor(format: ImportFormat): string {
  switch (format) {
    case "docx":
      return "DOCX (MS Word / OnlyOffice)";
    case "odt":
      return "ODT (OpenOffice / OnlyOffice / LibreOffice)";
    case "epub":
      return "EPUB E-Book";
    case "md":
      return "Markdown (.md)";
    case "html":
      return "HTML Document";
    case "rtf":
      return "Rich Text Format (.rtf)";
    case "json":
      return "PubScript Project Bundle (.json)";
    case "txt":
    default:
      return "Plain Text (.txt)";
  }
}

function titleFromFileName(fileName: string): string {
  const base = fileName
    .replace(/^.*[\\/]/, "")
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[-_]+/g, " ")
    .trim();
  if (!base) return "Imported Manuscript";
  return base.replace(/\b\w/g, (c) => c.toUpperCase());
}

function countDocWords(doc: ProseMirrorDoc): number {
  let count = 0;
  const walk = (node: Record<string, unknown>) => {
    if (typeof node.text === "string") {
      count += node.text.trim().split(/\s+/).filter(Boolean).length;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        if (child && typeof child === "object") walk(child as Record<string, unknown>);
      }
    }
  };
  walk(doc as unknown as Record<string, unknown>);
  return count;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)));
}

function makeParagraph(inlines: PMInlineNode[], attrs?: Record<string, unknown>): PMBlockNode {
  const cleaned = inlines.filter((n) => n.text.length > 0);
  return {
    type: "paragraph",
    ...(attrs && Object.keys(attrs).length > 0 ? { attrs } : {}),
    ...(cleaned.length > 0 ? { content: cleaned } : {}),
  };
}

function makeHeading(level: number, inlines: PMInlineNode[]): PMBlockNode {
  const cleaned = inlines.filter((n) => n.text.length > 0);
  return {
    type: "heading",
    attrs: { level: Math.min(6, Math.max(1, level)) },
    ...(cleaned.length > 0 ? { content: cleaned } : {}),
  };
}

function extractBlockPlainText(block: PMBlockNode): string {
  const parts: string[] = [];
  const walk = (n: PMInlineNode | PMBlockNode) => {
    if ("text" in n && typeof n.text === "string") {
      parts.push(n.text);
    } else if ("content" in n && Array.isArray(n.content)) {
      for (const c of n.content) walk(c);
    }
  };
  walk(block);
  return parts.join("").trim();
}

const CHAPTER_HEADING_RE = /^(?:chapter|part|book|prologue|epilogue|act)\b/i;

/**
 * Group a flat list of ProseMirror block nodes into chapters based on
 * top-level headings (`level === 1` or headings matching `Chapter N`).
 */
function splitBlocksIntoChapters(
  blocks: PMBlockNode[],
  fallbackTitle: string,
  splitChapters: boolean,
): ImportedChapter[] {
  const nonEmptyBlocks = blocks.filter((b) => {
    if (b.type === "sceneBreak" || b.type === "horizontalRule") return true;
    return extractBlockPlainText(b).length > 0;
  });

  if (nonEmptyBlocks.length === 0) {
    const emptyDoc: ProseMirrorDoc = {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "" }] }],
    };
    return [{ title: fallbackTitle || "Chapter 1", doc: emptyDoc, wordCount: 0 }];
  }

  if (!splitChapters) {
    const doc: ProseMirrorDoc = { type: "doc", content: nonEmptyBlocks };
    return [
      {
        title: fallbackTitle || "Chapter 1",
        doc,
        wordCount: countDocWords(doc),
      },
    ];
  }

  // Determine whether we have H1 headings or Chapter headings to split on
  const hasH1 = nonEmptyBlocks.some(
    (b) => b.type === "heading" && Number(b.attrs?.level ?? 1) === 1,
  );
  const isChapterSplitHeading = (b: PMBlockNode): boolean => {
    if (b.type === "heading") {
      const lvl = Number(b.attrs?.level ?? 1);
      const txt = extractBlockPlainText(b);
      if (lvl === 1) return true;
      if (lvl === 2 && (!hasH1 || CHAPTER_HEADING_RE.test(txt))) return true;
    }
    if (b.type === "paragraph") {
      const txt = extractBlockPlainText(b);
      if (/^(?:chapter|prologue|epilogue)\s+(?:\d+|[ivxlcdm]+|[a-z]+)(?:\s*[:.—-]\s*.*)?$/i.test(txt) && txt.length <= 80) {
        return true;
      }
    }
    return false;
  };

  const chapters: ImportedChapter[] = [];
  let currentTitle = fallbackTitle || "Chapter 1";
  let currentBlocks: PMBlockNode[] = [];
  let seenFirstHeading = false;

  for (const block of nonEmptyBlocks) {
    if (isChapterSplitHeading(block)) {
      const headingText = extractBlockPlainText(block);
      if (!seenFirstHeading && currentBlocks.length === 0) {
        currentTitle = headingText || currentTitle;
        seenFirstHeading = true;
        continue;
      }
      if (currentBlocks.length > 0) {
        const doc: ProseMirrorDoc = { type: "doc", content: currentBlocks };
        chapters.push({
          title: currentTitle,
          doc,
          wordCount: countDocWords(doc),
        });
      }
      currentTitle = headingText || `Chapter ${chapters.length + 1}`;
      currentBlocks = [];
      seenFirstHeading = true;
    } else {
      currentBlocks.push(block);
    }
  }

  if (currentBlocks.length > 0) {
    const doc: ProseMirrorDoc = { type: "doc", content: currentBlocks };
    chapters.push({
      title: currentTitle,
      doc,
      wordCount: countDocWords(doc),
    });
  } else if (chapters.length === 0) {
    const doc: ProseMirrorDoc = {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: currentTitle }] }],
    };
    chapters.push({
      title: currentTitle,
      doc,
      wordCount: countDocWords(doc),
    });
  }

  return chapters;
}

// ============================================================================
// 1. Plain Text (.txt) & Markdown (.md) Parser
// ============================================================================

function parseInlineMarkdown(text: string): PMInlineNode[] {
  const result: PMInlineNode[] = [];
  const tokenRe =
    /(\*\*\*(.+?)\*\*\*|\*\*(.+?)\*\*|__(.+?)__|\*(.+?)\*|_(.+?)_|~~(.+?)~~|`(.+?)`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      result.push({ type: "text", text: text.slice(lastIndex, match.index) });
    }
    if (match[2] !== undefined) {
      result.push({
        type: "text",
        text: match[2],
        marks: [{ type: "bold" }, { type: "italic" }],
      });
    } else if (match[3] !== undefined || match[4] !== undefined) {
      result.push({
        type: "text",
        text: (match[3] ?? match[4])!,
        marks: [{ type: "bold" }],
      });
    } else if (match[5] !== undefined || match[6] !== undefined) {
      result.push({
        type: "text",
        text: (match[5] ?? match[6])!,
        marks: [{ type: "italic" }],
      });
    } else if (match[7] !== undefined) {
      result.push({
        type: "text",
        text: match[7],
        marks: [{ type: "strike" }],
      });
    } else if (match[8] !== undefined) {
      result.push({
        type: "text",
        text: match[8],
        marks: [{ type: "code" }],
      });
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    result.push({ type: "text", text: text.slice(lastIndex) });
  }
  return result.length > 0 ? result : [{ type: "text", text }];
}

function parseMarkdownOrTextBlocks(
  rawText: string,
  isMarkdown: boolean,
): { title?: string | undefined; author?: string | undefined; blocks: PMBlockNode[] } {
  let content = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  let fmTitle: string | undefined;
  let fmAuthor: string | undefined;

  // Strip YAML frontmatter if present
  if (content.startsWith("---\n")) {
    const endIdx = content.indexOf("\n---\n", 4);
    if (endIdx !== -1) {
      const yaml = content.slice(4, endIdx);
      for (const line of yaml.split("\n")) {
        const m = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.+)$/);
        if (m) {
          const k = m[1]!.toLowerCase();
          const v = m[2]!.trim().replace(/^["']|["']$/g, "");
          if (k === "title") fmTitle = v;
          if (k === "author") fmAuthor = v;
        }
      }
      content = content.slice(endIdx + 5);
    }
  }

  const lines = content.split("\n");
  const blocks: PMBlockNode[] = [];
  let paraBuffer: string[] = [];

  const flushParagraph = () => {
    if (paraBuffer.length === 0) return;
    const joined = paraBuffer.join(" ").trim();
    paraBuffer = [];
    if (!joined) return;
    blocks.push(
      makeParagraph(isMarkdown ? parseInlineMarkdown(joined) : [{ type: "text", text: joined }]),
    );
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushParagraph();
      continue;
    }

    // Scene breaks
    if (trimmed === "***" || trimmed === "* * *" || trimmed === "---" || trimmed === "• • •") {
      flushParagraph();
      blocks.push({ type: "sceneBreak" });
      continue;
    }

    // Markdown headings
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      flushParagraph();
      const level = headingMatch[1]!.length;
      const headingText = headingMatch[2]!.trim();
      if (level === 1 && !fmTitle && blocks.length === 0) {
        fmTitle = headingText;
      }
      blocks.push(
        makeHeading(
          level,
          isMarkdown ? parseInlineMarkdown(headingText) : [{ type: "text", text: headingText }],
        ),
      );
      continue;
    }

    // Plain-text "Chapter N" line
    if (!isMarkdown && /^(?:chapter|prologue|epilogue)\s+(?:\d+|[ivxlcdm]+|[a-z]+)(?:\s*[:.—-]\s*.*)?$/i.test(trimmed) && trimmed.length <= 80) {
      flushParagraph();
      blocks.push(makeHeading(1, [{ type: "text", text: trimmed }]));
      continue;
    }

    // Blockquote
    if (isMarkdown && trimmed.startsWith("> ")) {
      flushParagraph();
      const quoteText = trimmed.slice(2).trim();
      blocks.push({
        type: "blockquote",
        content: [makeParagraph(parseInlineMarkdown(quoteText))],
      });
      continue;
    }

    // Bullet list item
    const ulMatch = isMarkdown ? trimmed.match(/^[-*+]\s+(.+)$/) : null;
    if (ulMatch) {
      flushParagraph();
      const itemPara = makeParagraph(parseInlineMarkdown(ulMatch[1]!));
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === "bulletList" && Array.isArray(prev.content)) {
        prev.content.push({ type: "listItem", content: [itemPara] });
      } else {
        blocks.push({
          type: "bulletList",
          content: [{ type: "listItem", content: [itemPara] }],
        });
      }
      continue;
    }

    // Ordered list item
    const olMatch = isMarkdown ? trimmed.match(/^\d+\.\s+(.+)$/) : null;
    if (olMatch) {
      flushParagraph();
      const itemPara = makeParagraph(parseInlineMarkdown(olMatch[1]!));
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === "orderedList" && Array.isArray(prev.content)) {
        prev.content.push({ type: "listItem", content: [itemPara] });
      } else {
        blocks.push({
          type: "orderedList",
          content: [{ type: "listItem", content: [itemPara] }],
        });
      }
      continue;
    }

    // In plain text where each line is its own paragraph, flush per line if indented or long
    if (!isMarkdown) {
      paraBuffer.push(trimmed);
      flushParagraph();
    } else {
      paraBuffer.push(trimmed);
    }
  }

  flushParagraph();
  return { title: fmTitle, author: fmAuthor, blocks };
}

// ============================================================================
// 2. DOCX (Word / OnlyOffice OOXML) Parser
// ============================================================================

async function parseDocxArchive(
  bytes: Uint8Array,
): Promise<{ title?: string | undefined; author?: string | undefined; blocks: PMBlockNode[] }> {
  const zip = await JSZip.loadAsync(bytes);
  const docFile = zip.file("word/document.xml");
  if (!docFile) {
    throw new Error("Invalid .docx file: missing word/document.xml");
  }
  const xml = await docFile.async("string");

  let title: string | undefined;
  let author: string | undefined;
  const coreFile = zip.file("docProps/core.xml");
  if (coreFile) {
    const coreXml = await coreFile.async("string");
    const tMatch = coreXml.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i);
    if (tMatch && tMatch[1]?.trim()) title = decodeXmlEntities(tMatch[1].trim());
    const cMatch = coreXml.match(/<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/i);
    if (cMatch && cMatch[1]?.trim()) author = decodeXmlEntities(cMatch[1].trim());
  }

  const blocks: PMBlockNode[] = [];
  const pRegex = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let pMatch: RegExpExecArray | null;

  while ((pMatch = pRegex.exec(xml)) !== null) {
    const pInner = pMatch[1] ?? "";
    const styleMatch = pInner.match(/<w:pStyle\b[^>]*w:val="([^"]+)"/i);
    const styleVal = styleMatch?.[1] ?? "";
    const alignMatch = pInner.match(/<w:jc\b[^>]*w:val="([^"]+)"/i);
    const alignVal = alignMatch?.[1];

    // Extract runs <w:r>...</w:r>
    const inlines: PMInlineNode[] = [];
    const rRegex = /<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g;
    let rMatch: RegExpExecArray | null;
    while ((rMatch = rRegex.exec(pInner)) !== null) {
      const rInner = rMatch[1] ?? "";
      const rPrMatch = rInner.match(/<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/);
      const rPr = rPrMatch?.[1] ?? "";

      const marks: Array<{ type: string; attrs?: Record<string, unknown> }> = [];
      if (/<w:b\b(?![^>]*w:val="(?:false|0)")/i.test(rPr)) marks.push({ type: "bold" });
      if (/<w:i\b(?![^>]*w:val="(?:false|0)")/i.test(rPr)) marks.push({ type: "italic" });
      if (/<w:u\b(?![^>]*w:val="(?:none|false|0)")/i.test(rPr)) marks.push({ type: "underline" });
      if (/<w:strike\b(?![^>]*w:val="(?:false|0)")/i.test(rPr)) marks.push({ type: "strike" });
      if (/<w:vertAlign\b[^>]*w:val="superscript"/i.test(rPr)) marks.push({ type: "superscript" });
      if (/<w:vertAlign\b[^>]*w:val="subscript"/i.test(rPr)) marks.push({ type: "subscript" });

      const tRegex = /<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>/g;
      let tMatch: RegExpExecArray | null;
      let runText = "";
      while ((tMatch = tRegex.exec(rInner)) !== null) {
        if (tMatch[0].startsWith("<w:tab")) runText += "\t";
        else if (tMatch[0].startsWith("<w:br")) runText += "\n";
        else if (tMatch[1] !== undefined) runText += decodeXmlEntities(tMatch[1]);
      }
      if (runText.length > 0) {
        inlines.push({
          type: "text",
          text: runText,
          ...(marks.length > 0 ? { marks } : {}),
        });
      }
    }

    const plain = inlines.map((i) => i.text).join("").trim();
    if (!plain) continue;

    if (plain === "* * *" || plain === "***" || plain === "---") {
      blocks.push({ type: "sceneBreak" });
      continue;
    }

    const headingLvlMatch = styleVal.match(/^(?:Heading|heading)\s*([1-6])$/i);
    if (headingLvlMatch) {
      const lvl = Number.parseInt(headingLvlMatch[1]!, 10);
      blocks.push(makeHeading(lvl, inlines));
      continue;
    }
    if (/^Title$/i.test(styleVal) && !title) {
      title = plain;
      continue;
    }

    const attrs: Record<string, unknown> = {};
    if (alignVal === "center" || alignVal === "right") {
      attrs.textAlign = alignVal;
    } else if (alignVal === "both") {
      attrs.textAlign = "justify";
    }
    blocks.push(makeParagraph(inlines, attrs));
  }

  return { title, author, blocks };
}

// ============================================================================
// 3. ODT (OpenOffice / LibreOffice / OnlyOffice OpenDocument Text) Parser
// ============================================================================

async function parseOdtArchive(
  bytes: Uint8Array,
): Promise<{ title?: string | undefined; author?: string | undefined; blocks: PMBlockNode[] }> {
  const zip = await JSZip.loadAsync(bytes);
  const contentFile = zip.file("content.xml");
  if (!contentFile) {
    throw new Error("Invalid .odt file: missing content.xml");
  }
  const xml = await contentFile.async("string");

  let title: string | undefined;
  let author: string | undefined;
  const metaFile = zip.file("meta.xml");
  if (metaFile) {
    const metaXml = await metaFile.async("string");
    const tMatch = metaXml.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i);
    if (tMatch && tMatch[1]?.trim()) title = decodeXmlEntities(tMatch[1].trim());
    const cMatch = metaXml.match(/<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/i);
    if (cMatch && cMatch[1]?.trim()) author = decodeXmlEntities(cMatch[1].trim());
  }

  // Map automatic and named styles in content.xml + styles.xml to marks
  const styleMarks = new Map<string, Array<{ type: string }>>();
  styleMarks.set("Bold", [{ type: "bold" }]);
  styleMarks.set("Italic", [{ type: "italic" }]);
  styleMarks.set("Underline", [{ type: "underline" }]);
  styleMarks.set("StrikeThrough", [{ type: "strike" }]);
  styleMarks.set("Code", [{ type: "code" }]);

  const styleRegex = /<style:style\b[^>]*style:name="([^"]+)"[^>]*>([\s\S]*?)<\/style:style>/g;
  let sMatch: RegExpExecArray | null;
  while ((sMatch = styleRegex.exec(xml)) !== null) {
    const sName = sMatch[1]!;
    const sBody = sMatch[2] ?? "";
    const marks: Array<{ type: string }> = [];
    if (/fo:font-weight="bold"|style:font-weight="bold"|style:font-weight:bold/i.test(sBody)) {
      marks.push({ type: "bold" });
    }
    if (/fo:font-style="italic"|style:font-style="italic"/i.test(sBody)) {
      marks.push({ type: "italic" });
    }
    if (/style:text-underline-style="solid"|style:text-decoration="underline"/i.test(sBody)) {
      marks.push({ type: "underline" });
    }
    if (/style:text-line-through-style/i.test(sBody)) {
      marks.push({ type: "strike" });
    }
    if (marks.length > 0) {
      styleMarks.set(sName, marks);
    }
  }

  const parseOdtInlines = (innerXml: string): PMInlineNode[] => {
    const out: PMInlineNode[] = [];
    const tokenRe = /<text:span\b[^>]*text:style-name="([^"]+)"[^>]*>([\s\S]*?)<\/text:span>|<text:a\b[^>]*xlink:href="([^"]+)"[^>]*>([\s\S]*?)<\/text:a>|<[^>]+>|([^<]+)/g;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(innerXml)) !== null) {
      if (m[1] !== undefined && m[2] !== undefined) {
        const sName = m[1];
        const spanText = decodeXmlEntities(m[2].replace(/<[^>]+>/g, ""));
        const marks = styleMarks.get(sName);
        if (spanText) {
          out.push({
            type: "text",
            text: spanText,
            ...(marks && marks.length > 0 ? { marks } : {}),
          });
        }
      } else if (m[3] !== undefined && m[4] !== undefined) {
        const linkText = decodeXmlEntities(m[4].replace(/<[^>]+>/g, ""));
        if (linkText) {
          out.push({
            type: "text",
            text: linkText,
            marks: [{ type: "link", attrs: { href: m[3] } }],
          });
        }
      } else if (m[5] !== undefined) {
        const txt = decodeXmlEntities(m[5]);
        if (txt) out.push({ type: "text", text: txt });
      }
    }
    return out;
  };

  const blocks: PMBlockNode[] = [];
  const blockRe = /<(text:h|text:p)\b([^>]*)>([\s\S]*?)<\/\1>/g;
  let bMatch: RegExpExecArray | null;

  while ((bMatch = blockRe.exec(xml)) !== null) {
    const tag = bMatch[1]!;
    const attrsStr = bMatch[2] ?? "";
    const inner = bMatch[3] ?? "";
    const inlines = parseOdtInlines(inner);
    const plain = inlines.map((i) => i.text).join("").trim();
    if (!plain) continue;

    if (plain === "* * *" || plain === "***" || plain === "---") {
      blocks.push({ type: "sceneBreak" });
      continue;
    }

    if (tag === "text:h") {
      const lvlMatch = attrsStr.match(/text:outline-level="(\d+)"/i);
      const styleMatch = attrsStr.match(/text:style-name="([^"]+)"/i);
      if (styleMatch?.[1] === "Heading" && !lvlMatch && blocks.length === 0) {
        if (!title) title = plain;
        continue;
      }
      const lvl = lvlMatch ? Number.parseInt(lvlMatch[1]!, 10) : 1;
      blocks.push(makeHeading(lvl, inlines));
    } else {
      const styleMatch = attrsStr.match(/text:style-name="([^"]+)"/i);
      if (styleMatch?.[1] === "Source_Text" && blocks.length === 0 && author && plain === author) {
        continue;
      }
      blocks.push(makeParagraph(inlines));
    }
  }

  return { title, author, blocks };
}

// ============================================================================
// 4. HTML & EPUB Parser
// ============================================================================

function parseHtmlFragmentToBlocks(html: string): { title?: string | undefined; blocks: PMBlockNode[] } {
  let docTitle: string | undefined;
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch && titleMatch[1]?.trim()) {
    docTitle = decodeXmlEntities(titleMatch[1].replace(/<[^>]+>/g, "").trim());
  }

  // Strip head, script, style
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const content = (bodyMatch ? bodyMatch[1]! : html)
    .replace(/<(script|style|head|nav)\b[^>]*>[\s\S]*?<\/\1>/gi, "");

  const parseHtmlInlines = (fragment: string): PMInlineNode[] => {
    const out: PMInlineNode[] = [];
    const tokenRe =
      /<(strong|b|em|i|u|s|strike|del|code|mark|sup|sub)\b[^>]*>([\s\S]*?)<\/\1>|<br\s*\/?>|<[^>]+>|([^<]+)/gi;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(fragment)) !== null) {
      if (m[1] !== undefined && m[2] !== undefined) {
        const tag = m[1].toLowerCase();
        const innerText = decodeXmlEntities(m[2].replace(/<[^>]+>/g, ""));
        if (!innerText) continue;
        const markType =
          tag === "strong" || tag === "b"
            ? "bold"
            : tag === "em" || tag === "i"
              ? "italic"
              : tag === "u"
                ? "underline"
                : tag === "s" || tag === "strike" || tag === "del"
                  ? "strike"
                  : tag === "code"
                    ? "code"
                    : tag === "mark"
                      ? "highlight"
                      : tag === "sup"
                        ? "superscript"
                        : "subscript";
        out.push({
          type: "text",
          text: innerText,
          marks: [{ type: markType }],
        });
      } else if (m[0].toLowerCase().startsWith("<br")) {
        out.push({ type: "text", text: "\n" });
      } else if (m[3] !== undefined) {
        const txt = decodeXmlEntities(m[3]).replace(/\s+/g, " ");
        if (txt) out.push({ type: "text", text: txt });
      }
    }
    return out;
  };

  const blocks: PMBlockNode[] = [];
  const blockRe = /<(h[1-6]|p|blockquote|li|hr)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/gi;
  let match: RegExpExecArray | null;

  while ((match = blockRe.exec(content)) !== null) {
    const tag = match[1]!.toLowerCase();
    const inner = match[3] ?? "";

    if (tag === "hr") {
      blocks.push({ type: "sceneBreak" });
      continue;
    }

    const inlines = parseHtmlInlines(inner);
    const plain = inlines.map((i) => i.text).join("").trim();
    if (!plain) continue;

    if (plain === "* * *" || plain === "***" || plain === "---") {
      blocks.push({ type: "sceneBreak" });
      continue;
    }

    if (tag.startsWith("h")) {
      const lvl = Number.parseInt(tag.slice(1), 10);
      blocks.push(makeHeading(lvl, inlines));
    } else if (tag === "blockquote") {
      blocks.push({
        type: "blockquote",
        content: [makeParagraph(inlines)],
      });
    } else {
      blocks.push(makeParagraph(inlines));
    }
  }

  if (blocks.length === 0) {
    const stripped = decodeXmlEntities(content.replace(/<[^>]+>/g, "\n")).trim();
    if (stripped) {
      return parseMarkdownOrTextBlocks(stripped, false);
    }
  }

  return { title: docTitle, blocks };
}

async function parseEpubArchive(
  bytes: Uint8Array,
  fallbackTitle: string,
): Promise<{ title: string; author?: string | undefined; chapters: ImportedChapter[] }> {
  const zip = await JSZip.loadAsync(bytes);

  let opfPath = "OEBPS/content.opf";
  const containerFile = zip.file("META-INF/container.xml");
  if (containerFile) {
    const containerXml = await containerFile.async("string");
    const rootfileMatch = containerXml.match(/full-path="([^"]+)"/i);
    if (rootfileMatch?.[1]) opfPath = rootfileMatch[1];
  }

  const opfFile = zip.file(opfPath);
  const opfDir = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1) : "";
  let bookTitle = fallbackTitle;
  let author: string | undefined;
  const chapterFiles: string[] = [];

  if (opfFile) {
    const opfXml = await opfFile.async("string");
    const tMatch = opfXml.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i);
    if (tMatch?.[1]?.trim()) bookTitle = decodeXmlEntities(tMatch[1].trim());
    const cMatch = opfXml.match(/<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/i);
    if (cMatch?.[1]?.trim()) author = decodeXmlEntities(cMatch[1].trim());

    const manifest = new Map<string, string>();
    const itemRe = /<item\b([^>]+)\/?>/gi;
    let iMatch: RegExpExecArray | null;
    while ((iMatch = itemRe.exec(opfXml)) !== null) {
      const attrs = iMatch[1] ?? "";
      const id = attrs.match(/\bid="([^"]+)"/i)?.[1];
      const href = attrs.match(/\bhref="([^"]+)"/i)?.[1];
      const media = attrs.match(/\bmedia-type="([^"]+)"/i)?.[1] ?? "";
      if (
        id &&
        href &&
        (media.includes("html") || href.endsWith(".xhtml") || href.endsWith(".html")) &&
        !/^(?:nav|toc|title|cover)\.(?:x?html)$/i.test(href.replace(/^.*\//, ""))
      ) {
        manifest.set(id, opfDir + href);
      }
    }

    const itemrefRe = /<itemref\b[^>]*idref="([^"]+)"/gi;
    let refMatch: RegExpExecArray | null;
    while ((refMatch = itemrefRe.exec(opfXml)) !== null) {
      const target = manifest.get(refMatch[1]!);
      if (target) chapterFiles.push(target);
    }

    if (chapterFiles.length === 0) {
      for (const path of manifest.values()) {
        if (!path.toLowerCase().includes("nav") && !path.toLowerCase().includes("toc")) {
          chapterFiles.push(path);
        }
      }
    }
  }

  if (chapterFiles.length === 0) {
    zip.forEach((relPath) => {
      if (
        (relPath.endsWith(".xhtml") || relPath.endsWith(".html")) &&
        !relPath.toLowerCase().includes("nav") &&
        !relPath.toLowerCase().includes("toc")
      ) {
        chapterFiles.push(relPath);
      }
    });
  }

  const chapters: ImportedChapter[] = [];
  for (const [idx, chPath] of chapterFiles.entries()) {
    const file = zip.file(chPath);
    if (!file) continue;
    const xhtml = await file.async("string");
    const parsed = parseHtmlFragmentToBlocks(xhtml);
    if (parsed.blocks.length === 0) continue;

    let chTitle = parsed.title || `Chapter ${idx + 1}`;
    let bodyBlocks = parsed.blocks;
    const firstBlock = bodyBlocks[0];
    if (firstBlock && firstBlock.type === "heading") {
      const headingText = extractBlockPlainText(firstBlock);
      if (headingText) {
        chTitle = headingText;
        bodyBlocks = bodyBlocks.slice(1);
      }
    }
    if (bodyBlocks.length === 0) {
      bodyBlocks = [{ type: "paragraph", content: [{ type: "text", text: "" }] }];
    }
    const doc: ProseMirrorDoc = { type: "doc", content: bodyBlocks };
    chapters.push({
      title: chTitle,
      doc,
      wordCount: countDocWords(doc),
    });
  }

  return { title: bookTitle, author, chapters };
}

// ============================================================================
// 5. RTF (Rich Text Format) Parser
// ============================================================================

function parseRtfToText(rtf: string): string {
  // Remove header groups like fonttbl, colortbl, stylesheet, info
  let cleaned = rtf.replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|\*\\[a-z0-9]+)[\s\S]*?\}/gi, "");
  cleaned = cleaned
    .replace(/\\par\b\s*/gi, "\n\n")
    .replace(/\\line\b\s*/gi, "\n")
    .replace(/\\tab\b\s*/gi, "\t")
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/\\u(-?\d+)\??/g, (_, code) => {
      const n = Number.parseInt(code, 10);
      return String.fromCodePoint(n < 0 ? n + 65536 : n);
    })
    .replace(/\\[a-zA-Z]+-?\d*\s?/g, "")
    .replace(/[{}]/g, "");
  return cleaned.trim();
}

// ============================================================================
// 6. Main Entry Point: `importManuscriptFile`
// ============================================================================

function toUint8Array(data: Uint8Array | ArrayBuffer | string): Uint8Array {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new TextEncoder().encode(data);
}

function toUtf8String(data: Uint8Array | ArrayBuffer | string): string {
  if (typeof data === "string") return data;
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  return new TextDecoder("utf-8").decode(bytes);
}

export async function importManuscriptFile(
  fileName: string,
  data: Uint8Array | ArrayBuffer | string,
  options?: ImportOptions,
): Promise<ImportedManuscript> {
  const format = detectImportFormat(fileName);
  const formatLabel = formatLabelFor(format);
  const fallbackTitle = options?.defaultTitle?.trim() || titleFromFileName(fileName);
  const splitChapters = options?.splitChapters ?? true;

  if (format === "json") {
    const raw = JSON.parse(toUtf8String(data)) as Record<string, unknown>;
    // Support full PubScript project.json bundle
    if (raw.project && Array.isArray(raw.chapters)) {
      const proj = raw.project as { title?: string };
      const rawChapters = raw.chapters as Array<{ title?: string; doc?: ProseMirrorDoc }>;
      const chapters: ImportedChapter[] = rawChapters.map((c, idx) => {
        const doc: ProseMirrorDoc = c.doc ?? {
          type: "doc",
          content: [{ type: "paragraph", content: [{ type: "text", text: "" }] }],
        };
        return {
          title: c.title || `Chapter ${idx + 1}`,
          doc,
          wordCount: countDocWords(doc),
        };
      });
      return {
        format,
        formatLabel,
        title: proj.title || fallbackTitle,
        chapters,
        totalWords: chapters.reduce((s, c) => s + c.wordCount, 0),
        entities: Array.isArray(raw.entities) ? (raw.entities as Entity[]) : undefined,
        plotBeats: Array.isArray(raw.plotBeats) ? (raw.plotBeats as PlotBeat[]) : undefined,
        board: Array.isArray(raw.boards) && raw.boards[0] ? (raw.boards[0] as Board) : undefined,
      };
    }
    // Single ProseMirror JSON doc
    if (raw.type === "doc" && Array.isArray(raw.content)) {
      const doc = raw as unknown as ProseMirrorDoc;
      const wc = countDocWords(doc);
      return {
        format,
        formatLabel,
        title: fallbackTitle,
        chapters: [{ title: fallbackTitle, doc, wordCount: wc }],
        totalWords: wc,
      };
    }
    throw new Error("Unrecognized JSON structure. Expected a PubScript project.json bundle or ProseMirror doc.");
  }

  if (format === "epub") {
    const epubRes = await parseEpubArchive(toUint8Array(data), fallbackTitle);
    const chapters =
      epubRes.chapters.length > 0
        ? epubRes.chapters
        : [
            {
              title: fallbackTitle,
              doc: { type: "doc", content: [{ type: "paragraph" }] } as ProseMirrorDoc,
              wordCount: 0,
            },
          ];
    return {
      format,
      formatLabel,
      title: epubRes.title || fallbackTitle,
      author: epubRes.author,
      chapters,
      totalWords: chapters.reduce((s, c) => s + c.wordCount, 0),
    };
  }

  if (format === "docx") {
    const docxRes = await parseDocxArchive(toUint8Array(data));
    const chapters = splitBlocksIntoChapters(
      docxRes.blocks,
      docxRes.title || fallbackTitle,
      splitChapters,
    );
    return {
      format,
      formatLabel,
      title: docxRes.title || fallbackTitle,
      author: docxRes.author,
      chapters,
      totalWords: chapters.reduce((s, c) => s + c.wordCount, 0),
    };
  }

  if (format === "odt") {
    const odtRes = await parseOdtArchive(toUint8Array(data));
    const chapters = splitBlocksIntoChapters(
      odtRes.blocks,
      odtRes.title || fallbackTitle,
      splitChapters,
    );
    return {
      format,
      formatLabel,
      title: odtRes.title || fallbackTitle,
      author: odtRes.author,
      chapters,
      totalWords: chapters.reduce((s, c) => s + c.wordCount, 0),
    };
  }

  if (format === "html") {
    const htmlRes = parseHtmlFragmentToBlocks(toUtf8String(data));
    const chapters = splitBlocksIntoChapters(
      htmlRes.blocks,
      htmlRes.title || fallbackTitle,
      splitChapters,
    );
    return {
      format,
      formatLabel,
      title: htmlRes.title || fallbackTitle,
      chapters,
      totalWords: chapters.reduce((s, c) => s + c.wordCount, 0),
    };
  }

  if (format === "rtf") {
    const plain = parseRtfToText(toUtf8String(data));
    const rtfRes = parseMarkdownOrTextBlocks(plain, false);
    const chapters = splitBlocksIntoChapters(rtfRes.blocks, fallbackTitle, splitChapters);
    return {
      format,
      formatLabel,
      title: fallbackTitle,
      chapters,
      totalWords: chapters.reduce((s, c) => s + c.wordCount, 0),
    };
  }

  // .md or .txt
  const textRes = parseMarkdownOrTextBlocks(toUtf8String(data), format === "md");
  const chapters = splitBlocksIntoChapters(
    textRes.blocks,
    textRes.title || fallbackTitle,
    splitChapters,
  );
  return {
    format,
    formatLabel,
    title: textRes.title || fallbackTitle,
    author: textRes.author,
    chapters,
    totalWords: chapters.reduce((s, c) => s + c.wordCount, 0),
  };
}
