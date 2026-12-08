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

/**
 * Parse `<<<SURFACE_SUGGESTION ... SURFACE_SUGGESTION>>>` (and legacy
 * `<<<CHARACTER ... CHARACTER>>>`) blocks from an AI reply.
 */
export function parseSurfaceSuggestionBlocks(
  rawText: string,
  chapterId?: string,
): { cleanText: string; suggestions: SurfaceSuggestion[] } {
  const suggestions: SurfaceSuggestion[] = [];
  const seen = new Set<string>();
  const now = new Date().toISOString();

  const fieldLookahead =
    "(?=\\n\\s*[*_]*(?:TARGET|ACTION|TITLE|NAME|SUMMARY|BIO|DESCRIPTION|RATIONALE|ROLE|STATUS|APPEARANCE|VOICE|ARC|ACT|BEAT_TYPE|TAGS)[*_]*\\s*:|$)";

  const blockRegex = /<<<SURFACE_SUGGESTION\b([\s\S]*?)(?:SURFACE_SUGGESTION>>>|>>>)/gi;
  let cleanText = rawText
    .replace(blockRegex, (_match, body: string) => {
      const getField = (name: string): string => {
        const re = new RegExp(
          `^\\s*[*_]*${name}[*_]*\\s*:\\s*([\\s\\S]*?)${fieldLookahead}`,
          "im",
        );
        return (body.match(re)?.[1] ?? "").trim();
      };

      const rawTarget = getField("TARGET").toLowerCase().replace(/s$/, "") as AutoEntityTarget;
      const targetType: AutoEntityTarget = VALID_TARGETS.has(rawTarget)
        ? rawTarget
        : rawTarget === ("people" as unknown as AutoEntityTarget)
          ? "character"
          : "character";
      const rawAction = getField("ACTION").toLowerCase();
      const action: "add" | "revise" = rawAction.startsWith("rev") || rawAction.startsWith("upd")
        ? "revise"
        : "add";
      const title = (getField("TITLE") || getField("NAME"))
        .replace(/^["“'*]+|["”'*]+$/g, "")
        .trim();
      const summary = getField("SUMMARY") || getField("BIO") || getField("DESCRIPTION");
      if (!title || !summary) return "";

      const key = `${targetType}:${title.toLowerCase()}`;
      if (seen.has(key)) return "";
      seen.add(key);

      const rationale = getField("RATIONALE") || "Suggested from active manuscript content.";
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

      suggestions.push({
        id: `ssg_${createUlid()}`,
        surface: targetToSurface(targetType),
        targetType,
        action,
        title,
        summary,
        rationale,
        payload: {
          name: title,
          ...(role ? { role } : {}),
          ...(status ? { status } : {}),
          ...(targetType === "character" ? { bio: summary } : { description: summary }),
          ...(appearance ? { appearance } : {}),
          ...(voice ? { voice } : {}),
          ...(arc ? { arc } : {}),
          ...(tags.length > 0 ? { tags } : {}),
          ...(targetType === "plot" || targetType === "timeline" ? { act, beatType } : {}),
          ...(targetType === "whiteboard" ? { nodeKind: "note" } : {}),
          ...(chapterId ? { chapterId } : {}),
        },
        createdAt: now,
      });
      return "";
    })
    .trim();

  // Also convert any <<<CHARACTER ... CHARACTER>>> blocks into entities suggestions
  const charParsed = parseCharacterBlocks(cleanText);
  cleanText = charParsed.cleanText;
  for (const ch of charParsed.characters) {
    const key = `character:${ch.name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    suggestions.push({
      id: `ssg_${createUlid()}`,
      surface: "entities",
      targetType: "character",
      action: "add",
      title: ch.name,
      summary: ch.bio || ch.appearance || ch.voice || ch.arc || `Character details for ${ch.name}.`,
      rationale: "Identified from manuscript text.",
      payload: {
        name: ch.name,
        ...(ch.role ? { role: ch.role } : {}),
        ...(ch.status ? { status: ch.status } : {}),
        ...(ch.bio ? { bio: ch.bio } : {}),
        ...(ch.appearance ? { appearance: ch.appearance } : {}),
        ...(ch.voice ? { voice: ch.voice } : {}),
        ...(ch.arc ? { arc: ch.arc } : {}),
        ...(ch.tags ? { tags: ch.tags } : {}),
        ...(chapterId ? { chapterId } : {}),
      },
      createdAt: now,
    });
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
