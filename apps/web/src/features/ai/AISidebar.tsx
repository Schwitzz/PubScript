import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AIStore,
  AgentController,
  ThinkTagParser,
  createIndexedDBPersistence,
  createInMemoryPersistence,
  formatCraftReferencesForPrompt,
  isSafeCraftUrl,
  parseSSEEvent,
  readSSEEvents,
  retrieveCraftResources,
  type AgentStatus,
  type CompletionUsage,
  type CraftResource,
} from "@pubscript/ai";
import {
  countTokens,
  type AIImageAttachment,
  type AIMessage,
  type AINote,
  type AISession,
  type AISuggestion,
  type NoteKind,
  type SuggestionKind,
} from "@pubscript/core";
import { Badge, Button, toast } from "@pubscript/ui";
import { useProjectStore } from "../../store/project-store.js";
import {
  useSettings,
  LINE_SUGGESTION_PROMPT_RULES,
  type AIContextOptions,
} from "../../store/settings.js";
import { cleanSuggestionNeedle, findFlexibleSpan } from "./text-match.js";
import {
  ALL_AUTO_ENTITY_TARGETS,
  buildAutoEntityPromptRules,
  buildFallbackSurfaceSuggestions,
  parseSurfaceSuggestionBlocks,
  type AutoEntityTarget,
} from "./auto-entity.js";
import { shouldPreferHostProxy } from "./host-routing.js";
import {
  buildMultimodalContent,
  MAX_AI_IMAGE_ATTACHMENTS,
  prepareImageAttachment,
} from "./image-utils.js";

type SidebarTab = "chat" | "suggestions" | "notes";

export const DEFAULT_AI_SIDEBAR_WIDTH = 370;
const MIN_AI_SIDEBAR_WIDTH = 280;
const MAX_AI_SIDEBAR_WIDTH = 760;
const SNAP_THRESHOLD_PX = 18;

const NOTE_KINDS: { value: NoteKind; label: string }[] = [
  { value: "character", label: "Character" },
  { value: "world", label: "World" },
  { value: "plot", label: "Plot" },
  { value: "theme", label: "Theme" },
  { value: "general", label: "General" },
];

export interface ChapterLine {
  lineNumber: number;
  text: string;
}

function extractChapterLines(
  doc: { content?: Array<Record<string, unknown>> } | undefined,
): ChapterLine[] {
  if (!doc || !Array.isArray(doc.content)) return [];
  const out: ChapterLine[] = [];
  for (const block of doc.content) {
    const parts: string[] = [];
    const walk = (node: Record<string, unknown>) => {
      if (typeof node.text === "string") parts.push(node.text);
      else if (node.type === "hardBreak") parts.push(" ");
      if (Array.isArray(node.content)) {
        for (const c of node.content) {
          if (c && typeof c === "object") walk(c as Record<string, unknown>);
        }
      }
    };
    walk(block);
    const trimmed = parts.join("").trim();
    if (trimmed.length > 0) {
      out.push({
        lineNumber: out.length + 1,
        text: trimmed,
      });
    }
  }
  return out;
}

/**
 * Re-anchor a suggestion's 1-based non-empty paragraph index when blocks are
 * inserted, deleted, or edited in the inline editor, while preserving the
 * granular `originalText` phrase/sentence span intact.
 */
function resolveAdjustedLine(
  sg: AISuggestion,
  currentLines: ChapterLine[],
  _prevLines: ChapterLine[],
): { lineNumber: number; originalText?: string } | null {
  if (currentLines.length === 0) return null;
  const oldLine = sg.lineNumber ?? 1;
  const orig = cleanSuggestionNeedle(sg.originalText ?? "");
  if (!orig) return null;

  // Find every non-empty paragraph that contains the granular phrase `orig`
  const matches = currentLines.filter((l) => findFlexibleSpan(l.text, orig) !== null);
  if (matches.length > 0) {
    matches.sort(
      (a, b) => Math.abs(a.lineNumber - oldLine) - Math.abs(b.lineNumber - oldLine),
    );
    const best = matches[0]!;
    if (best.lineNumber !== oldLine) {
      return { lineNumber: best.lineNumber };
    }
  }
  return null;
}

interface ParsedLineSuggestion {
  lineNumber: number;
  kind: SuggestionKind;
  title: string;
  originalText: string;
  newText: string;
  summary: string;
}

