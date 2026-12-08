export interface ExtractedCharacterPatch {
  name: string;
  role?: string;
  status?: string;
  bio?: string;
  appearance?: string;
  voice?: string;
  arc?: string;
  tags?: string[];
}

export const CHARACTER_SYNC_PROMPT_RULES = `CHARACTER AUTO-DISCOVERY:
If you notice a named character in the manuscript who is NOT yet listed in Existing Characters, OR significant newly developed details (appearance, voice, bio/backstory, arc, role, status) for an existing character, emit a block at the end of your reply:
<<<CHARACTER
NAME: Character Name
ROLE: protagonist | antagonist | supporting | minor | narrator
STATUS: active | inactive | dead | unseen
BIO: Concise summary of who they are, motivations, or new developments
APPEARANCE: Physical traits, clothing, or visual details from the text
VOICE: Speech patterns, cadence, dialect, or demeanor
ARC: Character goals, internal conflict, or growth
TAGS: comma, separated, traits
CHARACTER>>>
Omit any field that is not evidenced in the manuscript. Only emit blocks for real story characters (never places or objects).`;

/**
 * Parse `<<<CHARACTER ... CHARACTER>>>` blocks from an AI response, stripping
 * them from the displayed chat text.
 */
export function parseCharacterBlocks(rawText: string): {
  cleanText: string;
  characters: ExtractedCharacterPatch[];
} {
  const characters: ExtractedCharacterPatch[] = [];
  const seen = new Set<string>();

  const blockRegex = /<<<CHARACTER\b([\s\S]*?)(?:CHARACTER>>>|>>>)/gi;
  const cleanText = rawText
    .replace(blockRegex, (_match, body: string) => {
      const getField = (name: string): string => {
        const re = new RegExp(
          `^\\s*[*_]*${name}[*_]*\\s*:\\s*([\\s\\S]*?)(?=\\n\\s*[*_]*(?:NAME|ROLE|STATUS|BIO|APPEARANCE|VOICE|ARC|TAGS)[*_]*\\s*:|$)`,
          "im",
        );
        return (body.match(re)?.[1] ?? "").trim();
      };

      const name = getField("NAME").replace(/^["“'*]+|["”'*]+$/g, "").trim();
      if (!name) return "";
      const key = name.toLowerCase();
      if (seen.has(key)) return "";
      seen.add(key);

      const role = getField("ROLE");
      const status = getField("STATUS");
      const bio = getField("BIO");
      const appearance = getField("APPEARANCE");
      const voice = getField("VOICE");
      const arc = getField("ARC");
      const rawTags = getField("TAGS");
      const tags = rawTags
        ? rawTags
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean)
        : undefined;

      characters.push({
        name,
        ...(role ? { role } : {}),
        ...(status ? { status } : {}),
        ...(bio ? { bio } : {}),
        ...(appearance ? { appearance } : {}),
        ...(voice ? { voice } : {}),
        ...(arc ? { arc } : {}),
        ...(tags && tags.length > 0 ? { tags } : {}),
      });
      return "";
    })
    .trim();

  return { cleanText, characters };
}

const COMMON_NON_NAMES = new Set([
  "the", "a", "an", "and", "but", "or", "nor", "for", "yet", "so", "in", "on",
  "at", "to", "from", "by", "of", "with", "about", "against", "between", "into",
  "through", "during", "before", "after", "above", "below", "she", "he", "they",
  "we", "you", "it", "this", "that", "these", "those", "here", "there", "when",
  "where", "while", "what", "which", "who", "whom", "why", "how", "all", "some",
  "no", "nobody", "someone", "everyone", "nothing", "everything", "chapter",
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "january", "february", "march", "april", "may", "june", "july", "august",
  "september", "october", "november", "december", "north", "south", "east", "west",
  "island", "harbor", "lighthouse", "sea", "city", "town", "village", "house",
  "yes", "no", "well", "now", "then", "still", "perhaps", "maybe", "never", "always",
]);

/**
 * Deterministic fallback character detector used when no live LLM is reachable.
 * Scans narrative prose for proper names appearing in dialogue attribution or
 * repeated mid-sentence mentions.
 */
export function extractFallbackCharactersFromText(
  chapterText: string,
  existingNames: string[],
): ExtractedCharacterPatch[] {
  const existingSet = new Set(existingNames.map((n) => n.trim().toLowerCase()));
  const counts = new Map<string, number>();
  const evidence = new Map<string, string>();

  const sentences = chapterText.split(/(?<=[.!?])\s+|\n+/).filter(Boolean);
  for (const sentence of sentences) {
    // 1. Names tied to speech/action verbs (e.g. "said Tomas", "Mara asked")
    const verbPatterns = [
      /\b([A-Z][a-z]{2,18})\s+(?:said|asked|replied|whispered|muttered|shouted|laughed|smiled|frowned|nodded|sighed|turned|stepped|looked|pressed|watched|waited|spoke)\b/g,
      /\b(?:said|asked|replied|whispered|muttered|shouted)\s+([A-Z][a-z]{2,18})\b/g,
    ];
    for (const re of verbPatterns) {
      let m: RegExpExecArray | null;
      while ((m = re.exec(sentence)) !== null) {
        const candidate = m[1]!;
        if (COMMON_NON_NAMES.has(candidate.toLowerCase())) continue;
        counts.set(candidate, (counts.get(candidate) ?? 0) + 2);
        if (!evidence.has(candidate)) evidence.set(candidate, sentence.trim());
      }
    }

    // 2. Mid-sentence capitalized words (not at sentence start)
    const midRe = /(?<=[\s,;"'“‘—-])([A-Z][a-z]{2,18})\b/g;
    let mm: RegExpExecArray | null;
    while ((mm = midRe.exec(sentence.slice(1))) !== null) {
      const candidate = mm[1]!;
      if (COMMON_NON_NAMES.has(candidate.toLowerCase())) continue;
      counts.set(candidate, (counts.get(candidate) ?? 0) + 1);
      if (!evidence.has(candidate)) evidence.set(candidate, sentence.trim());
    }
  }

  const results: ExtractedCharacterPatch[] = [];
  for (const [name, score] of counts.entries()) {
    if (score < 2) continue;
    if (existingSet.has(name.toLowerCase())) continue;
    const snippet = evidence.get(name) ?? "";
    results.push({
      name,
      role: "supporting",
      status: "active",
      bio: snippet ? `Mentioned in manuscript: "${snippet.slice(0, 180)}"` : "Discovered in manuscript.",
      tags: ["auto-discovered"],
    });
  }
  return results.slice(0, 10);
}
