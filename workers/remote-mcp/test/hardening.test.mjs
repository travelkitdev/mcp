import assert from "node:assert/strict";
import test from "node:test";

import { handleRequest } from "../dist/worker.js";

test("GET with Accept: text/event-stream on MCP endpoint returns 405", async () => {
  const res = await handleRequest(
    new Request("https://mcp.travelkit.dev/airports", {
      method: "GET",
      headers: { Accept: "text/event-stream" },
    }),
  );
  assert.equal(res.status, 405);
  assert.equal(res.headers.get("Allow"), "POST, OPTIONS");
});

test("POST exceeding 256 KB body limit returns 413", async () => {
  const oversized = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping", pad: "a".repeat(300_000) });
  const res = await handleRequest(
    new Request("https://mcp.travelkit.dev/airports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: oversized,
    }),
  );
  assert.equal(res.status, 413);
  const json = await res.json();
  assert.equal(json.error.code, -32600);
});

test("chunked POST without Content-Length aborts stream immediately past 256 KB cap with 413", async () => {
  const chunkSize = 64 * 1024; // 64 KB
  const totalChunks = 20; // 1.25 MB if fully consumed
  let chunksPulled = 0;
  let cancelled = false;

  const stream = new ReadableStream(
    {
      pull(controller) {
        chunksPulled += 1;
        if (chunksPulled > totalChunks) {
          controller.close();
          return;
        }
        controller.enqueue(new Uint8Array(chunkSize).fill(0x61));
      },
      cancel() {
        cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );

  const req = new Request("https://mcp.travelkit.dev/airports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: stream,
    duplex: "half",
  });
  assert.equal(req.headers.get("Content-Length"), null);

  const res = await handleRequest(req);
  assert.equal(res.status, 413);
  const json = await res.json();
  assert.equal(json.error.code, -32600);
  // 4 chunks = 256 KB (exact limit), 5th chunk = 320 KB (triggers abort & cancel)
  assert.equal(chunksPulled, 5, `expected stream to stop at 5th chunk, pulled ${chunksPulled}`);
  assert.equal(cancelled, true);
});

test("HTML landing page sets security headers and omits hardcoded MCP count", async () => {
  const res = await handleRequest(
    new Request("https://mcp.travelkit.dev/", {
      method: "GET",
      headers: { Accept: "text/html" },
    }),
  );
  assert.equal(res.status, 200);
  assert.equal(
    res.headers.get("Content-Security-Policy"),
    "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  );
  assert.equal(res.headers.get("X-Frame-Options"), "DENY");
  assert.equal(res.headers.get("Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");

  const html = await res.text();
  assert.ok(html.includes(">Browse Travel MCPs</a>"));
  assert.ok(!html.includes("Browse all 127 Travel MCPs"));
});

test("in-memory IP rate limit prunes expired windows without clearing active windows", async () => {
  const realNow = Date.now;
  const baseTime = realNow() + 120_000;
  try {
    // 1. At t - 60s, seed 4,999 IPs whose windows expire at t (earlier test entries are already expired)
    Date.now = () => baseTime - 60_000;
    for (let i = 0; i < 4_999; i++) {
      const res = await handleRequest(
        new Request("https://mcp.travelkit.dev/health", {
          method: "GET",
          headers: { "CF-Connecting-IP": `203.0.113.${i}` },
        }),
      );
      assert.equal(res.status, 200);
    }

    // 2. At t - 1s, exhaust an active IP's 180-request quota (window expires at t + 59s)
    Date.now = () => baseTime - 1_000;
    const activeIp = "198.51.100.42";
    for (let i = 0; i < 180; i++) {
      const res = await handleRequest(
        new Request("https://mcp.travelkit.dev/health", {
          method: "GET",
          headers: { "CF-Connecting-IP": activeIp },
        }),
      );
      assert.equal(res.status, 200);
    }

    // 3. Advance monotonically to t + 1s: the 4,999 earlier windows are expired, activeIp is still active.
    // A new IP triggers pruning (size >= 5,000), which must evict expired entries and preserve activeIp.
    Date.now = () => baseTime + 1_000;
    const triggerPrune = await handleRequest(
      new Request("https://mcp.travelkit.dev/health", {
        method: "GET",
        headers: { "CF-Connecting-IP": "198.51.100.99" },
      }),
    );
    assert.equal(triggerPrune.status, 200);

    // 4. activeIp must still be rate-limited (429), proving active windows were not blindly cleared
    const blocked = await handleRequest(
      new Request("https://mcp.travelkit.dev/health", {
        method: "GET",
        headers: { "CF-Connecting-IP": activeIp },
      }),
    );
    assert.equal(blocked.status, 429);
  } finally {
    Date.now = realNow;
  }
});

test("unhandled worker errors emit safe structured console.error logs without leaking headers or query strings", async () => {
  const logged = [];
  const origError = console.error;
  console.error = (...args) => logged.push(args.join(" "));
  try {
    const res = await handleRequest(
      new Request("https://mcp.travelkit.dev/airports?secret_token=topsecret", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer super-secret-bearer-token",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      }),
      {
        MCP_IP_LIMITER: {
          async limit() {
            throw new TypeError("simulated limiter outage");
          },
        },
      },
    );

    assert.equal(res.status, 500);
    const json = await res.json();
    assert.equal(json.error.code, -32603);
    assert.equal(logged.length, 1);

    const record = JSON.parse(logged[0]);
    assert.equal(record.level, "error");
    assert.equal(record.event, "unhandled_worker_error");
    assert.equal(record.method, "POST");
    assert.equal(record.pathname, "/airports");
    assert.equal(record.errorName, "TypeError");
    assert.equal(record.errorMessage, "simulated limiter outage");
    assert.ok(!logged[0].includes("topsecret"));
    assert.ok(!logged[0].includes("super-secret-bearer-token"));
  } finally {
    console.error = origError;
  }
});

test("IP rate limiter ignores spoofed X-Forwarded-For and normalizes IPv6 to /64", async () => {
  const seenKeys = [];
  const env = {
    MCP_IP_LIMITER: {
      async limit({ key }) {
        seenKeys.push(key);
        return { success: true };
      },
    },
  };

  // Spoofed X-Forwarded-For without CF-Connecting-IP falls back to "local"
  const xffRes = await handleRequest(
    new Request("https://mcp.travelkit.dev/health", {
      method: "GET",
      headers: { "X-Forwarded-For": "203.0.113.55, 198.51.100.1" },
    }),
    env,
  );
  assert.equal(xffRes.status, 200);
  assert.equal(seenKeys[0], "mcp:local");

  // Distinct IPv6 interface IDs in the same /64 collapse to the same key
  for (const ip of [
    "2001:0db8:cafe:5678::1",
    "2001:db8:cafe:5678:aaaa:bbbb:cccc:dddd",
  ]) {
    const res = await handleRequest(
      new Request("https://mcp.travelkit.dev/health", {
        method: "GET",
        headers: { "CF-Connecting-IP": ip },
      }),
      env,
    );
    assert.equal(res.status, 200);
  }
  assert.equal(seenKeys[1], "mcp:2001:db8:cafe:5678::/64");
  assert.equal(seenKeys[2], "mcp:2001:db8:cafe:5678::/64");
});

test("POST rejects non-JSON Content-Type with 415 and rejects invalid JSON-RPC id types with -32600", async () => {
  const plainTextRes = await handleRequest(
    new Request("https://mcp.travelkit.dev/mcp", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
    }),
  );
  assert.equal(plainTextRes.status, 415);
  assert.equal((await plainTextRes.json()).error.code, -32600);

  const missingCtRes = await handleRequest(
    new Request("https://mcp.travelkit.dev/airports", {
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
    }),
  );
  assert.equal(missingCtRes.status, 415);

  const charsetJsonRes = await handleRequest(
    new Request("https://mcp.travelkit.dev/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
    }),
  );
  assert.equal(charsetJsonRes.status, 200);

  for (const badId of [{ bad: true }, true, []]) {
    const res = await handleRequest(
      new Request("https://mcp.travelkit.dev/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: badId, method: "ping" }),
      }),
    );
    const json = await res.json();
    assert.equal(json.id, null);
    assert.equal(json.error.code, -32600);
    assert.match(json.error.message, /"id"/);
  }
});
