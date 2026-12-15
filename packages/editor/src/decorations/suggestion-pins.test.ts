/**
 * @vitest-environment jsdom
 */
import { describe, it, expect } from "vitest";
import { createPubScriptEditor } from "../schema.js";
import {
  extractBlockTextWithPositions,
  getSuggestionPin,
  matchSpanToDocRange,
  setSuggestionPins,
} from "./suggestion-pins.js";

describe("SuggestionPinsExtension live ProseMirror tracking", () => {
  it("keeps suggestion pinned when the user types before, after, and inside the target span", () => {
    const editor = createPubScriptEditor({
      content: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "She pressed her palm against the cold window and watched the lighthouse appear.",
              },
            ],
          },
        ],
      },
    });

    try {
      const target = "watched the lighthouse appear";
      let pinRange: { from: number; to: number } | null = null;
      editor.state.doc.forEach((blk, offset) => {
        const { text, positions } = extractBlockTextWithPositions(blk, offset);
        const idx = text.indexOf(target);
        if (idx !== -1) {
          pinRange = matchSpanToDocRange(positions, idx, target.length);
        }
      });
      expect(pinRange).not.toBeNull();

      setSuggestionPins(editor, [{ id: "sg-1", from: pinRange!.from, to: pinRange!.to }], "sg-1");

      // 1. Type a whole new phrase BEFORE the pinned span
      editor.commands.insertContentAt(1, "Without hesitation, ");
      const afterPrefix = getSuggestionPin(editor, "sg-1");
      expect(afterPrefix).not.toBeNull();
      expect(editor.state.doc.textBetween(afterPrefix!.from, afterPrefix!.to)).toBe(target);

      // 2. Edit a word INSIDE the pinned span ("cold" -> nothing, "lighthouse" -> "old stone lighthouse")
      const innerPos = editor.state.doc.textBetween(0, afterPrefix!.to).indexOf("lighthouse");
      expect(innerPos).toBeGreaterThan(0);
      const insertAt = afterPrefix!.from + target.indexOf("lighthouse");
      editor.commands.insertContentAt(insertAt, "old stone ");

      const afterInnerEdit = getSuggestionPin(editor, "sg-1");
      expect(afterInnerEdit).not.toBeNull();
      expect(editor.state.doc.textBetween(afterInnerEdit!.from, afterInnerEdit!.to)).toBe(
        "watched the old stone lighthouse appear",
      );

      // 3. Type text AFTER the pinned span — should not expand the pin
      editor.commands.insertContentAt(afterInnerEdit!.to, " through the fog");
      const afterSuffix = getSuggestionPin(editor, "sg-1");
      expect(afterSuffix).not.toBeNull();
      expect(editor.state.doc.textBetween(afterSuffix!.from, afterSuffix!.to)).toBe(
        "watched the old stone lighthouse appear",
      );
    } finally {
      editor.destroy();
    }
  });
});
