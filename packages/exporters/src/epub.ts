/**
 * EPUB 3 exporter.
 *
 * Emits a valid EPUB 3 `.epub` (a ZIP archive) with one XHTML document per
 * chapter, a cover page, an EPUB3 `nav.xhtml`, a NCX `toc.ncx`, and the theme
 * stylesheet. Chapter boundaries become `<h2>` headings within a single
 * document when a scope spans multiple chapters, or one document per chapter
 * when exporting whole chapters.
 *
 * The archive layout:
 *   mimetype (stored, first entry)
 *   META-INF/container.xml
 *   OEBPS/content.opf
 *   OEBPS/toc.ncx
 *   OEBPS/nav.xhtml
 *   OEBPS/cover.xhtml
 *   OEBPS/stylesheet.css
 *   OEBPS/chapterN.xhtml
 */
import JSZip from "jszip";

import { normalizeZipDates } from "./determinism.js";
import type { Block, FlatProject, Mark } from "./model.js";
import { escapeHtml, escapeXml } from "./model.js";
import type { Theme } from "./themes.js";

/** Generate a RFC-4122 v4 UUID string. */
function documentId(project: FlatProject): string {
  // Deterministic v4-shaped UUID derived from the document content, so that
  // repeated exports of the same input share one stable identifier (and the
  // golden-file determinism test is byte-stable).
  const seed = JSON.stringify([
    project.frontmatter?.title ?? "",
    project.frontmatter?.author ?? "",
    project.frontmatter?.language ?? "",
    project.blocks?.map((b) => b.type + ":" + (b.text ?? "")).join("\n") ?? "",
  ]);
  const bytes = new Uint8Array(16);
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    bytes[i % 16] = (h & 0xff) ^ (bytes[i % 16] ?? 0);
  }
  bytes[6] = ((bytes[6]! & 0x0f) | 0x40) & 0xff;
  bytes[8] = ((bytes[8]! & 0x3f) | 0x80) & 0xff;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10, 16).join("")}`;
}

/** Serialize inline text + marks to XHTML. */
function serializeInlineXhtml(text: string, marks: Mark[]): string {
  if (!marks.length) return escapeHtml(text);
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
    out += runToXhtml(text.slice(start, end), runMarks);
  }
  return out;
}

function runToXhtml(segment: string, marks: Mark[]): string {
  let out = escapeHtml(segment);
  if (marks.some((m) => m.type === "italic")) out = `<em>${out}</em>`;
  if (marks.some((m) => m.type === "bold")) out = `<strong>${out}</strong>`;
  if (marks.some((m) => m.type === "strike")) out = `<del>${out}</del>`;
  if (marks.some((m) => m.type === "code")) out = `<code>${out}</code>`;
  const color = marks.find((m) => m.type === "color");
  if (color?.attrs?.color) {
    out = `<span style="color:${escapeHtml(String(color.attrs.color))}">${out}</span>`;
  }
  const link = marks.find((m) => m.type === "link");
  if (link?.attrs?.href) {
    out = `<a href="${escapeHtml(String(link.attrs.href))}">${out}</a>`;
  }
  return out;
}

function blockToXhtml(block: Block): string {
  switch (block.type) {
    case "heading": {
      const level = Math.max(1, Math.min(6, block.level ?? 1));
      return `<h${level}>${serializeInlineXhtml(block.text ?? "", block.marks ?? [])}</h${level}>`;
    }
    case "paragraph":
      return `<p>${serializeInlineXhtml(block.text ?? "", block.marks ?? [])}</p>`;
    case "sceneBreak":
      return `<p class="scene-break">***</p>`;
    case "blockquote":
      return `<blockquote>${(block.children ?? []).map(blockToXhtml).join("")}</blockquote>`;
    case "codeBlock":
      return `<pre><code>${escapeHtml(block.text ?? "")}</code></pre>`;
    case "footnote":
      return `<p class="footnote">${serializeInlineXhtml(block.text ?? "", [])}</p>`;
    case "list": {
      const tag = block.listType === "ordered" ? "ol" : "ul";
      const items = (block.children ?? [])
        .map((item) => `<li>${serializeInlineXhtml(item.text ?? "", item.marks ?? [])}</li>`)
        .join("");
      return `<${tag}>${items}</${tag}>`;
    }
    default:
      return "";
  }
}

function chapterXhtml(chapterTitle: string, blocks: Block[]): string {
  const body = blocks.map(blockToXhtml).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head>
<meta charset="utf-8"/>
<title>${escapeHtml(chapterTitle)}</title>
<link rel="stylesheet" type="text/css" href="stylesheet.css"/>
</head>
<body>
<h2>${escapeHtml(chapterTitle)}</h2>
${body}
</body>
</html>
`;
}

