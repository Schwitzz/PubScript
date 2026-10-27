/**
 * Markdown (CommonMark) exporter.
 *
 * Produces the same flavour of markdown the editor's importer understands, so
 * an export → import round-trip is stable. Inline marks are reconstructed from
 * the flat model's mark ranges; block structure maps 1:1 to CommonMark blocks.
 */
import type { Block, Frontmatter, Mark } from "./model.js";
import { escapeHtml } from "./model.js";

export interface MarkdownOptions {
  /** Prepend a YAML frontmatter block derived from this Frontmatter. */
  frontmatter?: Frontmatter;
}

/** Wrap a text segment in the CommonMark syntax for its set of marks. */
function wrapRun(segment: string, marks: Mark[]): string {
  let out = segment;
  if (marks.some((m) => m.type === "code")) out = "`" + out + "`";
  if (marks.some((m) => m.type === "strike")) out = "~~" + out + "~~";
  if (marks.some((m) => m.type === "bold")) out = "**" + out + "**";
  if (marks.some((m) => m.type === "italic")) out = "*" + out + "*";
  const link = marks.find((m) => m.type === "link");
  if (link?.attrs?.href) {
    const href = String(link.attrs.href).replace(/[()]/g, "\\$&");
    out = `[${out}](${href})`;
  }
  // `color` marks are not representable in CommonMark and are dropped.
  return out;
}

/** Serialize inline text + mark ranges to CommonMark inline markup. */
function serializeInline(text: string, marks: Mark[]): string {
  if (!marks.length) return text;
  const boundaries = new Set<number>([0, text.length]);
  for (const m of marks) {
    boundaries.add(Math.max(0, Math.min(text.length, m.start)));
    boundaries.add(Math.max(0, Math.min(text.length, m.end)));
  }
  const points = Array.from(boundaries).sort((a, b) => a - b);
  let out = "";
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i]!;
    const end = points[i + 1]!;
    const runMarks = marks.filter((m) => m.start <= start && m.end >= end);
    out += wrapRun(text.slice(start, end), runMarks);
  }
  return out;
}

function listToMarkdown(block: Block, indent: number): string {
  const items = block.children ?? [];
  const pad = "  ".repeat(indent);
  if (block.listType === "ordered") {
    return items
      .map((item, i) => `${pad}${i + 1}. ${serializeInline(item.text ?? "", item.marks ?? [])}`)
      .join("\n");
  }
  return items
    .map((item) => `${pad}- ${serializeInline(item.text ?? "", item.marks ?? [])}`)
    .join("\n");
}

function blockToMarkdown(block: Block, indent: number): string {
  const pad = "  ".repeat(indent);
  switch (block.type) {
    case "heading":
      return "#".repeat(block.level ?? 1) + " " + serializeInline(block.text ?? "", block.marks ?? []);
    case "paragraph":
      return serializeInline(block.text ?? "", block.marks ?? []);
    case "sceneBreak":
      return "***";
    case "blockquote":
      return (block.children ?? [])
        .map((c) => blockToMarkdown(c, indent + 1))
        .map((l) => pad + "> " + l)
        .join("\n");
    case "codeBlock":
      return "```" + (block.language ?? "") + "\n" + (block.text ?? "") + "\n```";
    case "footnote":
      return block.children
        ? (block.children ?? []).map((c) => blockToMarkdown(c, indent)).join("\n\n")
        : serializeInline(block.text ?? "", []);
    case "list":
      return listToMarkdown(block, indent);
    default:
      return "";
  }
}

/** Minimal YAML frontmatter for a document. Values are quoted for safety. */
export function yamlFrontmatter(fm: Frontmatter): string {
  const lines = [`title: "${escapeHtml(fm.title)}"`];
  if (fm.author) lines.push(`author: "${escapeHtml(fm.author)}"`);
  if (fm.language) lines.push(`language: "${escapeHtml(fm.language)}"`);
  return "---\n" + lines.join("\n") + "\n---\n";
}

/**
 * Serialize blocks to CommonMark markdown.
 *
 * Pass a `Frontmatter` to prepend a YAML block; otherwise only the document
 * body is returned.
 */
export function exportMarkdown(blocks: Block[], options?: MarkdownOptions): string {
  const body = blocks.map((b) => blockToMarkdown(b, 0)).join("\n\n");
  if (options?.frontmatter) {
    return yamlFrontmatter(options.frontmatter) + "\n" + body + "\n";
  }
  return body + "\n";
}
