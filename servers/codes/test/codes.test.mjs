import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  ERROR,
  createMcpHandler,
  decodeAcriss,
  listCodeSystems,
  lookupTravelCode,
} from "../dist/index.js";

const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "test", version: "0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

test("decode_acriss decodes valid codes and explains invalid positions clearly", () => {
  const ecmr = decodeAcriss("ecmr");
  assert.equal(ecmr.valid, true);
  assert.equal(ecmr.code, "ECMR");
  assert.equal(ecmr.category?.label, "Economy");
  assert.equal(ecmr.type?.label, "2/4 Door");
  assert.equal(ecmr.transmissionDrive?.transmission, "Manual");
  assert.equal(ecmr.fuelAc?.airConditioning, true);
  assert.ok(ecmr.summary?.includes("Economy"));

  const ifae = decodeAcriss("IFAE");
  assert.equal(ifae.valid, true);
  assert.equal(ifae.category?.label, "Intermediate");
  assert.equal(ifae.type?.label, "SUV");
  assert.equal(ifae.transmissionDrive?.transmission, "Automatic");
  assert.equal(ifae.fuelAc?.fuel, "Electric");

  const sfar = decodeAcriss("SFAR");
  assert.equal(sfar.valid, true);
  assert.equal(sfar.category?.label, "Standard");
  assert.equal(sfar.type?.label, "SUV");

  const invalidPos = decodeAcriss("E9Z2");
  assert.equal(invalidPos.valid, false);
  assert.equal(invalidPos.errors.length, 3);
  assert.ok(invalidPos.errors.some((e) => e.includes("Position 2")));
  assert.ok(invalidPos.errors.some((e) => e.includes("Position 3")));
  assert.ok(invalidPos.errors.some((e) => e.includes("Position 4")));
  assert.equal(invalidPos.category, null);
  assert.equal(invalidPos.type, null);
  assert.equal(invalidPos.transmissionDrive, null);
  assert.equal(invalidPos.fuelAc, null);
  assert.equal(invalidPos.summary, null);
  assert.equal(invalidPos.partialPositions?.category?.label, "Economy");

  // ZZZZ must not expose partial decoded fields at top level when valid === false
  const zzzz = decodeAcriss("ZZZZ");
  assert.equal(zzzz.valid, false);
  assert.equal(zzzz.category, null);
  assert.equal(zzzz.type, null);
  assert.equal(zzzz.transmissionDrive, null);
  assert.equal(zzzz.fuelAc, null);
  assert.equal(zzzz.summary, null);
  assert.equal(zzzz.partialPositions?.type?.label, "Special Offer Car");
  assert.equal(zzzz.partialPositions?.fuelAc?.fuel, "Petrol");

  const wrongLen = decodeAcriss("ECM");
  assert.equal(wrongLen.valid, false);
  assert.match(wrongLen.errors[0], /4 characters/);
});

test("lookup_travel_code resolves meals, SSR, board types, cabin classes, hotel chains, and airlines", () => {
  assert.equal(lookupTravelCode({ code: "VGML", system: "meals" }).matches[0]?.name, "Vegetarian Vegan Meal");
  assert.equal(lookupTravelCode({ code: "WCHR", system: "ssr" }).matches[0]?.code, "WCHR");
  assert.equal(lookupTravelCode({ code: "UAI", system: "board-types" }).matches[0]?.name, "Ultra All Inclusive");
  assert.equal(lookupTravelCode({ code: "J", system: "cabin-classes" }).matches[0]?.name, "Business Class");
  assert.equal(lookupTravelCode({ code: "MC", system: "hotel-chains" }).matches[0]?.name, "Marriott Hotels");
  assert.equal(lookupTravelCode({ code: "AR", system: "hotel-chains" }).matches[0]?.name, "AC Hotels by Marriott");
  assert.equal(
    lookupTravelCode({ code: "AR", system: "hotel-chains" }).matches[0]?.metadata?.group,
    "Marriott International",
  );
  assert.equal(lookupTravelCode({ code: "RT", system: "hotel-chains" }).matches[0]?.name, "Accor");
  assert.equal(lookupTravelCode({ code: "AC", system: "hotel-chains" }).total, 0);
  assert.equal(lookupTravelCode({ code: "AC", system: "airlines" }).matches[0]?.name, "Air Canada");
  assert.equal(lookupTravelCode({ code: "TK", system: "airlines" }).matches[0]?.name, "Turkish Airlines");

  const star = lookupTravelCode({ system: "airlines", query: "Star Alliance" });
  assert.ok(star.total >= 10);
  assert.ok(star.matches.some((m) => m.code === "TK"));
  assert.ok(star.matches.some((m) => m.code === "LH"));
  assert.ok(star.matches.some((m) => m.code === "SQ"));
});

