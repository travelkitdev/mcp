import assert from "node:assert/strict";
import test from "node:test";

import worker from "../dist/worker.js";

const BASE = "https://mcp.travelkit.dev";
const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "worker-test", version: "0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

async function postRpc(path, body, headers = {}) {
  const autoHeaders = {};
  if (
    body &&
    typeof body === "object" &&
    !Array.isArray(body) &&
    body.params &&
    typeof body.params === "object" &&
    body.params._meta &&
    body.params._meta["io.modelcontextprotocol/protocolVersion"] === "2026-07-28"
  ) {
    autoHeaders.Accept = "application/json";
    autoHeaders["MCP-Protocol-Version"] = "2026-07-28";
    if (typeof body.method === "string") {
      autoHeaders["Mcp-Method"] = body.method;
      if (
        (body.method === "tools/call" || body.method === "prompts/get") &&
        typeof body.params.name === "string"
      ) {
        autoHeaders["Mcp-Name"] = body.params.name;
      } else if (body.method === "resources/read" && typeof body.params.uri === "string") {
        autoHeaders["Mcp-Name"] = body.params.uri;
      }
    }
  }
  const merged = { "Content-Type": "application/json", ...autoHeaders, ...headers };
  for (const [k, v] of Object.entries(merged)) {
    if (v === undefined) delete merged[k];
  }
  const req = new Request(`${BASE}${path}`, {
    method: "POST",
    headers: merged,
    body: JSON.stringify(body),
  });
  return worker.fetch(req);
}

