import { create } from "zustand";
import {
  applyColorOverrides,
  applyDensity,
  applyFontSettings,
  applyTheme,
  THEME_TOKENS,
  type ThemeId,
} from "@pubscript/ui";
import {
  discoverLocalProviders,
  type CraftResource,
  type ProviderKind,
  type ThinkingEffort,
} from "@pubscript/ai";
import { createUlid } from "@pubscript/core";
import type { AutoEntityTarget } from "../features/ai/auto-entity.js";
import { shouldPreferHostProxy } from "../features/ai/host-routing.js";

export type Density = "compact" | "comfortable";
export type IndentStyle = "none" | "minimal" | "standard" | "deep";
export type UIPreset = "simple" | "standard" | "advanced";

export const UI_PRESET_TOOLBAR_ITEMS: Record<UIPreset, ToolbarItemId[]> = {
  simple: [
    "undo",
    "redo",
    "paragraph",
    "bold",
    "italic",
    "underline",
    "bulletList",
    "blockquote",
    "sceneBreak",
  ],
  standard: [
    "undo",
    "redo",
    "paragraph",
    "fontFamily",
    "fontSize",
    "bold",
    "italic",
    "underline",
    "strike",
    "alignLeft",
    "alignCenter",
    "alignJustify",
    "bulletList",
    "orderedList",
    "blockquote",
    "indentation",
    "lineSpacing",
    "sceneBreak",
    "footnote",
  ],
  advanced: [
    "undo",
    "redo",
    "paragraph",
    "fontFamily",
    "fontSize",
    "bold",
    "italic",
    "underline",
    "strike",
    "highlight",
    "superscript",
    "subscript",
    "textColor",
    "clearFormatting",
    "alignLeft",
    "alignCenter",
    "alignRight",
    "alignJustify",
    "bulletList",
    "orderedList",
    "blockquote",
    "indentation",
    "lineSpacing",
    "pageWidth",
    "sceneBreak",
    "footnote",
    "lineNumbers",
  ],
};

export interface AIContextOptions {
  includeChapter: boolean;
  includeAllChapters: boolean;
  includeEntities: boolean;
  includePlotBeats: boolean;
  includeCraftRag: boolean;
}

export const DEFAULT_AI_CONTEXT_OPTIONS: AIContextOptions = {
  includeChapter: true,
  includeAllChapters: false,
  includeEntities: true,
  includePlotBeats: true,
  includeCraftRag: true,
};

export const DEFAULT_AUTO_ENTITY_TARGETS: AutoEntityTarget[] = [
  "character",
  "location",
  "faction",
  "item",
  "glossary",
  "plot",
  "timeline",
  "whiteboard",
];

export type ToolbarItemId =
  | "paragraph"
  | "fontFamily"
  | "fontSize"
  | "bold"
  | "italic"
  | "underline"
  | "strike"
  | "highlight"
  | "superscript"
  | "subscript"
  | "textColor"
  | "clearFormatting"
  | "alignLeft"
  | "alignCenter"
  | "alignRight"
  | "alignJustify"
  | "bulletList"
  | "orderedList"
  | "blockquote"
  | "indentation"
  | "lineSpacing"
  | "pageWidth"
  | "sceneBreak"
  | "footnote"
  | "undo"
  | "redo"
  | "lineNumbers";

export interface ToolbarCatalogItem {
  id: ToolbarItemId;
  label: string;
  group: "Typography" | "Character" | "Alignment & Lists" | "Layout & Insert" | "History & View";
  defaultEnabled: boolean;
}

export const TOOLBAR_CATALOG: ToolbarCatalogItem[] = [
  { id: "paragraph", label: "Paragraph / Heading Style", group: "Typography", defaultEnabled: true },
  { id: "fontFamily", label: "Font Family", group: "Typography", defaultEnabled: true },
  { id: "fontSize", label: "Font Size", group: "Typography", defaultEnabled: true },
  { id: "bold", label: "Bold", group: "Character", defaultEnabled: true },
  { id: "italic", label: "Italics", group: "Character", defaultEnabled: true },
  { id: "underline", label: "Underline", group: "Character", defaultEnabled: true },
  { id: "strike", label: "Strikethrough", group: "Character", defaultEnabled: false },
  { id: "highlight", label: "Highlight", group: "Character", defaultEnabled: false },
  { id: "superscript", label: "Superscript", group: "Character", defaultEnabled: false },
  { id: "subscript", label: "Subscript", group: "Character", defaultEnabled: false },
  { id: "textColor", label: "Text Color", group: "Character", defaultEnabled: false },
  { id: "clearFormatting", label: "Clear Formatting", group: "Character", defaultEnabled: false },
  { id: "alignLeft", label: "Left Justification", group: "Alignment & Lists", defaultEnabled: true },
  { id: "alignCenter", label: "Center Justification", group: "Alignment & Lists", defaultEnabled: true },
  { id: "alignRight", label: "Right Justification", group: "Alignment & Lists", defaultEnabled: true },
  { id: "alignJustify", label: "Wrap / Full Justification", group: "Alignment & Lists", defaultEnabled: true },
  { id: "bulletList", label: "Bullet List", group: "Alignment & Lists", defaultEnabled: true },
  { id: "orderedList", label: "Numbered List", group: "Alignment & Lists", defaultEnabled: true },
  { id: "blockquote", label: "Blockquote", group: "Alignment & Lists", defaultEnabled: false },
  { id: "sceneBreak", label: "Page / Scene Break", group: "Layout & Insert", defaultEnabled: true },
  { id: "footnote", label: "Footnote", group: "Layout & Insert", defaultEnabled: true },
  { id: "indentation", label: "Indentation (Minimal / Standard / Deep)", group: "Layout & Insert", defaultEnabled: false },
  { id: "lineSpacing", label: "Line Spacing", group: "Layout & Insert", defaultEnabled: false },
  { id: "pageWidth", label: "Page / Column Width", group: "Layout & Insert", defaultEnabled: false },
  { id: "undo", label: "Undo", group: "History & View", defaultEnabled: false },
  { id: "redo", label: "Redo", group: "History & View", defaultEnabled: false },
  { id: "lineNumbers", label: "Paragraph Numbers", group: "History & View", defaultEnabled: false },
];