test("list_code_systems lists all 7 supported code systems with count, entryCount, tool, and valid examples", () => {
  const list = listCodeSystems();
  assert.equal(list.totalSystems, 7);
  assert.ok(list.totalLookupEntries >= 100);
  const ids = list.systems.map((s) => s.id);
  assert.deepEqual(ids, [
    "acriss",
    "meals",
    "ssr",
    "board-types",
    "cabin-classes",
    "hotel-chains",
    "airlines",
  ]);
  for (const sys of list.systems) {
    assert.equal(sys.entryCount, sys.count, `entryCount must equal count for ${sys.id}`);
    assert.ok(sys.entryCount > 0, `entryCount must be positive for ${sys.id}`);
    assert.ok(Array.isArray(sys.examples) && sys.examples.length >= 2, `examples missing for ${sys.id}`);
    for (const ex of sys.examples) {
      if (sys.id === "acriss") {
        assert.equal(decodeAcriss(ex).valid, true, `ACRISS example "${ex}" must decode validly`);
      } else {
        const res = lookupTravelCode({ code: ex, system: sys.id });
        assert.equal(res.total, 1, `example "${ex}" must resolve in system "${sys.id}"`);
      }
    }
  }
});

test("MCP handler supports dual-era protocol and input validation", () => {
  const handle = createMcpHandler();
  const toolsRes = handle({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } });
  assert.deepEqual(
    toolsRes.result.tools.map((t) => t.name),
    ["decode_acriss", "lookup_travel_code", "list_code_systems"],
  );
  assert.ok(toolsRes.result.tools.every((t) => t.annotations.readOnlyHint === true));

  const callRes = handle({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { _meta: META, name: "decode_acriss", arguments: { code: "CDAR" } },
  });
  assert.equal(callRes.result.isError, false);
  assert.equal(callRes.result.structuredContent.valid, true);

  const missingArgs = handle({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { _meta: META, name: "lookup_travel_code", arguments: {} },
  });
  assert.equal(missingArgs.result.isError, true);

  const protoRes = handle({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { _meta: META, name: "decode_acriss", arguments: { code: "CDAR", toString: "x" } },
  });
  assert.equal(protoRes.result.isError, true);
  assert.match(protoRes.result.content[0].text, /unknown argument "toString"/);

  const protoCtorRes = handle({
    jsonrpc: "2.0",
    id: 5,
    method: "tools/call",
    params: { _meta: META, name: "decode_acriss", arguments: { code: "CDAR", constructor: "x" } },
  });
  assert.equal(protoCtorRes.result.isError, true);
  assert.match(protoCtorRes.result.content[0].text, /unknown argument "constructor"/);

  // outputSchema present on all tools
  for (const tool of toolsRes.result.tools) {
    assert.equal(tool.outputSchema?.type, "object", `missing outputSchema on ${tool.name}`);
  }

  // Case-insensitive enum support for system
  const upperSystemRes = handle({
    jsonrpc: "2.0",
    id: 6,
    method: "tools/call",
    params: { _meta: META, name: "lookup_travel_code", arguments: { code: "VGML", system: "MEALS" } },
  });
  assert.equal(upperSystemRes.result.isError, false);
  assert.equal(upperSystemRes.result.structuredContent.matches[0].code, "VGML");

  // Strict JSON-RPC id validation
  for (const badId of [{ bad: true }, true, [], Number.NaN]) {
    const res = handle({ jsonrpc: "2.0", id: badId, method: "ping" });
    assert.equal(res.id, null);
    assert.equal(res.error.code, ERROR.invalidRequest);
    assert.match(res.error.message, /"id"/);
  }
});

