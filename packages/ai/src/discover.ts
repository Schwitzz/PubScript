/**
 * Local provider discovery.
 *
 * Scans a set of well-known local endpoints for OpenAI-compatible model
 * catalogs, so a user can point PubScript at a running Ollama / llama.cpp /
 * LM Studio server without hand-entering config. See CHUNK#8.md §3.
 */

import type { ProviderKind } from "./providers/types.js";

/** A model as reported by a provider's `/v1/models` endpoint. */
export interface DetectedModel {
  id: string;
  owned_by?: string;
}

/** A detected local provider and its available models. */
export interface DetectedProvider {
  endpoint: string;
  kind: ProviderKind;
  models: DetectedModel[];
}

/** A well-known local endpoint to probe. */
interface LocalEndpoint {
  url: string;
  kind: ProviderKind;
}

/**
 * The local endpoints probed during discovery. Each returns an OpenAI-style
 * `{ data: [{ id, owned_by }] }` catalog.
 */
export const LOCAL_ENDPOINTS: LocalEndpoint[] = [
  { url: "http://localhost:11434/v1/models", kind: "openai-compatible" }, // Ollama
  { url: "http://localhost:1234/v1/models", kind: "openai-compatible" }, // llama.cpp / LM Studio
  { url: "http://localhost:8080/v1/models", kind: "openai-compatible" }, // generic
];

/** The shape of a provider's `/v1/models` response. */
interface ModelsResponse {
  data?: Array<{ id?: string; owned_by?: string }>;
}

/**
 * Discover local OpenAI-compatible providers.
 *
 * @param options.timeoutMs  Per-endpoint timeout in milliseconds.
 * @param options.fetchImpl  Injectable fetch (for testing).
 */
export async function discoverLocalProviders(
  options: { timeoutMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<DetectedProvider[]> {
  const timeoutMs = options.timeoutMs ?? 800;
  const fetchImpl = options.fetchImpl ?? fetch;

  const results: DetectedProvider[] = [];

  await Promise.all(
    LOCAL_ENDPOINTS.map(async (endpoint) => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const response = await fetchImpl(endpoint.url, {
            signal: controller.signal,
          });
          if (!response.ok) {
            return;
          }
          const json = (await response.json()) as ModelsResponse;
          const models = (json.data ?? [])
            .filter((model) => typeof model.id === "string")
            .map((model) => ({
              id: model.id as string,
              ...(typeof model.owned_by === "string"
                ? { owned_by: model.owned_by }
                : {}),
            }));
          if (models.length > 0) {
            results.push({
              endpoint: endpoint.url,
              kind: endpoint.kind,
              models,
            });
          }
        } finally {
          clearTimeout(timer);
        }
      } catch {
        // Endpoint unreachable or timed out; skip it.
      }
    }),
  );

  return results;
}
