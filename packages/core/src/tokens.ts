import api from "gpt-tokenizer";

/**
 * Token counting + budget allocation. See PLAN.md §5.2.
 *
 * Uses gpt-tokenizer's o200k_base encoding (the default export) as the source
 * of truth. The default export is a singleton, so no lazy-loading is needed.
 */

/** Count tokens in a string using the o200k_base encoding. */
export function countTokens(text: string): number {
  if (!text) return 0;
  return api.encode(text).length;
}

/**
 * Allocate a token budget across four slots. Percentages sum to 100% of `total`
 * (defaulting to a 200k context window). Returns per-slot integer caps.
 */
export interface BudgetInputs {
  system: number;
  context: number;
  history: number;
  output: number;
  /** Total context window size. Defaults to 200_000. */
  total?: number;
}

export interface Budget {
  system: number;
  context: number;
  history: number;
  output: number;
  total: number;
}

export function allocateBudget({
  system,
  context,
  history,
  output,
  total = 200_000,
}: BudgetInputs): Budget {
  const sum = system + context + history + output;
  if (sum <= 0) {
    throw new Error("Budget percentages must sum to a positive number");
  }
  return {
    system: Math.floor((system / sum) * total),
    context: Math.floor((context / sum) * total),
    history: Math.floor((history / sum) * total),
    output: Math.floor((output / sum) * total),
    total,
  };
}

/** Default budget: system+role 10%, context 40%, history 30%, output 20%. */
export const DEFAULT_BUDGET: BudgetInputs = {
  system: 10,
  context: 40,
  history: 30,
  output: 20,
};
