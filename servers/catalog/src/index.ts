/**
 * `@travelkit/catalog` for Node.js: the dated TravelKit catalog snapshot plus query helpers.
 * Code MIT, data CC BY 4.0 (attribute "TravelKit" with a link to the record page).
 */
import { readFileSync } from "node:fs";

import { createCatalog, type Catalog } from "./catalog.js";
import type { CatalogSnapshot } from "./types.js";

export * from "./core.js";

/** Location of the bundled snapshot inside the installed package. */
export const SNAPSHOT_URL = new URL("../data/catalog.json", import.meta.url);

let cached: Catalog | undefined;

/** Read the bundled snapshot (once) and wrap it with the query helpers. No network access. */
export function loadCatalog(): Catalog {
  cached ??= createCatalog(JSON.parse(readFileSync(SNAPSHOT_URL, "utf8")) as CatalogSnapshot);
  return cached;
}
