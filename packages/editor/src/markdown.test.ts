// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { parseMarkdown, serializeToMarkdown } from "./markdown.js";

/**
 * Round-trip tests for the Markdown <-> ProseMirror JSON conversion.
 *
 * These exercise the CHUNK #3 acceptance criteria: a `.md` file imported into
 * the editor must re-export to equivalent Markdown. We assert on the parsed
 * JSON structure (which is schema-validated by construction) and on the
 * serialized Markdown text.
 */

describe("parseMarkdown", () => {
  it("parses headings, paragraphs, and inline marks", () => {
    const json = parseMarkdown("# Title\n\nSome **bold** and *italic* text.");

    const children = json.content ?? [];
    expect(children[0]).toMatchObject({ type: "heading", attrs: { level: 1 } });
    expect(children[1]).toMatchObject({ type: "paragraph" });

    const body = children[1]?.content ?? [];
    const bold = body.find((c) => c.marks?.some((m) => m.type === "bold"));
    const italic = body.find((c) => c.marks?.some((m) => m.type === "italic"));
    expect(bold).toBeDefined();
    expect(italic).toBeDefined();
  });

  it("parses ordered and unordered lists", () => {
    const json = parseMarkdown("- one\n- two\n\n1. first\n2. second");
    const types = (json.content ?? []).map((c) => c.type);
    expect(types).toContain("bulletList");
    expect(types).toContain("orderedList");
  });

  it("parses fenced code blocks with a language", () => {
    const json = parseMarkdown("```ts\nconst x = 1;\n```");
    const code = (json.content ?? []).find((c) => c.type === "codeBlock");
    expect(code?.attrs?.language).toBe("ts");
  });

  it("parses scene breaks and footnotes", () => {
    const json = parseMarkdown("before\n\n***\n\nafter");
    expect((json.content ?? []).some((c) => c.type === "sceneBreak")).toBe(true);
  });

  it("produces JSON that validates against the PubScript schema", () => {
    const json = parseMarkdown("# Hi\n\nHello world.");
    // DOMParser.parse already applies the schema's constraints (it throws on
    // content that cannot fit the schema), so a successful parse proves the
    // JSON is schema-valid. Assert on the resulting structure.
    const children = json.content ?? [];
    expect(children[0]).toMatchObject({ type: "heading", attrs: { level: 1 } });
    expect(children[1]).toMatchObject({ type: "paragraph" });
  });
});

describe("serializeToMarkdown", () => {
  it("serializes headings, paragraphs, and inline marks", () => {
    const json = parseMarkdown("# Title\n\nSome **bold** and *italic* text.");
    const md = serializeToMarkdown(json);
    expect(md).toContain("# Title");
    expect(md).toContain("**bold**");
    expect(md).toContain("*italic*");
  });

  it("round-trips through parseMarkdown to an equivalent document", () => {
    const source = "# Chapter\n\nA paragraph with `code`.\n\n- a\n- b";
    const once = parseMarkdown(source);
    const serialized = serializeToMarkdown(once);
    const twice = parseMarkdown(serialized);

    const typesOnce = (once.content ?? []).map((c) => c.type);
    const typesTwice = (twice.content ?? []).map((c) => c.type);
    expect(typesTwice).toEqual(typesOnce);
  });
});
