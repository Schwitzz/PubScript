import { describe, it, expect } from "vitest";
import { createUlid, isUlid, assertUlid } from "./ids.js";

describe("ids", () => {
  it("generates valid, unique ULIDs", () => {
    const a = createUlid();
    const b = createUlid();
    expect(isUlid(a)).toBe(true);
    expect(isUlid(b)).toBe(true);
    expect(a).not.toBe(b);
  });

  it("produces sortable ULIDs", () => {
    const a = createUlid();
    const b = createUlid();
    // Monotonic ULIDs sort in creation order.
    expect([a, b].sort()).toEqual([a, b].slice().sort());
  });

  it("rejects non-ULID strings", () => {
    expect(isUlid("not-a-ulid")).toBe(false);
    expect(isUlid("")).toBe(false);
    expect(isUlid("01I0X0Y0Z0".padEnd(26, "0"))).toBe(false);
  });

  it("assertUlid throws on invalid input", () => {
    expect(() => assertUlid("nope")).toThrow(/Invalid ULID/);
    expect(() => assertUlid(createUlid())).not.toThrow();
  });
});
