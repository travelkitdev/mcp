import assert from "node:assert/strict";
import test from "node:test";

import worker, { handleRequest } from "../dist/worker.js";

const BASE = "https://mcp.travelkit.dev";
const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "output-schema-test", version: "0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

async function postRpc(path, body) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "MCP-Protocol-Version": "2026-07-28",
    "Mcp-Method": body.method,
  };
  if (body.method === "tools/call" && body.params?.name) {
    headers["Mcp-Name"] = body.params.name;
  }
  return worker.fetch(
    new Request(`${BASE}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
  );
}

/**
 * Recursive JSON Schema validator for MCP tool outputSchema conformance.
 * Enforces required fields, JSON types (including integer vs number and type arrays),
 * enums, oneOf, array items, and rejects undeclared properties whenever `properties` is specified
 * (in addition to explicit `additionalProperties: false`).
 */
function validateAgainstOutputSchema(value, schema, path = "$") {
  const errors = [];
  if (!schema || typeof schema !== "object") return errors;

  if (Array.isArray(schema.oneOf)) {
    const branchErrors = schema.oneOf.map((sub) => validateAgainstOutputSchema(value, sub, path));
    const passCount = branchErrors.filter((e) => e.length === 0).length;
    if (passCount !== 1) {
      errors.push(`${path}: expected exactly 1 oneOf branch to match, got ${passCount}`);
    }
    return errors;
  }

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    const matchesType = types.some((t) => {
      if (t === "null") return value === null;
      if (t === "array") return Array.isArray(value);
      if (t === "object") return typeof value === "object" && value !== null && !Array.isArray(value);
      if (t === "integer") return typeof value === "number" && Number.isInteger(value);
      if (t === "number") return typeof value === "number" && Number.isFinite(value);
      return typeof value === t;
    });
    if (!matchesType) {
      errors.push(
        `${path}: expected type ${JSON.stringify(schema.type)}, got ${
          value === null ? "null" : Array.isArray(value) ? "array" : typeof value
        }`,
      );
      return errors;
    }
  }

  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    errors.push(`${path}: value ${JSON.stringify(value)} not in enum ${JSON.stringify(schema.enum)}`);
  }

  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const hasProps = schema.properties && typeof schema.properties === "object";
    const props = hasProps ? schema.properties : {};
    if (Array.isArray(schema.required)) {
      for (const req of schema.required) {
        if (!Object.hasOwn(value, req)) {
          errors.push(`${path}: missing required property "${req}"`);
        }
      }
    }
    for (const [k, v] of Object.entries(value)) {
      if (Object.hasOwn(props, k)) {
        errors.push(...validateAgainstOutputSchema(v, props[k], `${path}.${k}`));
      } else if (schema.additionalProperties === false) {
        errors.push(`${path}: disallowed additional property "${k}"`);
      } else if (hasProps && schema.additionalProperties !== true && !schema.additionalProperties) {
        errors.push(`${path}: undeclared property "${k}" not listed in outputSchema.properties`);
      }
    }
  }

  if (Array.isArray(value) && schema.items) {
    for (let i = 0; i < value.length; i++) {
      errors.push(...validateAgainstOutputSchema(value[i], schema.items, `${path}[${i}]`));
    }
  }

  return errors;
}

test("outputSchema conformance: all 18 unified MCP tools return structuredContent matching their declared outputSchema", async () => {
  const listRes = await postRpc("/mcp", {
    jsonrpc: "2.0",
    id: "schema-list",
    method: "tools/list",
    params: { _meta: META },
  });
  assert.equal(listRes.status, 200);
  const { result } = await listRes.json();
  const toolMap = new Map(result.tools.map((t) => [t.name, t]));
  assert.equal(toolMap.size, 18);

  // Resolve a live record id from catalog_list so catalog_get stays resilient to catalog snapshots
  const catListRes = await postRpc("/mcp", {
    jsonrpc: "2.0",
    id: "seed-cat-list",
    method: "tools/call",
    params: { _meta: META, name: "catalog_list", arguments: { type: "mcp", limit: 1 } },
  });
  const sampleCatalogId = (await catListRes.json()).result.structuredContent.items[0].id;

  const calls = [
    // @travelkit/catalog (4)
    { name: "catalog_info", arguments: {} },
    { name: "catalog_list", arguments: { type: "mcp", limit: 3 } },
    { name: "catalog_search", arguments: { query: "flight", limit: 3 } },
    { name: "catalog_get", arguments: { id: sampleCatalogId } },
    // @travelkit/airports-mcp (3)
    { name: "airport_lookup", arguments: { query: "IST" } },
    { name: "airport_lookup", arguments: { query: "LUX" } },
    { name: "airport_lookup", arguments: { query: "QQQ" } },
    { name: "airport_distance", arguments: { from: "IST", to: "LHR" } },
    { name: "airport_distance", arguments: { from: "IST", to: "ECN" } },
    { name: "airports_nearby", arguments: { lat: 41.0082, lon: 28.9784, radiusKm: 100 } },
    // @travelkit/codes-mcp (3)
    { name: "decode_acriss", arguments: { code: "ECMR" } },
    { name: "decode_acriss", arguments: { code: "E9Z2" } },
    { name: "lookup_travel_code", arguments: { code: "VGML", system: "meals" } },
    { name: "list_code_systems", arguments: {} },
    // @travelkit/passenger-rights-mcp (3)
    {
      name: "evaluate_eu261",
      arguments: {
        originCountry: "DE",
        destinationCountry: "US",
        operatingCarrierRegion: "eu",
        distanceKm: 6200,
        arrivalDelayMinutes: 260,
        disruptionType: "delay",
        extraordinaryCircumstances: false,
      },
    },
    {
      name: "evaluate_shy_yolcu",
      arguments: {
        flightType: "international",
        originAirport: "IST",
        destinationAirport: "ESB",
        distanceKm: 365,
        arrivalDelayMinutes: 210,
        disruptionType: "delay",
        extraordinaryCircumstances: false,
      },
    },
    { name: "passenger_rights_summary", arguments: {} },
    // @travelkit/itinerary-mcp (2)
    {
      name: "validate_itinerary",
      arguments: {
        segments: [
          {
            type: "flight",
            originCode: "IST",
            destinationCode: "LHR",
            startTime: "2026-07-10T09:00:00",
            startTimezone: "Europe/Istanbul",
            endTime: "2026-07-10T11:10:00",
            endTimezone: "Europe/London",
          },
        ],
      },
    },
    {
      name: "itinerary_to_ics",
      arguments: {
        tripId: "schema-test-trip",
        calendarName: "Schema Test Trip",
        events: [
          {
            type: "flight",
            summary: "TK1 IST -> JFK",
            startTime: "2026-07-10T13:30:00",
            startTimezone: "Europe/Istanbul",
            endTime: "2026-07-10T17:15:00",
            endTimezone: "America/New_York",
          },
        ],
      },
    },
    // @travelkit/skills-mcp (3)
    { name: "skills_search", arguments: { query: "gtfs", limit: 3 } },
    { name: "skills_get", arguments: { slug: "gtfs-realtime-reconciler" } },
    { name: "skills_list_packs", arguments: {} },
  ];

  // Confirm we tested every single one of the 18 unified tools
  const testedNames = new Set(calls.map((c) => c.name));
  assert.deepEqual([...testedNames].sort(), [...toolMap.keys()].sort());

  for (const c of calls) {
    const tool = toolMap.get(c.name);
    assert.ok(tool?.outputSchema, `missing outputSchema on ${c.name}`);
    const res = await postRpc("/mcp", {
      jsonrpc: "2.0",
      id: `call-${c.name}`,
      method: "tools/call",
      params: { _meta: META, name: c.name, arguments: c.arguments },
    });
    assert.equal(res.status, 200, `${c.name} returned HTTP ${res.status}`);
    const body = await res.json();
    assert.equal(body.result.isError, false, `${c.name} returned tool error: ${JSON.stringify(body.result)}`);
    const errors = validateAgainstOutputSchema(body.result.structuredContent, tool.outputSchema);
    assert.deepEqual(
      errors,
      [],
      `${c.name}(${JSON.stringify(c.arguments)}) outputSchema violations:\n${errors.join("\n")}`,
    );
  }
});

test("CF_VERSION_METADATA populates buildSha and buildTimestamp when BUILD_SHA is omitted", async () => {
  const withCfMeta = await handleRequest(new Request(`${BASE}/health`, { method: "GET" }), {
    CF_VERSION_METADATA: {
      id: "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
      timestamp: "2026-12-27T12:00:00Z",
    },
  });
  const metaJson = await withCfMeta.json();
  assert.equal(metaJson.buildSha, "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d");
  assert.equal(metaJson.buildTimestamp, "2026-12-27T12:00:00Z");

  // Explicit BUILD_SHA takes precedence over CF_VERSION_METADATA
  const withBuildSha = await handleRequest(new Request(`${BASE}/index.json`, { method: "GET" }), {
    BUILD_SHA: "abc1234",
    BUILD_TIMESTAMP: "2026-12-27T12:30:00Z",
    CF_VERSION_METADATA: {
      id: "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
      timestamp: "2026-12-27T12:00:00Z",
    },
  });
  const shaJson = await withBuildSha.json();
  assert.equal(shaJson.buildSha, "abc1234");
  assert.equal(shaJson.buildTimestamp, "2026-12-27T12:30:00Z");

  // Empty CF_VERSION_METADATA.id (e.g. local wrangler dev) cleanly falls back to "dev"
  const emptyCfMeta = await handleRequest(new Request(`${BASE}/health`, { method: "GET" }), {
    CF_VERSION_METADATA: { id: "", timestamp: "" },
  });
  const fallbackJson = await emptyCfMeta.json();
  assert.equal(fallbackJson.buildSha, "dev");
  assert.equal(fallbackJson.buildTimestamp, null);
});
