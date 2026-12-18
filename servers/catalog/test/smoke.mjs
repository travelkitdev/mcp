// Smoke test of the BUILT package (dist/ + data/catalog.json), run with `pnpm smoke` after
// `pnpm catalog:package`. Exercises the public entry points and the stdio MCP binary end to end.
// No network access.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const { loadCatalog, createCatalog, RESOURCE_TYPES } = await import("../dist/index.js");
const core = await import("../dist/core.js");

const catalog = loadCatalog();
const { snapshot } = catalog;
assert.equal(snapshot.format, 1);
assert.match(snapshot.snapshotDate, /^\d{4}-\d{2}-\d{2}$/);
assert.equal(snapshot.records.length, snapshot.counts.total);
assert.ok(snapshot.records.length > 0, "snapshot has records");
for (const t of RESOURCE_TYPES) assert.equal(catalog.byType(t).length, snapshot.counts[t]);
for (const r of snapshot.records) {
  assert.ok(snapshot.links[r.id]?.page.startsWith(snapshot.siteUrl), `links for ${r.id}`);
  assert.equal(r.publication, "published");
  assert.ok(!("isDemo" in r));
}
assert.equal(core.createCatalog(snapshot).records.length, snapshot.records.length);
assert.equal(createCatalog, core.createCatalog);

const first = snapshot.records[0];
assert.equal(catalog.get(first.id), first);
assert.ok(
  catalog.search(first.name).some((h) => h.record.id === first.id),
  "search finds by name",
);

// ---- stdio MCP binary ------------------------------------------------------------------------
const bin = fileURLToPath(new URL("../dist/bin.js", import.meta.url));
const meta = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "smoke", version: "0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

function exchange(messages) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [bin], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) return reject(new Error(`exit ${code}`));
      resolve(
        out
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l)),
      );
    });
    for (const m of messages) child.stdin.write(`${JSON.stringify(m)}\n`);
    child.stdin.end();
  });
}

const modern = await exchange([
  { jsonrpc: "2.0", id: 1, method: "server/discover", params: { _meta: meta } },
  { jsonrpc: "2.0", id: 2, method: "tools/list", params: { _meta: meta } },
  {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { _meta: meta, name: "catalog_get", arguments: { id: first.id } },
  },
  {
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { _meta: meta, name: "catalog_info", arguments: { toString: "x" } },
  },
  {
    jsonrpc: "2.0",
    id: 5,
    method: "tools/call",
    params: { _meta: meta, name: "catalog_info", arguments: { constructor: "x" } },
  },
]);
assert.equal(modern.length, 5);
assert.ok(modern[0].result.supportedVersions.includes("2026-07-28"));
assert.equal(modern[1].result.resultType, "complete");
assert.deepEqual(
  modern[1].result.tools.map((t) => t.name),
  ["catalog_search", "catalog_list", "catalog_get", "catalog_info"],
);
assert.equal(modern[2].result.isError, false);
assert.equal(modern[2].result.structuredContent.record.id, first.id);
assert.equal(modern[3].result.isError, true);
assert.match(modern[3].result.content[0].text, /unknown argument "toString"/);
assert.equal(modern[4].result.isError, true);
assert.match(modern[4].result.content[0].text, /unknown argument "constructor"/);

const legacy = await exchange([
  {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "smoke", version: "0" },
    },
  },
  { jsonrpc: "2.0", method: "notifications/initialized" },
  {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "catalog_search", arguments: { query: first.name, limit: 3 } },
  },
]);
assert.equal(legacy.length, 2, "notifications get no response");
assert.equal(legacy[0].result.protocolVersion, "2025-06-18");
assert.ok(legacy[1].result.structuredContent.items.some((i) => i.id === first.id));
assert.ok(!("resultType" in legacy[1].result), "legacy results carry no modern fields");

console.log(
  `✓ @travelkit/catalog smoke: ${snapshot.records.length} records, snapshot ${snapshot.snapshotDate}, MCP stdio ok`,
);