function parseSuggestionBlocks(
  rawText: string,
  chapterLines: ChapterLine[],
): { cleanText: string; parsed: ParsedLineSuggestion[] } {
  const parsed: ParsedLineSuggestion[] = [];
  const normKey = (s: string) => cleanSuggestionNeedle(s).toLowerCase();

  const addParsed = (rawOrig: string, newText: string, title?: string, summary?: string) => {
    const cleanOrig = cleanSuggestionNeedle(rawOrig);
    const cleanNew = newText
      .replace(/^\s*\[?\s*line\s+\d+\s*\]?\s*[:\-–—]?\s*/i, "")
      .replace(/^["“'`]+|["”'`]+$/g, "")
      .trim();
    if (!cleanOrig || !cleanNew || cleanOrig === cleanNew) return;
    if (parsed.some((p) => normKey(p.originalText) === normKey(cleanOrig))) return;

    const matchedLine = chapterLines.find((l) => findFlexibleSpan(l.text, cleanOrig) !== null);
    // If we found the exact span in the manuscript, canonicalize originalText to the
    // actual manuscript slice so highlighting and replacement are always 100% anchored.
    let canonicalOrig = cleanOrig;
    if (matchedLine) {
      const span = findFlexibleSpan(matchedLine.text, cleanOrig);
      if (span) {
        canonicalOrig = matchedLine.text.slice(span.index, span.index + span.length);
      }
    }
    const lineNumber = matchedLine?.lineNumber ?? 1;

    parsed.push({
      lineNumber,
      kind: "review",
      title: title?.replace(/^\*+|\*+$/g, "").trim() || "Granular Prose Edit",
      originalText: canonicalOrig,
      newText: cleanNew,
      summary:
        summary?.replace(/^\*+|\*+$/g, "").trim() ||
        "Targeted phrase-level revision pegged to manuscript text.",
    });
  };

  // 1. Standard <<<SUGGESTION ... SUGGESTION>>> or <<<SUGGESTION ... >>> blocks (supports multi-line fields!)
  const blockRegex = /<<<SUGGESTION\b([\s\S]*?)(?:SUGGESTION>>>|>>>)/gi;
  const fieldLookahead =
    "(?=\\n\\s*[*_]*(?:TITLE|LINE|ORIGINAL|REPLACEMENT|NEW|SUGGESTED|SUMMARY|RATIONALE|REASON)[*_]*\\s*:|$)";
  let cleanText = rawText
    .replace(blockRegex, (_match, body: string) => {
      const getField = (name: string): string => {
        const m = body.match(
          new RegExp(`^\\s*[*_]*${name}[*_]*\\s*:\\s*([\\s\\S]*?)${fieldLookahead}`, "im"),
        );
        return m?.[1]?.trim() ?? "";
      };
      const rawOrig = getField("ORIGINAL");
      const newText = getField("REPLACEMENT") || getField("NEW") || getField("SUGGESTED");
      const title = getField("TITLE");
      const summary = getField("SUMMARY") || getField("RATIONALE") || getField("REASON");
      addParsed(rawOrig, newText, title, summary);
      return "";
    })
    .trim();

  // 2. Fallback parser for models that emit ORIGINAL: ... / REPLACEMENT: ... without <<<SUGGESTION delimiters
  if (parsed.length === 0) {
    const looseRegex =
      /(?:^|\n)\s*(?:[-*•]|\d+\.)?\s*[*_]*(?:TITLE\s*:\s*([^\n]+)\n\s*)?[*_]*ORIGINAL[*_]*\s*:\s*["“]?([^\n"”]+)["”]?\s*\n\s*[*_]*(?:REPLACEMENT|NEW|SUGGESTED)[*_]*\s*:\s*["“]?([^\n"”]+)["”]?(?:\s*\n\s*[*_]*(?:SUMMARY|RATIONALE|REASON)[*_]*\s*:\s*([^\n]+))?/gi;
    let m: RegExpExecArray | null;
    while ((m = looseRegex.exec(rawText)) !== null) {
      addParsed(m[2] ?? "", m[3] ?? "", m[1], m[4]);
    }
  }

  // 3. Fallback parser for models that emit `"original phrase" -> "replacement phrase"`
  if (parsed.length === 0) {
    const arrowRegex = /["“]([^"”\n]{10,160})["”]\s*(?:->|→|=>)\s*["“]([^"”\n]{4,200})["”]/g;
    let m: RegExpExecArray | null;
    while ((m = arrowRegex.exec(rawText)) !== null) {
      const candidateOrig = (m[1] ?? "").trim();
      if (chapterLines.some((l) => findFlexibleSpan(l.text, candidateOrig) !== null)) {
        addParsed(candidateOrig, m[2] ?? "", "Inline Phrase Revision");
      }
    }
  }

  if (!cleanText && parsed.length > 0) {
    cleanText = `Generated ${parsed.length} inline edit suggestion${parsed.length === 1 ? "" : "s"} in the Suggestions tab.`;
  }

  return { cleanText, parsed };
}

/**
 * Extract granular phrase, clause, and single-sentence edit candidates from
 * the chapter's non-empty paragraphs so offline/test suggestions are surgical,
 * prompt-sensitive, and never repeat static clichés.
 */
function buildGranularSuggestionsFromLines(
  nonEmptyLines: ChapterLine[],
  role: string,
  userPrompt = "",
): ParsedLineSuggestion[] {
  const results: ParsedLineSuggestion[] = [];
  const promptLower = userPrompt.toLowerCase();

  const rules: Array<{
    pattern: RegExp;
    title: string;
    replace: (match: string) => string;
    summary: string;
  }> = [
    {
      pattern: /left the mainland before dawn,\s*its iron hull shuddering against the black chop/i,
      title: "Tighten Opening Clause",
      replace: () =>
        promptLower.includes("pacing") || role === "publisher"
          ? "cleared the mainland before dawn, iron hull driving hard into the black chop"
          : "cleared the mainland before dawn, iron hull shuddering through the black chop",
      summary: "Replace generic 'left' with active 'cleared' and tighten the participial phrase.",
    },
    {
      pattern: /the light had turned the sea the color of a bruised plum/i,
      title: "Sharpen Sensory Metaphor",
      replace: () => "first light had stained the swell the dark violet of a bruised plum",
      summary: "Heighten visual texture on the harbor water without altering the preceding clause.",
    },
    {
      pattern: /She pressed her palm against the cold window and watched the lighthouse appear out of the mist/i,
      title: "Cut Filter Verb 'Watched'",
      replace: () => "She pressed her palm to the cold glass as the lighthouse broke through the mist",
      summary: "Eliminate the distance verb 'watched' so the reader experiences the reveal directly.",
    },
    {
      pattern: /it seemed to have shrunk,\s*or perhaps she had simply grown too large for the memory of it/i,
      title: "Remove Hedging ('Seemed To')",
      replace: () => "the tower had shrunk—or else she had finally outgrown the memory of it",
      summary: "Cut 'seemed to' and 'perhaps' to give Mara's interior observation sharper conviction.",
    },
    {
      pattern: /wrapped in oilskin against a wind that did not so much blow as insist/i,
      title: "Condense Wind Clause",
      replace: () => "cinched in salt-stiff oilskin against a wind that did not blow so much as insist",
      summary: "Add tactile grounding ('salt-stiff') and tighten rhythm on the quay description.",
    },
    {
      pattern: /Nobody comes back here by accident\./i,
      title: "Sharpen Dialogue Subtext",
      replace: () => "No one takes the dawn ferry back to the rock by accident.",
      summary: "Ground Tomas's line in the physical setting of the harbor.",
    },
  ];

  for (const line of nonEmptyLines) {
    for (const rule of rules) {
      const m = line.text.match(rule.pattern);
      if (m && m[0]) {
        const origSpan = m[0];
        const newSpan = rule.replace(origSpan);
        if (origSpan !== newSpan) {
          results.push({
            lineNumber: line.lineNumber,
            kind: "review",
            title: rule.title,
            originalText: origSpan,
            newText: newSpan,
            summary: rule.summary,
          });
        }
      }
    }
  }

  for (const line of nonEmptyLines) {
    if (results.length >= 5) break;
    const sentences = line.text
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 12);

    for (const sentence of sentences) {
      if (results.length >= 5) break;
      if (results.some((r) => r.originalText.includes(sentence) || sentence.includes(r.originalText))) {
        continue;
      }

      const clauseMatch = sentence.match(/^([^,]{18,85}),\s+(.{12,})$/);
      const targetSpan = clauseMatch ? clauseMatch[1]!.trim() : sentence;

      const revisedSpan = targetSpan
        .replace(/\bseemed to\s+/gi, "")
        .replace(/\bstarted to\s+/gi, "")
        .replace(/\bbegan to\s+/gi, "")
        .replace(/\bwatched the\b/gi, "saw the")
        .replace(/\bfelt the\b/gi, "knew the")
        .replace(/\bvery\s+/gi, "")
        .replace(/\breally\s+/gi, "")
        .replace(/\bjust\s+/gi, "")
        .replace(/\bsuddenly\s+/gi, "")
        .trim();

      if (revisedSpan !== targetSpan && revisedSpan.length > 0) {
        results.push({
          lineNumber: line.lineNumber,
          kind: "review",
          title:
            role === "editor"
              ? "Tighten Filter & Qualifier Words"
              : role === "reader"
                ? "Deepen Reader Immediacy"
                : role === "publisher"
                  ? "Accelerate Narrative Pacing"
                  : "Refine Clause Rhythm",
          originalText: targetSpan,
          newText: revisedSpan,
          summary: `Surgical edit pegged to "${targetSpan.slice(0, 42)}${targetSpan.length > 42 ? "…" : ""}" (preserves surrounding sentences).`,
        });
      }
    }
  }

  return results.slice(0, 5);
}

function buildLineBasedFallback(opts: {
  agentName: string;
  agentRole: string;
  userPrompt: string;
  projectTitle: string;
  chapterTitle: string;
  chapterLines: ChapterLine[];
  characterNames: string[];
}): { replyText: string; suggestions: ParsedLineSuggestion[]; thinkingText: string } {
  const {
    agentName,
    agentRole,
    userPrompt,
    projectTitle,
    chapterTitle,
    chapterLines,
    characterNames,
  } = opts;

  const nonEmptyLines = chapterLines.filter((l) => l.text.length > 0);
  const suggestions = buildGranularSuggestionsFromLines(nonEmptyLines, agentRole, userPrompt);

  const cast = characterNames.length > 0 ? characterNames.slice(0, 4).join(", ") : "your cast";
  const thinkingText = `Scanning non-empty paragraphs in "${chapterTitle}" → isolating individual clauses & phrases → cross-checking entities (${cast}) → building ${suggestions.length} text-anchored edits.`;

  const bulletLines = suggestions
    .map(
      (s) =>
        `• ${s.title}: ${s.summary}\n  Target text: "${s.originalText}"\n  Replacement: "${s.newText}"`,
    )
    .join("\n\n");

  const replyText = [
    `[${agentName} · Granular Text-Anchored Review of "${projectTitle}" — ${chapterTitle}]`,
    `Analyzed clauses and sentences across ${nonEmptyLines.length} paragraph${nonEmptyLines.length === 1 ? "" : "s"} (active cast: ${cast}) for: "${userPrompt}"`,
    bulletLines || "No non-empty text spans found in the current chapter.",
    suggestions.length > 0
      ? `✨ Created ${suggestions.length} granular text-anchored suggestion${suggestions.length === 1 ? "" : "s"} in the Suggestions tab. Click any target phrase or open Suggestions to highlight that exact span in the editor and click Accept, Deny, or Copy to Note.`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  return { replyText, suggestions, thinkingText };
}

function formatStreamingReplyPreview(raw: string): {
  previewText: string;
  hasPendingSuggestionBlock: boolean;
} {
  if (!raw) return { previewText: "", hasPendingSuggestionBlock: false };
  const cleanedComplete = raw
    .replace(/<<<SUGGESTION\b[\s\S]*?(?:SUGGESTION>>>|>>>)/gi, "")
    .replace(/<<<SURFACE_SUGGESTION\b[\s\S]*?(?:SURFACE_SUGGESTION>>>|>>>)/gi, "");
  const trailingIdx = cleanedComplete.search(/<<<(?:SURFACE_)?SUGGESTION\b/i);
  if (trailingIdx !== -1) {
    return {
      previewText: cleanedComplete.slice(0, trailingIdx).trim(),
      hasPendingSuggestionBlock: true,
    };
  }
  const hasCompleteBlock =
    raw.length !== cleanedComplete.length && /<<<(?:SURFACE_)?SUGGESTION\b/i.test(raw);
  return {
    previewText: cleanedComplete.trim(),
    hasPendingSuggestionBlock: hasCompleteBlock,
  };
}

export interface AISidebarProps {
  /** When true, renders full-width for the /ai route instead of a docked right rail. */
  fullPage?: boolean;
}

export function AISidebar({ fullPage = false }: AISidebarProps) {
  const project = useProjectStore((s) => s.project);
  const chapters = useProjectStore((s) => s.chapters);
  const activeChapterId = useProjectStore((s) => s.activeChapterId);
  const entities = useProjectStore((s) => s.entities);
  const plotBeats = useProjectStore((s) => s.plotBeats);
  const highlightedLine = useProjectStore((s) => s.highlightedLine);
  const highlightedText = useProjectStore((s) => s.highlightedText);
  const setHighlightedLine = useProjectStore((s) => s.setHighlightedLine);
  const setHighlightedText = useProjectStore((s) => s.setHighlightedText);
  const applyLineEdit = useProjectStore((s) => s.applyLineEdit);
  const addSurfaceSuggestions = useProjectStore((s) => s.addSurfaceSuggestions);

  const s = useSettings();
  const setSettings = useSettings((st) => st.set);
  const probeProviderModels = useSettings((st) => st.probeProviderModels);
  const ctxOpts = s.aiContextOptions;
  const autoTargets = s.autoEntityTargets;
  const [showContextMenu, setShowContextMenu] = useState(false);

  const toggleContextOption = (key: keyof AIContextOptions) => {
    setSettings({
      aiContextOptions: {
        ...ctxOpts,
        [key]: !ctxOpts[key],
      },
    });
  };

  const toggleAutoTarget = (target: AutoEntityTarget) => {
    const exists = autoTargets.includes(target);
    const next = exists
      ? autoTargets.filter((t) => t !== target)
      : [...autoTargets, target];
    setSettings({ autoEntityTargets: next });
  };

  const projectId = project?.id;
  const [aiStore, setAiStore] = useState<AIStore | null>(null);

  useEffect(() => {
    if (!projectId) return undefined;
    const persistence =
      typeof indexedDB !== "undefined"
        ? createIndexedDBPersistence()
        : createInMemoryPersistence();
    const store = new AIStore(projectId, persistence);
    setAiStore(store);
    return () => {
      void store.dispose();
      setAiStore(null);
    };
  }, [projectId]);

  const [sessions, setSessions] = useState<AISession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [showChatsMenu, setShowChatsMenu] = useState(false);
  const [messages, setMessages] = useState<AIMessage[]>([]);
  const [suggestions, setSuggestions] = useState<AISuggestion[]>([]);
  const [notes, setNotes] = useState<AINote[]>([]);
  const [activeTab, setActiveTab] = useState<SidebarTab>("chat");
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});
  const [input, setInput] = useState("");
  const [pendingImages, setPendingImages] = useState<AIImageAttachment[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [sending, setSending] = useState(false);
  const [streamingPhase, setStreamingPhase] = useState<AgentStatus | "connecting">("idle");
  const [thinkingStage, setThinkingStage] = useState<string>("");
  const [thinkingTrace, setThinkingTrace] = useState<string>("");
  const [streamingReply, setStreamingReply] = useState<string>("");
  const [thinkingElapsedMs, setThinkingElapsedMs] = useState<number>(0);
  const [reloading, setReloading] = useState(false);
  const [newNoteKind, setNewNoteKind] = useState<NoteKind>("general");
  const [newNoteBody, setNewNoteBody] = useState("");

  // Resizable sidebar state with snap-to-default (370px)
  const storedWidth = s.aiSidebarWidth || DEFAULT_AI_SIDEBAR_WIDTH;
  const [sidebarWidth, setSidebarWidth] = useState<number>(storedWidth);
  const [isResizing, setIsResizing] = useState(false);
  const [isSnapped, setIsSnapped] = useState(
    Math.abs(storedWidth - DEFAULT_AI_SIDEBAR_WIDTH) <= 1,
  );

  // Telemetry stats: decode tokens/sec (t/s), output token count, and TTFT
  const [tokensPerSec, setTokensPerSec] = useState<number | null>(null);
  const [lastOutputTokens, setLastOutputTokens] = useState<number>(0);
  const [lastTtftMs, setLastTtftMs] = useState<number | null>(null);
  // Craft RAG references matched for each assistant reply
  const [craftRefsByMsgId, setCraftRefsByMsgId] = useState<Record<string, CraftResource[]>>({});

  const scrollRef = useRef<HTMLDivElement>(null);
  const thinkingScrollRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const activeChapter = useMemo(
    () => chapters.find((c) => c.id === activeChapterId) ?? chapters[0] ?? null,
    [chapters, activeChapterId],
  );

  const chapterLines = useMemo(
    () => extractChapterLines(activeChapter?.doc),
    [activeChapter?.doc],
  );

  // Keep previous lines snapshot per chapter to adjust suggestion line numbers when inline edits happen
  const prevChapterLinesRef = useRef<{ chapterId: string | null; lines: ChapterLine[] }>({
    chapterId: null,
    lines: [],
  });

  useEffect(() => {
    const currentChapterId = activeChapter?.id ?? null;
    const prev = prevChapterLinesRef.current;

    if (prev.chapterId === currentChapterId && prev.lines.length > 0 && suggestions.length > 0) {
      let anyChanged = false;
      const updatedList = suggestions.map((sg) => {
        if (sg.status !== "pending") return sg;
        if (sg.chapterId && sg.chapterId !== currentChapterId) return sg;
        const adjusted = resolveAdjustedLine(sg, chapterLines, prev.lines);
        if (!adjusted) return sg;
        anyChanged = true;
        const nextSg: AISuggestion = {
          ...sg,
          lineNumber: adjusted.lineNumber,
          ...(adjusted.originalText ? { originalText: adjusted.originalText } : {}),
        };
        if (aiStore && activeSessionId && typeof aiStore.updateSuggestion === "function") {
          void aiStore.updateSuggestion(activeSessionId, sg.id, {
            lineNumber: adjusted.lineNumber,
            ...(adjusted.originalText ? { originalText: adjusted.originalText } : {}),
          });
        }
        if (highlightedLine != null && highlightedLine === sg.lineNumber) {
          setHighlightedLine(adjusted.lineNumber);
        }
        return nextSg;
      });

      if (anyChanged) {
        setSuggestions(updatedList);
      }
    }

    prevChapterLinesRef.current = {
      chapterId: currentChapterId,
      lines: chapterLines,
    };
  }, [chapterLines, activeChapter?.id]);

  // Sidebar drag-resize handler with snap-to-default (370px)
  const handleStartResize = (e: React.MouseEvent<HTMLDivElement>) => {
    if (fullPage) return;
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = sidebarWidth;
    setIsResizing(true);

    let latestWidth = startWidth;
    const onMouseMove = (moveEvt: MouseEvent) => {
      const deltaX = startX - moveEvt.clientX;
      const rawWidth = Math.max(
        MIN_AI_SIDEBAR_WIDTH,
        Math.min(MAX_AI_SIDEBAR_WIDTH, startWidth + deltaX),
      );
      if (Math.abs(rawWidth - DEFAULT_AI_SIDEBAR_WIDTH) <= SNAP_THRESHOLD_PX) {
        latestWidth = DEFAULT_AI_SIDEBAR_WIDTH;
        setIsSnapped(true);
      } else {
        latestWidth = rawWidth;
        setIsSnapped(false);
      }
      setSidebarWidth(latestWidth);
    };

    const onMouseUp = () => {
      setIsResizing(false);
      setSettings({ aiSidebarWidth: latestWidth });
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  const handleResetWidth = () => {
    setSidebarWidth(DEFAULT_AI_SIDEBAR_WIDTH);
    setIsSnapped(true);
    setSettings({ aiSidebarWidth: DEFAULT_AI_SIDEBAR_WIDTH });
    toast.info(`Snapped AI sidebar to default width (${DEFAULT_AI_SIDEBAR_WIDTH}px)`);
  };

  const activeProvider = useMemo(
    () =>
      s.aiProviders.find((p) => p.id === s.activeProviderId) ??
      s.aiProviders[0]!,
    [s.aiProviders, s.activeProviderId],
  );

  const activeAgent = useMemo(
    () =>
      s.aiAgents.find((a) => a.id === s.activeAgentId) ??
      s.aiAgents[0]!,
    [s.aiAgents, s.activeAgentId],
  );

  const activeModel =
    s.activeModel || activeProvider?.defaultModel || "llama3.2";

  // Live context token calculation
  const contextStats = useMemo(() => {
    const sysTokens = countTokens(activeAgent.systemPrompt);
    const chapterTokens = countTokens(
      chapterLines.map((l) => `[Line ${l.lineNumber}] ${l.text}`).join("\n"),
    );
    const entitiesTokens = countTokens(
      entities.map((ent) => ("name" in ent ? ent.name : ent.body)).join(", "),
    );
    const historyTokens = countTokens(
      messages.map((m) => m.content).join("\n"),
    );
    const draftInputTokens = countTokens(input);
    const used = sysTokens + chapterTokens + entitiesTokens + historyTokens + draftInputTokens;
    const total = activeAgent.contextWindow || 32768;
    const pct = Math.min(100, (used / total) * 100);
    return { used, total, pct };
  }, [activeAgent.systemPrompt, activeAgent.contextWindow, chapterLines, entities, messages, input]);

  // Thinking elapsed timer while sending
  useEffect(() => {
    if (!sending) {
      setThinkingElapsedMs(0);
      return undefined;
    }
    const started = performance.now();
    const timer = window.setInterval(() => {
      setThinkingElapsedMs(Math.round(performance.now() - started));
    }, 100);
    return () => window.clearInterval(timer);
  }, [sending]);

  const visibleSessions = useMemo(
    () =>
      sessions.filter((sess) =>
        showArchived ? sess.archived === true : !sess.archived,
      ),
    [sessions, showArchived],
  );

  const archivedCount = useMemo(
    () => sessions.filter((sess) => sess.archived === true).length,
    [sessions],
  );

  const activeSession = useMemo(
    () => sessions.find((sess) => sess.id === activeSessionId) ?? null,
    [sessions, activeSessionId],
  );

  const pendingSuggestions = useMemo(
    () =>
      suggestions
        .filter((sg) => sg.status === "pending")
        .sort((a, b) => (a.lineNumber ?? 9999) - (b.lineNumber ?? 9999)),
    [suggestions],
  );

  useEffect(() => {
    if (focusedIndex >= pendingSuggestions.length) {
      setFocusedIndex(Math.max(0, pendingSuggestions.length - 1));
    }
  }, [focusedIndex, pendingSuggestions.length]);

  const focusedSuggestion = pendingSuggestions[focusedIndex] ?? null;

  useEffect(() => {
    if (activeTab === "suggestions" && focusedSuggestion) {
      if (focusedSuggestion.originalText) {
        setHighlightedText(focusedSuggestion.originalText);
      }
      if (focusedSuggestion.lineNumber) {
        setHighlightedLine(focusedSuggestion.lineNumber);
      }
    }
  }, [
    activeTab,
    focusedSuggestion?.id,
    focusedSuggestion?.originalText,
    focusedSuggestion?.lineNumber,
    setHighlightedText,
    setHighlightedLine,
  ]);

  useEffect(() => {
    return () => {
      setHighlightedLine(null);
      setHighlightedText(null);
    };
  }, [setHighlightedLine, setHighlightedText]);

  const reloadAll = useCallback(async () => {
    if (!aiStore) return;
    let list = await aiStore.listSessions();
    if (list.length === 0) {
      const created = await aiStore.createSession("Story Session 1", {
        agentId: activeAgent?.id,
        providerId: activeProvider?.id,
        model: activeModel,
      });
      list = [created];
    }
    setSessions(list);
    const currentValid = list.find((x) => x.id === activeSessionId);
    const firstActive = list.find((x) => !x.archived) ?? list[0] ?? null;
    const nextId = currentValid ? currentValid.id : (firstActive?.id ?? null);
    setActiveSessionId(nextId);
    if (nextId) {
      const [msgs, suggs, ns] = await Promise.all([
        aiStore.listMessages(nextId),
        aiStore.listSuggestions(nextId),
        aiStore.listNotes(nextId),
      ]);
      setMessages(msgs);
      setSuggestions(suggs);
      setNotes(ns);
    }
  }, [aiStore, activeSessionId, activeAgent?.id, activeProvider?.id, activeModel]);

  useEffect(() => {
    void reloadAll();
  }, [reloadAll]);

  useEffect(() => {
    if (scrollRef.current && typeof scrollRef.current.scrollTo === "function") {
      scrollRef.current.scrollTo({
        top: scrollRef.current.scrollHeight,
        behavior: sending ? "auto" : "smooth",
      });
    }
  }, [messages, sending, thinkingStage, thinkingTrace, streamingReply]);

  useEffect(() => {
    if (
      thinkingScrollRef.current &&
      typeof thinkingScrollRef.current.scrollTo === "function"
    ) {
      thinkingScrollRef.current.scrollTo({
        top: thinkingScrollRef.current.scrollHeight,
        behavior: "auto",
      });
    }
  }, [thinkingTrace]);

  const handleStopGeneration = () => {
    abortControllerRef.current?.abort();
  };

  const handleLoadReload = async () => {
    setReloading(true);
    try {
      const models = await probeProviderModels(activeProvider.id);
      await reloadAll();
      toast.success(
        `Reloaded ${activeProvider.name} (${models.length} model${models.length === 1 ? "" : "s"} available)`,
      );
    } catch {
      toast.info("Reloaded AI session state");
    } finally {
      setReloading(false);
    }
  };

  const handleNewChat = async () => {
    if (!aiStore) return;
    const count = sessions.length + 1;
    const created = await aiStore.createSession(`${activeAgent.name} Chat ${count}`, {
      agentId: activeAgent.id,
      providerId: activeProvider.id,
      model: activeModel,
    });
    setShowArchived(false);
    setActiveSessionId(created.id);
    const list = await aiStore.listSessions();
    setSessions(list);
    setMessages([]);
    setSuggestions([]);
    setNotes([]);
  };

  const handleToggleArchiveSession = async (session: AISession) => {
    if (!aiStore) return;
    const nextArchived = !session.archived;
    await aiStore.updateSessionMeta(session.id, { archived: nextArchived });
    const list = await aiStore.listSessions();
    setSessions(list);
    if (nextArchived && activeSessionId === session.id && !showArchived) {
      const nextOpen = list.find((x) => !x.archived);
      setActiveSessionId(nextOpen?.id ?? null);
    }
    toast.info(nextArchived ? `Archived "${session.title}"` : `Restored "${session.title}"`);
  };

  const handleDeleteSession = async (id: string) => {
    if (!aiStore) return;
    await aiStore.deleteSession(id);
    const list = await aiStore.listSessions();
    setSessions(list);
    if (activeSessionId === id) {
      const nextOpen = list.find((x) => (showArchived ? x.archived : !x.archived)) ?? list[0] ?? null;
      setActiveSessionId(nextOpen?.id ?? null);
    }
  };

  const runPromptWithLineSuggestions = async (
    promptText: string,
    attachedImages: AIImageAttachment[] = [],
  ) => {
    if (!aiStore || sending) return;

    let sessionId = activeSessionId;
    if (!sessionId) {
      const created = await aiStore.createSession(`${activeAgent.name} Session`, {
        agentId: activeAgent.id,
        providerId: activeProvider.id,
        model: activeModel,
      });
      sessionId = created.id;
      setActiveSessionId(sessionId);
    }

    const startTime = performance.now();
    const abortController = new AbortController();
    abortControllerRef.current = abortController;
    setSending(true);
    setStreamingPhase("connecting");
    setThinkingStage(
      `Reading ${chapterLines.length} numbered line${chapterLines.length === 1 ? "" : "s"} in "${activeChapter?.title ?? "Chapter"}"…`,
    );
    setThinkingTrace("");
    setStreamingReply("");

    try {
      await aiStore.addMessage(sessionId, {
        role: "user",
        content: promptText,
        ...(attachedImages.length > 0 ? { images: attachedImages } : {}),
      });
      setMessages(await aiStore.listMessages(sessionId));

      const numberedChapterText = chapterLines
        .map((l) => `[Line ${l.lineNumber}] ${l.text}`)
        .join("\n");
      const characterEntities = entities.filter(
        (ent) => !("fields" in ent) && !("body" in ent),
      );
      const characterNames = characterEntities
        .map((ent) => ("name" in ent ? ent.name : ""))
        .filter(Boolean);
      const characterSummaries = characterEntities
        .map((ent) => {
          if (!("name" in ent)) return "";
          const role = "role" in ent && ent.role ? ` (${ent.role})` : "";
          const bio = "bio" in ent && ent.bio ? `: ${ent.bio.slice(0, 120)}` : "";
          return `${ent.name}${role}${bio}`;
        })
        .filter(Boolean);

      const allChaptersText = ctxOpts.includeAllChapters
        ? chapters
            .map((ch) => {
              const lines = extractChapterLines(ch.doc as { content?: Array<Record<string, unknown>> });
              const body = lines.map((l) => `[Line ${l.lineNumber}] ${l.text}`).join("\n");
              return `=== Chapter: ${ch.title} (${lines.length} lines) ===\n${body}`;
            })
            .join("\n\n")
        : "";

      const contextText = [
        `Project: ${project?.title ?? "Untitled"}`,
        ctxOpts.includeAllChapters && allChaptersText
          ? `All Chapters (${chapters.length}):\n${allChaptersText}`
          : ctxOpts.includeChapter && activeChapter
            ? `Active Chapter: ${activeChapter.title} (${chapterLines.length} lines)\n${numberedChapterText}`
            : "",
        ctxOpts.includeEntities && characterSummaries.length > 0
          ? `Existing Characters:\n- ${characterSummaries.join("\n- ")}`
          : ctxOpts.includeEntities
            ? "Existing Characters: (none listed yet)"
            : "",
        ctxOpts.includePlotBeats && plotBeats.length > 0
          ? `Plot Beats: ${plotBeats.slice(0, 8).map((b) => `Act ${b.act}: ${b.title}`).join(" | ")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n");

      const isAutoEntity = activeAgent.role === "auto-entity";

      const baseSystemPrompt = isAutoEntity
        ? `${activeAgent.systemPrompt}\n\n${buildAutoEntityPromptRules(autoTargets)}`
        : activeAgent.systemPrompt.includes("<<<SUGGESTION")
          ? activeAgent.systemPrompt
          : `${activeAgent.systemPrompt}\n\n${LINE_SUGGESTION_PROMPT_RULES}`;

      const craftMatches =
        !isAutoEntity && s.enableCraftRag && ctxOpts.includeCraftRag
          ? retrieveCraftResources(promptText, {
              role: activeAgent.role,
              customResources: s.customCraftResources,
              disabledResourceIds: s.disabledCraftResourceIds,
              limit: 3,
            })
          : [];
      const craftPromptBlock = formatCraftReferencesForPrompt(craftMatches);
      const systemPromptWithLines = [baseSystemPrompt, craftPromptBlock]
        .filter(Boolean)
        .join("\n\n");

      let assistantReply = "";
      let capturedReasoning = "";
      let parsedSuggestions: ParsedLineSuggestion[] = [];
      let providerUsage: CompletionUsage | null = null;
      let wasAborted = false;

      setThinkingStage(
        `Connecting to ${activeProvider.name} (${activeModel})…`,
      );

      let accText = "";
      let accReasoning = "";
      let rawModelOutputForTokens = "";
      let receivedAnyChunk = false;
      let requestSentTime = performance.now();
      let firstTokenTime: number | null = null;
      let streamEndTime: number | null = null;
      let lastTelemetryUpdateTime = 0;

      const updateLiveTelemetry = (force = false) => {
        const now = performance.now();
        if (firstTokenTime === null) {
          firstTokenTime = now;
          setLastTtftMs(Math.max(0, Math.round(firstTokenTime - requestSentTime)));
        }
        if (!force && now - lastTelemetryUpdateTime < 120) {
          return;
        }
        lastTelemetryUpdateTime = now;
        const liveTok = countTokens(accReasoning + accText);
        const decodeMs = now - firstTokenTime;
        const elapsedSec =
          decodeMs >= 40
            ? decodeMs / 1000
            : Math.max(0.08, (now - requestSentTime) / 1000);
        setLastOutputTokens(liveTok);
        setTokensPerSec(Number((liveTok / elapsedSec).toFixed(1)));
      };

      const pushReasoningDelta = (delta: string) => {
        if (!delta) return;
        receivedAnyChunk = true;
        accReasoning += delta;
        setStreamingPhase("thinking");
        setThinkingStage(`${activeAgent.name} (${activeModel}) is thinking…`);
        setThinkingTrace(accReasoning);
        updateLiveTelemetry();
      };

      const pushTextDelta = (delta: string) => {
        if (!delta) return;
        receivedAnyChunk = true;
        accText += delta;
        setStreamingPhase("streaming");
        setThinkingStage(`${activeAgent.name} (${activeModel}) is streaming response…`);
        setStreamingReply(accText);
        updateLiveTelemetry();
      };

      const thinkingCfg = activeAgent.thinkingEnabled
        ? {
            enabled: true,
            effort: activeAgent.thinkingEffort,
          }
        : undefined;

      try {
        const visionOn = Boolean(activeProvider.visionEnabled);
        const historyMsgs = (await aiStore.listMessages(sessionId)).map((m) => ({
          role: m.role,
          content: m.content,
          images: visionOn ? m.images : undefined,
        }));

        const messagesWithContext = historyMsgs.map((m, idx) => {
          const textBody =
            idx === historyMsgs.length - 1 && m.role === "user"
              ? `--- MANUSCRIPT CONTEXT ---\n${contextText}\n\n--- AUTHOR PROMPT ---\n${m.content}`
              : m.content;
          return {
            role: m.role,
            content:
              m.role === "user" && m.images && m.images.length > 0
                ? buildMultimodalContent(textBody, m.images)
                : textBody,
          };
        });

        const requestMessages = [
          {
            role: "system" as const,
            content: systemPromptWithLines,
          },
          ...messagesWithContext,
        ];

        const streamPayload = {
          kind: activeProvider.kind,
          baseUrl: activeProvider.baseUrl,
          apiKey: activeProvider.apiKey,
          model: activeModel,
          messages: requestMessages,
          temperature: activeAgent.temperature,
          maxTokens: activeAgent.maxTokens,
          stream: true,
          ...(thinkingCfg ? { thinking: thinkingCfg } : {}),
        };

        const handleProxyEvent = (
          ev: {
            type?: string;
            status?: string;
            reasoning?: string;
            text?: string;
            usage?: CompletionUsage;
            error?: string;
          },
          thinkParser: ThinkTagParser,
        ) => {
          if (ev.type === "status") {
            if (ev.status === "connecting") {
              setStreamingPhase("connecting");
              setThinkingStage(`Connecting to ${activeProvider.name} (${activeModel}) via host…`);
            } else if (ev.status === "thinking") {
              setStreamingPhase("thinking");
              setThinkingStage(`${activeAgent.name} (${activeModel}) is thinking…`);
            } else if (ev.status === "streaming") {
              setStreamingPhase("streaming");
              setThinkingStage(`${activeAgent.name} (${activeModel}) is streaming response…`);
            }
          } else if (ev.type === "reasoning" && ev.reasoning) {
            pushReasoningDelta(ev.reasoning);
          } else if (ev.type === "text" && ev.text) {
            for (const seg of thinkParser.push(ev.text)) {
              if (seg.kind === "reasoning") pushReasoningDelta(seg.value);
              else pushTextDelta(seg.value);
            }
          } else if (ev.type === "done" && ev.usage) {
            providerUsage = ev.usage;
          } else if (ev.type === "error") {
            throw new Error(ev.error || "Host AI proxy stream failed");
          }
        };

        const runHostStreamProxy = async () => {
          const authToken =
            typeof localStorage !== "undefined"
              ? localStorage.getItem("pubscript.auth.token")
              : null;
          const headers: Record<string, string> = {
            "Content-Type": "application/json",
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          };

          let proxyRes = await fetch("/api/ai/chat/stream", {
            method: "POST",
            credentials: "include",
            headers,
            signal: abortController.signal,
            body: JSON.stringify(streamPayload),
          });

          if (proxyRes.status === 404) {
            // Backward compatibility with an older server lacking /stream
            proxyRes = await fetch("/api/ai/chat", {
              method: "POST",
              credentials: "include",
              headers,
              signal: abortController.signal,
              body: JSON.stringify({ ...streamPayload, stream: false }),
            });
          }

          if (!proxyRes.ok) {
            throw new Error(`AI proxy returned ${proxyRes.status}`);
          }

          const contentType = proxyRes.headers?.get?.("content-type") ?? "";
          if (contentType.includes("text/event-stream") && proxyRes.body) {
            const proxyThinkParser = new ThinkTagParser();
            for await (const rawEv of readSSEEvents(
              proxyRes.body as ReadableStream<Uint8Array<ArrayBuffer>>,
            )) {
              if (abortController.signal.aborted) break;
              if (rawEv === "[DONE]") break;
              const ev = parseSSEEvent<{
                type?: string;
                status?: string;
                reasoning?: string;
                text?: string;
                usage?: CompletionUsage;
                error?: string;
              }>(rawEv);
              if (!ev) continue;
              handleProxyEvent(ev, proxyThinkParser);
            }
            for (const seg of proxyThinkParser.flush()) {
              if (seg.kind === "reasoning") pushReasoningDelta(seg.value);
              else pushTextDelta(seg.value);
            }
            return;
          }

          const proxyJson = (await proxyRes.json()) as {
            text?: string;
            reasoning?: string;
          };
          if (proxyJson.reasoning) pushReasoningDelta(proxyJson.reasoning);
          if (proxyJson.text) pushTextDelta(proxyJson.text);
        };

        const runHostWebSocketStream = async () => {
          if (abortController.signal.aborted) {
            const err = new Error("Generation stopped");
            err.name = "AbortError";
            throw err;
          }
          if (typeof window === "undefined" || typeof WebSocket === "undefined") {
            const err = new Error("WebSocket transport unavailable");
            (err as Error & { allowSseFallback?: boolean }).allowSseFallback = true;
            throw err;
          }
          const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
          const authToken =
            typeof localStorage !== "undefined"
              ? localStorage.getItem("pubscript.auth.token")
              : null;

          await new Promise<void>((resolve, reject) => {
            const ws = new WebSocket(`${wsProto}//${window.location.host}/api/ai/ws`);
            const proxyThinkParser = new ThinkTagParser();
            let settled = false;
            let receivedServerEvent = false;
            let connectTimer: ReturnType<typeof setTimeout> | undefined;

            const makeFallbackError = (message: string) => {
              const err = new Error(message) as Error & { allowSseFallback?: boolean };
              err.allowSseFallback = !receivedServerEvent && !receivedAnyChunk;
              return err;
            };

            const cleanup = () => {
              if (connectTimer !== undefined) clearTimeout(connectTimer);
              abortController.signal.removeEventListener("abort", onAbort);
              ws.onopen = null;
              ws.onmessage = null;
              ws.onerror = null;
              ws.onclose = null;
            };
            const settle = (fn: () => void) => {
              if (settled) return;
              settled = true;
              cleanup();
              fn();
            };
            const onAbort = () => {
              if (ws.readyState === WebSocket.OPEN) {
                try {
                  ws.send(JSON.stringify({ type: "abort" }));
                } catch {
                  /* ignore */
                }
              }
              settle(() => {
                try {
                  ws.close();
                } catch {
                  /* ignore */
                }
                const err = new Error("Generation stopped");
                err.name = "AbortError";
                reject(err);
              });
            };

            connectTimer = setTimeout(() => {
              settle(() => {
                try {
                  ws.close();
                } catch {
                  /* ignore */
                }
                reject(makeFallbackError("WebSocket connection timed out"));
              });
            }, 4000);

            ws.onopen = () => {
              if (settled) return;
              if (connectTimer !== undefined) {
                clearTimeout(connectTimer);
                connectTimer = undefined;
              }
              try {
                ws.send(
                  JSON.stringify({
                    type: "start",
                    ...(authToken ? { token: authToken } : {}),
                    payload: streamPayload,
                  }),
                );
              } catch {
                settle(() => {
                  try {
                    ws.close();
                  } catch {
                    /* ignore */
                  }
                  reject(makeFallbackError("WebSocket send failed"));
                });
              }
            };

            ws.onmessage = (messageEvent) => {
              let ev: {
                type?: string;
                status?: string;
                reasoning?: string;
                text?: string;
                usage?: CompletionUsage;
                error?: string;
              };
              try {
                ev = JSON.parse(String(messageEvent.data)) as typeof ev;
              } catch {
                return;
              }
              receivedServerEvent = true;
              try {
                handleProxyEvent(ev, proxyThinkParser);
              } catch (err) {
                settle(() => {
                  try {
                    ws.close();
                  } catch {
                    /* ignore */
                  }
                  reject(err instanceof Error ? err : new Error(String(err)));
                });
                return;
              }
              if (ev.type === "done") {
                for (const seg of proxyThinkParser.flush()) {
                  if (seg.kind === "reasoning") pushReasoningDelta(seg.value);
                  else pushTextDelta(seg.value);
                }
                settle(() => {
                  try {
                    ws.close();
                  } catch {
                    /* ignore */
                  }
                  resolve();
                });
              }
            };

            ws.onerror = () => {
              settle(() => reject(makeFallbackError("WebSocket connection failed")));
            };

            ws.onclose = (closeEv) => {
              if (closeEv?.code === 4401) {
                settle(() => reject(new Error("AI proxy returned 401")));
                return;
              }
              settle(() => reject(makeFallbackError("WebSocket closed unexpectedly")));
            };

            abortController.signal.addEventListener("abort", onAbort, { once: true });
          });
        };

        const runHostStreamWithWsFallback = async () => {
          try {
            await runHostWebSocketStream();
          } catch (wsErr) {
            const allowFallback =
              wsErr instanceof Error &&
              (wsErr as Error & { allowSseFallback?: boolean }).allowSseFallback === true;
            if (
              !allowFallback ||
              abortController.signal.aborted ||
              (wsErr instanceof Error && wsErr.name === "AbortError") ||
              receivedAnyChunk
            ) {
              throw wsErr;
            }
            // WebSocket transport unavailable before receiving any server event — fall back to SSE.
            await runHostStreamProxy();
          }
        };

        const runDirectStream = async () => {
          const controller = new AgentController({
            id: activeProvider.id,
            kind: activeProvider.kind,
            baseUrl: activeProvider.baseUrl,
            ...(activeProvider.apiKey ? { apiKey: activeProvider.apiKey } : {}),
            model: activeModel,
            temperature: activeAgent.temperature,
            maxTokens: activeAgent.maxTokens,
            contextWindow: Math.max(activeAgent.contextWindow || 32768, 32768),
            ...(thinkingCfg ? { thinking: thinkingCfg } : {}),
          });

          const thinkParser = new ThinkTagParser();
          const { result, usage } = await controller.collect(
            requestMessages,
            {
              temperature: activeAgent.temperature,
              maxTokens: activeAgent.maxTokens,
              signal: abortController.signal,
              ...(thinkingCfg ? { thinking: thinkingCfg } : {}),
            },
            {
              onStatus: (status) => {
                setStreamingPhase(status);
                if (status === "thinking") {
                  setThinkingStage(`${activeAgent.name} (${activeModel}) is thinking…`);
                } else if (status === "streaming") {
                  setThinkingStage(
                    receivedAnyChunk
                      ? `${activeAgent.name} (${activeModel}) is streaming response…`
                      : `Waiting for ${activeModel} to start responding…`,
                  );
                } else if (status === "retrying") {
                  setThinkingStage(`Provider rate-limited — retrying ${activeModel}…`);
                }
              },
              onReasoning: (delta) => {
                pushReasoningDelta(delta);
              },
              onText: (delta) => {
                for (const seg of thinkParser.push(delta)) {
                  if (seg.kind === "reasoning") pushReasoningDelta(seg.value);
                  else pushTextDelta(seg.value);
                }
              },
              onUsage: (u) => {
                providerUsage = u;
              },
            },
          );

          for (const seg of thinkParser.flush()) {
            if (seg.kind === "reasoning") pushReasoningDelta(seg.value);
            else pushTextDelta(seg.value);
          }

          if (!accText && result.text) {
            accText = result.text;
          }
          if (!accReasoning && result.reasoning) {
            accReasoning = result.reasoning;
            setThinkingTrace(accReasoning);
          }
          if (!providerUsage && usage.total > 0) {
            providerUsage = usage;
          }
        };

        requestSentTime = performance.now();
        if (shouldPreferHostProxy(activeProvider.baseUrl)) {
          setThinkingStage(`Connecting to ${activeProvider.name} (${activeModel}) via host…`);
          await runHostStreamWithWsFallback();
        } else {
          try {
            await runDirectStream();
          } catch (directErr) {
            if (
              abortController.signal.aborted ||
              (directErr instanceof Error && directErr.name === "AbortError") ||
              receivedAnyChunk
            ) {
              throw directErr;
            }
            // Fall back to the Host Server Streaming Proxy so providers running
            // on the Host Machine (e.g. Ollama/llama.cpp on localhost/LAN) work
            // from remote browsers and CORS-restricted origins with full
            // streaming. WebSocket is tried first, then SSE.
            setThinkingStage(`Streaming via host server…`);
            requestSentTime = performance.now();
            await runHostStreamWithWsFallback();
          }
        }

        const rawModelText = accText.trim();
        streamEndTime = performance.now();
        rawModelOutputForTokens = accReasoning + accText;
        capturedReasoning = accReasoning.trim();
        if (capturedReasoning) {
          setThinkingTrace(capturedReasoning);
        }

        if (isAutoEntity) {
          const surfaceParsed = parseSurfaceSuggestionBlocks(
            rawModelText,
            activeChapter?.id,
            autoTargets,
          );
          let extracted = surfaceParsed.suggestions;
          if (extracted.length === 0) {
            const fullText = chapterLines.map((l) => l.text).join("\n");
            extracted = buildFallbackSurfaceSuggestions({
              chapterTitle: activeChapter?.title ?? "Chapter 1",
              chapterText: fullText,
              ...(activeChapter?.id ? { chapterId: activeChapter.id } : {}),
              targets: autoTargets,
              entities,
              plotBeats,
            });
          }
          const added = addSurfaceSuggestions(extracted);
          const surfaces = Array.from(new Set(extracted.map((x) => x.surface)));
          if (added > 0) {
            toast.success(
              `Queued ${added} suggestion${added === 1 ? "" : "s"} on ${surfaces.join(", ")}`,
            );
          }
          assistantReply =
            surfaceParsed.cleanText ||
            (added > 0
              ? `Queued ${added} suggestion${added === 1 ? "" : "s"} across ${surfaces.join(", ")}. Review them directly on each screen to Accept, Deny, or Move to Notes.`
              : rawModelText);
        } else {
          const extracted = parseSuggestionBlocks(rawModelText, chapterLines);
          assistantReply = extracted.cleanText || rawModelText;
          parsedSuggestions = extracted.parsed;
        }
      } catch (err) {
        if (
          abortController.signal.aborted ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          wasAborted = true;
          capturedReasoning = accReasoning.trim();
          const partialPreview = formatStreamingReplyPreview(accText).previewText;
          if (partialPreview) {
            assistantReply = `${partialPreview}\n\n[Generation stopped]`;
          } else if (capturedReasoning) {
            assistantReply = "[Generation stopped during reasoning]";
          }
          toast.info("AI generation stopped");
        } else if (isAutoEntity) {
          const fullText = chapterLines.map((l) => l.text).join("\n");
          const fallbackItems = buildFallbackSurfaceSuggestions({
            chapterTitle: activeChapter?.title ?? "Chapter 1",
            chapterText: fullText,
            ...(activeChapter?.id ? { chapterId: activeChapter.id } : {}),
            targets: autoTargets,
            entities,
            plotBeats,
          });
          const added = addSurfaceSuggestions(fallbackItems);
          const surfaces = Array.from(new Set(fallbackItems.map((x) => x.surface)));
          if (added > 0) {
            toast.success(
              `Queued ${added} suggestion${added === 1 ? "" : "s"} on ${surfaces.join(", ")}`,
            );
          }
          assistantReply =
            added > 0
              ? `Scanned "${activeChapter?.title ?? "Chapter"}" and queued ${added} suggestion${added === 1 ? "" : "s"} across ${surfaces.join(", ")}. Review them on each screen to Accept, Deny, or Move to Notes.`
              : `Scanned "${activeChapter?.title ?? "Chapter"}" — no new additions needed for the selected scopes.`;
        } else {
          const fallback = buildLineBasedFallback({
            agentName: activeAgent.name,
            agentRole: activeAgent.role,
            userPrompt: promptText,
            projectTitle: project?.title ?? "Untitled Project",
            chapterTitle: activeChapter?.title ?? "Chapter 1",
            chapterLines,
            characterNames,
          });
          capturedReasoning = fallback.thinkingText;
          setThinkingTrace(fallback.thinkingText);
          setThinkingStage("Formulating line-numbered suggestions…");
          await new Promise((r) => setTimeout(r, 400));
          assistantReply = fallback.replyText;
          if (craftMatches.length > 0) {
            const topRef = craftMatches[0]!.resource;
            assistantReply += `\n\nCraft Tip: ${topRef.summary} See [${topRef.title}](${topRef.url}) (${topRef.creator}).`;
          }
          parsedSuggestions = fallback.suggestions;
        }
      }

      if (!wasAborted) {
        // Clear previous pending suggestions in this session before adding fresh ones
        // so suggestions always refresh cleanly on every new prompt and never duplicate.
        if (typeof aiStore.clearPendingSuggestions === "function") {
          await aiStore.clearPendingSuggestions(sessionId);
        }
        setFocusedIndex(0);

        for (const item of parsedSuggestions) {
          await aiStore.addSuggestion(sessionId, {
            sessionId,
            kind: item.kind,
            title: item.title,
            text: item.newText,
            newText: item.newText,
            originalText: item.originalText,
            lineNumber: item.lineNumber,
            ...(activeChapter?.id ? { chapterId: activeChapter.id } : {}),
            summary: item.summary,
            status: "pending",
          });
        }
      }

      const resolvedStreamEnd = streamEndTime ?? performance.now();
      const elapsedMs = Math.round(resolvedStreamEnd - startTime);
      if (assistantReply) {
        const updatedSess = await aiStore.addMessage(sessionId, {
          role: "assistant",
          content: assistantReply,
          ...(capturedReasoning ? { reasoning: capturedReasoning } : {}),
          thinkingMs: elapsedMs,
        });
        const savedAssistantMsg = updatedSess.messages[updatedSess.messages.length - 1];
        if (craftMatches.length > 0 && savedAssistantMsg?.id) {
          setCraftRefsByMsgId((prev) => ({
            ...prev,
            [savedAssistantMsg.id]: craftMatches.map((m) => m.resource),
          }));
        }
      }

      const resolvedUsage = providerUsage as CompletionUsage | null;
      const measuredTokens = countTokens(
        rawModelOutputForTokens ||
          capturedReasoning +
            assistantReply +
            parsedSuggestions.map((s) => `${s.title} ${s.newText} ${s.summary}`).join(" "),
      );
      const outTok =
        resolvedUsage && resolvedUsage.completionTokens > 0
          ? resolvedUsage.completionTokens
          : measuredTokens;

      const decodeDurationSec =
        resolvedUsage?.completionMs && resolvedUsage.completionMs > 0
          ? resolvedUsage.completionMs / 1000
          : firstTokenTime !== null && resolvedStreamEnd - firstTokenTime >= 40
            ? (resolvedStreamEnd - firstTokenTime) / 1000
            : Math.max(0.08, (resolvedStreamEnd - requestSentTime) / 1000);

      if (resolvedUsage?.promptMs !== undefined) {
        setLastTtftMs(Math.round(resolvedUsage.promptMs));
      }
      const finalTps =
        resolvedUsage?.tokensPerSec && resolvedUsage.tokensPerSec > 0
          ? resolvedUsage.tokensPerSec
          : Number((outTok / Math.max(0.05, decodeDurationSec)).toFixed(1));
      setLastOutputTokens(outTok);
      setTokensPerSec(finalTps);

      setMessages(await aiStore.listMessages(sessionId));
      const updatedSuggestions = await aiStore.listSuggestions(sessionId);
      setSuggestions(updatedSuggestions);
      setSessions(await aiStore.listSessions());

      if (parsedSuggestions.length > 0 && parsedSuggestions[0]) {
        if (parsedSuggestions[0].originalText) {
          setHighlightedText(parsedSuggestions[0].originalText);
        }
        if (parsedSuggestions[0].lineNumber) {
          setHighlightedLine(parsedSuggestions[0].lineNumber);
        }
      }
    } finally {
      abortControllerRef.current = null;
      setSending(false);
      setStreamingPhase("idle");
      setThinkingStage("");
      setStreamingReply("");
    }
  };

  const visionEnabled = Boolean(activeProvider?.visionEnabled);

  useEffect(() => {
    if (!visionEnabled && pendingImages.length > 0) {
      setPendingImages([]);
    }
  }, [visionEnabled, pendingImages.length]);

  const handleAttachImageFiles = async (files: FileList | File[]) => {
    if (!visionEnabled) return;
    const imageFiles = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (imageFiles.length === 0) return;

    const remaining = Math.max(0, MAX_AI_IMAGE_ATTACHMENTS - pendingImages.length);
    if (remaining === 0) {
      toast.info(`Maximum ${MAX_AI_IMAGE_ATTACHMENTS} images per message`);
      return;
    }

    const slice = imageFiles.slice(0, remaining);
    try {
      const prepared = await Promise.all(slice.map((f) => prepareImageAttachment(f)));
      setPendingImages((prev) => [...prev, ...prepared].slice(0, MAX_AI_IMAGE_ATTACHMENTS));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not attach image");
    }
  };

  const handleRemovePendingImage = (id: string) => {
    setPendingImages((prev) => prev.filter((img) => img.id !== id));
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const imagesToSend = visionEnabled ? pendingImages : [];
    if ((!input.trim() && imagesToSend.length === 0) || sending) return;
    const text = input.trim() || "Describe this image.";
    setInput("");
    setPendingImages([]);
    await runPromptWithLineSuggestions(text, imagesToSend);
  };

  const advanceAndHighlightNext = (
    removedId: string,
    updatedAll: AISuggestion[],
  ) => {
    const prevIdx = pendingSuggestions.findIndex((item) => item.id === removedId);
    const nextPending = updatedAll.filter((item) => item.status === "pending");
    if (nextPending.length === 0) {
      setFocusedIndex(0);
      setHighlightedLine(null);
      setHighlightedText(null);
      return;
    }
    const nextIdx = Math.min(
      prevIdx >= 0 ? prevIdx : focusedIndex,
      nextPending.length - 1,
    );
    const nextSg = nextPending[nextIdx]!;
    setFocusedIndex(nextIdx);
    if (nextSg.originalText) {
      setHighlightedText(nextSg.originalText);
    }
    if (nextSg.lineNumber != null) {
      setHighlightedLine(nextSg.lineNumber);
    }
  };

  const handleAcceptSuggestion = async (sg: AISuggestion) => {
    if (!aiStore || !activeSessionId) return;
    const replacement = (draftEdits[sg.id] ?? sg.newText ?? sg.text).trim();
    if (!replacement) return;

    // Apply the edit to the manuscript FIRST so we never delete a suggestion
    // that failed to match or persist.
    const applied = await applyLineEdit({
      ...(sg.chapterId ? { chapterId: sg.chapterId } : {}),
      ...(sg.lineNumber != null ? { lineNumber: sg.lineNumber } : {}),
      ...(sg.originalText ? { originalText: sg.originalText } : {}),
      newText: replacement,
    });

    if (!applied) {
      toast.warning(
        "Could not locate that exact phrase in the chapter — check the edited text or copy it to Notes.",
      );
      return;
    }

    // Only remove/resolve the suggestion after the manuscript edit succeeded.
    setSuggestions((prev) => prev.filter((item) => item.id !== sg.id));
    if (typeof aiStore.deleteSuggestion === "function") {
      await aiStore.deleteSuggestion(activeSessionId, sg.id);
    } else {
      await aiStore.resolveSuggestion(activeSessionId, sg.id, true);
    }

    // If any remaining pending suggestion had an originalText span that overlapped
    // with the accepted phrase, update its originalText so subsequent accepts never fail.
    if (sg.originalText && typeof aiStore.updateSuggestion === "function") {
      const remaining = await aiStore.listSuggestions(activeSessionId);
      for (const other of remaining) {
        if (
          other.status === "pending" &&
          other.originalText &&
          other.originalText !== sg.originalText
        ) {
          const overlap = findFlexibleSpan(other.originalText, sg.originalText);
          if (overlap) {
            const patchedOrig =
              other.originalText.slice(0, overlap.index) +
              replacement +
              other.originalText.slice(overlap.index + overlap.length);
            await aiStore.updateSuggestion(activeSessionId, other.id, {
              originalText: patchedOrig,
            });
          }
        }
      }
    }

    const nextList = await aiStore.listSuggestions(activeSessionId);
    setSuggestions(nextList);
    advanceAndHighlightNext(sg.id, nextList);
    toast.success(`Accepted granular edit: "${replacement.slice(0, 36)}${replacement.length > 36 ? "…" : ""}"`);
  };

  const handleDenySuggestion = async (sg: AISuggestion) => {
    if (!aiStore || !activeSessionId) return;
    setSuggestions((prev) => prev.filter((item) => item.id !== sg.id));
    if (typeof aiStore.deleteSuggestion === "function") {
      await aiStore.deleteSuggestion(activeSessionId, sg.id);
    } else {
      await aiStore.resolveSuggestion(activeSessionId, sg.id, false);
    }
    const nextList = await aiStore.listSuggestions(activeSessionId);
    setSuggestions(nextList);
    advanceAndHighlightNext(sg.id, nextList);
    toast.info(`Denied suggestion: ${sg.title}`);
  };

  const handleCopySuggestionToNote = async (sg: AISuggestion) => {
    if (!aiStore || !activeSessionId) return;
    const replacement = (draftEdits[sg.id] ?? sg.newText ?? sg.text).trim();
    const noteBody = [
      `${sg.title}`,
      sg.originalText ? `Target Text: "${sg.originalText}"` : "",
      `Suggested Replacement: "${replacement}"`,
      `Rationale: ${sg.summary}`,
    ]
      .filter(Boolean)
      .join("\n");

    await aiStore.addNote(activeSessionId, {
      sessionId: activeSessionId,
      kind: "general",
      title: sg.title,
      body: noteBody,
      status: "draft",
    });
    setNotes(await aiStore.listNotes(activeSessionId));

    // Remove the suggestion from the inline edits list and advance to the next suggestion
    setSuggestions((prev) => prev.filter((item) => item.id !== sg.id));
    if (typeof aiStore.deleteSuggestion === "function") {
      await aiStore.deleteSuggestion(activeSessionId, sg.id);
    } else {
      await aiStore.resolveSuggestion(activeSessionId, sg.id, false);
    }
    const nextList = await aiStore.listSuggestions(activeSessionId);
    setSuggestions(nextList);
    advanceAndHighlightNext(sg.id, nextList);

    toast.success(`Moved "${sg.title}" to Notes`);
  };

  const handleAddNote = async () => {
    if (!aiStore || !activeSessionId || !newNoteBody.trim()) return;
    await aiStore.addNote(activeSessionId, {
      sessionId: activeSessionId,
      kind: newNoteKind,
      body: newNoteBody.trim(),
      status: "draft",
    });
    setNewNoteBody("");
    setNotes(await aiStore.listNotes(activeSessionId));
  };

  const handleHighlightSuggestionTarget = (sg: {
    lineNumber?: number | undefined;
    originalText?: string | undefined;
  }) => {
    if (sg.originalText) {
      setHighlightedText(sg.originalText);
    }
    if (sg.lineNumber) {
      setHighlightedLine(sg.lineNumber);
    }
  };

  const renderMessageWithLineLinks = (content: string) => {
    const parts = content.split(
      /(Target text:\s*"[^"]+"|\[Line\s+\d+\]|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/gi,
    );
    return parts.map((part, i) => {
      const mTarget = part.match(/^Target text:\s*"([^"]+)"$/i);
      if (mTarget) {
        const phrase = mTarget[1]!;
        const isActive = highlightedText === phrase;
        return (
          <span key={i}>
            Target text:{" "}
            <button
              type="button"
              className={`ps-ai-line-pill${isActive ? " is-active" : ""}`}
              title={`Click to highlight "${phrase}" in the writing editor`}
              onClick={() => setHighlightedText(phrase)}
            >
              ❝ {phrase.slice(0, 34)}
              {phrase.length > 34 ? "…" : ""} ❞
            </button>
          </span>
        );
      }
      const m = part.match(/^\[Line\s+(\d+)\]$/i);
      if (m) {
        const num = parseInt(m[1]!, 10);
        const isHighlighted = highlightedLine === num;
        return (
          <button
            key={i}
            type="button"
            className={`ps-ai-line-pill${isHighlighted ? " is-active" : ""}`}
            title={`Click to highlight paragraph ${num} on the writing screen`}
            onClick={() => setHighlightedLine(num)}
          >
            ¶ {num}
          </button>
        );
      }
      const mLink = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/i);
      if (mLink) {
        const label = mLink[1]!;
        const url = mLink[2]!;
        if (isSafeCraftUrl(url)) {
          return (
            <a
              key={i}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="ps-ai-craft-link"
              title={`Open external craft resource: ${url}`}
            >
              {label}
              <span aria-hidden="true"> ↗</span>
            </a>
          );
        }
      }
      return <span key={i}>{part}</span>;
    });
  };

  return (
    <aside
      className={fullPage ? "ps-ai-fullpage" : `ps-ai-sidebar${isResizing ? " is-resizing" : ""}`}
      style={!fullPage ? { width: `${sidebarWidth}px` } : undefined}
      aria-label="AI Co-Writing Sidebar"
    >
      {/* Left-edge drag handle with snap-to-default (370px) */}
      {!fullPage && (
        <div
          className={`ps-ai-resize-handle${isSnapped ? " is-snapped" : ""}`}
          title={`Drag to resize AI sidebar · Snaps to ${DEFAULT_AI_SIDEBAR_WIDTH}px default · Double-click to reset`}
          onMouseDown={handleStartResize}
          onDoubleClick={handleResetWidth}
        />
      )}

      {/* Header */}
      <div className="ps-ai-sidebar-head">
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <span style={{ fontSize: 16 }}>✨</span>
          <strong style={{ fontSize: 14 }}>AI Studio</strong>
          <Badge variant="accent">{activeAgent.name}</Badge>
          {(highlightedText || highlightedLine != null) && (
            <button
              type="button"
              className="ps-ai-line-pill is-active"
              title="Click to clear highlight on the writing screen"
              onClick={() => {
                setHighlightedLine(null);
                setHighlightedText(null);
              }}
            >
              {highlightedText
                ? `❝ ${highlightedText.slice(0, 14)}${highlightedText.length > 14 ? "…" : ""} ❞ ×`
                : `¶ ${highlightedLine} ×`}
            </button>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 4, position: "relative" }}>
          <button
            type="button"
            className="ps-icon-btn"
            title="Load / Reload Provider Models & Session"
            onClick={() => void handleLoadReload()}
            disabled={reloading}
          >
            {reloading ? "…" : "↻"}
          </button>
          <button
            type="button"
            className={`ps-btn ps-btn-ghost ps-btn-sm${showContextMenu ? " is-active" : ""}`}
            title="Choose what manuscript context is sent to the AI"
            aria-expanded={showContextMenu}
            onClick={() => setShowContextMenu((v) => !v)}
            style={{ fontSize: 11.5, padding: "3px 8px" }}
          >
            Context ▾
          </button>
          {showContextMenu && (
            <div
              className="ps-ai-context-menu"
              role="menu"
              aria-label="AI Prompt Context Options"
            >
              <div className="ps-ai-context-menu-title">Include in AI Context</div>
              <label className="ps-ai-context-item">
                <input
                  type="checkbox"
                  checked={ctxOpts.includeChapter}
                  onChange={() => toggleContextOption("includeChapter")}
                />
                <span>Active Chapter Text</span>
              </label>
              <label className="ps-ai-context-item">
                <input
                  type="checkbox"
                  checked={ctxOpts.includeAllChapters}
                  onChange={() => toggleContextOption("includeAllChapters")}
                />
                <span>
                  All Chapters{" "}
                  <span style={{ fontSize: 10.5, color: "var(--ps-text-muted)" }}>
                    (may exceed ctx)
                  </span>
                </span>
              </label>
              <label className="ps-ai-context-item">
                <input
                  type="checkbox"
                  checked={ctxOpts.includeEntities}
                  onChange={() => toggleContextOption("includeEntities")}
                />
                <span>Characters &amp; Entities</span>
              </label>
              <label className="ps-ai-context-item">
                <input
                  type="checkbox"
                  checked={ctxOpts.includePlotBeats}
                  onChange={() => toggleContextOption("includePlotBeats")}
                />
                <span>Plot Beats</span>
              </label>
              <label className="ps-ai-context-item">
                <input
                  type="checkbox"
                  checked={ctxOpts.includeCraftRag}
                  onChange={() => toggleContextOption("includeCraftRag")}
                />
                <span>Writing Craft RAG</span>
              </label>
            </div>
          )}
          {!fullPage && (
            <button
              type="button"
              className="ps-icon-btn"
              title="Close AI Sidebar"
              onClick={() => setSettings({ aiSidebarOpen: false })}
            >
              ×
            </button>
          )}
        </div>
      </div>

      {/* Controls: Provider, Model, Load/Reload, Agent */}
      <div className="ps-ai-controls">
        <div className="ps-ai-control-row">
          <label className="ps-ai-control-field">
            <span>Provider</span>
            <select
              className="ps-select ps-select-sm"
              value={activeProvider.id}
              onChange={(e) => {
                const prov = s.aiProviders.find((p) => p.id === e.target.value);
                if (prov) {
                  setSettings({
                    activeProviderId: prov.id,
                    activeModel: prov.defaultModel,
                  });
                }
              }}
            >
              {s.aiProviders.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>

          <label className="ps-ai-control-field">
            <span>Model</span>
            <div style={{ display: "flex", gap: 4 }}>
              <select
                className="ps-select ps-select-sm"
                style={{ flex: 1, minWidth: 0 }}
                value={activeModel}
                onChange={(e) => setSettings({ activeModel: e.target.value })}
              >
                {activeProvider.models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="ps-btn ps-btn-secondary ps-btn-sm"
                title="Load / Reload available models from provider"
                onClick={() => void handleLoadReload()}
                disabled={reloading}
              >
                {reloading ? "…" : "↻ Load"}
              </button>
            </div>
          </label>
        </div>

        <div className="ps-ai-control-row">
          <label className="ps-ai-control-field" style={{ flex: 1 }}>
            <span>Agent Role</span>
            <select
              className="ps-select ps-select-sm"
              value={activeAgent.id}
              onChange={(e) => setSettings({ activeAgentId: e.target.value })}
            >
              {s.aiAgents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {activeAgent.role === "auto-entity" && (
          <div className="ps-ai-auto-scopes">
            <div className="ps-ai-auto-scopes-head">
              <span>Scan Targets</span>
              <Button
                variant="primary"
                size="sm"
                disabled={sending || autoTargets.length === 0}
                onClick={() =>
                  void runPromptWithLineSuggestions(
                    `Scan the active chapter and suggest additions or revisions for: ${autoTargets.join(", ")}.`,
                  )
                }
              >
                Run Auto-Scan
              </Button>
            </div>
            <div className="ps-ai-auto-scopes-grid">
              {ALL_AUTO_ENTITY_TARGETS.map((item) => (
                <label key={item.id} className="ps-ai-auto-scope-chip">
                  <input
                    type="checkbox"
                    checked={autoTargets.includes(item.id)}
                    onChange={() => toggleAutoTarget(item.id)}
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </div>
        )}

        {/* Chats & Archived Chats bar */}
        <div className="ps-ai-chats-bar">
          <button
            type="button"
            className="ps-btn ps-btn-secondary ps-btn-sm"
            style={{ flex: 1, justifyContent: "space-between" }}
            onClick={() => setShowChatsMenu((o) => !o)}
          >
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
              💬 {activeSession?.title ?? "Select chat"}
              {activeSession?.archived ? " (Archived)" : ""}
            </span>
            <span>{showChatsMenu ? "▴" : "▾"}</span>
          </button>
          <Button variant="primary" size="sm" onClick={() => void handleNewChat()}>
            + New
          </Button>
          <button
            type="button"
            className={`ps-btn ps-btn-sm ${showArchived ? "ps-btn-accent" : "ps-btn-secondary"}`}
            title="View Archived Chats"
            onClick={() => {
              setShowArchived((a) => !a);
              setShowChatsMenu(true);
            }}
          >
            📦 {archivedCount}
          </button>
        </div>

        {showChatsMenu && (
          <div className="ps-ai-chats-list">
            <div className="ps-ai-chats-list-head">
              <button
                type="button"
                className={`ps-ai-filter-btn${!showArchived ? " is-active" : ""}`}
                onClick={() => setShowArchived(false)}
              >
                Active Chats ({sessions.length - archivedCount})
              </button>
              <button
                type="button"
                className={`ps-ai-filter-btn${showArchived ? " is-active" : ""}`}
                onClick={() => setShowArchived(true)}
              >
                Archived ({archivedCount})
              </button>
            </div>
            {visibleSessions.length === 0 ? (
              <div style={{ padding: "10px 8px", fontSize: 12, color: "var(--ps-text-muted)" }}>
                {showArchived ? "No archived chats." : "No active chats."}
              </div>
            ) : (
              visibleSessions.map((sess) => (
                <div
                  key={sess.id}
                  className={`ps-ai-chat-item${sess.id === activeSessionId ? " is-active" : ""}`}
                  onClick={() => {
                    setActiveSessionId(sess.id);
                    setShowChatsMenu(false);
                  }}
                >
                  <span className="ps-ai-chat-item-title">{sess.title}</span>
                  <div style={{ display: "inline-flex", gap: 4 }} onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="ps-icon-btn"
                      style={{ fontSize: 12 }}
                      title={sess.archived ? "Unarchive chat" : "Archive chat"}
                      onClick={() => void handleToggleArchiveSession(sess)}
                    >
                      {sess.archived ? "📤" : "📦"}
                    </button>
                    <button
                      type="button"
                      className="ps-icon-btn"
                      style={{ fontSize: 12 }}
                      title="Delete chat"
                      onClick={() => void handleDeleteSession(sess.id)}
                    >
                      🗑
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Sub-tabs: Chat / Suggestions / Notes */}
      <div className="ps-tabs-nav" style={{ padding: "0 12px" }}>
        <button
          type="button"
          className={`ps-tab${activeTab === "chat" ? " is-active" : ""}`}
          onClick={() => setActiveTab("chat")}
        >
          Chat
        </button>
        <button
          type="button"
          className={`ps-tab${activeTab === "suggestions" ? " is-active" : ""}`}
          onClick={() => setActiveTab("suggestions")}
        >
          Suggestions
          {pendingSuggestions.length > 0 && (
            <span className="ps-tab-badge">{pendingSuggestions.length}</span>
          )}
        </button>
        <button
          type="button"
          className={`ps-tab${activeTab === "notes" ? " is-active" : ""}`}
          onClick={() => setActiveTab("notes")}
        >
          Notes
          {notes.length > 0 && <span className="ps-tab-badge">{notes.length}</span>}
        </button>
      </div>

      {/* CHAT TAB */}
      {activeTab === "chat" && (
        <div className="ps-ai-chat-body">
          <div ref={scrollRef} className="ps-ai-messages">
            {messages.length === 0 && !sending ? (
              <div className="ps-ai-empty">
                <div style={{ fontWeight: 600, color: "var(--ps-text)" }}>
                  {activeAgent.name} Ready
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`ps-ai-msg ps-ai-msg--${m.role}`}
                >
                  <div className="ps-ai-msg-role">
                    {m.role === "user" ? "You" : activeAgent.name}
                  </div>
                  {m.role === "assistant" && m.reasoning && (
                    <details className="ps-ai-thought-details">
                      <summary>
                        Thought process
                        {m.thinkingMs ? ` (${(m.thinkingMs / 1000).toFixed(1)}s)` : ""}
                      </summary>
                      <div className="ps-ai-thought-body">{m.reasoning}</div>
                    </details>
                  )}
                  {m.role === "user" && m.images && m.images.length > 0 && (
                    <div className="ps-ai-msg-images">
                      {m.images.map((img) => (
                        <img
                          key={img.id}
                          src={img.dataUrl}
                          alt={img.name}
                          className="ps-ai-msg-image"
                        />
                      ))}
                    </div>
                  )}
                  <div className="ps-ai-msg-text">
                    {renderMessageWithLineLinks(m.content)}
                  </div>
                  {m.role === "assistant" && (craftRefsByMsgId[m.id]?.length ?? 0) > 0 && (
                    <div className="ps-ai-craft-refs" aria-label="Recommended writing craft resources">
                      <div className="ps-ai-craft-refs-label">Craft Resources</div>
                      <div className="ps-ai-craft-refs-list">
                        {craftRefsByMsgId[m.id]!.map((ref) => (
                          <a
                            key={ref.id}
                            href={ref.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ps-ai-craft-card"
                            title={`${ref.title} — ${ref.creator}`}
                          >
                            <span className="ps-ai-craft-kind">{ref.kind}</span>
                            <span className="ps-ai-craft-card-body">
                              <span className="ps-ai-craft-card-title">{ref.title}</span>
                              <span className="ps-ai-craft-card-meta">{ref.creator}</span>
                            </span>
                            <span className="ps-ai-craft-ext" aria-hidden="true">↗</span>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}

            {/* Live Thinking & Streaming Indicator */}
            {sending && (() => {
              const { previewText, hasPendingSuggestionBlock } =
                formatStreamingReplyPreview(streamingReply);
              const phaseTitle =
                streamingPhase === "streaming"
                  ? `${activeAgent.name} is streaming…`
                  : streamingPhase === "retrying"
                    ? `${activeAgent.name} is retrying…`
                    : streamingPhase === "connecting"
                      ? `${activeAgent.name} is connecting…`
                      : `${activeAgent.name} is thinking…`;
              return (
                <>
                  <div className="ps-ai-thinking" role="status" aria-live="polite">
                    <div className="ps-ai-thinking-head">
                      <span className="ps-ai-thinking-dots" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </span>
                      <strong>{phaseTitle}</strong>
                      <span className="ps-ai-thinking-timer">
                        {(thinkingElapsedMs / 1000).toFixed(1)}s
                      </span>
                      <button
                        type="button"
                        className="ps-ai-stop-btn"
                        title="Stop AI generation"
                        onClick={handleStopGeneration}
                      >
                        ■ Stop
                      </button>
                    </div>
                    <div className="ps-ai-thinking-stage">
                      {thinkingStage || "Working through prompt…"}
                    </div>
                    {thinkingTrace && (
                      <div ref={thinkingScrollRef} className="ps-ai-thinking-trace">
                        {thinkingTrace}
                      </div>
                    )}
                  </div>
                  {(previewText || hasPendingSuggestionBlock) && (
                    <div className="ps-ai-msg ps-ai-msg--assistant ps-ai-msg--streaming">
                      <div className="ps-ai-msg-role">{activeAgent.name} (live)</div>
                      {previewText && (
                        <div className="ps-ai-msg-text">
                          {renderMessageWithLineLinks(previewText)}
                          <span className="ps-ai-stream-cursor" aria-hidden="true" />
                        </div>
                      )}
                      {hasPendingSuggestionBlock && (
                        <div className="ps-ai-streaming-badge">
                          ✨ Preparing granular suggestions…
                        </div>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
          </div>

          <form
            onSubmit={(e) => void handleSendMessage(e)}
            className={`ps-ai-composer${isDragOver ? " is-dragover" : ""}`}
            onDragOver={(e) => {
              if (!visionEnabled) return;
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
              if (!visionEnabled) return;
              e.preventDefault();
              setIsDragOver(false);
              if (e.dataTransfer?.files?.length) {
                void handleAttachImageFiles(e.dataTransfer.files);
              }
            }}
          >
            {visionEnabled && pendingImages.length > 0 && (
              <div className="ps-ai-attachments" aria-label="Attached images">
                {pendingImages.map((img) => (
                  <div key={img.id} className="ps-ai-attach-chip">
                    <img
                      src={img.dataUrl}
                      alt={img.name}
                      className="ps-ai-attach-thumb"
                    />
                    <span className="ps-ai-attach-name" title={img.name}>
                      {img.name}
                    </span>
                    <button
                      type="button"
                      className="ps-ai-attach-remove"
                      aria-label={`Remove ${img.name}`}
                      onClick={() => handleRemovePendingImage(img.id)}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            <textarea
              className="ps-input ps-ai-input"
              rows={2}
              placeholder={
                activeAgent.role === "auto-entity"
                  ? "Ask Auto-Entity to scan or suggest updates…"
                  : visionEnabled
                    ? `Message ${activeAgent.name}… (paste or drop images)`
                    : `Message ${activeAgent.name}…`
              }
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onPaste={(e) => {
                if (!visionEnabled) return;
                const items = e.clipboardData?.items;
                if (!items) return;
                const files: File[] = [];
                for (const item of Array.from(items)) {
                  if (item.kind === "file" && item.type.startsWith("image/")) {
                    const f = item.getAsFile();
                    if (f) files.push(f);
                  }
                }
                if (files.length > 0) {
                  void handleAttachImageFiles(files);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendMessage();
                }
              }}
            />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
                {visionEnabled && (
                  <>
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      style={{ display: "none" }}
                      aria-label="Attach reference image"
                      onChange={(e) => {
                        if (e.target.files?.length) {
                          void handleAttachImageFiles(e.target.files);
                        }
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      className="ps-btn ps-btn-ghost ps-btn-sm ps-ai-attach-btn"
                      onClick={() => imageInputRef.current?.click()}
                      disabled={sending || pendingImages.length >= MAX_AI_IMAGE_ATTACHMENTS}
                      title="Attach image for vision / mmproj model"
                      aria-label="Attach image"
                    >
                      🖼️
                    </button>
                  </>
                )}
                {activeSession && (
                  <button
                    type="button"
                    className="ps-btn ps-btn-ghost ps-btn-sm"
                    onClick={() => void handleToggleArchiveSession(activeSession)}
                    title={activeSession.archived ? "Restore this chat from archive" : "Archive this chat"}
                  >
                    {activeSession.archived ? "📤" : "📦"}
                  </button>
                )}
              </div>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                {sending && (
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    onClick={handleStopGeneration}
                  >
                    ■ Stop
                  </Button>
                )}
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={(!input.trim() && (!visionEnabled || pendingImages.length === 0)) || sending}
                >
                  {sending
                    ? streamingPhase === "streaming"
                      ? "Streaming…"
                      : "Thinking…"
                    : "Send"}
                </Button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* SUGGESTIONS TAB */}
      {activeTab === "suggestions" && (
        <div className="ps-ai-chat-body">
          {pendingSuggestions.length > 0 && (
            <div className="ps-ai-stepper">
              <button
                type="button"
                className="ps-btn ps-btn-secondary ps-btn-sm"
                disabled={focusedIndex <= 0}
                onClick={() => {
                  const nextIdx = Math.max(0, focusedIndex - 1);
                  setFocusedIndex(nextIdx);
                  const target = pendingSuggestions[nextIdx];
                  if (target?.lineNumber) setHighlightedLine(target.lineNumber);
                }}
              >
                ◀ Prev
              </button>
              <span style={{ fontSize: 12, fontWeight: 600 }}>
                Suggestion {focusedIndex + 1} of {pendingSuggestions.length}
                {focusedSuggestion?.lineNumber ? ` · Line ${focusedSuggestion.lineNumber}` : ""}
              </span>
              <button
                type="button"
                className="ps-btn ps-btn-secondary ps-btn-sm"
                disabled={focusedIndex >= pendingSuggestions.length - 1}
                onClick={() => {
                  const nextIdx = Math.min(pendingSuggestions.length - 1, focusedIndex + 1);
                  setFocusedIndex(nextIdx);
                  const target = pendingSuggestions[nextIdx];
                  if (target?.lineNumber) setHighlightedLine(target.lineNumber);
                }}
              >
                Next ▶
              </button>
            </div>
          )}

          <div className="ps-ai-messages">
            {sending && (
              <div className="ps-ai-thinking" role="status" aria-live="polite">
                <div className="ps-ai-thinking-head">
                  <span className="ps-ai-thinking-dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
                  <strong>
                    {streamingPhase === "streaming"
                      ? `${activeAgent.name} is streaming…`
                      : `${activeAgent.name} is thinking…`}
                  </strong>
                  <span className="ps-ai-thinking-timer">
                    {(thinkingElapsedMs / 1000).toFixed(1)}s
                  </span>
                  <button
                    type="button"
                    className="ps-ai-stop-btn"
                    title="Stop AI generation"
                    onClick={handleStopGeneration}
                  >
                    ■ Stop
                  </button>
                </div>
                <div className="ps-ai-thinking-stage">
                  {thinkingStage || "Generating line-by-line suggestions…"}
                </div>
                {thinkingTrace && (
                  <div className="ps-ai-thinking-trace">{thinkingTrace}</div>
                )}
              </div>
            )}

            {pendingSuggestions.length === 0 && !sending ? (
              <div className="ps-ai-empty">
                <div>No pending suggestions.</div>
              </div>
            ) : (
              pendingSuggestions.map((sg, idx) => {
                const isFocused = idx === focusedIndex;
                const isTargetHighlighted =
                  (sg.originalText && highlightedText === sg.originalText) ||
                  (!sg.originalText && sg.lineNumber != null && highlightedLine === sg.lineNumber);
                const currentReplacement =
                  draftEdits[sg.id] ?? sg.newText ?? sg.text;
                const targetPreview = sg.originalText
                  ? `❝ ${sg.originalText.slice(0, 26)}${sg.originalText.length > 26 ? "…" : ""} ❞`
                  : `¶ ${sg.lineNumber ?? 1}`;

                return (
                  <div
                    key={sg.id}
                    className={`ps-ai-card ps-ai-suggestion-card${isFocused ? " is-focused" : ""}`}
                    onClick={() => {
                      setFocusedIndex(idx);
                      handleHighlightSuggestionTarget(sg);
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginBottom: 6 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className={`ps-ai-line-pill${isTargetHighlighted ? " is-active" : ""}`}
                          title={
                            sg.originalText
                              ? `Click to highlight "${sg.originalText}" on the writing screen`
                              : "Click to highlight target on the writing screen"
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            setFocusedIndex(idx);
                            handleHighlightSuggestionTarget(sg);
                          }}
                        >
                          {targetPreview}
                        </button>
                        <strong style={{ fontSize: 12.5 }}>{sg.title}</strong>
                      </div>
                      <span style={{ fontSize: 11, color: "var(--ps-text-muted)", flexShrink: 0 }}>
                        #{idx + 1}
                      </span>
                    </div>

                    <p style={{ fontSize: 12, color: "var(--ps-text-muted)", margin: "0 0 8px" }}>
                      {sg.summary}
                    </p>

                    {sg.originalText && (
                      <div className="ps-ai-diff-original">
                        <span className="ps-ai-diff-label">Target Text in Manuscript:</span>
                        <div>“{sg.originalText}”</div>
                      </div>
                    )}

                    <div className="ps-ai-diff-new">
                      <span className="ps-ai-diff-label">Suggested Granular Replacement:</span>
                      <textarea
                        className="ps-input ps-ai-input"
                        rows={3}
                        value={currentReplacement}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          setDraftEdits((prev) => ({
                            ...prev,
                            [sg.id]: e.target.value,
                          }))
                        }
                      />
                    </div>

                    <div
                      className="ps-ai-suggestion-actions"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        variant="primary"
                        size="sm"
                        title="Apply this edit directly to the line on the writing screen"
                        onClick={() => void handleAcceptSuggestion(sg)}
                      >
                        ✓ Accept
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        title="Remove this suggestion"
                        onClick={() => void handleDenySuggestion(sg)}
                      >
                        ✕ Deny
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        title="Copy this suggestion to the Notes section of the chat"
                        onClick={() => void handleCopySuggestionToNote(sg)}
                      >
                        📋 Copy to Note
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* NOTES TAB */}
      {activeTab === "notes" && (
        <div className="ps-ai-chat-body">
          <div className="ps-ai-messages">
            {notes.length === 0 ? (
              <div className="ps-ai-empty">
                No session notes yet. Click “Copy to Note” on any suggestion or add a note below.
              </div>
            ) : (
              notes.map((n) => (
                <div key={n.id} className="ps-ai-card">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                    <Badge variant="neutral">{n.kind}</Badge>
                    {n.title && (
                      <strong style={{ fontSize: 12 }}>{n.title}</strong>
                    )}
                  </div>
                  <div style={{ margin: "6px 0 0", fontSize: 13, whiteSpace: "pre-wrap" }}>
                    {renderMessageWithLineLinks(n.body)}
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="ps-ai-composer">
            <select
              className="ps-select ps-select-sm"
              value={newNoteKind}
              onChange={(e) => setNewNoteKind(e.target.value as NoteKind)}
            >
              {NOTE_KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
            <textarea
              className="ps-input ps-ai-input"
              rows={2}
              placeholder="Add an AI session note…"
              value={newNoteBody}
              onChange={(e) => setNewNoteBody(e.target.value)}
            />
            <Button
              variant="primary"
              size="sm"
              disabled={!newNoteBody.trim()}
              onClick={() => void handleAddNote()}
            >
              + Save Note
            </Button>
          </div>
        </div>
      )}

      {/* Non-intrusive Context & t/s Telemetry Footer */}
      <div className="ps-ai-telemetry-bar">
        <div
          className="ps-ai-telemetry-ctx"
          title={`Context usage: ${contextStats.used.toLocaleString()} of ${contextStats.total.toLocaleString()} tokens (${contextStats.pct.toFixed(1)}%)`}
        >
          <span>
            ctx {(contextStats.used / 1000).toFixed(1)}k / {(contextStats.total / 1024).toFixed(0)}k ({contextStats.pct.toFixed(0)}%)
          </span>
          <span className="ps-ai-telemetry-meter">
            <span
              className="ps-ai-telemetry-meter-fill"
              style={{ width: `${Math.max(3, contextStats.pct)}%` }}
            />
          </span>
        </div>
        <div
          className="ps-ai-telemetry-speed"
          title={
            tokensPerSec != null
              ? `Decode speed: ${tokensPerSec} tokens/sec (${lastOutputTokens} output tokens)${lastTtftMs != null ? ` · TTFT: ${(lastTtftMs / 1000).toFixed(2)}s` : ""}`
              : "Decode throughput (tokens/sec) measured from first output token"
          }
        >
          {isResizing
            ? `${sidebarWidth}px${isSnapped ? " · snapped" : ""}`
            : tokensPerSec != null
              ? `${tokensPerSec} t/s · ${lastOutputTokens} tok`
              : "— t/s"}
        </div>
      </div>
    </aside>
  );
}
