import { EntitiesView } from "../features/entities/index.js";

/**
 * Entities route — Chunk #4 entity engine.
 *
 * Replaces the placeholder character list with the full entity engine: a
 * tabbed, fuzzy-searchable directory of people, places, and things, plus a
 * relationship map and the create/edit/delete drawer.
 */
export function Characters() {
  return <EntitiesView />;
}

export default Characters;