export const DEFAULT_TOOLBAR_ITEMS: ToolbarItemId[] = TOOLBAR_CATALOG.filter(
  (item) => item.defaultEnabled,
).map((item) => item.id);

export function applyIndentPreset(indentStyle: IndentStyle): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.indentPreset = indentStyle;
}

/** Body typeface identifier for the writing column. */
export type FontFamily =
  | "serif"
  | "eb-garamond"
  | "cormorant"
  | "crimson"
  | "libre-baskerville"
  | "baskerville"
  | "palatino"
  | "book-antiqua"
  | "source-serif"
  | "merriweather"
  | "lora"
  | "literata"
  | "spectral"
  | "pt-serif"
  | "ibm-plex-serif"
  | "times"
  | "cambria"
  | "playfair"
  | "cinzel"
  | "sans"
  | "inter"
  | "ibm-plex-sans"
  | "open-sans"
  | "nunito"
  | "space-grotesk"
  | "gill-sans"
  | "optima"
  | "trebuchet"
  | "verdana"
  | "mono"
  | "jetbrains-mono"
  | "fira-code"
  | "ibm-plex-mono"
  | "courier-new";

export interface FontOption {
  value: FontFamily;
  label: string;
  category: "Serif" | "Sans-Serif" | "Monospace" | "Display";
  css: string;
}

