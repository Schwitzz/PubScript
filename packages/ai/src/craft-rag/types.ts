export type CraftResourceKind = "video" | "course" | "article" | "podcast" | "book";

export type CraftAgentRole =
  | "editor"
  | "reader"
  | "publisher"
  | "co-author"
  | "auto-entity"
  | "custom";

export interface CraftResource {
  id: string;
  title: string;
  creator: string;
  kind: CraftResourceKind;
  url: string;
  topics: string[];
  roles: CraftAgentRole[];
  summary: string;
  custom?: boolean;
}

export interface CraftRetrievalOptions {
  /** Active AI agent role to boost role-appropriate craft resources. */
  role?: CraftAgentRole;
  /** Maximum number of resources to return (default 3). */
  limit?: number;
  /** Optional user-defined craft resources merged with the built-in catalog. */
  customResources?: CraftResource[];
  /** Resource IDs disabled by the user (excluded from retrieval). */
  disabledResourceIds?: string[];
  /** Minimum relevance score threshold (default 0.45). */
  minScore?: number;
}

export interface CraftRetrievalResult {
  resource: CraftResource;
  score: number;
  matchedTerms: string[];
}
