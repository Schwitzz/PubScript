/**
 * NoteBuilder — turns an agent stream into a structured note (CHUNK #9).
 *
 * Each note kind has a tailored system prompt. The streamed text is parsed
 * into a title, body, and tags, then wrapped in the core `AINote` shape with
 * `status: "draft"`.
 *
 * See CHUNK#9.md §4.
 */
import { createUlid, nowIso } from "@pubscript/core";

import { AgentController } from "./agent.js";
import type { Message } from "./providers/types.js";

/** The kinds of notes the builder can generate. */
export type NoteKind = "character" | "setting" | "plot" | "timeline" | "world" | "research";

/** Context about the note being generated. */
export interface NoteContext {
  title?: string;
  existing?: string;
}

/** A request to build a note. */
export interface NotePrompt {
  kind: NoteKind;
  prompt: string;
  context?: NoteContext;
}

/** The parsed, draft note produced by the builder. */
export interface NoteResult {
  id: string;
  sessionId: string;
  kind: NoteKind;
  title: string;
  body: string;
  tags: string[];
  status: "draft";
  createdAt: string;
  updatedAt: string;
}

/** The system prompt for each note kind. */
const SYSTEM_PROMPTS: Record<NoteKind, (ctx: NoteContext) => string> = {
  character: (ctx) => [
    "You are a character-sheet assistant for a fiction author.",
    ctx.title ? `Build a character reference for "${ctx.title}".` : "Build a concise character reference.",
    ctx.existing ? `Existing notes: ${ctx.existing}.` : "",
    "Capture name, age, appearance, personality, motivations, backstory, relationships, and voice. Use short fields, not prose. Flag gaps the author should fill.",
  ]
    .filter(Boolean)
    .join(" "),
  setting: (ctx) => [
    "You are a worldbuilding assistant for a fiction author.",
    ctx.title ? `Build a setting reference for "${ctx.title}".` : "Build a concise setting reference.",
    ctx.existing ? `Existing notes: ${ctx.existing}.` : "",
    "Capture geography, climate, culture, politics, technology/magic, notable locations, and sensory details. Use short fields. Flag inconsistencies with canon.",
  ]
    .filter(Boolean)
    .join(" "),
  plot: (ctx) => [
    "You are a plot-structure assistant for a fiction author.",
    ctx.title ? `Document a plot point or arc titled "${ctx.title}".` : "Document a plot point or arc.",
    ctx.existing ? `Existing plot notes: ${ctx.existing}.` : "",
    "Capture the setup, the conflict, the turning point, and the consequence. Note causation and foreshadowing. Flag plot holes or unresolved threads.",
  ]
    .filter(Boolean)
    .join(" "),
  timeline: (ctx) => [
    "You are a continuity assistant for a fiction author.",
    ctx.existing ? `Existing timeline: ${ctx.existing}.` : "",
    "Produce a chronological sequence of story events. Use clear, ordered entries. Flag contradictions with the established timeline.",
  ]
    .filter(Boolean)
    .join(" "),
  world: (ctx) => [
    "You are a worldbuilding encyclopedia assistant for a fiction author.",
    ctx.title ? `Document a world element "${ctx.title}".` : "Document a world element.",
    ctx.existing ? `Existing world notes: ${ctx.existing}.` : "",
    "Document systems, rules, history, factions, and lore. Keep entries consistent and cross-referenced. Flag contradictions with established canon.",
  ]
    .filter(Boolean)
    .join(" "),
  research: (ctx) => [
    "You are a research assistant for a fiction author.",
    ctx.title ? `Research "${ctx.title}".` : "Research a topic for a fiction author.",
    ctx.existing ? `Existing research: ${ctx.existing}.` : "",
    "Provide accurate, organized factual background. Distinguish established fact from plausible inference. Keep it practical and note sources qualitatively.",
  ]
    .filter(Boolean)
    .join(" "),
};

/**
 * Builds structured, draft notes from an agent stream.
 */
export class NoteBuilder {
  constructor(private readonly agent: AgentController) {}

  /**
   * Build a draft note from a prompt. Streams via the agent, then parses the
   * response into a structured note.
   */
  async build(prompt: NotePrompt, sessionId: string): Promise<NoteResult> {
    const system = SYSTEM_PROMPTS[prompt.kind](prompt.context ?? {});
    const messages: Message[] = [
      { role: "system", content: system },
      { role: "user", content: prompt.prompt },
    ];

    let text = "";
    await this.agent.collect(messages, {}, { onText: (t) => (text += t) });

    const parsed = this.parse(prompt.kind, text);
    const ts = nowIso();
    return {
      id: createUlid(),
      sessionId,
      kind: prompt.kind,
      title: parsed.title,
      body: parsed.body,
      tags: parsed.tags,
      status: "draft",
      createdAt: ts,
      updatedAt: ts,
    };
  }

  /** Parse streamed text into a title, body, and tags. */
  private parse(kind: NoteKind, text: string): { title: string; body: string; tags: string[] } {
    const cleaned = text.trim();
    const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const title = (lines[0] ?? "").replace(/^#+\s*/, "").replace(/^[-*]\s*/, "").trim().slice(0, 120) || `${kind} note`;

    // Extract tags from #word patterns and a leading "tags:" line.
    const tagMatches = [...cleaned.matchAll(/#([\p{L}[\]_][\p{L}[\]0-9 ]{1,20})/gu)];
    const tags = [...new Set(tagMatches.map((m) => m[1]!.trim().toLowerCase()))].slice(0, 8);

    // Drop the title line and any tags line from the body.
    const body = lines
      .slice(1)
      .join("\n")
      .replace(/^tags?:[^\n]*\n/i, "")
      .trim();

    return { title, body: body || cleaned, tags };
  }
}
