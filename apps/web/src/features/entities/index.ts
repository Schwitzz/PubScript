/**
 * Entities feature barrel — Chunk #4 entity engine UI.
 *
 * Exposes the app-facing `EntitiesView` (the `/entities` route) and the
 * composable pieces it's built from, so other routes (e.g. the editor mention
 * integration) can reuse the editor and picker without importing internals.
 */
export { EntitiesView } from "./EntitiesView.js";
export { EntityEditor } from "./EntityEditor.js";
export { EntityFields } from "./EntityFields.js";
export { RelationshipEditor } from "./RelationshipEditor.js";
export { RelationshipMap } from "./RelationshipMap.js";
