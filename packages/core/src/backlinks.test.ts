import { describe, it, expect } from "vitest";
import { findMentionsInDoc, collectMentionedEntityIds, docHasMentions } from "./backlinks.js";
import type { ProseMirrorDoc } from "./types.js";

const docWithMention: ProseMirrorDoc = {
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [
        { type: "text", text: "She met " },
        { type: "CharacterMention", attrs: { entityId: "c1", name: "Mara" } },
        { type: "text", text: " at the harbor." },
      ],
    },
  ],
};

describe("backlinks", () => {
  it("finds the mention path for a known entity id", () => {
    const paths = findMentionsInDoc(docWithMention, new Set(["c1"]), new Set());
    expect(paths.length).toBe(1);
    // paragraph(0) -> CharacterMention(1)
    expect(paths[0]).toEqual([0, 1]);
  });

  it("ignores unknown entity ids", () => {
    const paths = findMentionsInDoc(docWithMention, new Set(["zzz"]), new Set());
    expect(paths.length).toBe(0);
  });

  it("collects mentioned entity ids across chapters", () => {
    const ids = collectMentionedEntityIds([
      { id: "ch1", doc: docWithMention },
      {
        id: "ch2",
        doc: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "CharacterMention", attrs: { entityId: "c2" } }],
            },
          ],
        },
      },
    ]);
    expect(ids).toEqual(new Set(["c1", "c2"]));
  });

  it("docHasMentions detects mention nodes", () => {
    expect(docHasMentions(docWithMention)).toBe(true);
    expect(docHasMentions({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "hi" }] }] })).toBe(false);
  });
});
