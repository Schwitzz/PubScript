import { describe, it, expect } from "vitest";
import { nowIso, parseIso, toIso, clockLabel } from "./time.js";

describe("time", () => {
  it("nowIso returns a valid UTC ISO string with Z", () => {
    const s = nowIso();
    expect(s).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(new Date(s).toISOString()).toBe(s);
  });

  it("round-trips through parseIso/toIso", () => {
    const s = "2026-10-23T14:24:00.000Z";
    expect(toIso(parseIso(s))).toBe(s);
  });

  it("parseIso throws on garbage", () => {
    expect(() => parseIso("not-a-date")).toThrow(/Invalid ISO/);
  });

  it("clockLabel formats HH:MM", () => {
    expect(clockLabel(new Date("2026-10-23T14:03:00.000Z"))).toBe("14:03");
  });
});
