import assert from "node:assert/strict";
import test from "node:test";

import { loadCatalog } from "../dist/index.js";
import { ERROR, createMcpHandler } from "../dist/mcp-server.js";

const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "catalog-test", version: "0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

const catalog = loadCatalog();

test("natural-language queries match duffel sandbox, flight search no key, and hotel booking no api key", () => {
  const duffelSandbox = catalog.search("duffel sandbox");
  assert.ok(duffelSandbox.length > 0, "duffel sandbox must return hits");
  assert.equal(
    duffelSandbox[0]?.record.id,
    "api:duffel-api",
    `expected api:duffel-api #1, got ${duffelSandbox[0]?.record.id}`,
  );

  const flightNoKey = catalog.search("flight search no key");
  assert.ok(flightNoKey.length > 0, "flight search no key must return hits");
  assert.ok(
    flightNoKey.every((h) => (h.record.type === "mcp" || h.record.type === "api") && h.record.auth?.type === "none"),
    "all hits for 'flight search no key' must have auth.type === 'none'",
  );
  assert.ok(
    flightNoKey.some((h) => h.record.id === "mcp:kiwi-com-mcp"),
    "expected Kiwi.com keyless flight MCP in results",
  );

  const hotelNoApiKey = catalog.search("hotel booking no api key");
  assert.ok(hotelNoApiKey.length > 0, "hotel booking no api key must return hits");
  assert.ok(
    hotelNoApiKey.every((h) => (h.record.type === "mcp" || h.record.type === "api") && h.record.auth?.type === "none"),
    "all hits for 'hotel booking no api key' must have auth.type === 'none'",
  );
  assert.ok(
    hotelNoApiKey.some((h) => h.record.categories.includes("lodging")),
    "expected lodging records in 'hotel booking no api key'",
  );
});

test("structured filters (auth, category, hosting, types) work in catalog.search and MCP catalog_search", () => {
  const keylessFlights = catalog.search("flight", { auth: "none", category: "flights", hosting: "remote" });
  assert.ok(keylessFlights.length > 0);
  for (const hit of keylessFlights) {
    assert.equal(hit.record.type, "mcp");
    assert.equal(hit.record.auth.type, "none");
    assert.ok(hit.record.categories.includes("flights"));
    assert.ok(hit.record.hosting === "hosted" || hit.record.hosting === "both");
  }

  const bothHosting = catalog.search("travelkit", { hosting: "both" });
  assert.ok(bothHosting.length > 0);
  assert.ok(bothHosting.every((h) => h.record.type === "mcp" && h.record.hosting === "both"));

  const handle = createMcpHandler(catalog, { name: "@travelkit/catalog", version: "0.1.0" });

  // total reflects all matching records before limit truncation, and case-insensitive enums work
  const res = handle({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: {
      _meta: META,
      name: "catalog_search",
      arguments: {
        query: "flight",
        type: "MCP",
        auth: "NONE",
        hosting: "REMOTE",
        category: "flights",
        limit: 2,
      },
    },
  });
  assert.equal(res.result.isError, false);
  const sc = res.result.structuredContent;
  assert.equal(sc.items.length, 2);
  assert.ok(sc.total >= sc.items.length && sc.total > 2, `expected total > 2, got ${sc.total}`);
  assert.equal("hint" in sc, false);

  // Zero results return total: 0 with helpful English-index + filters hint
  const emptyRes = handle({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      _meta: META,
      name: "catalog_search",
      arguments: { query: "xyzzyqwerty999" },
    },
  });
  assert.equal(emptyRes.result.isError, false);
  assert.equal(emptyRes.result.structuredContent.total, 0);
  assert.deepEqual(emptyRes.result.structuredContent.items, []);
  assert.match(emptyRes.result.structuredContent.hint, /English/i);
  assert.match(emptyRes.result.structuredContent.hint, /auth/i);
});

test("MCP handler exposes outputSchema on all tools, English note in description, and strict JSON-RPC id validation", () => {
  const handle = createMcpHandler(catalog, { name: "@travelkit/catalog", version: "0.1.0" });
  const listRes = handle({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } });
  for (const tool of listRes.result.tools) {
    assert.equal(tool.outputSchema?.type, "object", `missing outputSchema on ${tool.name}`);
  }
  const searchTool = listRes.result.tools.find((t) => t.name === "catalog_search");
  assert.match(searchTool.description, /indexed in English/i);

  for (const badId of [{ bad: true }, true, [], Number.NaN]) {
    const res = handle({ jsonrpc: "2.0", id: badId, method: "ping" });
    assert.equal(res.id, null);
    assert.equal(res.error.code, ERROR.invalidRequest);
    assert.match(res.error.message, /"id"/);
  }
});
