// Refuse to pack (and so to publish) without a built dist/ and a dated snapshot.
import { existsSync, readFileSync } from "node:fs";

const problems = [];
for (const file of [
  "dist/index.js",
  "dist/index.d.ts",
  "dist/core.js",
  "dist/mcp-server.js",
  "dist/mcp-server.d.ts",
  "dist/bin.js",
])
  if (!existsSync(new URL(`../${file}`, import.meta.url))) problems.push(`missing ${file}`);

const snapshotUrl = new URL("../data/catalog.json", import.meta.url);
if (!existsSync(snapshotUrl)) problems.push("missing data/catalog.json");
else {
  const snapshot = JSON.parse(readFileSync(snapshotUrl, "utf8"));
  if (snapshot.format !== 1) problems.push("data/catalog.json has an unknown format");
  if (!snapshot.snapshotDate || !Array.isArray(snapshot.records) || snapshot.records.length === 0)
    problems.push("data/catalog.json is empty");
  if (!String(snapshot.siteUrl).startsWith("https://travelkit.dev"))
    problems.push(`snapshot links point to ${snapshot.siteUrl}; rebuild without TK_SITE_URL`);
}

if (problems.length) {
  console.error(`✖ not packing @travelkit/catalog: ${problems.join("; ")}`);
  console.error("  run `pnpm --filter @travelkit/catalog build` and verify servers/catalog/data/catalog.json exists first");
  process.exit(1);
}
