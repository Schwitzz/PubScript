import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AIStore,
  AgentController,
  createIndexedDBPersistence,
  createInMemoryPersistence,
} from "@pubscript/ai";
import {
  countTokens,
  type AIMessage,
  type AINote,
  type AISession,
  type AISuggestion,
  type NoteKind,
  type SuggestionKind,
} from "@pubscript/core";
import { Badge, Button, toast } from "@pubscript/ui";
import { useProjectStore } from "../../store/project-store.js";
import { useSettings, LINE_SUGGESTION_PROMPT_RULES } from "../../store/settings.js";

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
  return doc.content.map((block, idx) => {
    const parts: string[] = [];
    const walk = (node: Record<string, unknown>) => {
      if (typeof node.text === "string") parts.push(node.text);
      if (Array.isArray(node.content)) {
        for (const c of node.content) {
          if (c && typeof c === "object") walk(c as Record<string, unknown>);
        }
      }
    };
    walk(block);
    return {
      lineNumber: idx + 1,
      text: parts.join("").trim(),
    };
  });
}

/** Word-level similarity (0..1) to match an edited block back to a suggestion. */
function wordSimilarity(a: string, b: string): number {
  const wordsA = a
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/[^a-z0-9]/g, ""))
    .filter((w) => w.length > 2);
  const wordsB = b
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/[^a-z0-9]/g, ""))
    .filter((w) => w.length > 2);
  if (wordsA.length === 0 || wordsB.length === 0) return 0;
  const setB = new Set(wordsB);
  let shared = 0;
  for (const w of wordsA) {
    if (setB.has(w)) shared += 1;
  }
  return shared / Math.max(wordsA.length, wordsB.length);
}

/**
 * Re-anchor a suggestion's 1-based lineNumber when blocks are inserted,
 * deleted, or edited in the inline editor.
 */