test("GET / returns discovery index for JSON clients and HTML landing page for browsers", async () => {
  const res = await worker.fetch(new Request(`${BASE}/`, { method: "GET" }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
  const json = await res.json();
  assert.equal(json.status, "ok");
  assert.equal(json.transport, "streamable-http");
  assert.equal(json.unifiedEndpoint.path, "/mcp");
  assert.equal(json.unifiedEndpoint.url, `${BASE}/mcp`);
  assert.equal(json.unifiedEndpoint.name, "travelkit-mcp");
  assert.equal(json.unifiedEndpoint.tools.length, 18);
  assert.deepEqual(
    json.endpoints.map((e) => e.path),
    ["/catalog", "/airports", "/codes", "/passenger-rights", "/itinerary", "/skills"],
  );

  const htmlRes = await worker.fetch(
    new Request(`${BASE}/`, {
      method: "GET",
      headers: { Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" },
    }),
  );
  assert.equal(htmlRes.status, 200);
  assert.ok(htmlRes.headers.get("Content-Type")?.includes("text/html"));
  const html = await htmlRes.text();
  assert.ok(html.includes("TravelKit Remote MCP Host"));
  assert.ok(html.includes("POST /mcp"));
  assert.ok(html.includes("POST /airports"));
  assert.ok(html.includes("POST /passenger-rights"));
  assert.ok(html.includes("POST /skills"));

  const healthRes = await worker.fetch(
    new Request(`${BASE}/health`, {
      method: "GET",
      headers: { Accept: "text/html" },
    }),
  );
  assert.equal(healthRes.status, 200);
  assert.ok(healthRes.headers.get("Content-Type")?.includes("application/json"));
  const health = await healthRes.json();
  assert.equal(health.status, "ok");
  assert.equal(health.version, "0.2.4");
  assert.equal(typeof health.buildSha, "string");
  assert.equal(typeof health.catalogRecordCount, "number");
  assert.equal(health.unifiedEndpoint, `${BASE}/mcp`);
  assert.equal(health.serverCount, 6);
  assert.equal(health.toolCount, 18);
  assert.equal(health.auth, "none");
  assert.equal(health.readOnly, true);
  assert.equal("endpoints" in health, false, "/health should be slim without full endpoints array");

  const indexRes = await worker.fetch(new Request(`${BASE}/index.json`, { method: "GET" }));
  assert.equal(indexRes.status, 200);
  const indexJson = await indexRes.json();
  assert.equal(indexJson.endpoints.length, 6);
  assert.equal(indexJson.rateLimit.requestsPerMinutePerIp, 180);
  assert.ok(indexJson.usageGuidance.unified.includes("/mcp"));
  assert.ok(indexJson.usageGuidance.modular.includes("/airports"));
  assert.ok(indexJson.selfHost.command.includes("npx -y @travelkit/"));

  // HTML landing page brand header, favicon, dedicated OG image, copy buttons, strict CSP, quick starts above tool chips
  const csp = htmlRes.headers.get("Content-Security-Policy") ?? "";
  const scriptSrcDirective = csp
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("script-src"));
  assert.equal(scriptSrcDirective, "script-src 'self'");
  assert.ok(!scriptSrcDirective.includes("'unsafe-inline'"));
  assert.ok(!scriptSrcDirective.includes("'unsafe-eval'"));

  assert.ok(html.includes('href="data:image/svg+xml,'));
  assert.ok(html.includes('property="og:image" content="https://mcp.travelkit.dev/og.png"'));
  assert.ok(html.includes('property="og:image:width" content="1200"'));
  assert.ok(html.includes('property="og:image:height" content="630"'));
  assert.ok(html.includes('property="og:image:type" content="image/png"'));
  assert.ok(
    html.includes(
      'property="og:image:alt" content="TravelKit Remote MCP — Keyless Streamable HTTP MCP endpoints (/mcp and /sandbox)"',
    ),
  );
  assert.ok(html.includes('name="twitter:image" content="https://mcp.travelkit.dev/og.png"'));
  assert.ok(
    html.includes(
      'name="twitter:image:alt" content="TravelKit Remote MCP — Keyless Streamable HTTP MCP endpoints (/mcp and /sandbox)"',
    ),
  );
  assert.ok(html.includes('<script src="/copy.js" defer></script>'));
  assert.ok(html.includes('aria-live="polite"'));
  assert.equal(
    (html.match(/data-copy="https:\/\/mcp\.travelkit\.dev\/mcp"/g) ?? []).length,
    3,
    "Expected /mcp copy buttons in banner, connectors card, and unified card",
  );
  assert.ok(html.includes('data-copy="https://mcp.travelkit.dev/sandbox"'));
  for (const modPath of ["/catalog", "/airports", "/codes", "/passenger-rights", "/itinerary", "/skills"]) {
    assert.ok(
      html.includes(`data-copy="https://mcp.travelkit.dev${modPath}"`),
      `Missing copy button for modular endpoint ${modPath}`,
    );
  }
  assert.equal(
    (html.match(/data-copy-code/g) ?? []).length,
    5,
    "Expected 5 code-block copy buttons across Quick Start cards",
  );
  assert.equal((html.match(/class="code-wrap"/g) ?? []).length, 5);
  assert.ok(html.includes("--bg:#0b1220"));
  assert.ok(html.includes("--accent:#5eead4"));
  assert.ok(html.includes(".cursor/mcp.json"));
  assert.ok(html.includes(".vscode/mcp.json"));
  assert.ok(html.includes('"servers"'));
  assert.ok(html.includes("~/.codex/config.toml"));
  assert.ok(html.includes("[mcp_servers.travelkit]"));
  assert.ok(html.includes("claude mcp add --transport http travelkit"));
  assert.ok(html.includes("Settings → Connectors → Add custom connector"));
  assert.ok(html.includes("claude_desktop_config.json"));
  assert.ok(html.includes("airport_distance"));
  const qsIdx = html.indexOf("Quick Start by Client");
  const chipsIdx = html.indexOf('<span class="chip">');
  assert.ok(qsIdx > 0 && chipsIdx > 0 && qsIdx < chipsIdx, "Quick Start blocks must appear above tool chips");

  // RFC Accept q= quality value negotiation
  const jsonPreferredRes = await worker.fetch(
    new Request(`${BASE}/`, {
      method: "GET",
      headers: { Accept: "text/html;q=0.5, application/json;q=0.9" },
    }),
  );
  assert.ok(jsonPreferredRes.headers.get("Content-Type")?.includes("application/json"));

  const htmlPreferredRes = await worker.fetch(
    new Request(`${BASE}/`, {
      method: "GET",
      headers: { Accept: "application/json;q=0.5, text/html;q=1.0" },
    }),
  );
  assert.ok(htmlPreferredRes.headers.get("Content-Type")?.includes("text/html"));

  const htmlZeroRes = await worker.fetch(
    new Request(`${BASE}/`, {
      method: "GET",
      headers: { Accept: "text/html;q=0, application/json" },
    }),
  );
  assert.ok(htmlZeroRes.headers.get("Content-Type")?.includes("application/json"));

  // Social preview unfurlers (LinkedInBot, Slackbot, Twitterbot) often send Accept: */* or omit Accept.
  const linkedinRes = await worker.fetch(
    new Request(`${BASE}/`, {
      method: "GET",
      headers: {
        Accept: "*/*",
        "User-Agent": "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
      },
    }),
  );
  assert.ok(linkedinRes.headers.get("Content-Type")?.includes("text/html"));
  assert.equal(linkedinRes.headers.get("Vary"), "Accept, User-Agent");
  assert.match(await linkedinRes.text(), /property="og:image" content="https:\/\/mcp\.travelkit\.dev\/og\.png"/);

  const slackNoAccept = await worker.fetch(
    new Request(`${BASE}/`, {
      method: "GET",
      headers: { "User-Agent": "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)" },
    }),
  );
  assert.ok(slackNoAccept.headers.get("Content-Type")?.includes("text/html"));

  // Explicit application/json still wins even for a bot UA.
  const botJsonRes = await worker.fetch(
    new Request(`${BASE}/`, {
      method: "GET",
      headers: { Accept: "application/json", "User-Agent": "LinkedInBot/1.0" },
    }),
  );
  assert.ok(botJsonRes.headers.get("Content-Type")?.includes("application/json"));
});

test("HEAD supports /, /health, static text routes, discovery endpoints, and 404 with empty bodies", async () => {
  const headRootJson = await worker.fetch(new Request(`${BASE}/`, { method: "HEAD" }));
  assert.equal(headRootJson.status, 200);
  assert.ok(headRootJson.headers.get("Content-Type")?.includes("application/json"));
  assert.equal(headRootJson.headers.get("Vary"), "Accept, User-Agent");
  assert.equal(await headRootJson.text(), "");

  const headRootHtml = await worker.fetch(
    new Request(`${BASE}/`, { method: "HEAD", headers: { Accept: "text/html" } }),
  );
  assert.equal(headRootHtml.status, 200);
  assert.ok(headRootHtml.headers.get("Content-Type")?.includes("text/html"));
  assert.equal(headRootHtml.headers.get("X-Frame-Options"), "DENY");
  assert.equal(await headRootHtml.text(), "");

  const headHealth = await worker.fetch(new Request(`${BASE}/health`, { method: "HEAD" }));
  assert.equal(headHealth.status, 200);
  assert.ok(headHealth.headers.get("Content-Type")?.includes("application/json"));
  assert.equal(await headHealth.text(), "");

  const headLlms = await worker.fetch(new Request(`${BASE}/llms.txt`, { method: "HEAD" }));
  assert.equal(headLlms.status, 200);
  assert.ok(headLlms.headers.get("Content-Type")?.includes("text/plain"));
  assert.equal(await headLlms.text(), "");

  const headRobots = await worker.fetch(new Request(`${BASE}/robots.txt`, { method: "HEAD" }));
  assert.equal(headRobots.status, 200);
  assert.ok(headRobots.headers.get("Content-Type")?.includes("text/plain"));
  assert.equal(await headRobots.text(), "");

  const headCard = await worker.fetch(
    new Request(`${BASE}/.well-known/mcp/server-card.json`, { method: "HEAD" }),
  );
  assert.equal(headCard.status, 200);
  assert.ok(headCard.headers.get("Content-Type")?.includes("application/json"));
  assert.equal(await headCard.text(), "");

  const headServer = await worker.fetch(new Request(`${BASE}/airports`, { method: "HEAD" }));
  assert.equal(headServer.status, 200);
  assert.ok(headServer.headers.get("Content-Type")?.includes("application/json"));
  assert.equal(await headServer.text(), "");

  const headSkills = await worker.fetch(new Request(`${BASE}/skills`, { method: "HEAD" }));
  assert.equal(headSkills.status, 200);
  assert.ok(headSkills.headers.get("Content-Type")?.includes("application/json"));
  assert.equal(await headSkills.text(), "");

  const headUnified = await worker.fetch(new Request(`${BASE}/mcp`, { method: "HEAD" }));
  assert.equal(headUnified.status, 200);
  assert.ok(headUnified.headers.get("Content-Type")?.includes("application/json"));
  assert.equal(await headUnified.text(), "");

  const headNotFound = await worker.fetch(new Request(`${BASE}/unknown`, { method: "HEAD" }));
  assert.equal(headNotFound.status, 404);
  assert.equal(await headNotFound.text(), "");
});

test("OPTIONS handles CORS preflight cleanly", async () => {
  const res = await worker.fetch(new Request(`${BASE}/airports`, { method: "OPTIONS" }));
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
  assert.ok(res.headers.get("Access-Control-Allow-Methods")?.includes("POST"));
});

test("POST /catalog serves tools/list and tools/call", async () => {
  const listRes = await postRpc("/catalog", {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: { _meta: META },
  });
  assert.equal(listRes.status, 200);
  const listJson = await listRes.json();
  assert.equal(listJson.result.resultType, "complete");
  assert.deepEqual(
    listJson.result.tools.map((t) => t.name),
    ["catalog_search", "catalog_list", "catalog_get", "catalog_info"],
  );

  const callRes = await postRpc("/catalog", {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { _meta: META, name: "catalog_info", arguments: {} },
  });
  assert.equal(callRes.status, 200);
  const callJson = await callRes.json();
  assert.equal(callJson.result.isError, false);
  assert.ok(callJson.result.structuredContent.counts.total > 0);
});

test("POST /airports serves tools/list and tools/call", async () => {
  const listRes = await postRpc("/airports", {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: { _meta: META },
  });
  assert.equal(listRes.status, 200);
  const listJson = await listRes.json();
  assert.deepEqual(
    listJson.result.tools.map((t) => t.name),
    ["airport_lookup", "airport_distance", "airports_nearby"],
  );

  const callRes = await postRpc("/airports", {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { _meta: META, name: "airport_distance", arguments: { from: "IST", to: "LHR" } },
  });
  const callJson = await callRes.json();
  assert.equal(callJson.result.isError, false);
  assert.equal(callJson.result.structuredContent.eu261Band, "1500-3500km");
});

test("POST /codes serves tools/list and tools/call", async () => {
  const listRes = await postRpc("/codes", {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: { _meta: META },
  });
  const listJson = await listRes.json();
  assert.deepEqual(
    listJson.result.tools.map((t) => t.name),
    ["decode_acriss", "lookup_travel_code", "list_code_systems"],
  );

  const callRes = await postRpc("/codes", {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { _meta: META, name: "decode_acriss", arguments: { code: "ECMR" } },
  });
  const callJson = await callRes.json();
  assert.equal(callJson.result.isError, false);
  assert.equal(callJson.result.structuredContent.valid, true);
  assert.equal(callJson.result.structuredContent.category.label, "Economy");
});

test("POST /passenger-rights serves tools/list and tools/call", async () => {
  const listRes = await postRpc("/passenger-rights", {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: { _meta: META },
  });
  const listJson = await listRes.json();
  assert.deepEqual(
    listJson.result.tools.map((t) => t.name),
    ["evaluate_eu261", "evaluate_shy_yolcu", "passenger_rights_summary"],
  );

  const callRes = await postRpc("/passenger-rights", {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      _meta: META,
      name: "evaluate_eu261",
      arguments: {
        originCountry: "DE",
        destinationCountry: "US",
        operatingCarrierRegion: "eu",
        distanceKm: 6200,
        arrivalDelayMinutes: 260,
        disruptionType: "delay",
      },
    },
  });
  const callJson = await callRes.json();
  assert.equal(callJson.result.isError, false);
  assert.equal(callJson.result.structuredContent.amount, 600);
});

test("POST /itinerary serves tools/list and tools/call", async () => {
  const listRes = await postRpc("/itinerary", {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: { _meta: META },
  });
  const listJson = await listRes.json();
  assert.deepEqual(
    listJson.result.tools.map((t) => t.name),
    ["validate_itinerary", "itinerary_to_ics"],
  );

  const callRes = await postRpc("/itinerary", {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      _meta: META,
      name: "itinerary_to_ics",
      arguments: {
        calendarName: "Worker Test Trip",
        events: [
          {
            type: "flight",
            summary: "TK1 IST-JFK",
            startTime: "2026-08-01T10:00:00Z",
            endTime: "2026-08-01T21:00:00Z",
          },
        ],
      },
    },
  });
  const callJson = await callRes.json();
  assert.equal(callJson.result.isError, false);
  assert.ok(callJson.result.structuredContent.ics.includes("BEGIN:VCALENDAR\r\n"));
});