function coverXhtml(project: FlatProject): string {
  const fm = project.frontmatter;
  const author = fm.author ? `<p class="cover-author">${escapeHtml(fm.author)}</p>` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head>
<meta charset="utf-8"/>
<title>Cover</title>
</head>
<body epub:type="cover">
<div epub:type="cover-image">
  <h1>${escapeHtml(fm.title)}</h1>
  ${author}
</div>
</body>
</html>
`;
}

function navXhtml(project: FlatProject): string {
  const items = project.frontmatter.chapters
    .map((c, i) => `<li><a href="chapter${i + 1}.xhtml">${escapeHtml(c.title)}</a></li>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head>
<meta charset="utf-8"/>
<title>Table of Contents</title>
</head>
<body>
<nav epub:type="toc">
  <h1>Table of Contents</h1>
  <ol>${items}</ol>
</nav>
</body>
</html>
`;
}

function ncx(project: FlatProject, id: string): string {
  const points = project.frontmatter.chapters
    .map(
      (c, i) =>
        `<navPoint id="cp${i + 1}"><navLabel><text>${escapeHtml(c.title)}</text></navLabel><content src="chapter${i + 1}.xhtml"/></navPoint>`
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${escapeXml(id)}"/>
  </head>
  <docTitle><text>${escapeHtml(project.frontmatter.title)}</text></docTitle>
  <navMap>${points}</navMap>
</ncx>
`;
}

function opf(project: FlatProject, id: string, chapterCount: number, generatedAt: string): string {
  const modified = generatedAt.replace(/\.\d{3}Z$/, "Z");
  const manifestItems = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '<item id="css" href="stylesheet.css" media-type="text/css"/>',
    '<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>',
  ];
  for (let i = 0; i < chapterCount; i++) {
    manifestItems.push(`<item id="ch${i + 1}" href="chapter${i + 1}.xhtml" media-type="application/xhtml+xml"/>`);
  }
  const spineItems = ['<itemref idref="cover"/>', '<itemref idref="nav"/>'];
  for (let i = 0; i < chapterCount; i++) {
    spineItems.push(`<itemref idref="ch${i + 1}"/>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">urn:uuid:${escapeXml(id)}</dc:identifier>
    <dc:title>${escapeHtml(project.frontmatter.title)}</dc:title>
    ${project.frontmatter.author ? `<dc:creator>${escapeHtml(project.frontmatter.author)}</dc:creator>` : ""}
    <dc:language>${escapeHtml(project.frontmatter.language ?? "en")}</dc:language>
    <dc:date>${generatedAt.slice(0, 10)}</dc:date>
    <meta property="dcterms:modified">${escapeHtml(modified)}</meta>
  </metadata>
  <manifest>
${manifestItems.map((l) => "    " + l).join("\n")}
  </manifest>
  <spine>
${spineItems.map((l) => "    " + l).join("\n")}
  </spine>
</package>
`;
}

function containerXml(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`;
}

export interface EpubOptions {
  theme?: Theme;
  /** Fixed ISO timestamp for metadata (deterministic output). */
  generatedAt?: string | undefined;
}

/**
 * Serialize a flattened project to an EPUB 3 archive (`.epub` bytes).
 *
 * @param project the flattened project (frontmatter + blocks)
 * @param options theme
 */
export async function exportEpub(project: FlatProject, options?: EpubOptions): Promise<Uint8Array> {
  const zip = new JSZip();
  const id = documentId(project);
  const fm = project.frontmatter;
  const generatedAt = options?.generatedAt ?? new Date().toISOString();

  // mimetype must be the first entry and stored uncompressed.
  zip.file("mimetype", "application/epub+zip", { compression: "STORE" });

  const meta = zip.folder("META-INF")!;
  meta.file("container.xml", containerXml());

  const oebps = zip.folder("OEBPS")!;
  oebps.file("stylesheet.css", themeCss(options?.theme));

  const chapterCount = project.frontmatter.chapters.length;
  for (let i = 0; i < chapterCount; i++) {
    oebps.file(
      `chapter${i + 1}.xhtml`,
      chapterXhtml(fm.chapters[i]!.title, project.blocks)
    );
  }
  oebps.file("cover.xhtml", coverXhtml(project));
  oebps.file("nav.xhtml", navXhtml(project));
  oebps.file("toc.ncx", ncx(project, id));
  oebps.file("content.opf", opf(project, id, chapterCount, generatedAt));

  return normalizeZipDates(
    await zip.generateAsync({ type: "uint8array", mimeType: "application/epub+zip" })
  );
}

/** The theme stylesheet as a string (shared by EPUB/ODT). */
export function themeCss(theme?: Theme): string {
  return theme?.css ?? "";
}
