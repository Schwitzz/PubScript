import { BUILTIN_CRAFT_CATALOG } from "./catalog.js";
import type {
  CraftResource,
  CraftRetrievalOptions,
  CraftRetrievalResult,
} from "./types.js";

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "can", "do", "does",
  "for", "from", "get", "has", "have", "he", "her", "him", "his", "how", "i",
  "if", "in", "into", "is", "it", "its", "just", "like", "make", "me", "more",
  "my", "not", "of", "on", "or", "our", "out", "she", "so", "some", "that",
  "the", "their", "them", "then", "there", "these", "they", "this", "to", "too",
  "up", "us", "very", "was", "we", "were", "what", "when", "where", "which",
  "who", "why", "will", "with", "would", "you", "your", "chapter", "story",
  "book", "novel", "write", "writing", "help", "please", "give", "advice",
]);

/**
 * Domain-specific craft synonym expansion so colloquial author questions
 * (e.g. "my middle drags", "too wordy", "villain feels flat") match the right
 * craft entries without requiring an embedding model.
 */
const CRAFT_SYNONYMS: Record<string, string[]> = {
  wordy: ["concision", "tighten", "cutting", "verbs", "filter", "redundancy"],
  filter: ["concision", "show", "verbs", "line", "editing"],
  adverb: ["show", "dialogue", "verbs", "concision"],
  adverbs: ["show", "dialogue", "verbs", "concision"],
  tighten: ["concision", "line", "editing", "cutting", "verbs"],
  polish: ["line", "editing", "concision", "clarity", "rhythm", "revision"],
  edit: ["editing", "revision", "rewriting", "concision", "clarity"],
  editing: ["revision", "rewriting", "concision", "clarity", "line"],
  revise: ["revision", "rewriting", "editing", "triage"],
  rewrite: ["rewriting", "revision", "editing"],
  boring: ["pacing", "tension", "goal", "conflict", "stakes"],
  slow: ["pacing", "sequel", "tension", "cadence"],
  drag: ["pacing", "midpoint", "goal", "sequel", "second"],
  drags: ["pacing", "midpoint", "goal", "sequel", "second"],
  dragging: ["pacing", "midpoint", "goal", "sequel", "second"],
  middle: ["midpoint", "second", "try", "fail", "pacing"],
  sagging: ["midpoint", "pacing", "second", "subplots"],
  villain: ["antagonist", "conflict", "flaws", "motivation"],
  badguy: ["antagonist", "villain", "conflict"],
  hero: ["protagonist", "character", "arc", "flaws", "proactive"],
  mc: ["protagonist", "character", "arc", "pov"],
  flat: ["character", "flaws", "round", "stereotype", "motivation"],
  cardboard: ["character", "flaws", "stereotype", "subplots"],
  talking: ["dialogue", "blocking", "tags", "subtext"],
  conversation: ["dialogue", "subtext", "blocking", "conflict"],
  speech: ["dialogue", "voice", "cadence"],
  banter: ["dialogue", "subtext", "voice", "pacing"],
  lore: ["worldbuilding", "exposition", "infodump", "setting", "magic"],
  infodump: ["exposition", "worldbuilding", "viewpoint", "dialogue"],
  backstory: ["exposition", "character", "flaws", "dialogue"],
  magic: ["worldbuilding", "hard", "soft", "limitations", "escalation"],
  fantasy: ["worldbuilding", "magic", "genre", "tropes"],
  scifi: ["science", "fiction", "worldbuilding", "genre"],
  opening: ["openings", "hook", "first", "page", "cold", "inciting"],
  begin: ["openings", "hook", "first", "inciting"],
  start: ["openings", "hook", "first", "inciting"],
  hook: ["openings", "first", "page", "query", "promise"],
  ending: ["endings", "climax", "resolution", "payoff", "third"],
  finish: ["endings", "climax", "finishing", "routine"],
  perspective: ["pov", "viewpoint", "multiple", "head", "voice"],
  pov: ["viewpoint", "perspective", "multiple", "head", "voice"],
  headhopping: ["pov", "multiple", "head", "hopping"],
  tense: ["past", "present", "viewpoint", "pov"],
  blurb: ["query", "pitch", "hook", "comps", "publishing"],
  pitch: ["query", "agent", "proposal", "comps", "publishing"],
  agent: ["literary", "query", "publishing", "contracts", "comps"],
  publish: ["publishing", "traditional", "self", "indie", "agent", "query"],
  indie: ["self", "publishing", "kdp", "royalties"],
  comps: ["comp", "titles", "commercial", "query", "agent"],
  block: ["procrastination", "routine", "habits", "writer"],
  stuck: ["procrastination", "routine", "try", "fail", "goal", "midpoint"],
  rhythm: ["cadence", "variety", "sentence", "pacing", "prose"],
  flow: ["transitions", "clarity", "cohesion", "rhythm"],
  suspense: ["tension", "stakes", "thriller", "bomb"],
  stakes: ["tension", "climax", "conflict", "payoff"],
  outline: ["structure", "plotting", "plot", "beats", "outlining"],
  pantser: ["discovery", "outlining", "structure", "process"],
  plotter: ["outlining", "structure", "plotting"],
  describe: ["description", "show", "sensory", "specificity", "setting"],
  description: ["show", "sensory", "specificity", "setting", "blocking"],
};

