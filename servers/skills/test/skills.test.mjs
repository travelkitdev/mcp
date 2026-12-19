import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  ERROR,
  SKILLS,
  SKILL_PACKS,
  TOOLS,
  createMcpHandler,
  getSkill,
  listSkillPacks,
  searchSkills,
} from "../dist/index.js";

const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "test", version: "0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

test("dataset integrity: 50 skills, 8 packs, valid metadata, and clean gtfs-realtime-reconciler description", () => {
  assert.equal(SKILLS.length, 50, `expected 50 skills, got ${SKILLS.length}`);
  assert.equal(SKILL_PACKS.length, 8, `expected 8 skill packs, got ${SKILL_PACKS.length}`);

  const slugs = new Set();
  for (const s of SKILLS) {
    assert.ok(!slugs.has(s.slug), `duplicate skill slug ${s.slug}`);
    slugs.add(s.slug);
    assert.ok(s.name.length > 0, `empty name for ${s.slug}`);
    assert.ok(s.description.length > 20, `short description for ${s.slug}`);
    assert.ok(s.markdown.startsWith("---\n"), `missing frontmatter in markdown for ${s.slug}`);
    assert.ok(s.audience === "agent" || s.audience === "developer", `invalid audience for ${s.slug}`);
    assert.ok(s.categories.length >= 1, `missing categories for ${s.slug}`);
  }

  for (const pack of SKILL_PACKS) {
    assert.ok(pack.slug.length > 0);
    assert.ok(pack.name.length > 0);
    assert.ok(pack.skills.length >= 3);
    for (const memberSlug of pack.skills) {
      assert.ok(slugs.has(memberSlug), `pack ${pack.slug} references missing skill ${memberSlug}`);
      const skill = getSkill(memberSlug);
      assert.ok(skill?.packs.includes(pack.slug), `skill ${memberSlug} missing pack ${pack.slug}`);
    }
  }

  const gtfs = getSkill("gtfs-realtime-reconciler");
  assert.ok(gtfs, "gtfs-realtime-reconciler must exist");
  assert.match(gtfs.description, /post-24:00/);
  assert.doesNotMatch(gtfs.description, />24:00/);
});

test("searchSkills supports keyword search, category/audience/pack filters, and limit", () => {
  const gtfsRes = searchSkills({ query: "gtfs post-24:00" });
  assert.ok(gtfsRes.total >= 1);
  assert.equal(gtfsRes.skills[0]?.slug, "gtfs-realtime-reconciler");
  assert.equal(gtfsRes.skills[0]?.resourceUri, "travelkit://skills/gtfs-realtime-reconciler");
  assert.equal(
    gtfsRes.skills[0]?.installCommand,
    "npx skills add travelkitdev/skills --skill=gtfs-realtime-reconciler",
  );

  const hotelPack = searchSkills({ pack: "hotel-content-pipeline", limit: 20 });
  assert.equal(hotelPack.total, 4);
  assert.deepEqual(
    hotelPack.skills.map((s) => s.slug).sort(),
    ["cancellation-policy-parser", "hotel-mapping", "rate-normalizer", "room-mapping"],
  );

  const agentOnly = searchSkills({ audience: "agent", limit: 50 });
  assert.equal(agentOnly.total, 21);
  assert.ok(agentOnly.skills.every((s) => s.metadata.audience === "agent"));

  const devOnly = searchSkills({ audience: "developer", limit: 50 });
  assert.equal(devOnly.total, 29);
  assert.ok(devOnly.skills.every((s) => s.metadata.audience === "developer"));

  const paymentsCat = searchSkills({ category: "payments", limit: 20 });
  assert.ok(paymentsCat.total >= 3);
  assert.ok(paymentsCat.skills.every((s) => s.metadata.categories.includes("payments")));

  const byPackName = searchSkills({ query: "Hotel content pipeline" });
  assert.ok(byPackName.skills.some((s) => s.slug === "hotel-mapping"));
});

test("getSkill and listSkillPacks return full metadata, markdown, and pack details", () => {
  const skill = getSkill("fare-rules-parser");
  assert.ok(skill);
  assert.equal(skill.slug, "fare-rules-parser");
  assert.equal(skill.resourceUri, "travelkit://skills/fare-rules-parser");
  assert.equal(skill.pageUrl, "https://travelkit.dev/skills/fare-rules-parser");
  assert.equal(
    skill.installCommand,
    "npx skills add travelkitdev/skills --skill=fare-rules-parser",
  );
  assert.ok(skill.markdown.includes("fare-rules-parser"));
  assert.equal(getSkill("nonexistent-skill-xyz"), undefined);

  const allPacks = listSkillPacks();
  assert.equal(allPacks.total, 8);
  assert.equal(allPacks.packs.length, 8);

  const onePack = listSkillPacks("safe-booking-agent-kit");
  assert.equal(onePack.pack.slug, "safe-booking-agent-kit");
  assert.equal(onePack.pack.members.length, 3);
  assert.ok(onePack.pack.members.every((m) => typeof m.summary === "string" && m.summary.length > 0));
  assert.throws(() => listSkillPacks("unknown-pack"), /Unknown skill pack/);
});