test("GET/POST /skills serves discovery, tools, resources, and prompts", async () => {
  const getRes = await worker.fetch(new Request(`${BASE}/skills`, { method: "GET" }));
  assert.equal(getRes.status, 200);
  const getJson = await getRes.json();
  assert.equal(getJson.name, "@travelkit/skills-mcp");
  assert.equal(getJson.path, "/skills");
  assert.deepEqual(
    getJson.tools.map((t) => t.name),
    ["skills_search", "skills_get", "skills_list_packs"],
  );

  const listRes = await postRpc("/skills", {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: { _meta: META },
  });
  assert.equal(listRes.status, 200);
  const listJson = await listRes.json();
  assert.deepEqual(
    listJson.result.tools.map((t) => t.name),
    ["skills_search", "skills_get", "skills_list_packs"],
  );

  const getSkillRes = await postRpc("/skills", {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { _meta: META, name: "skills_get", arguments: { slug: "gtfs-realtime-reconciler" } },
  });
  assert.equal(getSkillRes.status, 200);
  const getSkillJson = await getSkillRes.json();
  assert.equal(getSkillJson.result.isError, false);
  assert.equal(getSkillJson.result.structuredContent.slug, "gtfs-realtime-reconciler");
  assert.match(getSkillJson.result.structuredContent.description, /post-24:00/);
  assert.equal(
    getSkillJson.result.structuredContent.resourceUri,
    "travelkit://skills/gtfs-realtime-reconciler",
  );

  const resListRes = await postRpc("/skills", {
    jsonrpc: "2.0",
    id: 3,
    method: "resources/list",
    params: { _meta: META },
  });
  assert.equal(resListRes.status, 200);
  const resListJson = await resListRes.json();
  assert.equal(resListJson.result.resources.length, 50);

  const resReadRes = await postRpc("/skills", {
    jsonrpc: "2.0",
    id: 4,
    method: "resources/read",
    params: { _meta: META, uri: "travelkit://skills/gtfs-realtime-reconciler" },
  });
  assert.equal(resReadRes.status, 200);
  const resReadJson = await resReadRes.json();
  assert.equal(resReadJson.result.contents[0].mimeType, "text/markdown");
  assert.match(resReadJson.result.contents[0].text, /post-24:00/);

  const promptsListRes = await postRpc("/skills", {
    jsonrpc: "2.0",
    id: 5,
    method: "prompts/list",
    params: { _meta: META },
  });
  assert.equal(promptsListRes.status, 200);
  const promptsListJson = await promptsListRes.json();
  assert.equal(promptsListJson.result.prompts.length, 50);

  const promptsGetRes = await postRpc("/skills", {
    jsonrpc: "2.0",
    id: 6,
    method: "prompts/get",
    params: {
      _meta: META,
      name: "trip-planner",
      arguments: { task: "Plan 3 days in Lisbon" },
    },
  });
  assert.equal(promptsGetRes.status, 200);
  const promptsGetJson = await promptsGetRes.json();
  assert.equal(promptsGetJson.result.messages[0].role, "user");
  assert.match(promptsGetJson.result.messages[0].content.text, /Plan 3 days in Lisbon/);
});

