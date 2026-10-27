/**
 * OpenDocument Text (.odt) exporter.
 *
 * Emits a valid ODT ZIP archive (content.xml + styles.xml + meta.xml). Inline
 * marks map to `text:span` elements referencing styles defined in styles.xml,
 * so bold/italic/strike/code/link all survive the round-trip. The theme
 * supplies the default font and colours.
 *
 * Archive layout:
 *   mimetype (stored, first entry)
 *   content.xml
 *   styles.xml
 *   meta.xml
 */
import JSZip from "jszip";

import { normalizeZipDates } from "./determinism.js";
import type { Block, FlatProject, Mark } from "./model.js";
import { escapeXml, escapeXmlText } from "./model.js";
import { getTheme, type Theme } from "./themes.js";

const NS = {
  office: "urn:oasis:names:tc:opendocument:xmlns:office:1.0",
  style: "urn:oasis:names:tc:opendocument:xmlns:style:1.0",
  text: "urn:oasis:names:tc:opendocument:xmlns:text:1.0",
  fo: "urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0",
  meta: "urn:oasis:names:tc:opendocument:xmlns:meta:1.0",
};

function contentXml(project: FlatProject): string {
  const fm = project.frontmatter;
  const body = project.blocks.map(blockToXml()).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content ${xmlNs()} version="1.3">
  <office:body>
    <office:text>
      <text:h text:style-name="Heading">${escapeXmlText(fm.title)}</text:h>
      ${fm.author ? `<text:p text:style-name="Source_Text">${escapeXmlText(fm.author)}</text:p>` : ""}
${body}
    </office:text>
  </office:body>
</office:document-content>
`;
}

function xmlNs(): string {
  return Object.entries(NS)
    .map(([p, u]) => `xmlns:${p}="${u}"`)
    .join(" ");
}

function styleXml(theme: Theme): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles ${xmlNs()} version="1.3">
  <office:styles>
    <style:style style:name="Heading" style:family="paragraph">
      <style:paragraph-properties style:margin-bottom="0.2in"/>
      <style:text-properties style:font-name="${escapeXml(theme.fontFamily)}" style:font-size="18pt" style:font-weight:bold style:color="${escapeXml(theme.colors.heading)}"/>
    </style:style>
    <style:style style:name="Bold" style:family="text">
      <style:text-properties style:font-weight:bold/>
    </style:style>
    <style:style style:name="Italic" style:family="text">
      <style:text-properties style:font-style="italic"/>
    </style:style>
    <style:style style:name="StrikeThrough" style:family="text">
      <style:text-properties style:text-line-through-style:solid/>
    </style:style>
    <style:style style:name="Code" style:family="text">
      <style:text-properties style:font-name="Courier New" style:font-size="10pt"/>
    </style:style>
    <style:style style:name="Link" style:family="text">
      <style:text-properties style:color="${escapeXml(theme.colors.accent)}" style:text-decoration="underline"/>
    </style:style>
  </office:styles>
</office:document-styles>
`;
}

function metaXml(project: FlatProject, generatedAt: string): string {
  const fm = project.frontmatter;
  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document-meta ${xmlNs()} version="1.3">
  <office:meta>
    <meta:title>${escapeXmlText(fm.title)}</meta:title>
    ${fm.author ? `<meta:creator>${escapeXmlText(fm.author)}</meta:creator>` : ""}
    <meta:language>${escapeXmlText(fm.language ?? "en")}</meta:language>
    <meta:creation-date>${generatedAt}</meta:creation-date>
  </office:meta>
</office:document-meta>
`;
}

function blockToXml(): (block: Block) => string {
  return (block: Block) => {
    switch (block.type) {
      case "heading": {
        const level = Math.max(1, Math.min(6, block.level ?? 1));
        return `<text:h text:style-name="Heading${level}">${inlineXml(block.text ?? "", block.marks ?? [])}</text:h>`;
      }
      case "paragraph":
        return `<text:p>${inlineXml(block.text ?? "", block.marks ?? [])}</text:p>`;
      case "sceneBreak":
        return `<text:p text:style-name="Source_Text">***</text:p>`;
      case "blockquote":
        return `<text:p text:style-name="Quotation">${inlineXml(block.text ?? "", block.marks ?? [])}</text:p>`;
      case "codeBlock":
        return `<text:p text:style-name="Code_Block">${inlineXml(block.text ?? "", [])}</text:p>`;
      case "footnote":
        return `<text:p text:style-name="Footnote">${inlineXml(block.text ?? "", [])}</text:p>`;
      case "list": {
        const items = (block.children ?? [])
          .map((item) => `<text:p text:style-name="List_Contents">${inlineXml(item.text ?? "", item.marks ?? [])}</text:p>`)
          .join("\n");
        return items;
      }
      default:
        return "";
    }
  };
}

function inlineXml(text: string, marks: Mark[]): string {
  if (!marks.length) return escapeXmlText(text);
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
    out += spanForXml(text.slice(start, end), runMarks);
  }
  return out;
}

function spanForXml(segment: string, marks: Mark[]): string {
  const out = escapeXmlText(segment);
  const styleNames: string[] = [];
  if (marks.some((m) => m.type === "italic")) styleNames.push("Italic");
  if (marks.some((m) => m.type === "bold")) styleNames.push("Bold");
  if (marks.some((m) => m.type === "strike")) styleNames.push("StrikeThrough");
  if (marks.some((m) => m.type === "code")) styleNames.push("Code");
  const link = marks.find((m) => m.type === "link");
  if (link?.attrs?.href) styleNames.push("Link");
  if (styleNames.length === 0) return out;
  const style = styleNames.map((s) => `text:style-name="${s}"`).join(" ");
  return `<text:span ${style}>${out}</text:span>`;
}

export interface OdtOptions {
  theme?: Theme;
  /** Fixed ISO timestamp for metadata (deterministic output). */
  generatedAt?: string | undefined;
}

/**
 * Serialize a flattened project to an OpenDocument Text archive (`.odt` bytes).
 *
 * @param project the flattened project (frontmatter + blocks)
 * @param options theme
 */
export async function exportOdt(project: FlatProject, options?: OdtOptions): Promise<Uint8Array> {
  const theme = options?.theme ?? getTheme(undefined);
  const generatedAt = options?.generatedAt ?? new Date().toISOString();
  const zip = new JSZip();
  zip.file("mimetype", "application/vnd.oasis.opendocument.text", { compression: "STORE" });
  zip.file("content.xml", contentXml(project));
  zip.file("styles.xml", styleXml(theme));
  zip.file("meta.xml", metaXml(project, generatedAt));
  return normalizeZipDates(
    await zip.generateAsync({ type: "uint8array", mimeType: "application/vnd.oasis.opendocument.text" })
  );
}