export const FONT_FAMILIES: FontOption[] = [
  // Classic & Literary Serifs
  { value: "serif", label: "Georgia", category: "Serif", css: 'Georgia, "Times New Roman", serif' },
  { value: "eb-garamond", label: "EB Garamond", category: "Serif", css: '"EB Garamond", Garamond, Georgia, serif' },
  { value: "cormorant", label: "Cormorant Garamond", category: "Serif", css: '"Cormorant Garamond", Garamond, Georgia, serif' },
  { value: "crimson", label: "Crimson Text", category: "Serif", css: '"Crimson Text", Georgia, serif' },
  { value: "libre-baskerville", label: "Libre Baskerville", category: "Serif", css: '"Libre Baskerville", Baskerville, Georgia, serif' },
  { value: "baskerville", label: "Baskerville", category: "Serif", css: 'Baskerville, "Baskerville Old Face", "Hoefler Text", Garamond, serif' },
  { value: "palatino", label: "Palatino Linotype", category: "Serif", css: '"Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif' },
  { value: "book-antiqua", label: "Book Antiqua", category: "Serif", css: '"Book Antiqua", Palatino, Georgia, serif' },
  { value: "source-serif", label: "Source Serif 4", category: "Serif", css: '"Source Serif 4", Charter, Georgia, serif' },
  { value: "literata", label: "Literata", category: "Serif", css: '"Literata", Georgia, serif' },
  { value: "lora", label: "Lora", category: "Serif", css: '"Lora", Georgia, serif' },
  { value: "merriweather", label: "Merriweather", category: "Serif", css: '"Merriweather", Georgia, serif' },
  { value: "spectral", label: "Spectral", category: "Serif", css: '"Spectral", Georgia, serif' },
  { value: "pt-serif", label: "PT Serif", category: "Serif", css: '"PT Serif", Georgia, serif' },
  { value: "ibm-plex-serif", label: "IBM Plex Serif", category: "Serif", css: '"IBM Plex Serif", Georgia, serif' },
  { value: "cambria", label: "Cambria", category: "Serif", css: 'Cambria, Georgia, serif' },
  { value: "times", label: "Times New Roman", category: "Serif", css: '"Times New Roman", Times, serif' },

  // Display Serifs
  { value: "playfair", label: "Playfair Display", category: "Display", css: '"Playfair Display", Georgia, serif' },
  { value: "cinzel", label: "Cinzel", category: "Display", css: '"Cinzel", Georgia, serif' },

  // Sans-Serif
  { value: "sans", label: "System Sans", category: "Sans-Serif", css: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif' },
  { value: "inter", label: "Inter", category: "Sans-Serif", css: '"Inter", -apple-system, BlinkMacSystemFont, sans-serif' },
  { value: "ibm-plex-sans", label: "IBM Plex Sans", category: "Sans-Serif", css: '"IBM Plex Sans", -apple-system, sans-serif' },
  { value: "open-sans", label: "Open Sans", category: "Sans-Serif", css: '"Open Sans", -apple-system, sans-serif' },
  { value: "nunito", label: "Nunito", category: "Sans-Serif", css: '"Nunito", -apple-system, sans-serif' },
  { value: "space-grotesk", label: "Space Grotesk", category: "Sans-Serif", css: '"Space Grotesk", -apple-system, sans-serif' },
  { value: "gill-sans", label: "Gill Sans", category: "Sans-Serif", css: '"Gill Sans", "Gill Sans MT", Calibri, sans-serif' },
  { value: "optima", label: "Optima", category: "Sans-Serif", css: 'Optima, Candara, "Noto Sans", sans-serif' },
  { value: "trebuchet", label: "Trebuchet MS", category: "Sans-Serif", css: '"Trebuchet MS", Helvetica, sans-serif' },
  { value: "verdana", label: "Verdana", category: "Sans-Serif", css: 'Verdana, Geneva, sans-serif' },

  // Monospace & Manuscript
  { value: "courier-new", label: "Courier New (Manuscript)", category: "Monospace", css: '"Courier New", Courier, monospace' },
  { value: "jetbrains-mono", label: "JetBrains Mono", category: "Monospace", css: '"JetBrains Mono", monospace' },
  { value: "fira-code", label: "Fira Code", category: "Monospace", css: '"Fira Code", monospace' },
  { value: "ibm-plex-mono", label: "IBM Plex Mono", category: "Monospace", css: '"IBM Plex Mono", monospace' },
  { value: "mono", label: "System Monospace", category: "Monospace", css: '"SFMono-Regular", ui-monospace, "Cascadia Code", Consolas, monospace' },
];

/** Resolve a stored font-family enum to its CSS font-family string. */
export function fontFamilyCss(value: FontFamily): string {
  const found = FONT_FAMILIES.find((f) => f.value === value);
  return found?.css ?? FONT_FAMILIES[0]!.css;
}

export type GrammarProvider = "local" | "languagetool";

export interface AIProviderSetting {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  apiKey: string;
  defaultModel: string;
  models: string[];
  /** When enabled, shows the image attachment button & paste/drop support in the AI sidebar. */
  visionEnabled?: boolean;
}

export interface AIAgentConfig {
  id: string;
  name: string;
  role: "editor" | "reader" | "publisher" | "co-author" | "auto-entity" | "custom";
  temperature: number;
  contextWindow: number;
  maxTokens: number;
  thinkingEnabled: boolean;
  thinkingEffort: ThinkingEffort;
  systemPrompt: string;
}

export const DEFAULT_AI_PROVIDERS: AIProviderSetting[] = [
  {
    id: "ollama-local",
    name: "Ollama (Local)",
    kind: "openai-compatible",
    baseUrl: "http://localhost:11434/v1",
    apiKey: "",
    defaultModel: "llama3.2",
    models: ["llama3.2", "qwen2.5:7b", "mistral", "deepseek-r1:8b", "gemma2:9b"],
  },
  {
    id: "llamacpp-local",
    name: "llama.cpp / LM Studio (Local)",
    kind: "openai-compatible",
    baseUrl: "http://localhost:1234/v1",
    apiKey: "",
    defaultModel: "local-model",
    models: ["local-model", "qwen2.5-coder", "llama-3.1-8b-instruct"],
  },
  {
    id: "openai",
    name: "OpenAI",
    kind: "openai-compatible",
    baseUrl: "https://api.openai.com/v1",
    apiKey: "",
    defaultModel: "gpt-4o",
    models: ["gpt-4o", "gpt-4o-mini", "o3-mini"],
  },
  {
    id: "anthropic",
    name: "Anthropic Claude",
    kind: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    apiKey: "",
    defaultModel: "claude-3-7-sonnet-latest",
    models: ["claude-3-7-sonnet-latest", "claude-3-5-haiku-latest"],
  },
  {
    id: "google",
    name: "Google Gemini",
    kind: "google",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    apiKey: "",
    defaultModel: "gemini-2.5-pro",
    models: ["gemini-2.5-pro", "gemini-2.5-flash"],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    kind: "openrouter",
    baseUrl: "https://openrouter.ai/api/v1",
    apiKey: "",
    defaultModel: "anthropic/claude-3.7-sonnet",
    models: [
      "anthropic/claude-3.7-sonnet",
      "openai/gpt-4o",
      "google/gemini-2.5-pro",
      "deepseek/deepseek-r1",
    ],
  },
];

export const MARKDOWN_RESPONSE_FORMAT_RULES =
  "UNIFORM RESPONSE FORMAT (MARKDOWN): Always format your conversational reply in clean, scannable GitHub-Flavored Markdown so responses stay consistent across models. Use `###` headings for sections (e.g. `### Overview`, `### Key Notes`), concise paragraphs, bulleted or numbered lists, `**bold**` for key terms, `*italics*` for emphasis/titles, and `>` blockquotes for short excerpts. Never wrap your entire reply in a code fence and never emit raw HTML tags.";

export const LINE_SUGGESTION_PROMPT_RULES =
  "IMPORTANT GRANULAR TEXT-ANCHORED PROTOCOL: Anchor every suggested edit to the EXACT verbatim phrase, clause, or single sentence from the manuscript—never rely on line numbers and never replace an entire multi-sentence paragraph at once. Quote the exact target phrase in double quotes (e.g. \"left the mainland before dawn\") in your discussion so the author can click it to highlight that exact phrase in the editor. At the end of your reply, emit 3 to 6 granular suggestion blocks targeting specific phrases, clauses, or sentences in this exact format so the author can step through and click Accept, Deny, or Copy to Note without affecting surrounding sentences:\n<<<SUGGESTION\nTITLE: <short granular edit label, e.g. Sharpen verb phrase / Cut filter word>\nORIGINAL: <exact verbatim phrase, clause, or single sentence copied character-for-character from the chapter>\nREPLACEMENT: <revised text that replaces ONLY the ORIGINAL span>\nSUMMARY: <1-sentence editorial rationale>\nSUGGESTION>>>";

export const DEFAULT_AI_AGENTS: AIAgentConfig[] = [
  {
    id: "editor",
    name: "Editor",
    role: "editor",
    temperature: 0.3,
    contextWindow: 32768,
    maxTokens: 2048,
    thinkingEnabled: false,
    thinkingEffort: "medium",
    systemPrompt: `You are the PubScript Line Editor. Tighten prose at the phrase and clause level, eliminate filter words, sharpen verbs and dialogue tags, improve sentence rhythm, and verify consistency against character and world sheets while preserving the author's voice.\n\n${LINE_SUGGESTION_PROMPT_RULES}`,
  },
  {
    id: "reader",
    name: "Reader",
    role: "reader",
    temperature: 0.6,
    contextWindow: 32768,
    maxTokens: 2048,
    thinkingEnabled: false,
    thinkingEffort: "medium",
    systemPrompt: `You are an honest, attentive first-time reader. Report what felt vivid, where your attention drifted, what was confusing, what was telegraphed too early, and what emotional beats paid off by quoting exact phrases from the chapter.\n\n${LINE_SUGGESTION_PROMPT_RULES}`,
  },
  {
    id: "publisher",
    name: "Publisher",
    role: "publisher",
    temperature: 0.5,
    contextWindow: 32768,
    maxTokens: 2048,
    thinkingEnabled: false,
    thinkingEffort: "medium",
    systemPrompt: `You are a literary Publisher and developmental strategist. Evaluate commercial hook, genre pacing, comparable titles (comps), blurb/pitch angles, audience expectations, and structural stakes across acts, quoting exact phrases and sentences.\n\n${LINE_SUGGESTION_PROMPT_RULES}`,
  },
  {
    id: "co-author",
    name: "Co-Author",
    role: "co-author",
    temperature: 0.8,
    contextWindow: 65536,
    maxTokens: 4096,
    thinkingEnabled: true,
    thinkingEffort: "medium",
    systemPrompt: `You are a collaborative Co-Author with full knowledge of the manuscript's characters, world-building, and plot beats. Brainstorm plot turns, propose surgical phrase and sentence revisions in the author's established voice, and expand world lore as granular adoptable suggestions.\n\n${LINE_SUGGESTION_PROMPT_RULES}`,
  },
  {
    id: "auto-entity",
    name: "Auto-Entity",
    role: "auto-entity",
    temperature: 0.25,
    contextWindow: 65536,
    maxTokens: 3072,
    thinkingEnabled: false,
    thinkingEffort: "medium",
    systemPrompt:
      "You are the PubScript Auto-Entity Archivist. Scan the active manuscript to identify unlisted characters, locations, factions, items, glossary terms, plot beats, timeline events, and whiteboard cards—and detect newly developed details for existing entries. Propose structured additions or revisions for each selected scope without altering the manuscript prose.",
  },
];

export interface AppSettings {
  theme: ThemeId;
  accentColor: string;
  textColor: string;
  density: Density;
  fontFamily: FontFamily;
  fontSize: number;
  leading: number;
  measure: number;
  indentStyle: IndentStyle;
  toolbarItems: ToolbarItemId[];
  showLineNumbers: boolean;
  wordCountGoal: number;
  autoSave: boolean;
  focusMode: boolean;
  projectDirectory: string;
  // Navigation & AI Sidebars
  navCollapsed: boolean;
  aiSidebarOpen: boolean;
  aiSidebarWidth: number;
  // Spell & grammar (Chunk #7)
  enableSpellcheck: boolean;
  enableGrammarCheck: boolean;
  spellcheckLanguage: string;
  grammarProvider: GrammarProvider;
  grammarServerUrl: string;
  grammarApiKey: string;
  // AI Providers & Agents
  aiProviders: AIProviderSetting[];
  activeProviderId: string;
  activeModel: string;
  aiAgents: AIAgentConfig[];
  activeAgentId: string;
  // Writing Craft Local RAG
  enableCraftRag: boolean;
  customCraftResources: CraftResource[];
  disabledCraftResourceIds: string[];
  // AI Studio Context Selector & Auto-Entity Targets
  aiContextOptions: AIContextOptions;
  autoEntityTargets: AutoEntityTarget[];
  // UI Complexity Preset (Issue #15)
  uiPreset: UIPreset;
  // Local / Self-Hosted Server & Startup Settings
  serverEnabled: boolean;
  serverHost: string;
  allowedHosts: string;
  webPort: number;
  serverPort: number;
  serverStartOnBoot: boolean;
  // Host Settings & File Sync (Issue #14, #20, #23)
  shareHostSettingsToClients: boolean;
  syncHostSettingsOnClient: boolean;
  keepHostAISettings: boolean;
  keepFilesOnHost: boolean;
  hostAllowLocalAI: boolean;
  hostAllowLocalFiles: boolean;
  hostRuntimeMode: "desktop" | "docker" | "web";
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "ink",
  accentColor: "#7c8bf5",
  textColor: "",
  density: "comfortable",
  fontFamily: "serif",
  fontSize: 16,
  leading: 1.7,
  measure: 720,
  indentStyle: "standard",
  toolbarItems: DEFAULT_TOOLBAR_ITEMS,
  showLineNumbers: false,
  wordCountGoal: 80_000,
  autoSave: true,
  focusMode: false,
  projectDirectory: "~/Documents/PubScript",
  navCollapsed: false,
  aiSidebarOpen: false,
  aiSidebarWidth: 370,
  // Spell & grammar (Chunk #7)
  enableSpellcheck: true,
  enableGrammarCheck: false,
  spellcheckLanguage: "en_US",
  grammarProvider: "local",
  grammarServerUrl: "",
  grammarApiKey: "",
  // AI Providers & Agents
  aiProviders: DEFAULT_AI_PROVIDERS,
  activeProviderId: DEFAULT_AI_PROVIDERS[0]!.id,
  activeModel: DEFAULT_AI_PROVIDERS[0]!.defaultModel,
  aiAgents: DEFAULT_AI_AGENTS,
  activeAgentId: DEFAULT_AI_AGENTS[0]!.id,
  // Writing Craft Local RAG
  enableCraftRag: true,
  customCraftResources: [],
  disabledCraftResourceIds: [],
  // AI Studio Context Selector & Auto-Entity Targets
  aiContextOptions: DEFAULT_AI_CONTEXT_OPTIONS,
  autoEntityTargets: DEFAULT_AUTO_ENTITY_TARGETS,
  // UI Complexity Preset (Issue #15)
  uiPreset: "standard",
  // Local / Self-Hosted Server & Startup Settings
  serverEnabled: true,
  serverHost: "127.0.0.1",
  allowedHosts: "localhost, 127.0.0.1",
  webPort: 5173,
  serverPort: 8081,
  serverStartOnBoot: false,
  // Host Settings & File Sync (Issue #14, #20, #23)
  shareHostSettingsToClients: true,
  syncHostSettingsOnClient: true,
  keepHostAISettings: true,
  keepFilesOnHost: true,
  hostAllowLocalAI: false,
  hostAllowLocalFiles: false,
  hostRuntimeMode: "web",
};

const STORAGE_KEY = "pubscript.settings.v1";

function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const rawAgents =
      Array.isArray(parsed.aiAgents) && parsed.aiAgents.length > 0
        ? parsed.aiAgents
        : DEFAULT_AI_AGENTS;
    // Upgrade any stored built-in agent whose prompt predates the granular text-anchored protocol,
    // and ensure the built-in Auto-Entity agent is available for existing installations.
    const aiAgents = rawAgents.map((agent) => {
      const def = DEFAULT_AI_AGENTS.find((d) => d.id === agent.id);
      if (
        def &&
        def.role !== "auto-entity" &&
        !agent.systemPrompt.includes("GRANULAR TEXT-ANCHORED PROTOCOL")
      ) {
        return { ...agent, systemPrompt: def.systemPrompt };
      }
      return agent;
    });
    if (!aiAgents.some((a) => a.role === "auto-entity" || a.id === "auto-entity")) {
      const autoDef = DEFAULT_AI_AGENTS.find((d) => d.id === "auto-entity");
      if (autoDef) aiAgents.push(autoDef);
    }
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      indentStyle:
        parsed.indentStyle === "none" ||
        parsed.indentStyle === "minimal" ||
        parsed.indentStyle === "standard" ||
        parsed.indentStyle === "deep"
          ? parsed.indentStyle
          : DEFAULT_SETTINGS.indentStyle,
      toolbarItems: Array.isArray(parsed.toolbarItems)
        ? parsed.toolbarItems
        : DEFAULT_TOOLBAR_ITEMS,
      aiProviders:
        Array.isArray(parsed.aiProviders) && parsed.aiProviders.length > 0
          ? parsed.aiProviders
          : DEFAULT_AI_PROVIDERS,
      aiAgents,
      enableCraftRag:
        typeof parsed.enableCraftRag === "boolean"
          ? parsed.enableCraftRag
          : DEFAULT_SETTINGS.enableCraftRag,
      customCraftResources: Array.isArray(parsed.customCraftResources)
        ? parsed.customCraftResources
        : [],
      disabledCraftResourceIds: Array.isArray(parsed.disabledCraftResourceIds)
        ? parsed.disabledCraftResourceIds.filter((id): id is string => typeof id === "string")
        : [],
      aiContextOptions: {
        includeChapter:
          typeof parsed.aiContextOptions?.includeChapter === "boolean"
            ? parsed.aiContextOptions.includeChapter
            : DEFAULT_AI_CONTEXT_OPTIONS.includeChapter,
        includeAllChapters:
          typeof parsed.aiContextOptions?.includeAllChapters === "boolean"
            ? parsed.aiContextOptions.includeAllChapters
            : DEFAULT_AI_CONTEXT_OPTIONS.includeAllChapters,
        includeEntities:
          typeof parsed.aiContextOptions?.includeEntities === "boolean"
            ? parsed.aiContextOptions.includeEntities
            : DEFAULT_AI_CONTEXT_OPTIONS.includeEntities,
        includePlotBeats:
          typeof parsed.aiContextOptions?.includePlotBeats === "boolean"
            ? parsed.aiContextOptions.includePlotBeats
            : DEFAULT_AI_CONTEXT_OPTIONS.includePlotBeats,
        includeCraftRag:
          typeof parsed.aiContextOptions?.includeCraftRag === "boolean"
            ? parsed.aiContextOptions.includeCraftRag
            : DEFAULT_AI_CONTEXT_OPTIONS.includeCraftRag,
      },
      autoEntityTargets:
        Array.isArray(parsed.autoEntityTargets) && parsed.autoEntityTargets.length > 0
          ? parsed.autoEntityTargets
          : DEFAULT_AUTO_ENTITY_TARGETS,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function extractHostGeneralSettings(st: AppSettings): Record<string, unknown> {
  return {
    theme: st.theme,
    accentColor: st.accentColor,
    textColor: st.textColor,
    density: st.density,
    fontFamily: st.fontFamily,
    fontSize: st.fontSize,
    leading: st.leading,
    measure: st.measure,
    indentStyle: st.indentStyle,
    toolbarItems: st.toolbarItems,
    showLineNumbers: st.showLineNumbers,
    wordCountGoal: st.wordCountGoal,
    autoSave: st.autoSave,
    projectDirectory: st.projectDirectory,
    uiPreset: st.uiPreset,
    enableSpellcheck: st.enableSpellcheck,
    enableGrammarCheck: st.enableGrammarCheck,
    spellcheckLanguage: st.spellcheckLanguage,
    grammarProvider: st.grammarProvider,
    grammarServerUrl: st.grammarServerUrl,
    grammarApiKey: st.grammarApiKey,
    keepFilesOnHost: st.keepFilesOnHost,
  };
}

export function extractHostAISettings(st: AppSettings): Record<string, unknown> {
  return {
    aiProviders: st.aiProviders,
    activeProviderId: st.activeProviderId,
    activeModel: st.activeModel,
    aiAgents: st.aiAgents,
    activeAgentId: st.activeAgentId,
    enableCraftRag: st.enableCraftRag,
    customCraftResources: st.customCraftResources,
    disabledCraftResourceIds: st.disabledCraftResourceIds,
    aiContextOptions: st.aiContextOptions,
    autoEntityTargets: st.autoEntityTargets,
  };
}

export interface SettingsStore extends AppSettings {
  set: (patch: Partial<AppSettings>) => void;
  setTheme: (theme: ThemeId) => void;
  setUIPreset: (preset: UIPreset) => void;
  applyHostSettingsSnapshot: (opts: {
    general?: Record<string, unknown> | null;
    ai?: Record<string, unknown> | null;
    applyGeneral: boolean;
    applyAI: boolean;
  }) => boolean;
  updateProvider: (id: string, patch: Partial<AIProviderSetting>) => void;
  addProvider: (provider: Omit<AIProviderSetting, "id">) => AIProviderSetting;
  deleteProvider: (id: string) => void;
  updateAgent: (id: string, patch: Partial<AIAgentConfig>) => void;
  addAgent: (agent: Omit<AIAgentConfig, "id">) => AIAgentConfig;
  deleteAgent: (id: string) => void;
  addCraftResource: (resource: Omit<CraftResource, "id" | "custom">) => CraftResource;
  deleteCraftResource: (id: string) => void;
  toggleCraftResource: (id: string) => void;
  setCraftResourceGroupEnabled: (ids: string[], enabled: boolean) => void;
  probeProviderModels: (providerId?: string) => Promise<string[]>;
  reset: () => void;
}

export const useSettings = create<SettingsStore>((set, get) => {
  const initial = loadSettings();
  applyTheme(initial.theme);
  applyColorOverrides({
    accentColor: initial.accentColor,
    textColor: initial.textColor,
  });
  applyDensity(initial.density);
  applyIndentPreset(initial.indentStyle);
  applyFontSettings({
    size: initial.fontSize,
    leading: initial.leading,
    measure: initial.measure,
    family: fontFamilyCss(initial.fontFamily),
  });

  return {
    ...initial,
    set: (patch) => {
      const next = { ...get(), ...patch };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      if (patch.theme != null) {
        applyTheme(next.theme);
      }
      if (patch.theme != null || patch.accentColor != null || patch.textColor != null) {
        applyColorOverrides({
          accentColor: next.accentColor,
          textColor: next.textColor,
        });
      }
      if (patch.density != null) {
        applyDensity(next.density);
      }
      if (patch.indentStyle != null) {
        applyIndentPreset(next.indentStyle);
      }
      if (
        patch.fontSize != null ||
        patch.leading != null ||
        patch.measure != null ||
        patch.fontFamily != null
      ) {
        applyFontSettings({
          size: next.fontSize,
          leading: next.leading,
          measure: next.measure,
          family: fontFamilyCss(next.fontFamily),
        });
      }
      set(next);
    },
    setTheme: (theme) => {
      applyTheme(theme);
      const themeDefaultAccent = THEME_TOKENS[theme]?.css["--ps-accent"] ?? "#7c8bf5";
      get().set({ theme, accentColor: themeDefaultAccent, textColor: "" });
    },
    setUIPreset: (preset) => {
      get().set({
        uiPreset: preset,
        toolbarItems: [...UI_PRESET_TOOLBAR_ITEMS[preset]],
      });
    },
    applyHostSettingsSnapshot: ({ general, ai, applyGeneral, applyAI }) => {
      const patch: Partial<AppSettings> = {};
      if (applyGeneral && general && typeof general === "object") {
        const g = general as Partial<AppSettings>;
        if (typeof g.theme === "string") patch.theme = g.theme;
        if (typeof g.accentColor === "string") patch.accentColor = g.accentColor;
        if (typeof g.textColor === "string") patch.textColor = g.textColor;
        if (g.density === "compact" || g.density === "comfortable") patch.density = g.density;
        if (typeof g.fontFamily === "string") patch.fontFamily = g.fontFamily;
        if (typeof g.fontSize === "number") patch.fontSize = g.fontSize;
        if (typeof g.leading === "number") patch.leading = g.leading;
        if (typeof g.measure === "number") patch.measure = g.measure;
        if (
          g.indentStyle === "none" ||
          g.indentStyle === "minimal" ||
          g.indentStyle === "standard" ||
          g.indentStyle === "deep"
        ) {
          patch.indentStyle = g.indentStyle;
        }
        if (Array.isArray(g.toolbarItems)) patch.toolbarItems = g.toolbarItems;
        if (typeof g.showLineNumbers === "boolean") patch.showLineNumbers = g.showLineNumbers;
        if (typeof g.wordCountGoal === "number") patch.wordCountGoal = g.wordCountGoal;
        if (typeof g.autoSave === "boolean") patch.autoSave = g.autoSave;
        if (typeof g.projectDirectory === "string") patch.projectDirectory = g.projectDirectory;
        if (g.uiPreset === "simple" || g.uiPreset === "standard" || g.uiPreset === "advanced") {
          patch.uiPreset = g.uiPreset;
        }
        if (typeof g.enableSpellcheck === "boolean") patch.enableSpellcheck = g.enableSpellcheck;
        if (typeof g.enableGrammarCheck === "boolean") patch.enableGrammarCheck = g.enableGrammarCheck;
        if (typeof g.spellcheckLanguage === "string") patch.spellcheckLanguage = g.spellcheckLanguage;
        if (typeof g.grammarProvider === "string") patch.grammarProvider = g.grammarProvider;
        if (typeof g.grammarServerUrl === "string") patch.grammarServerUrl = g.grammarServerUrl;
        if (typeof g.grammarApiKey === "string") patch.grammarApiKey = g.grammarApiKey;
        if (typeof g.keepFilesOnHost === "boolean") patch.keepFilesOnHost = g.keepFilesOnHost;
      }
      if (applyAI && ai && typeof ai === "object") {
        const a = ai as Partial<AppSettings>;
        if (Array.isArray(a.aiProviders) && a.aiProviders.length > 0) {
          patch.aiProviders = a.aiProviders;
        }
        if (typeof a.activeProviderId === "string") patch.activeProviderId = a.activeProviderId;
        if (typeof a.activeModel === "string") patch.activeModel = a.activeModel;
        if (Array.isArray(a.aiAgents) && a.aiAgents.length > 0) {
          patch.aiAgents = a.aiAgents;
        }
        if (typeof a.activeAgentId === "string") patch.activeAgentId = a.activeAgentId;
        if (typeof a.enableCraftRag === "boolean") patch.enableCraftRag = a.enableCraftRag;
        if (Array.isArray(a.customCraftResources)) patch.customCraftResources = a.customCraftResources;
        if (Array.isArray(a.disabledCraftResourceIds)) {
          patch.disabledCraftResourceIds = a.disabledCraftResourceIds;
        }
        if (a.aiContextOptions && typeof a.aiContextOptions === "object") {
          patch.aiContextOptions = a.aiContextOptions;
        }
        if (Array.isArray(a.autoEntityTargets) && a.autoEntityTargets.length > 0) {
          patch.autoEntityTargets = a.autoEntityTargets;
        }
      }
      if (Object.keys(patch).length === 0) return false;
      get().set(patch);
      return true;
    },
    updateProvider: (id, patch) => {
      const nextProviders = get().aiProviders.map((p) =>
        p.id === id ? { ...p, ...patch } : p,
      );
      get().set({ aiProviders: nextProviders });
    },
    addProvider: (input) => {
      const created: AIProviderSetting = {
        ...input,
        id: `prov-${createUlid().slice(-8).toLowerCase()}`,
      };
      const nextProviders = [...get().aiProviders, created];
      get().set({
        aiProviders: nextProviders,
        activeProviderId: created.id,
        activeModel: created.defaultModel,
      });
      return created;
    },
    deleteProvider: (id) => {
      const remaining = get().aiProviders.filter((p) => p.id !== id);
      if (remaining.length === 0) return;
      const nextActive =
        get().activeProviderId === id ? remaining[0]! : remaining.find((p) => p.id === get().activeProviderId) ?? remaining[0]!;
      get().set({
        aiProviders: remaining,
        activeProviderId: nextActive.id,
        activeModel: nextActive.defaultModel,
      });
    },
    updateAgent: (id, patch) => {
      const nextAgents = get().aiAgents.map((a) =>
        a.id === id ? { ...a, ...patch } : a,
      );
      get().set({ aiAgents: nextAgents });
    },
    addAgent: (input) => {
      const created: AIAgentConfig = {
        ...input,
        id: `agent-${createUlid().slice(-8).toLowerCase()}`,
      };
      const nextAgents = [...get().aiAgents, created];
      get().set({ aiAgents: nextAgents, activeAgentId: created.id });
      return created;
    },
    deleteAgent: (id) => {
      const remaining = get().aiAgents.filter((a) => a.id !== id);
      if (remaining.length === 0) return;
      const nextActiveId =
        get().activeAgentId === id ? remaining[0]!.id : get().activeAgentId;
      get().set({ aiAgents: remaining, activeAgentId: nextActiveId });
    },
    addCraftResource: (input) => {
      const created: CraftResource = {
        ...input,
        id: `craft-${createUlid().slice(-8).toLowerCase()}`,
        custom: true,
      };
      get().set({
        customCraftResources: [created, ...get().customCraftResources],
      });
      return created;
    },
    deleteCraftResource: (id) => {
      get().set({
        customCraftResources: get().customCraftResources.filter((r) => r.id !== id),
        disabledCraftResourceIds: get().disabledCraftResourceIds.filter((d) => d !== id),
      });
    },
    toggleCraftResource: (id) => {
      const current = get().disabledCraftResourceIds;
      const isDisabled = current.includes(id);
      get().set({
        disabledCraftResourceIds: isDisabled
          ? current.filter((d) => d !== id)
          : [...current, id],
      });
    },
    setCraftResourceGroupEnabled: (ids, enabled) => {
      const current = new Set(get().disabledCraftResourceIds);
      for (const id of ids) {
        if (enabled) current.delete(id);
        else current.add(id);
      }
      get().set({ disabledCraftResourceIds: [...current] });
    },
    probeProviderModels: async (providerId) => {
      const state = get();
      const targetId = providerId ?? state.activeProviderId;
      const provider = state.aiProviders.find((p) => p.id === targetId);
      if (!provider) return [];

      const foundModels = new Set<string>(provider.models);
      // When the provider lives on the host machine / LAN (unreachable from a
      // remote browser), skip the direct probe and go straight to the host proxy.
      const preferHostProxy = shouldPreferHostProxy(provider.baseUrl ?? "");
      let needsHostProxy = preferHostProxy;
      if (!preferHostProxy) {
        try {
          const base = provider.baseUrl.replace(/\/+$/, "");
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 1800);
          try {
            const headers: Record<string, string> = {};
            if (provider.apiKey) {
              headers.Authorization = `Bearer ${provider.apiKey}`;
            }
            const res = await fetch(`${base}/models`, {
              headers,
              signal: controller.signal,
            });
            if (res.ok) {
              const json = (await res.json()) as { data?: Array<{ id?: string }> };
              for (const item of json.data ?? []) {
                if (typeof item.id === "string" && item.id.trim()) {
                  foundModels.add(item.id.trim());
                }
              }
            }
          } finally {
            clearTimeout(timer);
          }
        } catch {
          /* endpoint unreachable directly from browser; try host proxy */
          needsHostProxy = true;
        }
      }

      if (needsHostProxy) {
        try {
          const authToken =
            typeof localStorage !== "undefined"
              ? localStorage.getItem("pubscript.auth.token")
              : null;
          const proxyRes = await fetch("/api/ai/models", {
            method: "POST",
            credentials: "include",
            headers: {
              "Content-Type": "application/json",
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
            body: JSON.stringify({
              baseUrl: provider.baseUrl,
              apiKey: provider.apiKey,
            }),
          });
          if (proxyRes.ok) {
            const proxyJson = (await proxyRes.json()) as { models?: string[] };
            for (const m of proxyJson.models ?? []) {
              if (typeof m === "string" && m.trim()) {
                foundModels.add(m.trim());
              }
            }
          }
        } catch {
          /* ignore */
        }
      }

      try {
        const localDetected = await discoverLocalProviders({ timeoutMs: 800 });
        for (const det of localDetected) {
          for (const m of det.models) {
            if (m.id) foundModels.add(m.id);
          }
        }
      } catch {
        /* ignore */
      }

      const list = [...foundModels];
      if (list.length > 0) {
        get().updateProvider(targetId, {
          models: list,
          defaultModel: provider.defaultModel || list[0]!,
        });
      }
      return list;
    },
    reset: () => {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        /* ignore */
      }
      applyTheme(DEFAULT_SETTINGS.theme);
      applyDensity(DEFAULT_SETTINGS.density);
      applyFontSettings({
        size: DEFAULT_SETTINGS.fontSize,
        leading: DEFAULT_SETTINGS.leading,
        measure: DEFAULT_SETTINGS.measure,
        family: fontFamilyCss(DEFAULT_SETTINGS.fontFamily),
      });
      set({ ...DEFAULT_SETTINGS });
    },
  };
});
