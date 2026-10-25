import { describe, it, expect } from "vitest";
import { pubScriptExtensions, PubScriptSchema } from "@pubscript/editor";
describe("schema", () => {
  it("builds a non-empty schema", () => {
    console.log("PubScriptSchema keys:", PubScriptSchema ? Object.keys(PubScriptSchema).join(",") : "UNDEFINED");
    console.log("extensions count:", pubScriptExtensions.length);
    expect(PubScriptSchema).toBeTruthy();
    expect(PubScriptSchema.nodes.sceneBreak).toBeTruthy();
  });
});