export function isSafeCraftUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function normalizeToken(raw: string): string {
  let t = raw.toLowerCase().replace(/^['’]+|['’]+$/g, "");
  // Lightweight suffix normalization (no heavy stemmer dependency needed)
  if (t.length > 5 && t.endsWith("ing")) t = t.slice(0, -3);
  else if (t.length > 4 && t.endsWith("ies")) t = `${t.slice(0, -3)}y`;
  else if (t.length > 4 && t.endsWith("es")) t = t.slice(0, -2);
  else if (t.length > 4 && t.endsWith("ed")) t = t.slice(0, -2);
  else if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss")) t = t.slice(0, -1);
  return t;
}

function tokenize(text: string): string[] {
  const rawTokens = text
    .toLowerCase()
    .replace(/[^a-z0-9'-]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  const out: string[] = [];
  for (const raw of rawTokens) {
    if (STOP_WORDS.has(raw)) continue;
    const norm = normalizeToken(raw);
    if (norm.length >= 2 && !STOP_WORDS.has(norm)) {
      out.push(norm);
    }
  }
  return out;
}

function expandQueryTokens(query: string): Map<string, number> {
  const weights = new Map<string, number>();
  const rawWords = query
    .toLowerCase()
    .replace(/[^a-z0-9'-]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  for (const raw of rawWords) {
    if (STOP_WORDS.has(raw)) continue;
    const norm = normalizeToken(raw);
    if (norm.length >= 2 && !STOP_WORDS.has(norm)) {
      weights.set(norm, Math.max(weights.get(norm) ?? 0, 1.0));
    }
    const syns = CRAFT_SYNONYMS[raw] ?? CRAFT_SYNONYMS[norm];
    if (syns) {
      for (const s of syns) {
        const sn = normalizeToken(s);
        if (sn.length >= 2) {
          weights.set(sn, Math.max(weights.get(sn) ?? 0, 0.55));
        }
      }
    }
  }
  return weights;
}

/**
 * Retrieve the most relevant writing craft resources for a user query using
 * pure-TypeScript BM25 + synonym expansion + agent-role boosting.
 * Requires NO embedding model and runs in <2ms locally.
 */
export function retrieveCraftResources(
  query: string,
  options: CraftRetrievalOptions = {},
): CraftRetrievalResult[] {
  const {
    role,
    limit = 3,
    customResources = [],
    disabledResourceIds = [],
    minScore = 0.45,
  } = options;

  const trimmed = query.trim();
  if (!trimmed || limit <= 0) return [];

  const queryWeights = expandQueryTokens(trimmed);
  if (queryWeights.size === 0) return [];

  const disabledSet = new Set(disabledResourceIds);
  const allResources: CraftResource[] = [
    ...customResources.filter((r) => r && r.title && isSafeCraftUrl(r.url)),
    ...BUILTIN_CRAFT_CATALOG,
  ].filter((r) => !disabledSet.has(r.id));

  if (allResources.length === 0) return [];

  // Build weighted token frequencies per document
  const docs = allResources.map((resource) => {
    const tf = new Map<string, number>();
    const addTokens = (tokens: string[], weight: number) => {
      for (const t of tokens) {
        tf.set(t, (tf.get(t) ?? 0) + weight);
      }
    };
    addTokens(tokenize(resource.title), 3.0);
    addTokens(tokenize(resource.topics.join(" ")), 2.5);
    addTokens(tokenize(resource.creator), 1.2);
    addTokens(tokenize(resource.summary), 1.0);

    let length = 0;
    for (const v of tf.values()) length += v;
    return { resource, tf, length };
  });

  const N = docs.length;
  const avgLen =
    docs.reduce((sum, d) => sum + d.length, 0) / Math.max(1, N);

  // Document frequency for each query term
  const df = new Map<string, number>();
  for (const term of queryWeights.keys()) {
    let count = 0;
    for (const doc of docs) {
      if (doc.tf.has(term)) count += 1;
    }
    df.set(term, count);
  }

  const k1 = 1.4;
  const b = 0.65;
  const results: CraftRetrievalResult[] = [];

  for (const doc of docs) {
    let score = 0;
    const matchedTerms: string[] = [];

    for (const [term, qWeight] of queryWeights.entries()) {
      const freq = doc.tf.get(term);
      if (!freq) continue;
      const docFreq = df.get(term) ?? 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const tfNorm =
        (freq * (k1 + 1)) /
        (freq + k1 * (1 - b + b * (doc.length / Math.max(1, avgLen))));
      score += idf * tfNorm * qWeight;
      matchedTerms.push(term);
    }

    if (score <= 0) continue;

    // Gentle boost if resource aligns with active agent role
    if (role && doc.resource.roles.includes(role)) {
      score *= 1.22;
    }
    // Slight preference for user-curated custom resources when relevant
    if (doc.resource.custom) {
      score *= 1.15;
    }

    if (score >= minScore) {
      results.push({
        resource: doc.resource,
        score: Number(score.toFixed(3)),
        matchedTerms,
      });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, limit);
}

/**
 * Formats retrieved craft resources into a compact, token-efficient context
 * block that grounds local/cloud models with verified URLs and forbids URL
 * hallucination.
 */
export function formatCraftReferencesForPrompt(
  results: CraftRetrievalResult[],
): string {
  if (results.length === 0) return "";
  const lines = results.map(
    ({ resource }, idx) =>
      `${idx + 1}. [${resource.title}](${resource.url}) — ${resource.creator} (${resource.kind})\n   Key principle: ${resource.summary}`,
  );
  return [
    "VERIFIED WRITING CRAFT REFERENCES (Local Craft RAG):",
    "When offering general writing advice relevant to the author's question, you may naturally cite and hyperlink 1–2 of these verified resources using exact Markdown links `[Title](URL)`. NEVER invent, guess, or modify external URLs—only link URLs listed below:",
    ...lines,
  ].join("\n");
}
