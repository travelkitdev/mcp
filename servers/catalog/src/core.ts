/**
 * Runtime-neutral entry (`@travelkit/catalog/core`): types and helpers without the bundled
 * snapshot or any Node API. Pass a snapshot you loaded yourself, for example
 * `import snapshot from "@travelkit/catalog/data/catalog.json" with { type: "json" }`.
 */
export {
  createCatalog,
  tokenize,
  type Catalog,
  type FilterOptions,
  type SearchHit,
  type SearchOptions,
} from "./catalog.js";
export * from "./types.js";