test("stateless legacy HTTP, notifications (202), invalid JSON (400), and unknown routes (404)", async () => {
  // Stateless legacy request with MCP-Protocol-Version header
  const legacyRes = await postRpc(
    "/airports",
    { jsonrpc: "2.0", id: 10, method: "tools/list", params: {} },
    { "MCP-Protocol-Version": "2025-11-25" },
  );
  assert.equal(legacyRes.status, 200);
  const legacyJson = await legacyRes.json();
  assert.equal(legacyJson.result.tools.length, 3);
  assert.ok(!("resultType" in legacyJson.result));

  // Notification returns 202 Accepted
  const notifRes = await postRpc("/codes", {
    jsonrpc: "2.0",
    method: "notifications/initialized",
  });
  assert.equal(notifRes.status, 202);

  // Invalid JSON returns 400 with -32700
  const badJsonRes = await worker.fetch(
    new Request(`${BASE}/codes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad json",
    }),
  );
  assert.equal(badJsonRes.status, 400);
  const badJson = await badJsonRes.json();
  assert.equal(badJson.error.code, -32700);

  // Unknown path returns 404
  const notFound = await worker.fetch(new Request(`${BASE}/unknown`, { method: "GET" }));
  assert.equal(notFound.status, 404);

  // Unsupported method returns 405
  const methodNotAllowed = await worker.fetch(new Request(`${BASE}/codes`, { method: "DELETE" }));
  assert.equal(methodNotAllowed.status, 405);
});

test("MCP protocol conformance: MCP-Protocol-Version header, server/discover, batch rejection, Accept 406, Origin 403, edge rate limit 429", async () => {
  // 1. server/discover under 2026-07-28 returns serverInfo + supportedVersions + MCP-Protocol-Version header
  const discRes = await postRpc("/airports", {
    jsonrpc: "2.0",
    id: "disc-1",
    method: "server/discover",
    params: { _meta: META },
  });
  assert.equal(discRes.status, 200);
  assert.equal(discRes.headers.get("MCP-Protocol-Version"), "2026-07-28");
  const discJson = await discRes.json();
  assert.equal(discJson.result.resultType, "complete");
  assert.ok(discJson.result.supportedVersions.includes("2026-07-28"));

  // 2. JSON-RPC batch arrays are rejected with 400 (-32600) per MCP 2025-06-18 / 2026-07-28
  const batchRes = await postRpc("/airports", [
    { jsonrpc: "2.0", id: 1, method: "ping" },
    { jsonrpc: "2.0", id: 2, method: "ping" },
  ]);
  assert.equal(batchRes.status, 400);
  assert.equal((await batchRes.json()).error.code, -32600);

  // 3. Explicit incompatible Accept header returns 406
  const badAccept = await postRpc(
    "/codes",
    { jsonrpc: "2.0", id: 1, method: "ping" },
    { Accept: "text/xml" },
  );
  assert.equal(badAccept.status, 406);

  // 4. Invalid Origin returns 403
  const badOrigin = await postRpc(
    "/codes",
    { jsonrpc: "2.0", id: 1, method: "ping" },
    { Origin: "javascript:alert(1)" },
  );
  assert.equal(badOrigin.status, 403);

  // 5. Unsupported MCP-Protocol-Version header returns HTTP 400 (-32022) on both tools/list and ping
  const badVer = await postRpc(
    "/codes",
    { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
    { "MCP-Protocol-Version": "1999-01-01" },
  );
  assert.equal(badVer.status, 400);
  assert.equal((await badVer.json()).error.code, -32022);
  assert.equal(badVer.headers.get("MCP-Protocol-Version"), "2026-07-28");

  const badVerPing = await postRpc(
    "/codes",
    { jsonrpc: "2.0", id: 2, method: "ping" },
    { "MCP-Protocol-Version": "1999-01-01" },
  );
  assert.equal(badVerPing.status, 400);
  assert.equal((await badVerPing.json()).error.code, -32022);

  // 5b. Untrusted/CRLF _meta protocolVersion returns HTTP 400 (-32022) and never reflects into response header
  const crlfMeta = await postRpc("/airports", {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/list",
    params: { _meta: { "io.modelcontextprotocol/protocolVersion": "bad\r\nX-Injected: 1" } },
  });
  assert.equal(crlfMeta.status, 400);
  assert.equal((await crlfMeta.json()).error.code, -32022);
  assert.notEqual(crlfMeta.headers.get("MCP-Protocol-Version"), "bad\r\nX-Injected: 1");
  assert.equal(crlfMeta.headers.get("X-Injected"), null);

  // 5c. MCP 2026-07-28 unknown method returns HTTP 404 + JSON-RPC -32601
  const unknownModern = await postRpc(
    "/mcp",
    { jsonrpc: "2.0", id: 4, method: "travelkit/unknown_method", params: { _meta: META } },
    { "MCP-Protocol-Version": "2026-07-28" },
  );
  assert.equal(unknownModern.status, 404);
  assert.equal((await unknownModern.json()).error.code, -32601);

  // 5d. Mcp-Method header mismatch returns HTTP 400 + JSON-RPC -32020
  const methodMismatch = await postRpc(
    "/mcp",
    { jsonrpc: "2.0", id: 5, method: "tools/list", params: { _meta: META } },
    { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call" },
  );
  assert.equal(methodMismatch.status, 400);
  assert.equal((await methodMismatch.json()).error.code, -32020);

  // 5e. Modern 2026-07-28 ping returns complete envelope with serverInfo
  const modernPing = await postRpc(
    "/mcp",
    { jsonrpc: "2.0", id: 6, method: "ping", params: { _meta: META } },
    { "MCP-Protocol-Version": "2026-07-28" },
  );
  assert.equal(modernPing.status, 200);
  const modernPingJson = await modernPing.json();
  assert.equal(modernPingJson.result.resultType, "complete");
  assert.equal(modernPingJson.result._meta["io.modelcontextprotocol/serverInfo"].name, "travelkit-mcp");

  // 6. Edge MCP_IP_LIMITER binding enforces 429 on BOTH GET and POST
  const deniedGet = await worker.fetch(new Request(`${BASE}/health`, { method: "GET" }), {
    MCP_IP_LIMITER: {
      async limit() {
        return { success: false };
      },
    },
  });
  assert.equal(deniedGet.status, 429);

  // 7. Well-known server-card.json & llms.txt & robots.txt
  const cardRes = await worker.fetch(new Request(`${BASE}/.well-known/mcp/server-card.json`));
  assert.equal(cardRes.status, 200);
  const cardJson = await cardRes.json();
  assert.equal(cardJson.endpoint, `${BASE}/mcp`);
  assert.equal(cardJson.unified.tools.length, 18);
  assert.equal(cardJson.servers.length, 6);
  const llmsRes = await worker.fetch(new Request(`${BASE}/llms.txt`));
  assert.equal(llmsRes.status, 200);
  assert.equal(llmsRes.headers.get("X-Robots-Tag"), "noindex, follow");
  assert.ok((await llmsRes.text()).includes(`${BASE}/mcp`));
  const robotsRes = await worker.fetch(new Request(`${BASE}/robots.txt`));
  assert.equal(robotsRes.status, 200);
  const robotsText = await robotsRes.text();
  assert.ok(robotsText.includes("User-agent: Googlebot\nAllow: /$\n"));
  assert.ok(robotsText.includes("Disallow: /"));
  assert.equal(cardRes.headers.get("X-Robots-Tag"), "noindex, follow");
  const htmlRoot = await worker.fetch(
    new Request(`${BASE}/`, { headers: { Accept: "text/html" } }),
  );
  assert.equal(htmlRoot.status, 200);
  assert.equal(htmlRoot.headers.get("X-Robots-Tag"), null);

  // 8. Search for Agents endpoint (/.well-known/search)
  const searchRes = await worker.fetch(
    new Request("https://travelkit.dev/.well-known/search?q=duffel"),
  );
  assert.equal(searchRes.status, 200);
  assert.equal(searchRes.headers.get("Content-Type"), "text/markdown; charset=utf-8");
  assert.equal(searchRes.headers.get("Accept-Query"), "q");
  assert.equal(searchRes.headers.get("X-Robots-Tag"), "noindex, follow");
  const searchBody = await searchRes.text();
  assert.ok(searchBody.startsWith("# Search results"));
  assert.ok(searchBody.toLowerCase().includes("duffel"));

  const emptySearch = await worker.fetch(
    new Request("https://travelkit.dev/.well-known/search"),
  );
  assert.equal(emptySearch.status, 200);
  assert.ok((await emptySearch.text()).startsWith("# Search results"));

  const headSearch = await worker.fetch(
    new Request("https://travelkit.dev/.well-known/search?q=flights", { method: "HEAD" }),
  );
  assert.equal(headSearch.status, 200);
  assert.equal(headSearch.headers.get("Accept-Query"), "q");
  assert.equal(await headSearch.text(), "");
});

test("Legacy MCP protocol version 2024-11-05 succeeds on initialize and subsequent HTTP calls", async () => {
  const initRes = await postRpc("/airports", {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "legacy-client", version: "1.0" },
    },
  });
  assert.equal(initRes.status, 200);
  assert.equal(initRes.headers.get("MCP-Protocol-Version"), "2024-11-05");
  const initJson = await initRes.json();
  assert.equal(initJson.result.protocolVersion, "2024-11-05");

  const listRes = await postRpc(
    "/airports",
    { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
    { "MCP-Protocol-Version": "2024-11-05" },
  );
  assert.equal(listRes.status, 200);
  assert.equal(listRes.headers.get("MCP-Protocol-Version"), "2024-11-05");
  const listJson = await listRes.json();
  assert.ok(Array.isArray(listJson.result.tools));
  assert.ok(listJson.result.tools.length >= 3);
});

test("Unified GET/POST /mcp exposes all 18 tools, 50 skill resources & prompts across 2026-07-28 and legacy MCP", async () => {
  // 1. GET /mcp discovery metadata
  const getRes = await worker.fetch(new Request(`${BASE}/mcp`, { method: "GET" }));
  assert.equal(getRes.status, 200);
  const getJson = await getRes.json();
  assert.equal(getJson.name, "travelkit-mcp");
  assert.equal(getJson.path, "/mcp");
  assert.equal(getJson.unified, true);
  assert.equal(getJson.tools.length, 18);
  assert.deepEqual(getJson.includedServers, [
    "/catalog",
    "/airports",
    "/codes",
    "/passenger-rights",
    "/itinerary",
    "/skills",
  ]);
  assert.deepEqual(getJson.capabilities, ["tools", "resources", "prompts"]);

  // 2. GET /mcp with Accept: text/event-stream returns 405
  const sseRes = await worker.fetch(
    new Request(`${BASE}/mcp`, { method: "GET", headers: { Accept: "text/event-stream" } }),
  );
  assert.equal(sseRes.status, 405);
  assert.equal(sseRes.headers.get("Allow"), "POST, OPTIONS");

  // 3. Modern 2026-07-28 server/discover
  const discRes = await postRpc("/mcp", {
    jsonrpc: "2.0",
    id: "u-disc",
    method: "server/discover",
    params: { _meta: META },
  });
  assert.equal(discRes.status, 200);
  assert.equal(discRes.headers.get("MCP-Protocol-Version"), "2026-07-28");
  const discJson = await discRes.json();
  assert.equal(discJson.result.resultType, "complete");
  assert.deepEqual(discJson.result._meta["io.modelcontextprotocol/serverInfo"], {
    name: "travelkit-mcp",
    version: "0.2.4",
  });
  assert.ok(discJson.result.capabilities.tools);
  assert.ok(discJson.result.capabilities.resources);
  assert.ok(discJson.result.capabilities.prompts);

  // 4. Modern 2026-07-28 tools/list returns all 18 tools with read-only annotations
  const listRes = await postRpc("/mcp", {
    jsonrpc: "2.0",
    id: "u-list",
    method: "tools/list",
    params: { _meta: META },
  });
  assert.equal(listRes.status, 200);
  const listJson = await listRes.json();
  assert.equal(listJson.result.resultType, "complete");
  assert.equal(listJson.result.tools.length, 18);
  assert.ok(
    listJson.result.tools.every(
      (t) =>
        t.annotations?.readOnlyHint === true &&
        t.annotations?.destructiveHint === false &&
        t.annotations?.openWorldHint === false &&
        t.outputSchema?.type === "object",
    ),
  );

  // 5. Modern tools/call routes cleanly to all 6 underlying servers and normalizes serverInfo
  const calls = [
    { name: "catalog_info", args: {}, check: (sc) => sc.counts.total > 0 },
    { name: "airport_distance", args: { from: "IST", to: "LHR" }, check: (sc) => sc.eu261Band === "1500-3500km" },
    { name: "decode_acriss", args: { code: "ECMR" }, check: (sc) => sc.valid === true },
    {
      name: "evaluate_eu261",
      args: {
        originCountry: "DE",
        destinationCountry: "US",
        operatingCarrierRegion: "eu",
        distanceKm: 6200,
        arrivalDelayMinutes: 260,
        disruptionType: "delay",
      },
      check: (sc) => sc.amount === 600,
    },
    {
      name: "itinerary_to_ics",
      args: {
        calendarName: "Unified Trip",
        events: [
          {
            type: "flight",
            summary: "TK1 IST-JFK",
            startTime: "2026-08-01T10:00:00Z",
            endTime: "2026-08-01T21:00:00Z",
          },
        ],
      },
      check: (sc) => sc.ics.includes("BEGIN:VCALENDAR\r\n"),
    },
    {
      name: "skills_get",
      args: { slug: "gtfs-realtime-reconciler" },
      check: (sc) => sc.slug === "gtfs-realtime-reconciler",
    },
  ];
  for (const c of calls) {
    const res = await postRpc("/mcp", {
      jsonrpc: "2.0",
      id: `call-${c.name}`,
      method: "tools/call",
      params: { _meta: META, name: c.name, arguments: c.args },
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.result.isError, false, `${c.name} returned error`);
    assert.ok(c.check(json.result.structuredContent), `${c.name} structuredContent check failed`);
    assert.deepEqual(json.result._meta["io.modelcontextprotocol/serverInfo"], {
      name: "travelkit-mcp",
      version: "0.2.4",
    });
  }

  // 6. Unknown tool returns -32602; unknown method returns -32601; notification returns 202
  const unknownTool = await postRpc("/mcp", {
    jsonrpc: "2.0",
    id: "u-bad-tool",
    method: "tools/call",
    params: { _meta: META, name: "does_not_exist", arguments: {} },
  });
  assert.equal((await unknownTool.json()).error.code, -32602);

  const unknownMethod = await postRpc("/mcp", {
    jsonrpc: "2.0",
    id: "u-bad-method",
    method: "unknown/method",
    params: { _meta: META },
  });
  assert.equal((await unknownMethod.json()).error.code, -32601);

  const notif = await postRpc("/mcp", { jsonrpc: "2.0", method: "notifications/initialized" });
  assert.equal(notif.status, 202);

  // 7. Resources & prompts delegate seamlessly through /mcp
  const resList = await postRpc("/mcp", {
    jsonrpc: "2.0",
    id: "u-res-list",
    method: "resources/list",
    params: { _meta: META },
  });
  const resListJson = await resList.json();
  assert.equal(resListJson.result.resources.length, 50);
  assert.equal(resListJson.result._meta["io.modelcontextprotocol/serverInfo"].name, "travelkit-mcp");

  const resRead = await postRpc("/mcp", {
    jsonrpc: "2.0",
    id: "u-res-read",
    method: "resources/read",
    params: { _meta: META, uri: "travelkit://skills/gtfs-realtime-reconciler" },
  });
  const resReadJson = await resRead.json();
  assert.equal(resReadJson.result.contents[0].mimeType, "text/markdown");
  assert.match(resReadJson.result.contents[0].text, /post-24:00/);

  const promptsGet = await postRpc("/mcp", {
    jsonrpc: "2.0",
    id: "u-prompt-get",
    method: "prompts/get",
    params: { _meta: META, name: "trip-planner", arguments: { task: "3 days in Kyoto" } },
  });
  const promptsGetJson = await promptsGet.json();
  assert.match(promptsGetJson.result.messages[0].content.text, /3 days in Kyoto/);

  // 8. Legacy initialize + stateless legacy tools/list & tools/call (2025-11-25)
  const initRes = await postRpc("/mcp", {
    jsonrpc: "2.0",
    id: "u-init",
    method: "initialize",
    params: {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "chatgpt-connector", version: "1.0" },
    },
  });
  assert.equal(initRes.status, 200);
  assert.equal(initRes.headers.get("MCP-Protocol-Version"), "2025-11-25");
  const initJson = await initRes.json();
  assert.equal(initJson.result.serverInfo.name, "travelkit-mcp");
  assert.ok(initJson.result.capabilities.tools);
  assert.ok(initJson.result.capabilities.resources);
  assert.ok(initJson.result.capabilities.prompts);

  const legacyList = await postRpc(
    "/mcp",
    { jsonrpc: "2.0", id: "u-leg-list", method: "tools/list", params: {} },
    { "MCP-Protocol-Version": "2025-11-25" },
  );
  const legacyListJson = await legacyList.json();
  assert.equal(legacyListJson.result.tools.length, 18);
  assert.ok(!("resultType" in legacyListJson.result));

  const legacyCall = await postRpc(
    "/mcp",
    {
      jsonrpc: "2.0",
      id: "u-leg-call",
      method: "tools/call",
      params: { name: "airport_distance", arguments: { from: "IST", to: "LHR" } },
    },
    { "MCP-Protocol-Version": "2025-11-25" },
  );
  const legacyCallJson = await legacyCall.json();
  assert.equal(legacyCallJson.result.isError, false);
  assert.equal(legacyCallJson.result.structuredContent.eu261Band, "1500-3500km");
  assert.ok(!("resultType" in legacyCallJson.result));
});

test("GET/HEAD /.well-known/openai-apps-challenge serves OPENAI_APPS_CHALLENGE secret when set and 404 otherwise", async () => {
  const unsetRes = await worker.fetch(new Request(`${BASE}/.well-known/openai-apps-challenge`, { method: "GET" }));
  assert.equal(unsetRes.status, 404);
  assert.equal(unsetRes.headers.get("Cache-Control"), "no-store");

  const whitespaceRes = await worker.fetch(
    new Request(`${BASE}/.well-known/openai-apps-challenge`, { method: "GET" }),
    { OPENAI_APPS_CHALLENGE: "   \n  " },
  );
  assert.equal(whitespaceRes.status, 404);

  const setRes = await worker.fetch(
    new Request(`${BASE}/.well-known/openai-apps-challenge`, { method: "GET" }),
    { OPENAI_APPS_CHALLENGE: "  openai-verify-token-12345  \n" },
  );
  assert.equal(setRes.status, 200);
  assert.equal(setRes.headers.get("Content-Type"), "text/plain; charset=utf-8");
  assert.equal(setRes.headers.get("Cache-Control"), "no-store");
  assert.equal(setRes.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(await setRes.text(), "openai-verify-token-12345");

  const headSetRes = await worker.fetch(
    new Request(`${BASE}/.well-known/openai-apps-challenge`, { method: "HEAD" }),
    { OPENAI_APPS_CHALLENGE: "openai-verify-token-12345" },
  );
  assert.equal(headSetRes.status, 200);
  assert.equal(await headSetRes.text(), "");
});

test("GET/HEAD /og.png serves dedicated 1200x630 PNG with cache and CORS headers", async () => {
  const getRes = await worker.fetch(new Request(`${BASE}/og.png`, { method: "GET" }));
  assert.equal(getRes.status, 200);
  assert.equal(getRes.headers.get("Content-Type"), "image/png");
  assert.equal(getRes.headers.get("Cache-Control"), "public, max-age=86400");
  assert.equal(getRes.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(getRes.headers.get("Access-Control-Allow-Origin"), "*");

  const bytes = new Uint8Array(await getRes.arrayBuffer());
  assert.ok(bytes.byteLength > 1000, "PNG should contain image data");
  assert.deepEqual([...bytes.slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(view.getUint32(16, false), 1200);
  assert.equal(view.getUint32(20, false), 630);

  const headRes = await worker.fetch(new Request(`${BASE}/og.png`, { method: "HEAD" }));
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get("Content-Type"), "image/png");
  assert.equal(headRes.headers.get("Cache-Control"), "public, max-age=86400");
  assert.equal(headRes.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal((await headRes.arrayBuffer()).byteLength, 0);
});

test("GET/HEAD /copy.js serves valid CSP-safe clipboard helper script", async () => {
  const getRes = await worker.fetch(new Request(`${BASE}/copy.js`, { method: "GET" }));
  assert.equal(getRes.status, 200);
  assert.ok(getRes.headers.get("Content-Type")?.startsWith("text/javascript"));
  assert.equal(getRes.headers.get("Cache-Control"), "public, max-age=3600");
  assert.equal(getRes.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(getRes.headers.get("Access-Control-Allow-Origin"), "*");

  const js = await getRes.text();
  assert.ok(js.includes("[data-copy], [data-copy-code]"));
  assert.ok(js.includes(".code-wrap"));
  assert.ok(js.includes("navigator.clipboard.writeText"));
  assert.ok(js.includes('execCommand("copy")'));
  assert.ok(js.includes("Copied ✓"));
  assert.ok(js.includes("is-copied"));
  assert.ok(js.includes("1800"));
  assert.ok(js.includes("aria-live"));
  // Verify served JavaScript parses cleanly without syntax errors.
  assert.doesNotThrow(() => new Function(js));

  const headRes = await worker.fetch(new Request(`${BASE}/copy.js`, { method: "HEAD" }));
  assert.equal(headRes.status, 200);
  assert.ok(headRes.headers.get("Content-Type")?.startsWith("text/javascript"));
  assert.equal(headRes.headers.get("Cache-Control"), "public, max-age=3600");
  assert.equal(await headRes.text(), "");
});

test("MCP_ANALYTICS records /og.png and /copy.js accurately instead of /other", async () => {
  const dataPoints = [];
  const env = {
    MCP_ANALYTICS: {
      writeDataPoint(point) {
        dataPoints.push(point);
      },
    },
  };

  const ogGet = await worker.fetch(new Request(`${BASE}/og.png`, { method: "GET" }), env);
  assert.equal(ogGet.status, 200);
  const ogHead = await worker.fetch(new Request(`${BASE}/og.png`, { method: "HEAD" }), env);
  assert.equal(ogHead.status, 200);

  const copyGet = await worker.fetch(new Request(`${BASE}/copy.js`, { method: "GET" }), env);
  assert.equal(copyGet.status, 200);
  const copyHead = await worker.fetch(new Request(`${BASE}/copy.js`, { method: "HEAD" }), env);
  assert.equal(copyHead.status, 200);

  assert.equal(dataPoints.length, 4);
  assert.deepEqual(
    dataPoints.map((p) => p.blobs[0]),
    ["/og.png", "/og.png", "/copy.js", "/copy.js"],
  );
  assert.deepEqual(
    dataPoints.map((p) => p.indexes[0]),
    ["/og.png", "/og.png", "/copy.js", "/copy.js"],
  );
  for (const point of dataPoints) {
    assert.equal(point.blobs[3], "ok");
    assert.equal(point.doubles[1], 200);
  }
});

test("GET/HEAD /favicon.ico and /favicon.svg serve valid TravelKit brand favicons and record analytics", async () => {
  const dataPoints = [];
  const env = {
    MCP_ANALYTICS: {
      writeDataPoint(point) {
        dataPoints.push(point);
      },
    },
  };

  const icoGet = await worker.fetch(new Request(`${BASE}/favicon.ico`, { method: "GET" }), env);
  assert.equal(icoGet.status, 200);
  assert.equal(icoGet.headers.get("Content-Type"), "image/x-icon");
  assert.equal(icoGet.headers.get("Cache-Control"), "public, max-age=86400");
  assert.equal(icoGet.headers.get("X-Content-Type-Options"), "nosniff");
  const icoBytes = new Uint8Array(await icoGet.arrayBuffer());
  assert.ok(icoBytes.byteLength > 1000);
  assert.deepEqual(Array.from(icoBytes.slice(0, 4)), [0x00, 0x00, 0x01, 0x00]);

  const icoHead = await worker.fetch(new Request(`${BASE}/favicon.ico`, { method: "HEAD" }), env);
  assert.equal(icoHead.status, 200);
  assert.equal(icoHead.headers.get("Content-Type"), "image/x-icon");
  assert.equal((await icoHead.arrayBuffer()).byteLength, 0);

  const svgGet = await worker.fetch(new Request(`${BASE}/favicon.svg`, { method: "GET" }), env);
  assert.equal(svgGet.status, 200);
  assert.ok(svgGet.headers.get("Content-Type")?.startsWith("image/svg+xml"));
  const svgText = await svgGet.text();
  assert.ok(svgText.includes("#0f766e"));
  assert.ok(svgText.includes("#5eead4"));

  assert.deepEqual(
    dataPoints.map((p) => p.blobs[0]),
    ["/favicon.ico", "/favicon.ico", "/favicon.svg"],
  );
});

test("modular endpoints and /sandbox return empty lists for resources/list, resources/templates/list, and prompts/list", async () => {
  const endpoints = [
    "/catalog",
    "/airports",
    "/codes",
    "/passenger-rights",
    "/itinerary",
    "/sandbox",
  ];

  for (const ep of endpoints) {
    const resList = await postRpc(ep, {
      jsonrpc: "2.0",
      id: `${ep}-res`,
      method: "resources/list",
      params: { _meta: META },
    });
    assert.equal(resList.status, 200, `${ep} resources/list status`);
    const resJson = await resList.json();
    assert.equal(resJson.error, undefined, `${ep} resources/list should not error`);
    assert.deepEqual(resJson.result.resources, []);

    const tmplList = await postRpc(ep, {
      jsonrpc: "2.0",
      id: `${ep}-tmpl`,
      method: "resources/templates/list",
      params: { _meta: META },
    });
    assert.equal(tmplList.status, 200, `${ep} resources/templates/list status`);
    const tmplJson = await tmplList.json();
    assert.equal(tmplJson.error, undefined);
    assert.deepEqual(tmplJson.result.resourceTemplates, []);

    const promptsList = await postRpc(ep, {
      jsonrpc: "2.0",
      id: `${ep}-prompts`,
      method: "prompts/list",
      params: { _meta: META },
    });
    assert.equal(promptsList.status, 200, `${ep} prompts/list status`);
    const promptsJson = await promptsList.json();
    assert.equal(promptsJson.error, undefined);
    assert.deepEqual(promptsJson.result.prompts, []);

    // Legacy 2025-11-25 header also returns empty lists cleanly
    const legacyPrompts = await postRpc(
      ep,
      { jsonrpc: "2.0", id: `${ep}-legacy-prompts`, method: "prompts/list", params: {} },
      { "MCP-Protocol-Version": "2025-11-25" },
    );
    const legacyPromptsJson = await legacyPrompts.json();
    assert.equal(legacyPromptsJson.error, undefined);
    assert.deepEqual(legacyPromptsJson.result.prompts, []);

    // Truly unknown methods still return -32601
    const unknown = await postRpc(ep, {
      jsonrpc: "2.0",
      id: `${ep}-unknown`,
      method: "unknown/method",
      params: { _meta: META },
    });
    assert.equal((await unknown.json()).error.code, -32601);
  }
});

test("POST /mcp enforces ECN Protocol 10 exclusion, conditional SHY-YOLCU denied boarding, and unknown airport/hotel timezone safety", async () => {
  // 1. ECN (Northern Cyprus) excluded from EU261 under Protocol No. 10
  const ecnRes = await postRpc("/mcp", {
    jsonrpc: "2.0",
    id: "reg-ecn",
    method: "tools/call",
    params: {
      _meta: META,
      name: "evaluate_eu261",
      arguments: {
        originCountry: "TR",
        destinationCountry: "CY",
        originAirport: "IST",
        destinationAirport: "ECN",
        operatingCarrierRegion: "eu",
        distanceKm: 797,
        arrivalDelayMinutes: 210,
        disruptionType: "delay",
        extraordinaryCircumstances: false,
      },
    },
  });
  assert.equal(ecnRes.status, 200);
  const ecnSc = (await ecnRes.json()).result.structuredContent;
  assert.equal(ecnSc.regime, "none");
  assert.equal(ecnSc.eligible, false);
  assert.equal(ecnSc.amount, 0);
  assert.match(ecnSc.reason, /Protocol No\. 10/i);

  // 2. SHY-YOLCU denied boarding is ALWAYS conditional (unconditionallyEligible: false) and cites Art. 2(1)(a) & Art. 4(1)(n)
  const shyIdbRes = await postRpc("/mcp", {
    jsonrpc: "2.0",
    id: "reg-shy-idb",
    method: "tools/call",
    params: {
      _meta: META,
      name: "evaluate_shy_yolcu",
      arguments: {
        flightType: "international",
        originCountry: "TR",
        destinationCountry: "DE",
        distanceKm: 1865,
        arrivalDelayMinutes: 240,
        disruptionType: "denied-boarding",
        rerouted: false,
      },
    },
  });
  assert.equal(shyIdbRes.status, 200);
  const shyIdbSc = (await shyIdbRes.json()).result.structuredContent;
  assert.equal(shyIdbSc.eligibilityStatus, "conditional");
  assert.equal(shyIdbSc.unconditionallyEligible, false);
  assert.equal(shyIdbSc.requiresVerification, true);
  assert.ok(shyIdbSc.assumptions.some((a) => /Art\. 2\(1\)\(a\)/.test(a) && /Art\. 4\(1\)\(n\)/.test(a)));
  assert.ok(shyIdbSc.assumptions.every((a) => !/Art\. 4\(1\)\(ğ\)|Art\. 2\(2\)/.test(a)));

  // 3. Unknown destination airport & timezone-less hotel do NOT silently assume UTC or misapply origin timezone
  const itinRes = await postRpc("/mcp", {
    jsonrpc: "2.0",
    id: "reg-itin-tz",
    method: "tools/call",
    params: {
      _meta: META,
      name: "validate_itinerary",
      arguments: {
        segments: [
          {
            type: "flight",
            originCode: "NRT",
            destinationCode: "ANC",
            startTime: "2026-07-10T17:00:00",
            endTime: "2026-07-10T11:00:00",
          },
          {
            type: "hotel",
            title: "Anchorage Hotel",
            startTime: "2026-07-10T15:00:00",
            endTime: "2026-07-12T11:00:00",
          },
        ],
      },
    },
  });
  assert.equal(itinRes.status, 200);
  const itinSc = (await itinRes.json()).result.structuredContent;
  assert.equal(itinSc.valid, true);
  assert.ok(itinSc.issues.some((i) => i.code === "unknown_airport_timezone"));
  assert.ok(itinSc.issues.some((i) => i.code === "missing_timezone"));
  assert.equal(itinSc.normalizedTimeline[0].endUtc, null);
  assert.equal(itinSc.normalizedTimeline[1].startUtc, null);
});

test("MCP 2026-07-28 spec compliance: rejects missing required headers and accepts valid Base64 Mcp-Name values", async () => {
  const b64Std = (s) => Buffer.from(s, "utf8").toString("base64");
  const b64Url = (s) => Buffer.from(s, "utf8").toString("base64url");

  // 1. Missing MCP-Protocol-Version header on modern _meta request -> 400 -32020
  const missingProtoVer = await postRpc(
    "/mcp",
    { jsonrpc: "2.0", id: "h-1", method: "tools/list", params: { _meta: META } },
    { "MCP-Protocol-Version": undefined },
  );
  assert.equal(missingProtoVer.status, 400);
  assert.equal((await missingProtoVer.json()).error.code, -32020);

  // 2. Missing Mcp-Method header on modern 2026-07-28 request -> 400 -32020
  const missingMethod = await postRpc(
    "/mcp",
    { jsonrpc: "2.0", id: "h-2", method: "tools/list", params: { _meta: META } },
    { "Mcp-Method": undefined },
  );
  assert.equal(missingMethod.status, 400);
  assert.equal((await missingMethod.json()).error.code, -32020);

  // 3. Missing Mcp-Name header on tools/call, prompts/get, and resources/read -> 400 -32020
  const missingToolName = await postRpc(
    "/mcp",
    {
      jsonrpc: "2.0",
      id: "h-3a",
      method: "tools/call",
      params: { _meta: META, name: "airport_distance", arguments: { from: "IST", to: "LHR" } },
    },
    { "Mcp-Name": undefined },
  );
  assert.equal(missingToolName.status, 400);
  assert.equal((await missingToolName.json()).error.code, -32020);

  const missingResUri = await postRpc(
    "/mcp",
    {
      jsonrpc: "2.0",
      id: "h-3b",
      method: "resources/read",
      params: { _meta: META, uri: "travelkit://skills/gtfs-realtime-reconciler" },
    },
    { "Mcp-Name": undefined },
  );
  assert.equal(missingResUri.status, 400);
  assert.equal((await missingResUri.json()).error.code, -32020);

  const missingPromptName = await postRpc(
    "/mcp",
    {
      jsonrpc: "2.0",
      id: "h-3c",
      method: "prompts/get",
      params: { _meta: META, name: "trip-planner", arguments: { task: "2 days in Lisbon" } },
    },
    { "Mcp-Name": undefined },
  );
  assert.equal(missingPromptName.status, 400);
  assert.equal((await missingPromptName.json()).error.code, -32020);

  // 4. Missing Accept header on modern 2026-07-28 request -> 406 Not Acceptable
  const missingAccept = await postRpc(
    "/mcp",
    { jsonrpc: "2.0", id: "h-4", method: "tools/list", params: { _meta: META } },
    { Accept: undefined },
  );
  assert.equal(missingAccept.status, 406);

  // 5. Conflicting MCP-Protocol-Version header vs _meta version -> 400 -32020
  const versionConflict = await postRpc(
    "/mcp",
    { jsonrpc: "2.0", id: "h-5", method: "tools/list", params: { _meta: META } },
    { "MCP-Protocol-Version": "2025-11-25" },
  );
  assert.equal(versionConflict.status, 400);
  assert.equal((await versionConflict.json()).error.code, -32020);

  // 6. Valid Base64 Mcp-Name values MUST BE ACCEPTED:
  //    (a) MCP 2026-07-28 sentinel =?base64?...?= (standard padded with '+', '/', '=' and URL-safe unpadded)
  //    (b) RFC 8941 byte sequence :...:
  //    (c) Bare RFC 4648 Base64 (standard padded & URL-safe unpadded)
  const toolName = "airport_distance";
  const toolNameCases = [
    `=?base64?${b64Std(toolName)}?=`,
    `=?base64?${b64Url(toolName)}?=`,
    `:${b64Std(toolName)}:`,
    b64Std(toolName),
    b64Url(toolName),
  ];
  for (const headerVal of toolNameCases) {
    const res = await postRpc(
      "/mcp",
      {
        jsonrpc: "2.0",
        id: `b64-tool-${headerVal}`,
        method: "tools/call",
        params: { _meta: META, name: toolName, arguments: { from: "IST", to: "LHR" } },
      },
      { "Mcp-Name": headerVal },
    );
    assert.equal(res.status, 200, `Expected 200 for valid Base64 Mcp-Name "${headerVal}"`);
    const json = await res.json();
    assert.equal(json.result.isError, false);
    assert.equal(json.result.structuredContent.eu261Band, "1500-3500km");
  }

  // Resource URI with Base64 encoding (standard padded Base64 contains '=' and '/' characters!)
  const resUri = "travelkit://skills/gtfs-realtime-reconciler";
  const encodedUri = b64Std(resUri);
  assert.match(encodedUri, /[+/=]/, "Sanity check: encoded URI exercises RFC 4648 Base64 chars");
  const b64ResRead = await postRpc(
    "/mcp",
    {
      jsonrpc: "2.0",
      id: "b64-res-read",
      method: "resources/read",
      params: { _meta: META, uri: resUri },
    },
    { "Mcp-Name": `=?base64?${encodedUri}?=` },
  );
  assert.equal(b64ResRead.status, 200);
  const b64ResJson = await b64ResRead.json();
  assert.equal(b64ResJson.result.contents[0].mimeType, "text/markdown");

  // 7. Invalid or mismatched Base64 Mcp-Name MUST STILL be rejected with 400 -32020
  for (const badVal of [
    `=?base64?${b64Std("other_tool")}?=`,
    "=?base64?not!!valid!!base64?=",
    "=?base64?YWlycG9ydF9kaXN0YW5jZQ==", // missing closing ?=
  ]) {
    const res = await postRpc(
      "/mcp",
      {
        jsonrpc: "2.0",
        id: `bad-b64-${badVal}`,
        method: "tools/call",
        params: { _meta: META, name: toolName, arguments: { from: "IST", to: "LHR" } },
      },
      { "Mcp-Name": badVal },
    );
    assert.equal(res.status, 400, `Expected 400 for invalid/mismatched Mcp-Name "${badVal}"`);
    assert.equal((await res.json()).error.code, -32020);
  }

  // 8. Legacy 2025-11-25 / 2025-06-18 / 2025-03-26 clients WITHOUT Mcp-Method, Mcp-Name, or Accept remain 200 OK
  for (const legacyVer of ["2025-11-25", "2025-06-18", "2025-03-26"]) {
    const legacyCall = await postRpc(
      "/mcp",
      {
        jsonrpc: "2.0",
        id: `leg-${legacyVer}`,
        method: "tools/call",
        params: { name: "airport_distance", arguments: { from: "IST", to: "LHR" } },
      },
      { "MCP-Protocol-Version": legacyVer },
    );
    assert.equal(legacyCall.status, 200, `Legacy ${legacyVer} must remain backward compatible`);
    assert.equal((await legacyCall.json()).result.isError, false);
  }
});

test("GET/HEAD /.well-known/glama.json serves valid Glama connector ownership manifest", async () => {
  const res = await worker.fetch(new Request(`${BASE}/.well-known/glama.json`, { method: "GET" }));
  assert.equal(res.status, 200);
  assert.ok(res.headers.get("Content-Type")?.includes("application/json"));
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
  assert.equal(res.headers.get("X-Robots-Tag"), "noindex, follow");
  assert.ok(res.headers.get("Cache-Control")?.includes("public"));
  const body = await res.json();
  assert.equal(body.$schema, "https://glama.ai/mcp/schemas/connector.json");
  assert.match(body.claim, /^glama_claim_[A-Za-z0-9_-]{32}$/);

  const headRes = await worker.fetch(
    new Request(`${BASE}/.well-known/glama.json`, { method: "HEAD" }),
  );
  assert.equal(headRes.status, 200);
  assert.equal(await headRes.text(), "");

  const overrideRes = await worker.fetch(
    new Request(`${BASE}/.well-known/glama.json`, { method: "GET" }),
    { GLAMA_CLAIM_TOKEN: "glama_claim_12345678901234567890123456789012" },
  );
  assert.equal(overrideRes.status, 200);
  assert.equal((await overrideRes.json()).claim, "glama_claim_12345678901234567890123456789012");
});
