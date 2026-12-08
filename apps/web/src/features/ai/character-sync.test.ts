import { describe, it, expect } from "vitest";
import {
  parseCharacterBlocks,
  extractFallbackCharactersFromText,
} from "./character-sync.js";

describe("AI Character Discovery & Sync", () => {
  it("parses <<<CHARACTER ... CHARACTER>>> blocks and strips them from reply text", () => {
    const raw = `Here are my thoughts on your opening scene.

<<<CHARACTER
NAME: Mara Vance
ROLE: protagonist
STATUS: active
BIO: Returning to the island after ten years away.
APPEARANCE: Salt-stiff oilskin coat, dark windblown hair.
VOICE: Guarded, clipped, observant.
ARC: Must confront why she abandoned the lighthouse.
TAGS: lighthouse keeper, guarded, returning home
CHARACTER>>>

<<<CHARACTER
NAME: Tomas
ROLE: supporting
BIO: Waits on the quay at dawn.
CHARACTER>>>`;

    const { cleanText, characters } = parseCharacterBlocks(raw);
    expect(cleanText).toBe("Here are my thoughts on your opening scene.");
    expect(characters).toHaveLength(2);
    expect(characters[0]).toMatchObject({
      name: "Mara Vance",
      role: "protagonist",
      status: "active",
      bio: "Returning to the island after ten years away.",
      appearance: "Salt-stiff oilskin coat, dark windblown hair.",
      voice: "Guarded, clipped, observant.",
      arc: "Must confront why she abandoned the lighthouse.",
      tags: ["lighthouse keeper", "guarded", "returning home"],
    });
    expect(characters[1]).toMatchObject({
      name: "Tomas",
      role: "supporting",
    });
  });

  it("extracts unlisted characters from chapter prose in offline fallback mode", () => {
    const prose = `Mara stepped onto the dock. "You're late," said Tomas.
"Only by ten minutes," Elena replied, pulling her scarf tighter. Elena turned toward the harbor.`;
    const found = extractFallbackCharactersFromText(prose, ["Mara"]);
    const names = found.map((c) => c.name);
    expect(names).toContain("Tomas");
    expect(names).toContain("Elena");
    expect(names).not.toContain("Mara");
  });
});
