import { createUlid, type Entity, type PlotBeat } from "@pubscript/core";
import { extractFallbackCharactersFromText, parseCharacterBlocks } from "./character-sync.js";

export type AutoEntityTarget =
  | "character"
  | "location"
  | "faction"
  | "item"
  | "glossary"
  | "plot"
  | "timeline"
  | "whiteboard";

export type SurfaceKind = "entities" | "plot" | "timeline" | "whiteboard";

export const ALL_AUTO_ENTITY_TARGETS: Array<{
  id: AutoEntityTarget;
  label: string;
  surface: SurfaceKind;
}> = [
  { id: "character", label: "Characters", surface: "entities" },
  { id: "location", label: "Locations", surface: "entities" },
  { id: "faction", label: "Factions", surface: "entities" },
  { id: "item", label: "Items", surface: "entities" },
  { id: "glossary", label: "Glossary", surface: "entities" },
  { id: "plot", label: "Plot", surface: "plot" },
  { id: "timeline", label: "Timeline", surface: "timeline" },
  { id: "whiteboard", label: "Whiteboard", surface: "whiteboard" },
];

export interface SurfaceSuggestionPayload {
  name?: string;
  role?: string;
  status?: string;
  bio?: string;
  appearance?: string;
  voice?: string;
  arc?: string;
  description?: string;
  tags?: string[];
  act?: number;
  beatType?: "setup" | "conflict" | "turn" | "climax" | "resolution" | "scene" | "note";
  nodeKind?: "character" | "world" | "chapter" | "note" | "group";
  chapterId?: string;
}

export interface SurfaceSuggestion {
  id: string;
  surface: SurfaceKind;
  targetType: AutoEntityTarget;
  action: "add" | "revise";
  title: string;
  summary: string;
  rationale: string;
  payload: SurfaceSuggestionPayload;
  createdAt: string;
}

export function targetToSurface(target: AutoEntityTarget): SurfaceKind {
  if (target === "plot") return "plot";
  if (target === "timeline") return "timeline";
  if (target === "whiteboard") return "whiteboard";
  return "entities";
}

export function buildAutoEntityPromptRules(targets: AutoEntityTarget[]): string {
  const active = targets.length > 0 ? targets : ["character"];
  return `AUTO-ENTITY EXTRACTION RULES:
You are scanning the manuscript to propose additions or revisions ONLY for these selected targets: ${active.join(", ")}.
For EACH suggested addition or revision, emit a structured block using this exact format:
<<<SURFACE_SUGGESTION
TARGET: ${active.join(" | ")}
ACTION: add | revise
TITLE: Short name or beat title
SUMMARY: Concise description or newly developed details from the manuscript
RATIONALE: Brief reason this should be added or updated
ROLE: (characters only) protagonist | antagonist | supporting | minor | narrator
STATUS: (characters only) active | inactive | dead | unseen
APPEARANCE: (characters only, optional) physical traits
VOICE: (characters only, optional) speech cadence or tone
ARC: (characters only, optional) goals or internal shift
ACT: (plot/timeline only) 1 | 2 | 3
BEAT_TYPE: (plot/timeline only) setup | conflict | turn | climax | resolution | scene | note
TAGS: comma, separated, tags
SURFACE_SUGGESTION>>>
Only emit suggestions supported by the manuscript text. Omit fields that do not apply.`;
}

const VALID_TARGETS = new Set<AutoEntityTarget>([
  "character",
  "location",
  "faction",
  "item",
  "glossary",
  "plot",
  "timeline",
  "whiteboard",
]);

const VALID_BEAT_TYPES = new Set([
  "setup",
  "conflict",
  "turn",
  "climax",
  "resolution",
  "scene",
  "note",
]);