test("MCP handler supports tools, resources, prompts, dual-era versions, and validation", () => {
  const modern = createMcpHandler();

  // server/discover exposes tools, resources, and prompts capabilities
  const disc = modern({ jsonrpc: "2.0", id: 1, method: "server/discover", params: { _meta: META } });
  assert.equal(disc.result.resultType, "complete");
  assert.ok("tools" in disc.result.capabilities);
  assert.ok("resources" in disc.result.capabilities);
  assert.ok("prompts" in disc.result.capabilities);

  // tools/list
  const toolsRes = modern({ jsonrpc: "2.0", id: 2, method: "tools/list", params: { _meta: META } });
  assert.deepEqual(
    toolsRes.result.tools.map((t) => t.name),
    ["skills_search", "skills_get", "skills_list_packs"],
  );
  assert.equal(TOOLS.length, 3);
  assert.ok(toolsRes.result.tools.every((t) => t.annotations.readOnlyHint === true));

  // tools/call skills_search, skills_get, skills_list_packs
  const searchRes = modern({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { _meta: META, name: "skills_search", arguments: { query: "schengen" } },
  });
  assert.equal(searchRes.result.isError, false);
  assert.equal(searchRes.result.structuredContent.skills[0].slug, "schengen-90-180-calculator");

  const getRes = modern({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { _meta: META, name: "skills_get", arguments: { slug: "gtfs-realtime-reconciler" } },
  });
  assert.equal(getRes.result.isError, false);
  assert.match(getRes.result.structuredContent.description, /post-24:00/);
  assert.ok(getRes.result.structuredContent.markdown.includes("GTFS"));

  const missingSkill = modern({
    jsonrpc: "2.0",
    id: 5,
    method: "tools/call",
    params: { _meta: META, name: "skills_get", arguments: { slug: "nope" } },
  });
  assert.equal(missingSkill.result.isError, true);

  const packsRes = modern({
    jsonrpc: "2.0",
    id: 6,
    method: "tools/call",
    params: { _meta: META, name: "skills_list_packs", arguments: {} },
  });
  assert.equal(packsRes.result.isError, false);
  assert.equal(packsRes.result.structuredContent.packs.length, 8);

  // Prototype keys rejected
  const protoRes = modern({
    jsonrpc: "2.0",
    id: 7,
    method: "tools/call",
    params: { _meta: META, name: "skills_search", arguments: { query: "hotel", toString: "x" } },
  });
  assert.equal(protoRes.result.isError, true);
  assert.match(protoRes.result.content[0].text, /unknown argument "toString"/);

  // resources/list & resources/read
  const resList = modern({
    jsonrpc: "2.0",
    id: 8,
    method: "resources/list",
    params: { _meta: META },
  });
  assert.equal(resList.result.resources.length, 50);
  const gtfsResource = resList.result.resources.find(
    (r) => r.uri === "travelkit://skills/gtfs-realtime-reconciler",
  );
  assert.ok(gtfsResource);
  assert.equal(gtfsResource.mimeType, "text/markdown");

  const resRead = modern({
    jsonrpc: "2.0",
    id: 9,
    method: "resources/read",
    params: { _meta: META, uri: "travelkit://skills/gtfs-realtime-reconciler" },
  });
  assert.equal(resRead.result.contents.length, 1);
  assert.equal(resRead.result.contents[0].uri, "travelkit://skills/gtfs-realtime-reconciler");
  assert.equal(resRead.result.contents[0].mimeType, "text/markdown");
  assert.match(resRead.result.contents[0].text, /post-24:00/);

  const resUnknown = modern({
    jsonrpc: "2.0",
    id: 10,
    method: "resources/read",
    params: { _meta: META, uri: "travelkit://skills/does-not-exist" },
  });
  assert.equal(resUnknown.error.code, ERROR.resourceNotFound);

  // prompts/list & prompts/get (without and with task)
  const promptsList = modern({
    jsonrpc: "2.0",
    id: 11,
    method: "prompts/list",
    params: { _meta: META },
  });
  assert.equal(promptsList.result.prompts.length, 50);
  const firstPrompt = promptsList.result.prompts.find((p) => p.name === "trip-planner");
  assert.ok(firstPrompt);
  assert.equal(firstPrompt.arguments[0].name, "task");
  assert.equal(firstPrompt.arguments[0].required, false);

  const promptNoTask = modern({
    jsonrpc: "2.0",
    id: 12,
    method: "prompts/get",
    params: { _meta: META, name: "trip-planner" },
  });
  assert.equal(promptNoTask.result.messages.length, 1);
  assert.equal(promptNoTask.result.messages[0].role, "user");
  assert.ok(promptNoTask.result.messages[0].content.text.includes("trip-planner"));

  const promptWithTask = modern({
    jsonrpc: "2.0",
    id: 13,
    method: "prompts/get",
    params: {
      _meta: META,
      name: "trip-planner",
      arguments: { task: "Plan 4 days in Kyoto in November" },
    },
  });
  assert.match(promptWithTask.result.messages[0].content.text, /Plan 4 days in Kyoto in November/);

  const promptUnknown = modern({
    jsonrpc: "2.0",
    id: 14,
    method: "prompts/get",
    params: { _meta: META, name: "unknown-prompt" },
  });
  assert.equal(promptUnknown.error.code, ERROR.invalidParams);

  // Legacy 2025-11-25 protocol handshake
  const legacy = createMcpHandler();
  const initRes = legacy({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "0" } },
  });
  assert.equal(initRes.result.protocolVersion, "2025-11-25");
  assert.ok("resources" in initRes.result.capabilities);
  assert.ok("prompts" in initRes.result.capabilities);
  assert.equal(legacy({ jsonrpc: "2.0", method: "notifications/initialized" }), null);

  const legacyRead = legacy({
    jsonrpc: "2.0",
    id: 2,
    method: "resources/read",
    params: { uri: "travelkit://skills/hotel-mapping" },
  });
  assert.ok(!("resultType" in legacyRead.result));
  assert.equal(legacyRead.result.contents[0].mimeType, "text/markdown");

  // Bundled references/*.md documents are exposed on skills_get and via resources/read
  const acrissTool = modern({
    jsonrpc: "2.0",
    id: 15,
    method: "tools/call",
    params: { _meta: META, name: "skills_get", arguments: { slug: "acriss-car-code-normalizer" } },
  });
  const refs = acrissTool.result.structuredContent.references;
  assert.ok(Array.isArray(refs) && refs.length >= 1);
  assert.equal(refs[0].path, "references/acriss-matrix.md");
  assert.equal(
    refs[0].uri,
    "travelkit://skills/acriss-car-code-normalizer/references/acriss-matrix.md",
  );
  assert.match(refs[0].content, /Pick up \(Double Cab, 4-Door\)/);

  const refRead = modern({
    jsonrpc: "2.0",
    id: 16,
    method: "resources/read",
    params: {
      _meta: META,
      uri: "travelkit://skills/acriss-car-code-normalizer/references/acriss-matrix.md",
    },
  });
  assert.equal(refRead.result.contents[0].mimeType, "text/markdown");
  assert.match(refRead.result.contents[0].text, /Pick up \(Single\/Extended Cab, 2-Door\)/);

  const badRef = modern({
    jsonrpc: "2.0",
    id: 17,
    method: "resources/read",
    params: { _meta: META, uri: "travelkit://skills/acriss-car-code-normalizer/references/../SKILL.md" },
  });
  assert.equal(badRef.error.code, ERROR.resourceNotFound);
});

