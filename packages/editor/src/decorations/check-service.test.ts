import { describe, it, expect } from "vitest";
import { LocalGrammarEngine } from "../grammar/local-grammar.js";
import { CheckService } from "./check-service.js";
import { createPubScriptEditor } from "../schema.js";
import type { SpellEngine } from "../spell/spell.js";

describe("LocalGrammarEngine", () => {
  it("flags repeated words, a/an mismatches, lowercase i, and double ASCII spaces while preserving NBSP tabs", async () => {
    const engine = new LocalGrammarEngine();
    const text = "\u00a0\u00a0\u00a0\u00a0i saw the the apple and a elephant  today.";
    const errs = await engine.check(text);
    const rules = errs.map((e) => e.ruleId);
    expect(rules).toContain("LOCAL_LOWERCASE_I");
    expect(rules).toContain("LOCAL_REPEATED_WORD");
    expect(rules).toContain("LOCAL_A_VS_AN");
    expect(rules).toContain("LOCAL_DOUBLE_SPACE");
  });
});

describe("CheckService chapter reset & ignore counting", () => {
  it("recomputes issues cleanly on resetAndCheck and maintains accurate counts when ignoring an issue", async () => {
    const editor = createPubScriptEditor({
      content: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "Scene one zqxwv blorbq" }] }],
      },
    });
    const fakeSpell: SpellEngine = {
      async check(txt) {
        const out = [];
        for (const bad of ["zqxwv", "blorbq", "ch2typo"]) {
          const idx = txt.indexOf(bad);
          if (idx !== -1) {
            out.push({ offset: idx, length: bad.length, word: bad, candidates: [{ word: "fixed" }] });
          }
        }
        return out;
      },
    };
    let latestIssues: string[] = [];
    let latestTotal = 0;
    const svc = new CheckService({
      spellEngine: fakeSpell,
      spellEnabled: true,
      grammarEnabled: false,
      onUpdate: (res) => {
        latestIssues = res.issues.map((i) => i.text);
        latestTotal = res.counts.total;
      },
    });
    svc.attach(editor);
    await new Promise((r) => setTimeout(r, 20));
    expect(latestIssues).toEqual(["zqxwv", "blorbq"]);
    expect(latestTotal).toBe(2);

    // Ignoring one issue keeps the remaining issue and updates count to 1 (not 0)
    const first = svc.getIssues()[0]!;
    svc.ignoreIssue(first);
    expect(latestIssues).toEqual(["blorbq"]);
    expect(latestTotal).toBe(1);

    // Switching to scene 2 with emitUpdate: false + resetAndCheck clears scene 1 state completely
    editor.commands.setContent(
      {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "Scene two ch2typo" }] }],
      },
      { emitUpdate: false },
    );
    await svc.resetAndCheck(true);
    expect(latestIssues).toEqual(["ch2typo"]);
    expect(latestTotal).toBe(1);

    svc.dispose();
  });
});
