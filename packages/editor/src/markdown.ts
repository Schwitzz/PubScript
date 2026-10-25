/**
 * Markdown support for the PubScript editor.
 *
 * TipTap v3 folds markdown input rules and paste rules into the individual
 * StarterKit extensions (bold/italic/lists/headings/…), so there is no
 * separate `@tiptap/extension-markdown` package. This module documents the
 * active rules and provides two conversion helpers:
 *
 *   - `serializeToMarkdown(editor, json)` — ProseMirror JSON → CommonMark.
 *   - `parseMarkdown(editor, md)` — CommonMark → ProseMirror JSON.
 *
 * The parser is a pragmatic block-level implementation covering the cases the
 * writing surface needs (headings, paragraphs, bold/italic/strike, ordered and
 * unordered lists, inline and fenced code). It converts to HTML first and lets
 * the editor's schema do the final JSON mapping, so the output always conforms
 * to the PubScript schema.
 */
import type { JSONContent } from "@tiptap/core";
import { DOMParser as PMDOMParser } from "@tiptap/pm/model";

import { PubScriptSchema } from "./schema.js";

/**
 * Active markdown input rules (provided by StarterKit extensions).
 */
export const markdownInputRules = [
  { pattern: /\*\*(.+)\*\*$/, mark: "bold" },
  { pattern: /\*(.+)\*$/, mark: "italic" },
  { pattern: /__(.+)__/, mark: "bold" },
  { pattern: /_(.+)_/, mark: "italic" },
  { pattern: /~~(.+)~~/, mark: "strike" },
  { pattern: /`(.+)`/, mark: "code" },
  { pattern: /^#{1,6} (.*)$/, node: "heading" },
  { pattern: /^[-*+] (.*)$/, node: "listItem" },
  { pattern: /^\d+\. (.*)$/, node: "listItem" },
] as const;

/**
 * Active markdown paste rules (provided by StarterKit extensions).
 */
export const markdownPasteRules = markdownInputRules;

/**
 * Convert ProseMirror JSON to CommonMark markdown text.
 */
export function serializeToMarkdown(json: JSONContent): string {
  return serializeNode(json);
}

function serializeNode(node: JSONContent): string {
  if (!node) return "";
  const { type, attrs, content, text } = node;

  if (typeof text === "string") {
    return serializeMarks(node, text);
  }

  switch (type) {
    case "doc":
      return (content ?? []).map((child) => serializeNode(child)).join("\n\n");
    case "paragraph":
      return (content ?? []).map((child) => serializeNode(child)).join("");
    case "heading": {
      const level = (attrs?.level as number) ?? 1;
      return "#".repeat(level) + " " + (content ?? []).map((child) => serializeNode(child)).join("");
    }
    case "bulletList":
      return (content ?? []).map((child) => `* ${serializeNode(child)}`).join("\n");
    case "orderedList":
      return (content ?? [])
        .map((child, i) => `${i + 1}. ${serializeNode(child)}`)
        .join("\n");
    case "listItem":
      return (content ?? []).map((child) => serializeNode(child)).join("");
    case "codeBlock":
      return "```" + ((attrs?.language as string) ?? "") + "\n" + ((attrs?.content as string) ?? (content ?? []).map((c) => c.text ?? "").join("")) + "\n```";
    case "blockquote":
      return (content ?? []).map((child) => "> " + serializeNode(child)).join("\n");
    case "hardBreak":
      return "  \n";
    case "horizontalRule":
      return "---";
    default:
      return (content ?? []).map((child) => serializeNode(child)).join("");
  }
}

function serializeMarks(node: JSONContent, text: string): string {
  const marks = (node.marks ?? []) as Array<{ type: string; attrs?: Record<string, unknown> }>;
  let out = text;
  if (marks.some((m) => m.type === "strike")) out = `~~${out}~~`;
  if (marks.some((m) => m.type === "code")) out = `\`${out}\``;
  if (marks.some((m) => m.type === "italic")) out = `*${out}*`;
  if (marks.some((m) => m.type === "bold")) out = `**${out}**`;
  return out;
}

/**
 * Convert CommonMark markdown to ProseMirror JSON using the PubScript schema.
 *
 * The markdown is first normalised to HTML (covering the block/inline cases
 * the writing surface uses), then handed to the editor so the result conforms
 * to the schema.
 */
export function parseMarkdown(md: string): JSONContent {
  const html = markdownToHtml(md);
  // Parse the HTML through the PubScript schema directly (via ProseMirror's
  // DOMParser) so the result conforms to the schema without constructing a
  // live TipTap editor. This avoids keyed-plugin conflicts when multiple
  // editors exist and keeps parsing free of editor construction.
  const container = document.createElement("div");
  container.innerHTML = html;
  const parsed = PMDOMParser.fromSchema(PubScriptSchema).parse(container);
  return parsed.toJSON();
}

/**
 * A pragmatic CommonMark → HTML converter covering the cases the writing
 * surface needs. Not a full CommonMark implementation.
 */
function markdownToHtml(md: string): string {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const html: string[] = [];
  let inCode = false;
  let codeLang = "";
  let codeLines: string[] = [];
  const listStack: string[] = [];

  const closeLists = () => {
    while (listStack.length) html.push(`</${listStack.pop()}>`);
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\n$/, "");

    if (line.trimStart().startsWith("```")) {
      if (!inCode) {
        closeLists();
        inCode = true;
        codeLang = line.trim().slice(3).trim();
        codeLines = [];
        continue;
      }
      html.push(`<pre><code class="language-${codeLang}">${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      inCode = false;
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      closeLists();
      const level = heading[1]!.length;
      html.push(`<h${level}>${inlineToHtml(heading[2] ?? "")}</h${level}>`);
      continue;
    }

    // Scene break: a centered divider written as `***` or `* * *`.
    const sceneBreak = line.trim();
    if (sceneBreak === "***" || sceneBreak === "* * *" || sceneBreak === "• • •") {
      closeLists();
      html.push('<hr class="scene-break">');
      continue;
    }

    const ul = line.match(/^([-*+])\s+(.*)$/);
    const ol = line.match(/^\d+\.\s+(.*)$/);
    if (ul || ol) {
      const tag = ul ? "ul" : "ol";
      if (listStack[listStack.length - 1] !== tag) {
        closeLists();
        listStack.push(tag);
        html.push(`<${tag}>`);
      }
      const itemText = ul ? ul[2] : ol![1];
      html.push(`<li>${inlineToHtml(itemText ?? "")}</li>`);
      continue;
    }

    closeLists();
    if (line.trim() === "") {
      html.push("");
    } else {
      html.push(`<p>${inlineToHtml(line)}</p>`);
    }
  }

  closeLists();
  if (inCode) {
    html.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
  }

  return html.filter((l) => l !== "").join("\n");
}

function inlineToHtml(text: string): string {
  let out = escapeHtml(text);
  out = out.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/__(.+?)__/g, "<strong>$1</strong>");
  out = out.replace(/\*(.+?)\*/g, "<em>$1</em>");
  out = out.replace(/__(.+?)__/g, "<em>$1</em>");
  out = out.replace(/~~(.+)~~/g, "<s>$1</s>");
  out = out.replace(/`(.+)`/g, "<code>$1</code>");
  return out;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