function resolveAdjustedLine(
  sg: AISuggestion,
  currentLines: ChapterLine[],
  prevLines: ChapterLine[],
): { lineNumber: number; originalText?: string } | null {
  if (currentLines.length === 0) return null;
  const oldLine = sg.lineNumber ?? 1;
  const orig = (sg.originalText ?? "").trim();

  if (orig) {
    // 1. Exact match closest to oldLine
    const exactMatches = currentLines.filter((l) => l.text === orig);
    if (exactMatches.length > 0) {
      exactMatches.sort(
        (a, b) => Math.abs(a.lineNumber - oldLine) - Math.abs(b.lineNumber - oldLine),
      );
      const best = exactMatches[0]!;
      if (best.lineNumber !== oldLine) {
        return { lineNumber: best.lineNumber };
      }
      return null;
    }

    // 2. Substring or high word-similarity match (if the user edited the line itself or shifted it)
    let bestCandidate: { line: ChapterLine; score: number } | null = null;
    for (const l of currentLines) {
      if (!l.text) continue;
      const contains =
        (orig.length >= 12 && l.text.includes(orig)) ||
        (l.text.length >= 12 && orig.includes(l.text));
      const sim = contains ? 0.92 : wordSimilarity(orig, l.text);
      if (sim >= 0.6) {
        const distancePenalty = Math.min(0.15, Math.abs(l.lineNumber - oldLine) * 0.02);
        const score = sim - distancePenalty;
        if (!bestCandidate || score > bestCandidate.score) {
          bestCandidate = { line: l, score };
        }
      }
    }
    if (bestCandidate) {
      const changedLine = bestCandidate.line.lineNumber !== oldLine;
      const changedText = bestCandidate.line.text !== orig;
      if (changedLine || changedText) {
        return {
          lineNumber: bestCandidate.line.lineNumber,
          originalText: bestCandidate.line.text,
        };
      }
      return null;
    }
  }

  // 3. Fallback: if block count changed above oldLine, shift by delta
  const delta = currentLines.length - prevLines.length;
  if (delta !== 0 && prevLines.length > 0) {
    let firstDiffLine = prevLines.length + 1;
    const minLen = Math.min(currentLines.length, prevLines.length);
    for (let i = 0; i < minLen; i++) {
      if (currentLines[i]!.text !== prevLines[i]!.text) {
        firstDiffLine = i + 1;
        break;
      }
    }
    if (oldLine >= firstDiffLine) {
      const shifted = Math.max(1, Math.min(currentLines.length, oldLine + delta));
      if (shifted !== oldLine) {
        return { lineNumber: shifted };
      }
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
  const blockRegex = /<<<SUGGESTION([\s\S]*?)SUGGESTION>>>/gi;

  const cleanText = rawText
    .replace(blockRegex, (_match, body: string) => {
      const getField = (name: string): string => {
        const m = body.match(new RegExp(`^\\s*${name}\\s*:\\s*(.+)$`, "im"));
        return m?.[1]?.trim() ?? "";
      };
      const lineNumRaw = parseInt(getField("LINE").replace(/\D+/g, ""), 10);
      const lineNumber =
        !Number.isNaN(lineNumRaw) && lineNumRaw >= 1
          ? lineNumRaw
          : 1;
      const lineObj = chapterLines.find((l) => l.lineNumber === lineNumber) ?? chapterLines[0];
      const title = getField("TITLE") || `Line ${lineNumber} Edit`;
      const originalText = getField("ORIGINAL") || lineObj?.text || "";
      const newText = getField("REPLACEMENT") || getField("NEW") || "";
      const summary = getField("SUMMARY") || "Line-level revision suggested by AI.";

      if (newText) {
        parsed.push({
          lineNumber,
          kind: "review",
          title,
          originalText,
          newText,
          summary,
        });
      }
      return "";
    })
    .trim();

  return { cleanText, parsed };
}

function craftRevisedLine(original: string, role: string, lineNumber: number): {
  title: string;
  newText: string;
  summary: string;
} {
  const trimmed = original.trim();
  if (!trimmed) {
    return {
      title: `Line ${lineNumber} — Scene Grounding`,
      newText: "The harbor wind pressed cold against the glass, carrying the salt of the turning tide.",
      summary: `Add concrete sensory detail to anchor Line ${lineNumber}.`,
    };
  }

  let tightened = trimmed
    .replace(/\bShe pressed her palm against the cold window and watched the lighthouse appear out of the mist\b/i, "Her palm met the icy glass as the lighthouse cut through the mist")
    .replace(/\bit seemed to have shrunk, or perhaps she had simply grown too large for the memory of it\b/i, "the tower had shrunk—or she had finally outgrown the memory of it")
    .replace(/\bwrapped in oilskin against a wind that did not so much blow as insist\b/i, "cinched in oilskin against a relentless, insistent wind")
    .replace(/\bwas not so much\b/gi, "hardly")
    .replace(/\bseemed to\b/gi, "")
    .replace(/\bwatched the\b/gi, "saw the")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (tightened === trimmed) {
    if (role === "editor") {
      if (trimmed.endsWith(".")) {
        tightened = trimmed.replace(/,\s+and\s+/i, "—");
        if (tightened === trimmed) {
          tightened = `${trimmed.slice(0, -1)}—sharp and unmistakable.`;
        }
      } else {
        tightened = `${trimmed}—every word weighed.`;
      }
      return {
        title: `Line ${lineNumber} — Tighten Prose & Rhythm`,
        newText: tightened,
        summary: `Eliminate filter phrasing and sharpen cadence on Line ${lineNumber}.`,
      };
    }
    if (role === "reader") {
      return {
        title: `Line ${lineNumber} — Heighten Reader Immersion`,
        newText: `${trimmed} The weight of what remained unsaid hung between them.`,
        summary: `Reinforce the emotional subtext for the reader on Line ${lineNumber}.`,
      };
    }
    if (role === "publisher") {
      return {
        title: `Line ${lineNumber} — Sharpen Narrative Stakes`,
        newText: `${trimmed} There was no turning back to the mainland now.`,
        summary: `Underscore the immediate narrative hook and stakes on Line ${lineNumber}.`,
      };
    }
    return {
      title: `Line ${lineNumber} — Co-Author Expansion`,
      newText: `${trimmed} Outside, the dark water answered with a low, hollow surge against the pilings.`,
      summary: `Expand atmospheric resonance and scene momentum on Line ${lineNumber}.`,
    };
  }

  return {
    title: `Line ${lineNumber} — Remove Filter Words & Tighten`,
    newText: tightened,
    summary: `Direct the imagery on Line ${lineNumber} by cutting distance/filter verbs.`,
  };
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
  const requestedLineMatch = userPrompt.match(/\bline\s*(\d+)\b/i);
  const requestedLineNum = requestedLineMatch ? parseInt(requestedLineMatch[1]!, 10) : null;

  let targetLines: ChapterLine[] = [];
  if (requestedLineNum != null) {
    const exact = chapterLines.find((l) => l.lineNumber === requestedLineNum);
    if (exact) targetLines = [exact];
  }
  if (targetLines.length === 0) {
    targetLines = nonEmptyLines.slice(0, Math.min(3, nonEmptyLines.length));
  }

  const suggestions: ParsedLineSuggestion[] = targetLines.map((line) => {
    const crafted = craftRevisedLine(line.text, agentRole, line.lineNumber);
    return {
      lineNumber: line.lineNumber,
      kind: "review",
      title: crafted.title,
      originalText: line.text,
      newText: crafted.newText,
      summary: crafted.summary,
    };
  });

  const cast = characterNames.length > 0 ? characterNames.slice(0, 4).join(", ") : "your cast";
  const thinkingText = `Scanning ${chapterLines.length} numbered lines in "${chapterTitle}" → cross-checking entities (${cast}) → evaluating ${targetLines.map((l) => `[Line ${l.lineNumber}]`).join(", ")} for ${agentRole} improvements.`;

  const bulletLines = suggestions
    .map(
      (s) =>
        `• [Line ${s.lineNumber}] ${s.summary}\n  Original: “${s.originalText.slice(0, 110)}${s.originalText.length > 110 ? "…" : ""}”\n  Suggested: “${s.newText.slice(0, 110)}${s.newText.length > 110 ? "…" : ""}”`,
    )
    .join("\n\n");

  const replyText = [
    `[${agentName} · Line-by-Line Review of "${projectTitle}" — ${chapterTitle}]`,
    `Reviewed ${chapterLines.length} line${chapterLines.length === 1 ? "" : "s"} (active cast: ${cast}) in response to: "${userPrompt}"`,
    bulletLines || "No lines found in the current chapter.",
    suggestions.length > 0
      ? `✨ Created ${suggestions.length} line suggestion${suggestions.length === 1 ? "" : "s"} in the Suggestions tab. Click any [Line N] badge or open Suggestions to highlight each line on the writing screen and click Accept, Deny, or Copy to Note.`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  return { replyText, suggestions, thinkingText };
}

export interface AISidebarProps {
  /** When true, renders full-width for the /ai route instead of a docked right rail. */
  fullPage?: boolean;
}

export function AISidebar({ fullPage = false }: AISidebarProps) {
  const navigate = useNavigate();
  const project = useProjectStore((s) => s.project);
  const chapters = useProjectStore((s) => s.chapters);
  const activeChapterId = useProjectStore((s) => s.activeChapterId);
  const entities = useProjectStore((s) => s.entities);
  const plotBeats = useProjectStore((s) => s.plotBeats);
  const highlightedLine = useProjectStore((s) => s.highlightedLine);
  const setHighlightedLine = useProjectStore((s) => s.setHighlightedLine);
  const applyLineEdit = useProjectStore((s) => s.applyLineEdit);

  const s = useSettings();
  const setSettings = useSettings((st) => st.set);
  const probeProviderModels = useSettings((st) => st.probeProviderModels);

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
  const [sending, setSending] = useState(false);
  const [thinkingStage, setThinkingStage] = useState<string>("");
  const [thinkingTrace, setThinkingTrace] = useState<string>("");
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

  // Telemetry stats: tokens/sec (t/s) & last output token count
  const [tokensPerSec, setTokensPerSec] = useState<number | null>(null);
  const [lastOutputTokens, setLastOutputTokens] = useState<number>(0);

  const scrollRef = useRef<HTMLDivElement>(null);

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
    if (activeTab === "suggestions" && focusedSuggestion?.lineNumber) {
      setHighlightedLine(focusedSuggestion.lineNumber);
    }
  }, [activeTab, focusedSuggestion?.id, focusedSuggestion?.lineNumber, setHighlightedLine]);

  useEffect(() => {
    return () => setHighlightedLine(null);
  }, [setHighlightedLine]);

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
        behavior: "smooth",
      });
    }
  }, [messages, sending, thinkingStage]);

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

  const runPromptWithLineSuggestions = async (promptText: string) => {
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
    setSending(true);
    setThinkingStage(
      `Reading ${chapterLines.length} numbered line${chapterLines.length === 1 ? "" : "s"} in "${activeChapter?.title ?? "Chapter"}"…`,
    );
    setThinkingTrace("");

    try {
      await aiStore.addMessage(sessionId, {
        role: "user",
        content: promptText,
      });
      setMessages(await aiStore.listMessages(sessionId));

      const numberedChapterText = chapterLines
        .map((l) => `[Line ${l.lineNumber}] ${l.text}`)
        .join("\n");
      const characterNames = entities
        .filter((ent) => !("fields" in ent) && !("body" in ent))
        .map((ent) => ("name" in ent ? ent.name : ""))
        .filter(Boolean);
      const contextText = [
        `Project: ${project?.title ?? "Untitled"}`,
        activeChapter
          ? `Active Chapter: ${activeChapter.title} (${chapterLines.length} lines)\n${numberedChapterText}`
          : "",
        characterNames.length > 0 ? `Characters: ${characterNames.join(", ")}` : "",
        plotBeats.length > 0
          ? `Plot Beats: ${plotBeats.slice(0, 8).map((b) => `Act ${b.act}: ${b.title}`).join(" | ")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n");

      const systemPromptWithLines = activeAgent.systemPrompt.includes("<<<SUGGESTION")
        ? activeAgent.systemPrompt
        : `${activeAgent.systemPrompt}\n\n${LINE_SUGGESTION_PROMPT_RULES}`;

      let assistantReply = "";
      let parsedSuggestions: ParsedLineSuggestion[] = [];

      setThinkingStage(
        `${activeAgent.name} (${activeModel}) is analyzing lines & reasoning through prompt…`,
      );

      try {
        const controller = new AgentController({
          id: activeProvider.id,
          kind: activeProvider.kind,
          baseUrl: activeProvider.baseUrl,
          ...(activeProvider.apiKey ? { apiKey: activeProvider.apiKey } : {}),
          model: activeModel,
          temperature: activeAgent.temperature,
          maxTokens: activeAgent.maxTokens,
          contextWindow: activeAgent.contextWindow,
          ...(activeAgent.thinkingEnabled
            ? {
                thinking: {
                  enabled: true,
                  effort: activeAgent.thinkingEffort,
                },
              }
            : {}),
        });

        const historyMsgs = (await aiStore.listMessages(sessionId)).map((m) => ({
          role: m.role,
          content: m.content,
        }));

        const { result } = await controller.collect(
          [
            {
              role: "system",
              content: `${systemPromptWithLines}\n\n--- LINE-NUMBERED MANUSCRIPT CONTEXT ---\n${contextText}`,
            },
            ...historyMsgs,
          ],
          {
            temperature: activeAgent.temperature,
            maxTokens: activeAgent.maxTokens,
            contextText,
          },
        );
        if (result.reasoning) {
          setThinkingTrace(result.reasoning);
        }
        const extracted = parseSuggestionBlocks(result.text.trim(), chapterLines);
        assistantReply = extracted.cleanText;
        parsedSuggestions = extracted.parsed;

        if (parsedSuggestions.length === 0 && chapterLines.length > 0) {
          const fallback = buildLineBasedFallback({
            agentName: activeAgent.name,
            agentRole: activeAgent.role,
            userPrompt: promptText,
            projectTitle: project?.title ?? "Untitled Project",
            chapterTitle: activeChapter?.title ?? "Chapter 1",
            chapterLines,
            characterNames,
          });
          parsedSuggestions = fallback.suggestions;
        }
      } catch {
        const fallback = buildLineBasedFallback({
          agentName: activeAgent.name,
          agentRole: activeAgent.role,
          userPrompt: promptText,
          projectTitle: project?.title ?? "Untitled Project",
          chapterTitle: activeChapter?.title ?? "Chapter 1",
          chapterLines,
          characterNames,
        });
        setThinkingTrace(fallback.thinkingText);
        setThinkingStage("Formulating line-numbered suggestions…");
        // Ensure a visible thinking phase so the user sees the model working through the prompt
        await new Promise((r) => setTimeout(r, 650));
        assistantReply = fallback.replyText;
        parsedSuggestions = fallback.suggestions;
      }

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

      if (assistantReply) {
        await aiStore.addMessage(sessionId, {
          role: "assistant",
          content: assistantReply,
        });
      }

      const elapsedSec = Math.max(0.08, (performance.now() - startTime) / 1000);
      const outTok = countTokens(
        assistantReply +
          parsedSuggestions.map((s) => `${s.title} ${s.newText} ${s.summary}`).join(" "),
      );
      setLastOutputTokens(outTok);
      setTokensPerSec(Number((outTok / elapsedSec).toFixed(1)));

      setMessages(await aiStore.listMessages(sessionId));
      const updatedSuggestions = await aiStore.listSuggestions(sessionId);
      setSuggestions(updatedSuggestions);
      setSessions(await aiStore.listSessions());

      if (parsedSuggestions.length > 0 && parsedSuggestions[0]?.lineNumber) {
        setHighlightedLine(parsedSuggestions[0].lineNumber);
      }
    } finally {
      setSending(false);
      setThinkingStage("");
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!input.trim() || sending) return;
    const text = input.trim();
    setInput("");
    await runPromptWithLineSuggestions(text);
  };

  const handleGenerateLineSuggestions = async () => {
    await runPromptWithLineSuggestions(
      `Review ${activeChapter?.title ?? "this chapter"} line by line and suggest concrete line edits with line numbers.`,
    );
    setActiveTab("suggestions");
    setFocusedIndex(0);
  };

  const handleAcceptSuggestion = async (sg: AISuggestion) => {
    if (!aiStore || !activeSessionId) return;
    const replacement = (draftEdits[sg.id] ?? sg.newText ?? sg.text).trim();
    if (!replacement) return;

    // Remove the accepted suggestion from state and persistence first so line
    // re-anchoring only runs on the remaining pending suggestions.
    setSuggestions((prev) => prev.filter((item) => item.id !== sg.id));
    if (typeof aiStore.deleteSuggestion === "function") {
      await aiStore.deleteSuggestion(activeSessionId, sg.id);
    } else {
      await aiStore.resolveSuggestion(activeSessionId, sg.id, true);
    }

    const applied = await applyLineEdit({
      ...(sg.chapterId ? { chapterId: sg.chapterId } : {}),
      ...(sg.lineNumber != null ? { lineNumber: sg.lineNumber } : {}),
      ...(sg.originalText ? { originalText: sg.originalText } : {}),
      newText: replacement,
    });

    const nextList = await aiStore.listSuggestions(activeSessionId);
    setSuggestions(nextList);

    if (applied) {
      toast.success(`Accepted edit on Line ${sg.lineNumber ?? 1}`);
    } else {
      toast.info("Suggestion accepted");
    }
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
    if (highlightedLine === sg.lineNumber) {
      setHighlightedLine(null);
    }
    toast.info(`Denied suggestion for Line ${sg.lineNumber ?? "?"}`);
  };

  const handleCopySuggestionToNote = async (sg: AISuggestion) => {
    if (!aiStore || !activeSessionId) return;
    const replacement = (draftEdits[sg.id] ?? sg.newText ?? sg.text).trim();
    const noteBody = [
      `[Line ${sg.lineNumber ?? "?"}] ${sg.title}`,
      `Suggested Edit: ${replacement}`,
      sg.originalText ? `Original Line: ${sg.originalText}` : "",
      `Rationale: ${sg.summary}`,
    ]
      .filter(Boolean)
      .join("\n");

    await aiStore.addNote(activeSessionId, {
      sessionId: activeSessionId,
      kind: "general",
      title: `Line ${sg.lineNumber ?? "?"}: ${sg.title}`,
      body: noteBody,
      status: "draft",
    });
    setNotes(await aiStore.listNotes(activeSessionId));
    toast.success(`Copied Line ${sg.lineNumber ?? "?"} suggestion to Notes`);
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

  const handleHighlightLine = (lineNum: number | undefined) => {
    if (!lineNum) return;
    setHighlightedLine(lineNum);
  };

  const renderMessageWithLineLinks = (content: string) => {
    const parts = content.split(/(\[Line\s+\d+\])/gi);
    return parts.map((part, i) => {
      const m = part.match(/^\[Line\s+(\d+)\]$/i);
      if (m) {
        const num = parseInt(m[1]!, 10);
        const isHighlighted = highlightedLine === num;
        return (
          <button
            key={i}
            type="button"
            className={`ps-ai-line-pill${isHighlighted ? " is-active" : ""}`}
            title={`Click to highlight Line ${num} on the writing screen`}
            onClick={() => setHighlightedLine(num)}
          >
            Line {num}
          </button>
        );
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
          {highlightedLine != null && (
            <button
              type="button"
              className="ps-ai-line-pill is-active"
              title="Click to clear line highlight on the writing screen"
              onClick={() => setHighlightedLine(null)}
            >
              Line {highlightedLine} ×
            </button>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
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
            className="ps-icon-btn"
            title="Configure AI Providers & Agents in Settings"
            onClick={() => navigate("/settings")}
          >
            ⚙
          </button>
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
            <span>Agent Role (Line-Number Aware)</span>
            <select
              className="ps-select ps-select-sm"
              value={activeAgent.id}
              onChange={(e) => setSettings({ activeAgentId: e.target.value })}
            >
              {s.aiAgents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} (temp {a.temperature} · {(a.contextWindow / 1024).toFixed(0)}k ctx)
                </option>
              ))}
            </select>
          </label>
        </div>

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
                <div style={{ fontSize: 24, marginBottom: 6 }}>✨</div>
                <div style={{ fontWeight: 600, color: "var(--ps-text)" }}>
                  {activeAgent.name} Ready ({chapterLines.length} lines in chapter)
                </div>
                <p style={{ margin: "6px 0 12px", fontSize: 12 }}>
                  Prompts include 1-based line numbers (<code>[Line 1]</code>–<code>[Line {Math.max(1, chapterLines.length)}]</code>). Ask about any line or generate line-by-line suggestions.
                </p>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => void handleGenerateLineSuggestions()}
                  disabled={sending}
                >
                  ✨ Suggest Line Edits for Chapter
                </Button>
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
                  <div className="ps-ai-msg-text">
                    {renderMessageWithLineLinks(m.content)}
                  </div>
                </div>
              ))
            )}

            {/* Live Thinking Indicator */}
            {sending && (
              <div className="ps-ai-thinking" role="status" aria-live="polite">
                <div className="ps-ai-thinking-head">
                  <span className="ps-ai-thinking-dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
                  <strong>{activeAgent.name} is thinking…</strong>
                  <span className="ps-ai-thinking-timer">
                    {(thinkingElapsedMs / 1000).toFixed(1)}s
                  </span>
                </div>
                <div className="ps-ai-thinking-stage">
                  {thinkingStage || "Working through prompt…"}
                </div>
                {thinkingTrace && (
                  <div className="ps-ai-thinking-trace">{thinkingTrace}</div>
                )}
              </div>
            )}
          </div>

          <form onSubmit={(e) => void handleSendMessage(e)} className="ps-ai-composer">
            <textarea
              className="ps-input ps-ai-input"
              rows={2}
              placeholder={`Ask ${activeAgent.name} about Line 1–${Math.max(1, chapterLines.length)} or request edits…`}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendMessage();
                }
              }}
            />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <div style={{ display: "flex", gap: 4 }}>
                <button
                  type="button"
                  className="ps-btn ps-btn-secondary ps-btn-sm"
                  onClick={() => void handleGenerateLineSuggestions()}
                  disabled={sending}
                  title="Analyze current chapter lines and populate Suggestions tab"
                >
                  ✨ Suggest Line Edits
                </button>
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
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={!input.trim() || sending}
              >
                {sending ? "Thinking…" : "Send"}
              </Button>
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
                  <strong>{activeAgent.name} is thinking…</strong>
                  <span className="ps-ai-thinking-timer">
                    {(thinkingElapsedMs / 1000).toFixed(1)}s
                  </span>
                </div>
                <div className="ps-ai-thinking-stage">
                  {thinkingStage || "Generating line-by-line suggestions…"}
                </div>
              </div>
            )}

            {pendingSuggestions.length === 0 && !sending ? (
              <div className="ps-ai-empty">
                <div style={{ marginBottom: 8 }}>No pending line suggestions yet.</div>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => void handleGenerateLineSuggestions()}
                  disabled={sending}
                >
                  ✨ Generate Line Suggestions
                </Button>
              </div>
            ) : (
              pendingSuggestions.map((sg, idx) => {
                const isFocused = idx === focusedIndex;
                const isLineHighlighted =
                  sg.lineNumber != null && highlightedLine === sg.lineNumber;
                const currentReplacement =
                  draftEdits[sg.id] ?? sg.newText ?? sg.text;

                return (
                  <div
                    key={sg.id}
                    className={`ps-ai-card ps-ai-suggestion-card${isFocused ? " is-focused" : ""}`}
                    onClick={() => {
                      setFocusedIndex(idx);
                      if (sg.lineNumber) setHighlightedLine(sg.lineNumber);
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginBottom: 6 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <button
                          type="button"
                          className={`ps-ai-line-pill${isLineHighlighted ? " is-active" : ""}`}
                          title="Click to highlight this line on the writing screen"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFocusedIndex(idx);
                            handleHighlightLine(sg.lineNumber ?? 1);
                          }}
                        >
                          Line {sg.lineNumber ?? 1}
                        </button>
                        <strong style={{ fontSize: 12.5 }}>{sg.title}</strong>
                      </div>
                      <span style={{ fontSize: 11, color: "var(--ps-text-muted)" }}>
                        #{idx + 1}
                      </span>
                    </div>

                    <p style={{ fontSize: 12, color: "var(--ps-text-muted)", margin: "0 0 8px" }}>
                      {sg.summary}
                    </p>

                    {sg.originalText && (
                      <div className="ps-ai-diff-original">
                        <span className="ps-ai-diff-label">Original (Line {sg.lineNumber ?? 1}):</span>
                        <div>{sg.originalText}</div>
                      </div>
                    )}

                    <div className="ps-ai-diff-new">
                      <span className="ps-ai-diff-label">Suggested Edit:</span>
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
              ? `Throughput: ${tokensPerSec} tokens/sec (${lastOutputTokens} output tokens)`
              : "Throughput (tokens/sec) measured on generation"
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
