#!/usr/bin/env node
/**
 * Real Cloudflare `workerd` runtime smoke test for `@travelkit/remote-mcp-worker`.
 * Spawns `wrangler dev --local` on a free loopback port, verifies `GET /health` and
 * `POST /skills` (tools/list, resources/read, prompts/get) inside workerd, and shuts down cleanly.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKER_DIR = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(WORKER_DIR, "../..");

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function resolveWranglerBin() {
  const candidates = [
    path.join(REPO_ROOT, "node_modules", ".bin", process.platform === "win32" ? "wrangler.cmd" : "wrangler"),
    path.join(WORKER_DIR, "node_modules", ".bin", process.platform === "win32" ? "wrangler.cmd" : "wrangler"),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return "wrangler";
}

async function waitForHealth(baseUrl, child, getLogs, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`wrangler exited early with code ${child.exitCode}:\n${getLogs()}`);
    }
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) return res;
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for workerd at ${baseUrl}/health after ${timeoutMs}ms:\n${getLogs()}`);
}

async function stopChild(child) {
  if (child.exitCode !== null) return;
  const exited = new Promise((resolve) => child.once("close", resolve));
  child.kill("SIGTERM");
  const timer = setTimeout(() => {
    if (child.exitCode === null) child.kill("SIGKILL");
  }, 5_000);
  timer.unref();
  await exited;
  clearTimeout(timer);
}

async function main() {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wranglerBin = resolveWranglerBin();

  const tempHome = process.env.WRANGLER_SMOKE_HOME || path.join(os.tmpdir(), "travelkit-wrangler-home");
  mkdirSync(tempHome, { recursive: true });

  const logs = [];
  const child = spawn(
    wranglerBin,
    [
      "dev",
      "--local",
      "--ip",
      "127.0.0.1",
      "--port",
      String(port),
      "--config",
      path.join(WORKER_DIR, "wrangler.jsonc"),
      "--show-interactive-dev-session=false",
    ],
    {
      cwd: WORKER_DIR,
      env: {
        ...process.env,
        HOME: tempHome,
        XDG_CONFIG_HOME: path.join(tempHome, ".config"),
        WRANGLER_SEND_METRICS: "false",
        CI: "true",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  child.stdout.on("data", (d) => logs.push(d.toString("utf8")));
  child.stderr.on("data", (d) => logs.push(d.toString("utf8")));
  const getLogs = () => logs.join("");

  try {
    const healthRes = await waitForHealth(baseUrl, child, getLogs);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, "ok");
    // wrangler dev --local rewrites request.url host from wrangler.jsonc routes (e.g. mcp.travelkit.dev).
    assert.match(health.unifiedEndpoint, /^https?:\/\/[^/]+\/mcp$/);
    assert.equal(health.serverCount, 6);
    assert.equal(health.toolCount, 18);
    assert.match(health.sandboxEndpoint, /^https?:\/\/[^/]+\/sandbox$/);
    assert.equal(health.sandboxToolCount, 20);
    assert.equal(health.auth, "none");
    assert.equal(health.readOnly, true);

    const indexRes = await fetch(`${baseUrl}/index.json`);
    assert.equal(indexRes.status, 200);
    const index = await indexRes.json();
    assert.equal(index.unifiedEndpoint.path, "/mcp");
    assert.equal(index.unifiedEndpoint.url, health.unifiedEndpoint);
    assert.equal(index.unifiedEndpoint.tools.length, 18);
    assert.equal(index.endpoints.length, 6);
    assert.ok(index.endpoints.some((e) => e.path === "/skills"));
    assert.equal(index.rateLimit.requestsPerMinutePerIp, 180);

    const meta = {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": { name: "workerd-smoke", version: "0" },
      "io.modelcontextprotocol/clientCapabilities": {},
    };

    const modernHeaders = (method, name) => ({
      "Content-Type": "application/json",
      Accept: "application/json",
      "MCP-Protocol-Version": "2026-07-28",
      "Mcp-Method": method,
      ...(name ? { "Mcp-Name": name } : {}),
    });

    const toolsRes = await fetch(`${baseUrl}/skills`, {
      method: "POST",
      headers: modernHeaders("tools/list"),
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: { _meta: meta },
      }),
    });
    assert.equal(toolsRes.status, 200);
    const toolsJson = await toolsRes.json();
    assert.deepEqual(
      toolsJson.result.tools.map((t) => t.name),
      ["skills_search", "skills_get", "skills_list_packs"],
    );

    const readUri = "travelkit://skills/gtfs-realtime-reconciler";
    const readRes = await fetch(`${baseUrl}/skills`, {
      method: "POST",
      headers: modernHeaders("resources/read", `=?base64?${Buffer.from(readUri, "utf8").toString("base64")}?=`),
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "resources/read",
        params: { _meta: meta, uri: readUri },
      }),
    });
    assert.equal(readRes.status, 200);
    const readJson = await readRes.json();
    assert.equal(readJson.result.contents[0].mimeType, "text/markdown");
    assert.match(readJson.result.contents[0].text, /post-24:00/);

    const promptRes = await fetch(`${baseUrl}/skills`, {
      method: "POST",
      headers: modernHeaders("prompts/get", "trip-planner"),
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "prompts/get",
        params: { _meta: meta, name: "trip-planner", arguments: { task: "2 days in Rome" } },
      }),
    });
    assert.equal(promptRes.status, 200);
    const promptJson = await promptRes.json();
    assert.match(promptJson.result.messages[0].content.text, /2 days in Rome/);

    // Verify unified /mcp endpoint (all 18 tools + cross-server tool call + resources/prompts)
    const unifiedToolsRes = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: modernHeaders("tools/list"),
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/list",
        params: { _meta: meta },
      }),
    });
    assert.equal(unifiedToolsRes.status, 200);
    const unifiedToolsJson = await unifiedToolsRes.json();
    assert.equal(unifiedToolsJson.result.tools.length, 18);

    const unifiedCallRes = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: modernHeaders("tools/call", "airport_distance"),
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { _meta: meta, name: "airport_distance", arguments: { from: "IST", to: "LHR" } },
      }),
    });
    assert.equal(unifiedCallRes.status, 200);
    const unifiedCallJson = await unifiedCallRes.json();
    assert.equal(unifiedCallJson.result.isError, false);
    assert.equal(unifiedCallJson.result.structuredContent.eu261Band, "1500-3500km");

    // Verify stateful synthetic /sandbox endpoint (20 tools + sandbox_list_providers)
    const sandboxToolsRes = await fetch(`${baseUrl}/sandbox`, {
      method: "POST",
      headers: modernHeaders("tools/list"),
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 6,
        method: "tools/list",
        params: { _meta: meta },
      }),
    });
    assert.equal(sandboxToolsRes.status, 200);
    const sandboxToolsJson = await sandboxToolsRes.json();
    assert.equal(sandboxToolsJson.result.tools.length, 20);
    assert.ok(sandboxToolsJson.result.tools.every((t) => t.outputSchema?.type === "object"));

    const sandboxProvidersRes = await fetch(`${baseUrl}/sandbox`, {
      method: "POST",
      headers: modernHeaders("tools/call", "sandbox_list_providers"),
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { _meta: meta, name: "sandbox_list_providers", arguments: {} },
      }),
    });
    assert.equal(sandboxProvidersRes.status, 200);
    const sandboxProvidersJson = await sandboxProvidersRes.json();
    assert.equal(sandboxProvidersJson.result.isError, false);
    assert.equal(sandboxProvidersJson.result.structuredContent.provider_count, 13);
    assert.equal(sandboxProvidersJson.result.structuredContent.synthetic, true);

    const ogRes = await fetch(`${baseUrl}/og.png`);
    assert.equal(ogRes.status, 200);
    assert.equal(ogRes.headers.get("Content-Type"), "image/png");
    const ogBytes = new Uint8Array(await ogRes.arrayBuffer());
    assert.ok(ogBytes.byteLength > 1000, "/og.png should return non-empty PNG payload");
    assert.deepEqual([...ogBytes.slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);

    const copyJsRes = await fetch(`${baseUrl}/copy.js`);
    assert.equal(copyJsRes.status, 200);
    assert.match(copyJsRes.headers.get("Content-Type") ?? "", /javascript/i);
    const copyJsText = await copyJsRes.text();
    assert.ok(copyJsText.includes("data-copy"));

    const challengeRes = await fetch(`${baseUrl}/.well-known/openai-apps-challenge`);
    assert.equal(challengeRes.status, 404);

    console.log(
      `workerd smoke test passed on ${baseUrl}: GET /health (unified /mcp + /sandbox + 6 endpoints) + GET /og.png + GET /copy.js + POST /mcp (18 tools) + POST /sandbox (20 tools) + POST /skills`,
    );
  } finally {
    await stopChild(child);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
