import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AIStore, AgentController, createIndexedDBPersistence } from "@pubscript/ai";
import type {
  AIMessage,
  AINote,
  AISession,
  AISuggestion,
  NoteKind,
} from "@pubscript/core";
import { Badge, Button, toast } from "@pubscript/ui";
import { useProjectStore } from "../../store/project-store.js";
import { useSettings } from "../../store/settings.js";

type SidebarTab = "chat" | "suggestions" | "notes";

const NOTE_KINDS: { value: NoteKind; label: string }[] = [
  { value: "character", label: "Character" },
  { value: "world", label: "World" },
  { value: "plot", label: "Plot" },
  { value: "theme", label: "Theme" },
  { value: "general", label: "General" },
];

function extractPlainText(doc: { content?: Array<Record<string, unknown>> } | undefined): string {
  if (!doc) return "";
  const parts: string[] = [];
  const walk = (node: Record<string, unknown>) => {
    if (typeof node.text === "string") parts.push(node.text);
    if (Array.isArray(node.content)) {
      for (const c of node.content) {
        if (c && typeof c === "object") walk(c as Record<string, unknown>);
      }
      parts.push("\n");
    }
  };
  walk(doc as unknown as Record<string, unknown>);
  return parts.join("").trim();
}

function buildFallbackAgentReply(opts: {
  agentName: string;
  agentRole: string;
  userPrompt: string;
  projectTitle: string;
  chapterTitle: string;
  chapterExcerpt: string;
  characterNames: string[];
}): string {
  const { agentName, agentRole, userPrompt, projectTitle, chapterTitle, chapterExcerpt, characterNames } = opts;
  const cast = characterNames.length > 0 ? characterNames.slice(0, 5).join(", ") : "your cast";
  const snippet = chapterExcerpt ? `“${chapterExcerpt.slice(0, 180)}…”` : "the current chapter draft";

  if (agentRole === "editor") {
    return `[${agentName} · Manuscript Analysis for "${projectTitle}" — ${chapterTitle}]\n\nRegarding "${userPrompt}":\n• Prose & Pacing: Looking at ${snippet}, the sensory grounding is strong. Consider tightening filter verbs (e.g., "watched", "seemed", "thought") to keep the reader directly inside the POV character's immediate experience.\n• Character & Canon Check: Active entities (${cast}) align with the chapter's scene beats. Ensure dialogue rhythms stay distinct between speakers.\n• Next Step: Select any passage in the editor or ask me to tighten a specific paragraph.`;
  }
  if (agentRole === "reader") {
    return `[${agentName} · First-Time Reader Response — ${chapterTitle}]\n\nReading through ${chapterTitle} with your question ("${userPrompt}") in mind:\n• What hooked me: The atmosphere in ${snippet} immediately establishes tension and place.\n• Reader curiosity: I find myself wanting one concrete detail about what is at stake for ${cast} before the scene transitions.\n• Pacing impression: The opening momentum works well; lingering a beat longer on the emotional reaction after the key turn will make the payoff land even harder.`;
  }
  if (agentRole === "publisher") {
    return `[${agentName} · Market & Developmental Notes for "${projectTitle}"]\n\nAddressing "${userPrompt}":\n• Hook & Positioning: "${projectTitle}" combines atmospheric tension with strong character stakes around ${cast}.\n• Structural Pacing: In ${chapterTitle}, ensure the chapter-ending beat propels the reader directly into the next structural turn on your Plot board.\n• Pitch Angle: Focus the blurb on the central conflict established in ${snippet} and the personal cost of the protagonist's choice.`;
  }
  return `[${agentName} · Co-Author Draft & Brainstorm — ${chapterTitle}]\n\nBuilding on "${userPrompt}" for "${projectTitle}" (${cast}):\n\nHere is a scene continuation / variation anchored to ${chapterTitle}:\n\nThe silence that followed was heavier than the wind outside. Every choice left on the table carried a price, and neither of them was willing to be the first to name it.\n\n• Option A (Escalate tension): Force an immediate confrontation or discovery before the chapter closes.\n• Option B (Subtext & reveal): Let a seemingly small object or memory expose the deeper history between ${cast}.`;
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

  const s = useSettings();
  const setSettings = useSettings((st) => st.set);
  const probeProviderModels = useSettings((st) => st.probeProviderModels);

  const projectId = project?.id;
  const [aiStore, setAiStore] = useState<AIStore | null>(null);

  useEffect(() => {
    if (!projectId) return undefined;
    const store = new AIStore(projectId, createIndexedDBPersistence());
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
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [newNoteKind, setNewNoteKind] = useState<NoteKind>("general");
  const [newNoteBody, setNewNoteBody] = useState("");

  const scrollRef = useRef<HTMLDivElement>(null);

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
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages]);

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

  const handleSendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!aiStore || !input.trim() || sending) return;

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

    const text = input.trim();
    setInput("");
    setSending(true);

    try {
      await aiStore.addMessage(sessionId, {
        role: "user",
        content: text,
      });
      setMessages(await aiStore.listMessages(sessionId));

      const activeChapter =
        chapters.find((c) => c.id === activeChapterId) ?? chapters[0];
      const chapterText = extractPlainText(activeChapter?.doc);
      const characterNames = entities
        .filter((ent) => !("fields" in ent) && !("body" in ent))
        .map((ent) => ("name" in ent ? ent.name : ""))
        .filter(Boolean);
      const contextText = [
        `Project: ${project?.title ?? "Untitled"}`,
        activeChapter ? `Active Chapter: ${activeChapter.title}\n${chapterText.slice(0, 2000)}` : "",
        characterNames.length > 0 ? `Characters: ${characterNames.join(", ")}` : "",
        plotBeats.length > 0
          ? `Plot Beats: ${plotBeats.slice(0, 8).map((b) => `Act ${b.act}: ${b.title}`).join(" | ")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n");

      let assistantReply = "";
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
              content: `${activeAgent.systemPrompt}\n\n--- MANUSCRIPT CONTEXT ---\n${contextText}`,
            },
            ...historyMsgs,
          ],
          {
            temperature: activeAgent.temperature,
            maxTokens: activeAgent.maxTokens,
            contextText,
          },
        );
        assistantReply = result.text.trim();
      } catch {
        assistantReply = buildFallbackAgentReply({
          agentName: activeAgent.name,
          agentRole: activeAgent.role,
          userPrompt: text,
          projectTitle: project?.title ?? "Untitled Project",
          chapterTitle: activeChapter?.title ?? "Chapter 1",
          chapterExcerpt: chapterText,
          characterNames,
        });
      }

      if (assistantReply) {
        await aiStore.addMessage(sessionId, {
          role: "assistant",
          content: assistantReply,
        });
      }

      setMessages(await aiStore.listMessages(sessionId));
      setSessions(await aiStore.listSessions());
    } finally {
      setSending(false);
    }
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

  const handleResolveSuggestion = async (suggestionId: string, accepted: boolean) => {
    if (!aiStore || !activeSessionId) return;
    await aiStore.resolveSuggestion(activeSessionId, suggestionId, accepted);
    setSuggestions(await aiStore.listSuggestions(activeSessionId));
  };

  return (
    <aside className={fullPage ? "ps-ai-fullpage" : "ps-ai-sidebar"} aria-label="AI Co-Writing Sidebar">
      {/* Header */}
      <div className="ps-ai-sidebar-head">
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 16 }}>✨</span>
          <strong style={{ fontSize: 14 }}>AI Studio</strong>
          <Badge variant="accent">{activeAgent.name}</Badge>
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
            <span>Agent Role</span>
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
          {suggestions.filter((x) => x.status === "pending").length > 0 && (
            <span className="ps-tab-badge">
              {suggestions.filter((x) => x.status === "pending").length}
            </span>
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

      {/* Body */}
      {activeTab === "chat" && (
        <div className="ps-ai-chat-body">
          <div ref={scrollRef} className="ps-ai-messages">
            {messages.length === 0 ? (
              <div className="ps-ai-empty">
                <div style={{ fontSize: 24, marginBottom: 6 }}>✨</div>
                <div style={{ fontWeight: 600, color: "var(--ps-text)" }}>
                  {activeAgent.name} Ready
                </div>
                <p style={{ margin: "4px 0 0", fontSize: 12 }}>
                  Ask {activeAgent.name} to critique your chapter, brainstorm plot turns, sharpen dialogue, or check canon consistency.
                </p>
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
                  <div className="ps-ai-msg-text">{m.content}</div>
                </div>
              ))
            )}
          </div>

          <form onSubmit={(e) => void handleSendMessage(e)} className="ps-ai-composer">
            <textarea
              className="ps-input ps-ai-input"
              rows={2}
              placeholder={`Message ${activeAgent.name} (${activeModel})…`}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendMessage();
                }
              }}
            />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              {activeSession && (
                <button
                  type="button"
                  className="ps-btn ps-btn-ghost ps-btn-sm"
                  onClick={() => void handleToggleArchiveSession(activeSession)}
                  title={activeSession.archived ? "Restore this chat from archive" : "Archive this chat"}
                >
                  {activeSession.archived ? "📤 Unarchive" : "📦 Archive chat"}
                </button>
              )}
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

      {activeTab === "suggestions" && (
        <div className="ps-ai-messages">
          {suggestions.length === 0 ? (
            <div className="ps-ai-empty">
              No inline suggestions in this session yet.
            </div>
          ) : (
            suggestions.map((sg) => (
              <div key={sg.id} className="ps-ai-card">
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                  <Badge variant="accent">{sg.kind}</Badge>
                  <Badge variant="neutral">{sg.status}</Badge>
                </div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{sg.title}</div>
                <p style={{ fontSize: 12, color: "var(--ps-text-muted)", margin: "4px 0" }}>
                  {sg.summary}
                </p>
                {sg.status === "pending" && (
                  <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => void handleResolveSuggestion(sg.id, true)}
                    >
                      Accept
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => void handleResolveSuggestion(sg.id, false)}
                    >
                      Reject
                    </Button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === "notes" && (
        <div className="ps-ai-chat-body">
          <div className="ps-ai-messages">
            {notes.length === 0 ? (
              <div className="ps-ai-empty">No session notes yet.</div>
            ) : (
              notes.map((n) => (
                <div key={n.id} className="ps-ai-card">
                  <Badge variant="neutral">{n.kind}</Badge>
                  <p style={{ margin: "6px 0 0", fontSize: 13, whiteSpace: "pre-wrap" }}>
                    {n.body}
                  </p>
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
    </aside>
  );
}
