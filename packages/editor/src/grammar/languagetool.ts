/**
 * LanguageTool grammar-check engine.
 *
 * Thin client over the LanguageTool REST API (`/v2/check`). The public instance
 * at `https://api.languagetool.org` works without an API key but enforces rate
 * limits; a self-hosted instance can be supplied via {@link LanguageToolEngine.options}.
 */
import {
  parseGrammarResponse,
  type GrammarEngine,
  type GrammarError,
  type LTResponse,
} from "./grammar.js";

export interface LanguageToolEngineOptions {
  /** API base URL. Defaults to the public LanguageTool API. */
  baseUrl?: string;
  /** Optional API key (raises rate limits). */
  apiKey?: string;
  /** Per-request timeout in ms. Defaults to 8000. */
  timeout?: number;
}

const DEFAULT_BASE_URL = "https://api.languagetool.org";

/**
 * Grammar-check engine backed by the LanguageTool REST API.
 *
 * Requests are `application/x-www-form-urlencoded` POSTs to `/v2/check`. A
 * per-request abort controller keeps a slow response from piling up behind
 * newer ones.
 */
export class LanguageToolEngine implements GrammarEngine {
  private baseUrl: string;
  private apiKey?: string;
  private timeout: number;

  constructor(options: LanguageToolEngineOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    if (options.apiKey !== undefined) this.apiKey = options.apiKey;
    this.timeout = options.timeout ?? 8000;
  }

  async check(text: string, language = "en-US"): Promise<GrammarError[]> {
    if (!text.trim()) return [];

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeout);
    try {
      const form = new URLSearchParams({ text, language });
      if (this.apiKey) form.set("api_key", this.apiKey);

      const response = await fetch(`${this.baseUrl}/v2/check`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`LanguageTool request failed with status ${response.status}`);
      }

      const json = (await response.json()) as LTResponse;
      return parseGrammarResponse(json);
    } finally {
      clearTimeout(timer);
    }
  }
}