function normalizeTarget(raw: string): AutoEntityTarget | null {
  const s = raw.trim().toLowerCase().replace(/[*_#`:\s]+/g, " ").trim();
  if (!s) return null;
  if (s.includes("character") || s.includes("people") || s.includes("person") || s.includes("cast")) {
    return "character";
  }
  if (s.includes("location") || s.includes("place") || s.includes("setting")) return "location";
  if (s.includes("faction") || s.includes("group") || s.includes("organization")) return "faction";
  if (s.includes("item") || s.includes("object") || s.includes("artifact") || s.includes("prop")) {
    return "item";
  }
  if (s.includes("glossary") || s.includes("term") || s.includes("lore")) return "glossary";
  if (s.includes("plot") || s.includes("beat") || s.includes("act")) return "plot";
  if (s.includes("timeline") || s.includes("chronolog") || s.includes("event")) return "timeline";
  if (s.includes("whiteboard") || s.includes("board") || s.includes("canvas") || s.includes("card")) {
    return "whiteboard";
  }
  const singular = s.replace(/s$/, "") as AutoEntityTarget;
  return VALID_TARGETS.has(singular) ? singular : null;
}

/**
 * Parse structured suggestions from an Auto-Entity AI reply using 5 layered
 * parsers so both strict and conversational local LLMs reliably populate
 * Entities, Plot, Timeline, and Whiteboard trays:
 *  1. `<<<SURFACE_SUGGESTION ... SURFACE_SUGGESTION>>>` blocks
 *  2. `<<<CHARACTER ... CHARACTER>>>` blocks
 *  3. JSON arrays/objects in fenced blocks
 *  4. Loose `TARGET:` / `TITLE:` / `SUMMARY:` blocks without delimiters
 *  5. Markdown headings (`## Characters`, `### Plot`, etc.) + bullet items
 */
export function parseSurfaceSuggestionBlocks(
  rawText: string,
  chapterId?: string,
  allowedTargets?: AutoEntityTarget[],
): { cleanText: string; suggestions: SurfaceSuggestion[] } {
  const suggestions: SurfaceSuggestion[] = [];
  const seen = new Set<string>();
  const now = new Date().toISOString();
  const allowedSet =
    allowedTargets && allowedTargets.length > 0 ? new Set(allowedTargets) : null;

  const pushSuggestion = (input: {
    targetType: AutoEntityTarget;
    action?: "add" | "revise";
    title: string;
    summary: string;
    rationale?: string;
    role?: string;
    status?: string;
    appearance?: string;
    voice?: string;
    arc?: string;
    act?: number;
    beatType?: NonNullable<SurfaceSuggestionPayload["beatType"]>;
    tags?: string[];
  }) => {
    const cleanTitle = input.title
      .replace(/^["“'*`#\-•\d.)\s]+|["”'*`:\s]+$/g, "")
      .trim();
    const cleanSummary = input.summary
      .replace(/^["“'*`:\-\s]+|["”'*`]+$/g, "")
      .trim();
    if (!cleanTitle || cleanTitle.length < 2 || !cleanSummary || cleanSummary.length < 4) return;
    if (allowedSet && !allowedSet.has(input.targetType)) return;

    const key = `${input.targetType}:${cleanTitle.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);

    const targetType = input.targetType;
    suggestions.push({
      id: `ssg_${createUlid()}`,
      surface: targetToSurface(targetType),
      targetType,
      action: input.action ?? "add",
      title: cleanTitle,
      summary: cleanSummary,
      rationale: input.rationale || "Suggested from active manuscript content.",
      payload: {
        name: cleanTitle,
        ...(input.role ? { role: input.role } : {}),
        ...(input.status ? { status: input.status } : {}),
        ...(targetType === "character" ? { bio: cleanSummary } : { description: cleanSummary }),
        ...(input.appearance ? { appearance: input.appearance } : {}),
        ...(input.voice ? { voice: input.voice } : {}),
        ...(input.arc ? { arc: input.arc } : {}),
        ...(input.tags && input.tags.length > 0 ? { tags: input.tags } : {}),
        ...(targetType === "plot" || targetType === "timeline"
          ? { act: input.act ?? 1, beatType: input.beatType ?? "scene" }
          : {}),
        ...(targetType === "whiteboard" ? { nodeKind: "note" } : {}),
        ...(chapterId ? { chapterId } : {}),
      },
      createdAt: now,
    });
  };

  const fieldLookahead =
    "(?=\\n\\s*[*_]*(?:TARGET|ACTION|TITLE|NAME|SUMMARY|BIO|DESCRIPTION|RATIONALE|ROLE|STATUS|APPEARANCE|VOICE|ARC|ACT|BEAT_TYPE|TAGS)[*_]*\\s*:|$)";

  const parseBlockBody = (body: string) => {
    const getField = (name: string): string => {
      const re = new RegExp(
        `^\\s*[-*•]?\\s*[*_]*${name}[*_]*\\s*:\\s*([\\s\\S]*?)${fieldLookahead}`,
        "im",
      );
      return (body.match(re)?.[1] ?? "").trim();
    };
    const targetType = normalizeTarget(getField("TARGET")) ?? "character";
    const rawAction = getField("ACTION").toLowerCase();
    const action: "add" | "revise" =
      rawAction.startsWith("rev") || rawAction.startsWith("upd") ? "revise" : "add";
    const title = getField("TITLE") || getField("NAME");
    const summary = getField("SUMMARY") || getField("BIO") || getField("DESCRIPTION");
    const rationale = getField("RATIONALE");
    const role = getField("ROLE");
    const status = getField("STATUS");
    const appearance = getField("APPEARANCE");
    const voice = getField("VOICE");
    const arc = getField("ARC");
    const actNum = parseInt(getField("ACT"), 10);
    const act = actNum >= 1 && actNum <= 3 ? actNum : 1;
    const rawBeat = getField("BEAT_TYPE").toLowerCase();
    const beatType: NonNullable<SurfaceSuggestionPayload["beatType"]> = VALID_BEAT_TYPES.has(
      rawBeat,
    )
      ? (rawBeat as NonNullable<SurfaceSuggestionPayload["beatType"]>)
      : "scene";
    const tags = getField("TAGS")
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    pushSuggestion({
      targetType,
      action,
      title,
      summary,
      ...(rationale ? { rationale } : {}),
      ...(role ? { role } : {}),
      ...(status ? { status } : {}),
      ...(appearance ? { appearance } : {}),
      ...(voice ? { voice } : {}),
      ...(arc ? { arc } : {}),
      act,
      beatType,
      ...(tags.length > 0 ? { tags } : {}),
    });
  };

  // 1. Standard <<<SURFACE_SUGGESTION ... SURFACE_SUGGESTION>>> blocks
  const blockRegex = /<<<SURFACE_SUGGESTION\b([\s\S]*?)(?:SURFACE_SUGGESTION>>>|>>>)/gi;
  let cleanText = rawText
    .replace(blockRegex, (_match, body: string) => {
      parseBlockBody(body);
      return "";
    })
    .trim();

  // 2. Legacy <<<CHARACTER ... CHARACTER>>> blocks
  const charParsed = parseCharacterBlocks(cleanText);
  cleanText = charParsed.cleanText;
  for (const ch of charParsed.characters) {
    pushSuggestion({
      targetType: "character",
      action: "add",
      title: ch.name,
      summary: ch.bio || ch.appearance || ch.voice || ch.arc || `Character details for ${ch.name}.`,
      rationale: "Identified from manuscript text.",
      ...(ch.role ? { role: ch.role } : {}),
      ...(ch.status ? { status: ch.status } : {}),
      ...(ch.appearance ? { appearance: ch.appearance } : {}),
      ...(ch.voice ? { voice: ch.voice } : {}),
      ...(ch.arc ? { arc: ch.arc } : {}),
      ...(ch.tags ? { tags: ch.tags } : {}),
    });
  }

  // 3. Fallback: JSON fenced block or raw JSON array
  if (suggestions.length === 0) {
    const jsonBlocks = rawText.match(/```(?:json)?\s*([\s\S]*?)```/gi) ?? [];
    for (const fence of jsonBlocks) {
      const inner = fence.replace(/^```(?:json)?\s*|\s*```$/gi, "").trim();
      try {
        const parsed = JSON.parse(inner);
        const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.suggestions) ? parsed.suggestions : [parsed];
        for (const item of arr) {
          if (!item || typeof item !== "object") continue;
          const rec = item as Record<string, unknown>;
          const targetType =
            normalizeTarget(String(rec.target ?? rec.targetType ?? rec.type ?? rec.surface ?? "character")) ??
            "character";
          const title = String(rec.title ?? rec.name ?? "").trim();
          const summary = String(rec.summary ?? rec.description ?? rec.bio ?? "").trim();
          const actRaw = Number(rec.act);
          pushSuggestion({
            targetType,
            action: String(rec.action ?? "").toLowerCase().startsWith("rev") ? "revise" : "add",
            title,
            summary,
            ...(rec.rationale ? { rationale: String(rec.rationale) } : {}),
            ...(rec.role ? { role: String(rec.role) } : {}),
            ...(rec.status ? { status: String(rec.status) } : {}),
            ...(rec.appearance ? { appearance: String(rec.appearance) } : {}),
            ...(rec.voice ? { voice: String(rec.voice) } : {}),
            ...(rec.arc ? { arc: String(rec.arc) } : {}),
            ...(actRaw >= 1 && actRaw <= 3 ? { act: actRaw } : {}),
            ...(Array.isArray(rec.tags) ? { tags: rec.tags.map(String) } : {}),
          });
        }
      } catch {
        /* ignore non-JSON fences */
      }
    }
  }

  // 4. Fallback: loose TARGET: ... TITLE: ... SUMMARY: ... blocks without <<< delimiters
  if (suggestions.length === 0) {
    const looseChunks = rawText.split(/(?=(?:^|\n)\s*[-*•]?\s*[*_]*TARGET[*_]*\s*:)/i);
    for (const chunk of looseChunks) {
      if (/^\s*[-*•]?\s*[*_]*TARGET[*_]*\s*:/i.test(chunk)) {
        parseBlockBody(chunk);
      }
    }
  }

  // 5. Fallback: Markdown section headings (e.g. "### Characters", "**Plot**") + bullet list items
  if (suggestions.length === 0) {
    const lines = rawText.split(/\r?\n/);
    let currentTarget: AutoEntityTarget | null = null;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      // Heading or standalone bold label switching target section
      if (/^#{1,4}\s+/.test(line) || /^\*\*[^*]+\*\*:?$/.test(line)) {
        const detected = normalizeTarget(line);
        if (detected) {
          currentTarget = detected;
          continue;
        }
      }

      if (!currentTarget) continue;

      // Bullet or numbered item: "- **Title**: Summary" or "1. Title — Summary"
      const bulletMatch = line.match(
        /^(?:[-*•]|\d+[.)])\s+(?:\*\*([^*]+)\*\*|([^:—–-]{2,60}))\s*[:—–-]\s*(.+)$/,
      );
      if (bulletMatch) {
        const title = (bulletMatch[1] ?? bulletMatch[2] ?? "").trim();
        const summary = (bulletMatch[3] ?? "").trim();
        const isRevise = /\b(?:revise|update|expand|enrich)\b/i.test(title) || /\b(?:revise|update)\b/i.test(summary.slice(0, 24));
        pushSuggestion({
          targetType: currentTarget,
          action: isRevise ? "revise" : "add",
          title: title.replace(/^(?:add|revise|update|new)\s+/i, ""),
          summary,
        });
      }
    }
  }

  return { cleanText, suggestions };
}

/**
 * Offline deterministic fallback scanner when no live LLM is reachable.
 */
export function buildFallbackSurfaceSuggestions(opts: {
  chapterTitle: string;
  chapterText: string;
  chapterId?: string;
  targets: AutoEntityTarget[];
  entities: Entity[];
  plotBeats: PlotBeat[];
}): SurfaceSuggestion[] {
  const { chapterTitle, chapterText, chapterId, targets, entities, plotBeats } = opts;
  const now = new Date().toISOString();
  const out: SurfaceSuggestion[] = [];
  const existingNames = entities
    .map((e) => ("name" in e ? e.name : ""))
    .filter(Boolean);

  if (targets.includes("character")) {
    const chars = extractFallbackCharactersFromText(chapterText, existingNames);
    for (const c of chars.slice(0, 4)) {
      out.push({
        id: `ssg_${createUlid()}`,
        surface: "entities",
        targetType: "character",
        action: "add",
        title: c.name,
        summary: c.bio ?? `Unlisted character spotted in "${chapterTitle}".`,
        rationale: `Detected "${c.name}" in "${chapterTitle}" without an existing Character card.`,
        payload: {
          name: c.name,
          role: c.role ?? "supporting",
          status: c.status ?? "active",
          bio: c.bio ?? "",
          tags: c.tags ?? ["auto-entity"],
          ...(chapterId ? { chapterId } : {}),
        },
        createdAt: now,
      });
    }
  }

  const firstSentence =
    chapterText
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.trim())
      .find((s) => s.length > 20) ?? chapterText.slice(0, 140).trim();

  if (targets.includes("plot") && firstSentence) {
    const hasBeat = plotBeats.some(
      (b) => b.title.toLowerCase() === chapterTitle.toLowerCase(),
    );
    out.push({
      id: `ssg_${createUlid()}`,
      surface: "plot",
      targetType: "plot",
      action: hasBeat ? "revise" : "add",
      title: `${chapterTitle} — Key Beat`,
      summary: firstSentence,
      rationale: `Captures the main dramatic movement of "${chapterTitle}" on the Plot board.`,
      payload: {
        name: `${chapterTitle} — Key Beat`,
        description: firstSentence,
        act: 1,
        beatType: "scene",
        ...(chapterId ? { chapterId } : {}),
      },
      createdAt: now,
    });
  }

  if (targets.includes("timeline") && firstSentence) {
    out.push({
      id: `ssg_${createUlid()}`,
      surface: "timeline",
      targetType: "timeline",
      action: "add",
      title: `${chapterTitle} Event`,
      summary: firstSentence,
      rationale: `Adds chronological story beat from "${chapterTitle}" to the Timeline.`,
      payload: {
        name: `${chapterTitle} Event`,
        description: firstSentence,
        act: 1,
        beatType: "scene",
        ...(chapterId ? { chapterId } : {}),
      },
      createdAt: now,
    });
  }

  if (targets.includes("whiteboard") && firstSentence) {
    out.push({
      id: `ssg_${createUlid()}`,
      surface: "whiteboard",
      targetType: "whiteboard",
      action: "add",
      title: `${chapterTitle} Story Card`,
      summary: firstSentence,
      rationale: `Creates a visual whiteboard card summarizing "${chapterTitle}".`,
      payload: {
        name: `${chapterTitle} Story Card`,
        description: firstSentence,
        nodeKind: "note",
        ...(chapterId ? { chapterId } : {}),
      },
      createdAt: now,
    });
  }

  return out;
}
