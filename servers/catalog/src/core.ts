/**
 * Runtime-neutral entry (`@travelkit/catalog/core`): types and helpers without the bundled
 * snapshot or any Node API. Pass a snapshot you loaded yourself, for example
 * `import snapshot from "@travelkit/catalog/data/catalog.json" with { type: "json" }`.
 */
export {
  AUTH_FILTERS,
  HOSTING_FILTERS,
  createCatalog,
  tokenize,
  type AuthFilter,
  type Catalog,
  type FilterOptions,
  type HostingFilter,
  type SearchHit,
  type SearchOptions,
} from "./catalog.js";
export * from "./types.js";
