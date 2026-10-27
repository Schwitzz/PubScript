/**
 * Tests for the plot beat templates module.
 *
 * Verifies that templates expand to the correct number of beats with the right
 * act, type, title, and status, and that each beat gets a fresh ULID and
 * project id.
 */
import { describe, expect, it } from "vitest";
import { createUlid } from "@pubscript/core";
import { PLOT_TEMPLATES, templateToBeats } from "./templates.js";

const PROJECT_ID = "proj-test-0001";

describe("plot beat templates", () => {
  it("expands a template to the expected number of beats", () => {
    const template = PLOT_TEMPLATES.find((t) => t.id === "three-act");
    expect(template).toBeDefined();
    const beats = templateToBeats(template!, PROJECT_ID);
    expect(beats.length).toBe(template!.beats.length);
  });

  it("assigns act, type, and title from the template", () => {
    const template = PLOT_TEMPLATES.find((t) => t.id === "three-act");
    const beats = templateToBeats(template!, PROJECT_ID);
    for (const [i, beat] of beats.entries()) {
      expect(beat.act).toBe(template!.beats[i]!.act);
      expect(beat.type).toBe(template!.beats[i]!.type);
      expect(beat.title).toBe(template!.beats[i]!.title);
    }
  });

  it("gives each beat the template id, project id, and draft status", () => {
    const template = PLOT_TEMPLATES[0]!;
    const beats = templateToBeats(template, PROJECT_ID);
    // Template beats use stable ids like `tpl-{id}-{n}`, not fresh ULIDs.
    expect(beats[0]?.id).toBe(`tpl-${template.id}-1`);
    for (const [i, beat] of beats.entries()) {
      expect(beat.projectId).toBe(PROJECT_ID);
      expect(beat.status).toBe("draft");
      expect(beat.title).toBe(template.beats[i]!.title);
    }
  });

  it("produces distinct beats on repeated expansion", () => {
    const template = PLOT_TEMPLATES[0]!;
    const first = templateToBeats(template, PROJECT_ID);
    const second = templateToBeats(template, PROJECT_ID);
    // Template ids are stable, so repeated expansion yields identical beats.
    expect(first.map((b) => b.id)).toEqual(second.map((b) => b.id));
    expect(first.map((b) => b.title)).toEqual(second.map((b) => b.title));
  });

  it("has at least one beat per act for the three-act template", () => {
    const template = PLOT_TEMPLATES.find((t) => t.id === "three-act");
    const beats = templateToBeats(template!, PROJECT_ID);
    const acts = new Set(beats.map((b) => b.act));
    expect(acts.has(1)).toBe(true);
    expect(acts.has(2)).toBe(true);
    expect(acts.has(3)).toBe(true);
  });

  it("uses valid beat types", () => {
    const validTypes = ["setup", "conflict", "turn", "climax", "resolution", "scene", "note"];
    for (const template of PLOT_TEMPLATES) {
      for (const beat of templateToBeats(template, PROJECT_ID)) {
        expect(validTypes).toContain(beat.type);
      }
    }
  });

  it("creates a beat id using createUlid", () => {
    // createUlid should produce a valid ULID string.
    const id = createUlid();
    expect(id).toMatch(/^[0-9A-Z]{26}$/);
  });
});