test("stdio binary responds to JSON-RPC end to end", async () => {
  const bin = fileURLToPath(new URL("../dist/bin.js", import.meta.url));
  const messages = [
    { jsonrpc: "2.0", id: 1, method: "server/discover", params: { _meta: META } },
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { _meta: META, name: "skills_get", arguments: { slug: "hotel-mapping" } },
    },
    {
      jsonrpc: "2.0",
      id: 3,
      method: "resources/list",
      params: { _meta: META },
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

  assert.equal(responses.length, 3);
  assert.ok(responses[0].result.supportedVersions.includes("2026-07-28"));
  assert.equal(responses[1].result.structuredContent.slug, "hotel-mapping");
  assert.equal(responses[2].result.resources.length, 50);
});

test("resources/list and prompts/list use concise summaries, tools expose outputSchema, enums are case-insensitive, and invalid JSON-RPC ids fail cleanly", () => {
  const handle = createMcpHandler();
  const toolsRes = handle({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } });
  for (const tool of toolsRes.result.tools) {
    assert.equal(tool.outputSchema?.type, "object", `missing outputSchema on ${tool.name}`);
  }

  const resList = handle({ jsonrpc: "2.0", id: 2, method: "resources/list", params: { _meta: META } });
  const promptsList = handle({ jsonrpc: "2.0", id: 3, method: "prompts/list", params: { _meta: META } });
  const sampleSkill = SKILLS.find((s) => s.slug === "gtfs-realtime-reconciler");
  assert.ok(sampleSkill);

  const sampleResource = resList.result.resources.find((r) => r.name === sampleSkill.slug);
  const samplePrompt = promptsList.result.prompts.find((p) => p.name === sampleSkill.slug);
  assert.equal(sampleResource.description, sampleSkill.summary);
  assert.equal(samplePrompt.description, sampleSkill.summary);
  assert.ok(
    sampleResource.description.length < sampleSkill.description.length,
    "listing description should use concise summary rather than full description",
  );

  // Case-insensitive audience enum
  const upperAudience = handle({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { _meta: META, name: "skills_search", arguments: { audience: "AGENT", limit: 5 } },
  });
  assert.equal(upperAudience.result.isError, false);
  assert.equal(upperAudience.result.structuredContent.total, 21);

  for (const badId of [{ bad: true }, true, [], Number.NaN]) {
    const res = handle({ jsonrpc: "2.0", id: badId, method: "ping" });
    assert.equal(res.id, null);
    assert.equal(res.error.code, ERROR.invalidRequest);
    assert.match(res.error.message, /"id"/);
  }
});
