/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, afterEach } from "vitest";
import { createPubScriptEditor } from "./schema.js";

function typeText(editor: ReturnType<typeof createPubScriptEditor>, text: string) {
  for (const ch of text) {
    const { from, to } = editor.state.selection;
    let handled = false;
    editor.view.someProp("handleTextInput", (fn) => {
      if (fn(editor.view, from, to, ch, () => editor.state.tr.insertText(ch, from, to))) {
        handled = true;
        return true;
      }
      return false;
    });
    if (!handled) {
      editor.view.dispatch(editor.state.tr.insertText(ch, from, to));
    }
  }
}

describe("Issue #17 — Justify Center + Indentation", () => {
  afterEach(() => {
    delete document.documentElement.dataset.indentPreset;
  });

  it("emits data-text-align='center' and keeps textIndent='0em' on Enter in centered paragraphs", () => {
    document.documentElement.dataset.indentPreset = "standard";
    const editor = createPubScriptEditor({
      content: '<p style="text-align: center">Part One</p>',
    });

    expect(editor.getHTML()).toContain('data-text-align="center"');

    // Place cursor at end of "Part One" and press Enter
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    const enterHandler = editor.extensionManager.extensions
      .find((e) => e.name === "textAlign")
      ?.options;
    expect(enterHandler).toBeDefined();

    // Trigger Enter via keyboard shortcut
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    editor.view.dom.dispatchEvent(event);

    const paragraphs: Array<{ textAlign: string | undefined; textIndent: string | null | undefined }> = [];
    editor.state.doc.descendants((node) => {
      if (node.type.name === "paragraph") {
        paragraphs.push({
          textAlign: node.attrs.textAlign as string | undefined,
          textIndent: node.attrs.textIndent as string | null | undefined,
        });
      }
    });

    expect(paragraphs.length).toBe(2);
    expect(paragraphs[1]?.textAlign).toBe("center");
    expect(paragraphs[1]?.textIndent).toBe("0em");

    editor.destroy();
  });
});

describe("Issue #19 — '--' em-dash rendering", () => {
  it("converts '--' to '—' consistently after words, spaces, and quotes", () => {
    const editor = createPubScriptEditor({
      content: "<p></p>",
    });
    editor.commands.setTextSelection(1);

    typeText(editor, 'hello--world and -- "Wait"--now');
    expect(editor.getText()).toBe('hello—world and — "Wait"—now');

    editor.destroy();
  });

  it("does not convert '--' inside a code block", () => {
    const editor = createPubScriptEditor({
      content: "<pre><code></code></pre>",
    });
    editor.commands.setTextSelection(1);

    typeText(editor, "git commit --amend");
    expect(editor.getText().trim()).toBe("git commit --amend");

    editor.destroy();
  });
});
