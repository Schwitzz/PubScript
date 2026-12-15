export { CheckService } from "./check-service.js";
export type { CheckServiceOptions, CheckResult, CheckCounts } from "./check-service.js";
export { buildCheckDecorations } from "./decorations.js";
export type { CheckedIssue, BlockIssues } from "./decorations.js";
export { toCheckedIssues, collectBlock, textOffsetToDocPos } from "./decorations.js";
export {
  SuggestionPinsExtension,
  SUGGESTION_PINS_KEY,
  setSuggestionPins,
  setActiveSuggestionPin,
  clearSuggestionPins,
  getSuggestionPin,
  getAllSuggestionPins,
  extractBlockTextWithPositions,
  matchSpanToDocRange,
} from "./suggestion-pins.js";
export type { PinnedSuggestionRange, SuggestionPinsState } from "./suggestion-pins.js";