test("stdio binary responds to JSON-RPC end to end", async () => {
  const bin = fileURLToPath(new URL("../dist/bin.js", import.meta.url));
  const messages = [
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } },
    },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "lookup_travel_code", arguments: { code: "KSML" } },
    },
  ];

  const responses = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [bin], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) return reject(new Error(`exit ${code}`));
      resolve(out.split("\n").filter(Boolean).map((l) => JSON.parse(l)));
    });
    for (const m of messages) child.stdin.write(`${JSON.stringify(m)}\n`);
    child.stdin.end();
  });

  assert.equal(responses.length, 2);
  assert.equal(responses[0].result.protocolVersion, "2025-06-18");
  assert.equal(responses[1].result.structuredContent.matches[0].code, "KSML");
});

function validateAgainstSchema(value, schema, path = "$") {
  const errors = [];
  if (!schema || typeof schema !== "object") return errors;

  if (Array.isArray(schema.oneOf)) {
    const branchErrors = schema.oneOf.map((sub) => validateAgainstSchema(value, sub, path));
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
      errors.push(`${path}: expected type ${JSON.stringify(schema.type)}, got ${value === null ? "null" : Array.isArray(value) ? "array" : typeof value}`);
      return errors;
    }
  }

  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    errors.push(`${path}: value ${JSON.stringify(value)} not in enum ${JSON.stringify(schema.enum)}`);
  }

  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const props = schema.properties ?? {};
    if (Array.isArray(schema.required)) {
      for (const req of schema.required) {
        if (!Object.hasOwn(value, req)) {
          errors.push(`${path}: missing required property "${req}"`);
        }
      }
    }
    for (const [k, v] of Object.entries(value)) {
      if (Object.hasOwn(props, k)) {
        errors.push(...validateAgainstSchema(v, props[k], `${path}.${k}`));
      } else if (schema.additionalProperties === false) {
        errors.push(`${path}: unexpected additional property "${k}"`);
      }
    }
  }

  if (Array.isArray(value) && schema.items) {
    for (let i = 0; i < value.length; i++) {
      errors.push(...validateAgainstSchema(value[i], schema.items, `${path}[${i}]`));
    }
  }

  return errors;
}

test("outputSchema conformance: every codes-mcp tool structuredContent strictly validates against its declared outputSchema", () => {
  const handle = createMcpHandler();
  const listRes = handle({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } });
  const toolMap = new Map(listRes.result.tools.map((t) => [t.name, t]));

  const cases = [
    { name: "decode_acriss", arguments: { code: "ECMR" } },
    { name: "decode_acriss", arguments: { code: "E9Z2" } },
    { name: "decode_acriss", arguments: { code: "ECM" } },
    { name: "lookup_travel_code", arguments: { code: "VGML", system: "meals" } },
    { name: "lookup_travel_code", arguments: { query: "Star Alliance", system: "airlines" } },
    { name: "lookup_travel_code", arguments: { code: "NOPE" } },
    { name: "list_code_systems", arguments: {} },
  ];

  for (const c of cases) {
    const tool = toolMap.get(c.name);
    assert.ok(tool?.outputSchema, `missing outputSchema on ${c.name}`);
    const res = handle({
      jsonrpc: "2.0",
      id: `schema-${c.name}`,
      method: "tools/call",
      params: { _meta: META, name: c.name, arguments: c.arguments },
    });
    assert.equal(res.result.isError, false, `${c.name}(${JSON.stringify(c.arguments)}) errored`);
    const errs = validateAgainstSchema(res.result.structuredContent, tool.outputSchema);
    assert.deepEqual(errs, [], `${c.name} outputSchema violations:\n${errs.join("\n")}`);
  }
});
