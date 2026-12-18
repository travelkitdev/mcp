import type {
  AgentRecord,
  ApiRecord,
  Category,
  McpRecord,
  ProviderRecord,
  SkillRecord,
} from "./types.generated.js";

export type { AgentRecord, ApiRecord, Category, McpRecord, ProviderRecord, SkillRecord };

/** Record types in catalog order. */
export const RESOURCE_TYPES = ["mcp", "skill", "api", "provider", "agent"] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];

/** One published TravelKit record, exactly as served at `/catalog/v1/<type>/<slug>.json` minus `$schema`. */
export type CatalogRecord = McpRecord | SkillRecord | ApiRecord | ProviderRecord | AgentRecord;
export type RecordOfType<T extends ResourceType> = Extract<CatalogRecord, { type: T }>;

/** Absolute URLs of a record on travelkit.dev. */
export type RecordLinks = {
  /** HTML page. Link to it when you attribute a record. */
  page: string;
  /** Full record JSON (`/catalog/v1/<type>/<slug>.json`). */
  json: string;
};

/** The dated snapshot bundled in `data/catalog.json`. */
export type CatalogSnapshot = {
  /** Snapshot file format; bumped only on a breaking change to this shape. */
  format: 1;
  /** Catalog contract the records follow (`/catalog/v1`). */
  catalogVersion: "v1";
  /** Newest record `updatedAt` in the snapshot (YYYY-MM-DD). null for an empty snapshot. */
  snapshotDate: string | null;
  /** The live index this snapshot was taken from. */
  source: string;
  siteUrl: string;
  license: "CC-BY-4.0";
  licenseUrl: string;
  /** Attribution line required by CC BY 4.0. */
  attribution: string;
  counts: Record<ResourceType, number> & { total: number };
  /** Category taxonomy in its curated order. */
  categories: Category[];
  /** Published records, sorted by type (catalog order) then slug. */
  records: CatalogRecord[];
  /** Page and JSON URLs keyed by record id. */
  links: Record<string, RecordLinks>;
};
