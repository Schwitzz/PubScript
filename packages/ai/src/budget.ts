/**
 * Token budget re-exports.
 *
 * The budget engine lives in `packages/core` (the single source of truth for
 * token accounting). This module re-exports it so the AI layer has a single
 * import surface, per CHUNK#8.md §3.
 */

export {
  countTokens,
  allocateBudget,
  DEFAULT_BUDGET,
} from "@pubscript/core";

export type { Budget } from "@pubscript/core";
