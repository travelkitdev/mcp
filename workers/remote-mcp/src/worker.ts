/**
 * Cloudflare Worker hosting TravelKit's 6 first-party read-only MCP servers
 * over Streamable HTTP (JSON-RPC 2.0 POST + CORS + GET / HTML landing or JSON discovery),
 * both as a single unified endpoint (`POST /mcp`) and as 6 modular per-server endpoints.
 *
 * Routes:
 *   GET/HEAD /                                 -> HTML landing page (Accept: text/html) or JSON discovery index
 *   GET/HEAD /health                           -> Always JSON discovery & health index
 *   GET/HEAD /index.json                       -> Always JSON discovery & health index
 *   GET/HEAD /.well-known/mcp/server-card.json -> Well-known MCP Server Card
 *   GET/HEAD /.well-known/openai-apps-challenge -> Optional OpenAI ChatGPT Apps domain verification token (env.OPENAI_APPS_CHALLENGE)
 *   GET/HEAD /llms.txt                         -> Machine-readable LLM discovery guide
 *   GET/HEAD /robots.txt                       -> Crawler rules
 *   POST     /mcp                              -> Unified TravelKit MCP (all 6 servers: 18 tools + 50 skill resources & prompts)
 *   POST     /catalog                          -> @travelkit/catalog
 *   POST     /airports                         -> @travelkit/airports-mcp
 *   POST     /codes                            -> @travelkit/codes-mcp
 *   POST     /passenger-rights                 -> @travelkit/passenger-rights-mcp
 *   POST     /itinerary                        -> @travelkit/itinerary-mcp
 *   POST     /skills                           -> @travelkit/skills-mcp
 */
import { createCatalog, type CatalogSnapshot } from "@travelkit/catalog/core";
import catalogSnapshot from "@travelkit/catalog/data/catalog.json" with { type: "json" };
import {
  TOOLS as CATALOG_TOOLS,
  createMcpHandler as createCatalogMcpHandler,
} from "@travelkit/catalog/mcp-server";
import {
  TOOLS as AIRPORTS_TOOLS,
  createMcpHandler as createAirportsMcpHandler,
} from "@travelkit/airports-mcp";
import {
  TOOLS as CODES_TOOLS,
  createMcpHandler as createCodesMcpHandler,
} from "@travelkit/codes-mcp";
import {
  TOOLS as PASSENGER_RIGHTS_TOOLS,
  createMcpHandler as createPassengerRightsMcpHandler,
} from "@travelkit/passenger-rights-mcp";
import {
  TOOLS as ITINERARY_TOOLS,
  createMcpHandler as createItineraryMcpHandler,
} from "@travelkit/itinerary-mcp";
import {
  TOOLS as SKILLS_TOOLS,
  createMcpHandler as createSkillsMcpHandler,
} from "@travelkit/skills-mcp";

import catalogPkg from "@travelkit/catalog/package.json" with { type: "json" };
import airportsPkg from "@travelkit/airports-mcp/package.json" with { type: "json" };
import codesPkg from "@travelkit/codes-mcp/package.json" with { type: "json" };
import passengerRightsPkg from "@travelkit/passenger-rights-mcp/package.json" with { type: "json" };
import itineraryPkg from "@travelkit/itinerary-mcp/package.json" with { type: "json" };
import skillsPkg from "@travelkit/skills-mcp/package.json" with { type: "json" };

export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface McpWorkerEnv {
  MCP_IP_LIMITER?: RateLimitBinding;
  OPENAI_APPS_CHALLENGE?: string;
}

const MODERN_VERSION = "2026-07-28";
const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;
const SUPPORTED_VERSIONS = [MODERN_VERSION, ...LEGACY_VERSIONS] as const;
const META_VERSION = "io.modelcontextprotocol/protocolVersion";
const META_SERVER_INFO = "io.modelcontextprotocol/serverInfo";

const UNIFIED_SERVER_INFO = { name: "travelkit-mcp", version: "0.1.0" } as const;
const UNIFIED_CAPABILITIES = {
  tools: { listChanged: false },
  resources: { subscribe: false, listChanged: false },
  prompts: { listChanged: false },
} as const;
const UNIFIED_INSTRUCTIONS =
  "Unified read-only, keyless TravelKit MCP server combining all 6 TravelKit modules (catalog search, airport lookup/distances, ACRISS & IATA travel codes, EU261/UK261/SHY-YOLCU passenger rights, itinerary validation/.ics export, and 50 travel agent skills via tools, travelkit://skills/{slug} resources, and prompts). Zero API keys, zero external network calls.";

type JsonRpcHandler = (message: unknown) => unknown | null;

interface RouteDef {
  readonly path: string;
  readonly packageName: string;
  readonly description: string;
  readonly unified?: boolean;
  readonly capabilities?: readonly string[];
  readonly tools: readonly { readonly name: string; readonly title?: string }[];
  readonly createHandler: () => JsonRpcHandler;
}

const catalogInstance = createCatalog(catalogSnapshot as unknown as CatalogSnapshot);

const SERVER_ROUTES: readonly RouteDef[] = [
  {
    path: "/catalog",
    packageName: catalogPkg.name,
    description: "Offline TravelKit catalog snapshot (MCP servers, travel APIs, skills, providers).",
    tools: CATALOG_TOOLS,
    createHandler: () =>
      createCatalogMcpHandler(catalogInstance, { name: catalogPkg.name, version: catalogPkg.version }),
  },
  {
    path: "/airports",
    packageName: airportsPkg.name,
    description: "Global airport lookup (IATA/ICAO/metro), Haversine distance, EU261 bands, and nearby search.",
    tools: AIRPORTS_TOOLS,
    createHandler: () =>
      createAirportsMcpHandler({ name: airportsPkg.name, version: airportsPkg.version }),
  },
  {
    path: "/codes",
    packageName: codesPkg.name,
    description: "ACRISS/SIPP car rental decoder and IATA meal/SSR, board type, cabin, hotel chain, and airline codes.",
    tools: CODES_TOOLS,
    createHandler: () => createCodesMcpHandler({ name: codesPkg.name, version: codesPkg.version }),
  },
  {
    path: "/passenger-rights",
    packageName: passengerRightsPkg.name,
    description: "Deterministic EU261, UK261, and Turkey SHY-YOLCU evaluators plus 4-regime comparison (incl. US DOT).",
    tools: PASSENGER_RIGHTS_TOOLS,
    createHandler: () =>
      createPassengerRightsMcpHandler({
        name: passengerRightsPkg.name,
        version: passengerRightsPkg.version,
      }),
  },
  {
    path: "/itinerary",
    packageName: itineraryPkg.name,
    description: "Multi-segment itinerary validator (MCT, overlaps, metro transfers, hotels) and RFC 5545 .ics export.",
    tools: ITINERARY_TOOLS,
    createHandler: () =>
      createItineraryMcpHandler({ name: itineraryPkg.name, version: itineraryPkg.version }),
  },
  {
    path: "/skills",
    packageName: skillsPkg.name,
    description:
      "50 first-party TravelKit travel agent skills (SKILL.md) and 8 curated packs via MCP tools, resources, and prompts.",
    capabilities: ["tools", "resources", "prompts"],
    tools: SKILLS_TOOLS,
    createHandler: () =>
      createSkillsMcpHandler({ name: skillsPkg.name, version: skillsPkg.version }),
  },
];

const UNIFIED_TOOLS = [
  ...CATALOG_TOOLS,
  ...AIRPORTS_TOOLS,
  ...CODES_TOOLS,
  ...PASSENGER_RIGHTS_TOOLS,
  ...ITINERARY_TOOLS,
  ...SKILLS_TOOLS,
] as const;

const UNIFIED_TOOL_HANDLERS = new Map<string, () => JsonRpcHandler>();
for (const route of SERVER_ROUTES) {
  for (const tool of route.tools) {
    if (UNIFIED_TOOL_HANDLERS.has(tool.name)) {
      throw new Error(`Duplicate MCP tool name across TravelKit servers: ${tool.name}`);
    }
    UNIFIED_TOOL_HANDLERS.set(tool.name, route.createHandler);
  }
}

const SKILLS_ROUTE = SERVER_ROUTES.find((r) => r.path === "/skills")!;

function normalizeDelegatedServerInfo(response: unknown, modern: boolean): unknown {
  if (!modern || !isObject(response) || !isObject(response.result)) {
    return response;
  }
  const existingMeta = isObject(response.result._meta) ? response.result._meta : {};
  return {
    ...response,
    result: {
      ...response.result,
      _meta: {
        ...existingMeta,
        [META_SERVER_INFO]: UNIFIED_SERVER_INFO,
      },
    },
  };
}

function delegateToServer(
  createHandler: () => JsonRpcHandler,
  rawMessage: unknown,
  modern: boolean,
  legacyVersion: string | null,
): unknown | null {
  const child = createHandler();
  if (!modern && legacyVersion) {
    child({
      jsonrpc: "2.0",
      id: "__unified_prime__",
      method: "initialize",
      params: {
        protocolVersion: legacyVersion,
        capabilities: {},
        clientInfo: { name: "unified", version: "0" },
      },
    });
  }
  return normalizeDelegatedServerInfo(child(rawMessage), modern);
}

function createUnifiedMcpHandler(): JsonRpcHandler {
  const state = { legacy: null as string | null };

  const ok = (id: unknown, result: Record<string, unknown>) => ({
    jsonrpc: "2.0",
    id,
    result,
  });
  const fail = (id: unknown, code: number, message: string, data?: unknown) => ({
    jsonrpc: "2.0",
    id,
    error: data === undefined ? { code, message } : { code, message, data },
  });

  return function handle(message: unknown): unknown | null {
    if (!isObject(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
      const id =
        isObject(message) && (typeof message.id === "string" || typeof message.id === "number")
          ? message.id
          : null;
      return fail(id, -32600, "Invalid Request");
    }
    if (!("id" in message)) return null;

    const id = message.id;
    const params = isObject(message.params) ? message.params : {};
    const meta = isObject(params._meta) ? params._meta : {};
    const requested = typeof meta[META_VERSION] === "string" ? (meta[META_VERSION] as string) : null;
    const method = message.method;

    if (method === "initialize") {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : null;
      const version = (LEGACY_VERSIONS as readonly string[]).includes(asked ?? "")
        ? asked!
        : LEGACY_VERSIONS[0];
      state.legacy = version;
      return ok(id, {
        protocolVersion: version,
        capabilities: UNIFIED_CAPABILITIES,
        serverInfo: UNIFIED_SERVER_INFO,
        instructions: UNIFIED_INSTRUCTIONS,
      });
    }
    if (method === "ping") return ok(id, {});

    let modern: boolean;
    if (requested !== null) {
      if (requested !== MODERN_VERSION) {
        return fail(id, -32022, "Unsupported protocol version", {
          supported: [...SUPPORTED_VERSIONS],
          requested,
        });
      }
      modern = true;
    } else if (state.legacy) {
      modern = false;
    } else {
      return fail(
        id,
        -32602,
        `Missing _meta["${META_VERSION}"]; send it or call initialize first`,
        { supported: [...SUPPORTED_VERSIONS] },
      );
    }

    const complete = (result: Record<string, unknown>): Record<string, unknown> =>
      modern
        ? { resultType: "complete", ...result, _meta: { [META_SERVER_INFO]: UNIFIED_SERVER_INFO } }
        : result;

    switch (method) {
      case "server/discover":
        return ok(
          id,
          complete({
            supportedVersions: [...SUPPORTED_VERSIONS],
            capabilities: UNIFIED_CAPABILITIES,
            instructions: UNIFIED_INSTRUCTIONS,
            ttlMs: 3_600_000,
            cacheScope: "public",
          }),
        );
      case "tools/list":
        return ok(
          id,
          complete({
            tools: UNIFIED_TOOLS,
            ...(modern ? { ttlMs: 3_600_000, cacheScope: "public" } : {}),
          }),
        );
      case "tools/call": {
        const name = params.name;
        const target = typeof name === "string" ? UNIFIED_TOOL_HANDLERS.get(name) : undefined;
        if (!target) {
          return fail(id, -32602, `Unknown tool: ${String(name)}`);
        }
        return delegateToServer(target, message, modern, state.legacy);
      }
      case "resources/list":
      case "resources/templates/list":
      case "resources/read":
      case "prompts/list":
      case "prompts/get":
        return delegateToServer(SKILLS_ROUTE.createHandler, message, modern, state.legacy);
      default:
        return fail(id, -32601, `Method not found: ${method}`);
    }
  };
}

const UNIFIED_ROUTE: RouteDef = {
  path: "/mcp",
  packageName: UNIFIED_SERVER_INFO.name,
  description:
    "Unified Streamable HTTP endpoint combining all 6 TravelKit MCP servers (18 tools + 50 skill resources & prompts) behind a single URL — recommended for Claude Connectors, ChatGPT Connectors, Claude Code, Cursor, and Codex.",
  unified: true,
  capabilities: ["tools", "resources", "prompts"],
  tools: UNIFIED_TOOLS,
  createHandler: createUnifiedMcpHandler,
};

const ALL_ROUTES: readonly RouteDef[] = [UNIFIED_ROUTE, ...SERVER_ROUTES];
const ROUTE_MAP = new Map<string, RouteDef>(ALL_ROUTES.map((r) => [r.path, r]));

const CORS_HEADERS: Readonly<Record<string, string>> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id, Mcp-Method, Mcp-Name",
  "Access-Control-Expose-Headers": "MCP-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

function jsonResponse(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveNegotiatedVersion(rawMessage: unknown, headerVersion: string | null): string {
  if (isObject(rawMessage)) {
    const params = isObject(rawMessage.params) ? rawMessage.params : null;
    const meta = params && isObject(params._meta) ? params._meta : null;
    if (
      meta &&
      typeof meta[META_VERSION] === "string" &&
      (SUPPORTED_VERSIONS as readonly string[]).includes(meta[META_VERSION])
    ) {
      return meta[META_VERSION];
    }
    if (rawMessage.method === "initialize" && params && typeof params.protocolVersion === "string") {
      return (LEGACY_VERSIONS as readonly string[]).includes(params.protocolVersion)
        ? params.protocolVersion
        : LEGACY_VERSIONS[0];
    }
  }
  if (headerVersion && (SUPPORTED_VERSIONS as readonly string[]).includes(headerVersion)) {
    return headerVersion;
  }
  return LEGACY_VERSIONS[0];
}

function acceptsJson(request: Request): boolean {
  const accept = request.headers.get("Accept")?.trim().toLowerCase();
  if (!accept) return true;
  return (
    accept.includes("application/json") ||
    accept.includes("application/*") ||
    accept.includes("*/*")
  );
}

/**
 * Dispatch a single JSON-RPC message through a fresh stateless handler while honoring both
 * MCP 2026-07-28 (`_meta` or `MCP-Protocol-Version: 2026-07-28`) and legacy Streamable HTTP
 * clients (`initialize`, `MCP-Protocol-Version: 2025-*`, or stateless fallback to `2025-11-25`).
 */
function dispatchOne(
  route: RouteDef,
  rawMessage: unknown,
  headerVersion: string | null,
): unknown | null {
  const handle = route.createHandler();

  if (!isObject(rawMessage) || typeof rawMessage.method !== "string") {
    return handle(rawMessage);
  }

  const method = rawMessage.method;
  const isNotification = !("id" in rawMessage);
  if (isNotification) return handle(rawMessage);
  if (method === "initialize" || method === "ping") return handle(rawMessage);

  const params = isObject(rawMessage.params) ? rawMessage.params : {};
  const meta = isObject(params._meta) ? params._meta : {};
  const hasMetaVersion = typeof meta[META_VERSION] === "string";

  if (hasMetaVersion) {
    return handle(rawMessage);
  }

  if (headerVersion !== null) {
    if (headerVersion === MODERN_VERSION) {
      const augmented = {
        ...rawMessage,
        params: {
          ...params,
          _meta: {
            ...meta,
            [META_VERSION]: MODERN_VERSION,
          },
        },
      };
      return handle(augmented);
    }
    if ((LEGACY_VERSIONS as readonly string[]).includes(headerVersion)) {
      handle({
        jsonrpc: "2.0",
        id: "__http_prime__",
        method: "initialize",
        params: { protocolVersion: headerVersion, capabilities: {}, clientInfo: { name: "http", version: "0" } },
      });
      return handle(rawMessage);
    }
    return {
      jsonrpc: "2.0",
      id: (rawMessage.id as string | number | null) ?? null,
      error: {
        code: -32022,
        message: "Unsupported protocol version",
        data: { supported: [...SUPPORTED_VERSIONS], requested: headerVersion },
      },
    };
  }

  // Default stateless HTTP compatibility for legacy JSON-RPC clients that omit headers/_meta.
  handle({
    jsonrpc: "2.0",
    id: "__http_prime__",
    method: "initialize",
    params: { protocolVersion: LEGACY_VERSIONS[0], capabilities: {}, clientInfo: { name: "http", version: "0" } },
  });
  return handle(rawMessage);
}

function discoveryIndex(origin: string) {
  return {
    name: "TravelKit Remote MCP",
    status: "ok",
    transport: "streamable-http",
    protocolVersions: [...SUPPORTED_VERSIONS],
    auth: "none",
    readOnly: true,
    baseUrl: origin,
    unifiedEndpoint: {
      path: UNIFIED_ROUTE.path,
      url: `${origin}${UNIFIED_ROUTE.path}`,
      name: UNIFIED_ROUTE.packageName,
      description: UNIFIED_ROUTE.description,
      capabilities: UNIFIED_ROUTE.capabilities,
      tools: UNIFIED_ROUTE.tools.map((t) => t.name),
    },
    endpoints: SERVER_ROUTES.map((r) => ({
      path: r.path,
      url: `${origin}${r.path}`,
      package: r.packageName,
      description: r.description,
      tools: r.tools.map((t) => t.name),
    })),
  };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderRobotsTxt(origin: string): string {
  return `User-agent: *\nAllow: /\n\n# Machine-readable discovery\n# ${origin}/llms.txt\n# ${origin}/.well-known/mcp/server-card.json\n`;
}

function renderLlmsTxt(origin: string): string {
  const lines = [
    "# TravelKit Remote MCP (mcp.travelkit.dev)",
    "",
    `> Six free, read-only, deterministic travel MCP servers hosted over Streamable HTTP at ${origin} by TravelKit (https://travelkit.dev) — available as a single unified endpoint (\`${origin}/mcp\`) or 6 modular per-server endpoints. Zero API keys, zero signup, zero external network calls.`,
    "",
    "## Unified Endpoint (Recommended — All 6 Servers, 18 Tools + 50 Skills)",
    "",
    `- [travelkit-mcp](${origin}${UNIFIED_ROUTE.path}): ${UNIFIED_ROUTE.description} Tools (${UNIFIED_TOOLS.length}): ${UNIFIED_TOOLS.map((t) => `\`${t.name}\``).join(", ")}.`,
    "",
    "## Modular Per-Server Endpoints (POST JSON-RPC 2.0, Streamable HTTP)",
    "",
    ...SERVER_ROUTES.map(
      (r) =>
        `- [${r.packageName}](${origin}${r.path}): ${r.description} Tools: ${r.tools.map((t) => `\`${t.name}\``).join(", ")}.`,
    ),
    "",
    "## Discovery & Documentation",
    "",
    `- [JSON Discovery Index](${origin}/index.json): Machine-readable endpoint and tool list`,
    `- [MCP Server Card](${origin}/.well-known/mcp/server-card.json): Well-known MCP metadata manifest`,
    `- [TravelKit MCP Directory](https://travelkit.dev/mcp): Full directory of travel MCP servers`,
    `- [Multi-MCP Config Generator](https://travelkit.dev/tools/mcp-config): Generate mcp.json, Cursor, VS Code, Claude Code or Codex configs`,
    `- [Live MCP Telemetry Status](https://travelkit.dev/status): Reachability, uptime and latency checks`,
    `- [Source Repository (MIT / CC BY 4.0)](https://github.com/travelkitdev/mcp): Open-source server implementations`,
  ];
  return `${lines.join("\n")}\n`;
}

function serverCard(origin: string) {
  return {
    name: "TravelKit Remote MCP",
    homepage: "https://travelkit.dev/mcp",
    repository: "https://github.com/travelkitdev/mcp",
    license: "MIT AND CC-BY-4.0",
    transport: "streamable-http",
    authentication: { type: "none" },
    protocolVersions: [...SUPPORTED_VERSIONS],
    llmsTxt: `${origin}/llms.txt`,
    endpoint: `${origin}${UNIFIED_ROUTE.path}`,
    unified: {
      id: "travelkit",
      name: UNIFIED_ROUTE.packageName,
      endpoint: `${origin}${UNIFIED_ROUTE.path}`,
      description: UNIFIED_ROUTE.description,
      readOnly: true,
      capabilities: UNIFIED_ROUTE.capabilities,
      tools: UNIFIED_ROUTE.tools.map((t) => ({ name: t.name, title: t.title ?? t.name })),
    },
    servers: SERVER_ROUTES.map((r) => ({
      id: `travelkit-${r.path.slice(1)}`,
      package: r.packageName,
      endpoint: `${origin}${r.path}`,
      description: r.description,
      readOnly: true,
      tools: r.tools.map((t) => ({ name: t.name, title: t.title ?? t.name })),
    })),
  };
}

function renderLandingHtml(origin: string): string {
  const canonicalOrigin = "https://mcp.travelkit.dev";
  const pageTitle = "TravelKit Remote MCP — Free Keyless Travel MCP Servers";
  const pageDesc =
    "Unified TravelKit MCP endpoint (/mcp, 18 tools + 50 skills) and 6 modular read-only, deterministic travel MCP servers over Streamable HTTP — zero API keys, zero external network calls.";
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebAPI",
    name: "TravelKit Remote MCP",
    description: pageDesc,
    url: canonicalOrigin,
    documentation: "https://travelkit.dev/mcp",
    termsOfService: "https://travelkit.dev/terms",
    provider: {
      "@type": "Organization",
      name: "TravelKit",
      url: "https://travelkit.dev",
      sameAs: ["https://github.com/travelkitdev"],
    },
  }).replace(/</g, "\\u003c");
  const unifiedMcpJson = JSON.stringify(
    {
      mcpServers: {
        travelkit: { type: "http", url: `${origin}${UNIFIED_ROUTE.path}` },
      },
    },
    null,
    2,
  );
  const claudeCmds = [
    `# Single unified endpoint (all ${UNIFIED_TOOLS.length} tools + 50 skills):`,
    `claude mcp add --transport http travelkit ${origin}${UNIFIED_ROUTE.path}`,
    "",
    "# Or connect individual modular servers:",
    ...SERVER_ROUTES.map(
      (r) => `claude mcp add --transport http travelkit-${r.path.slice(1)} ${origin}${r.path}`,
    ),
  ].join("\n");

  const unifiedCard = `<article class="card card-featured">
      <div class="card-head">
        <h2><code>POST ${escapeHtml(UNIFIED_ROUTE.path)}</code> — Unified Endpoint (Recommended)</h2>
        <span class="pkg">${escapeHtml(UNIFIED_ROUTE.packageName)} · ${UNIFIED_TOOLS.length} tools + 50 skills</span>
      </div>
      <p>${escapeHtml(UNIFIED_ROUTE.description)}</p>
      <div class="tools">${UNIFIED_TOOLS.map((t) => `<span class="chip">${escapeHtml(t.name)}</span>`).join("")}</div>
      <div class="url-line">Endpoint: <code>${escapeHtml(origin + UNIFIED_ROUTE.path)}</code></div>
    </article>`;

  const cards = SERVER_ROUTES.map(
    (r) => `<article class="card">
      <div class="card-head">
        <h2><code>POST ${escapeHtml(r.path)}</code></h2>
        <span class="pkg">${escapeHtml(r.packageName)}</span>
      </div>
      <p>${escapeHtml(r.description)}</p>
      <div class="tools">${r.tools.map((t) => `<span class="chip">${escapeHtml(t.name)}</span>`).join("")}</div>
      <div class="url-line">Endpoint: <code>${escapeHtml(origin + r.path)}</code></div>
    </article>`,
  ).join("\n");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${pageTitle}</title>
  <meta name="description" content="${pageDesc}" />
  <link rel="canonical" href="${canonicalOrigin}" />
  <link rel="alternate" type="text/plain" href="${canonicalOrigin}/llms.txt" title="llms.txt" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="TravelKit" />
  <meta property="og:title" content="${pageTitle}" />
  <meta property="og:description" content="${pageDesc}" />
  <meta property="og:url" content="${canonicalOrigin}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${pageTitle}" />
  <meta name="twitter:description" content="${pageDesc}" />
  <script type="application/ld+json">${jsonLd}</script>
  <style>
    :root { color-scheme: light dark; --bg:#fff; --fg:#0f172a; --muted:#475569; --card:#f8fafc; --border:#e2e8f0; --accent:#0f766e; --code:#f1f5f9; }
    @media (prefers-color-scheme: dark) {
      :root { --bg:#0b1120; --fg:#f1f5f9; --muted:#94a3b8; --card:#111827; --border:#1f2937; --accent:#2dd4bf; --code:#0f172a; }
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--fg); line-height: 1.55; }
    main { max-width: 960px; margin: 0 auto; padding: 2.5rem 1.25rem 4rem; }
    header { margin-bottom: 2rem; }
    .eyebrow { font-family: ui-monospace, SFMono-Regular, monospace; font-size: .78rem; text-transform: uppercase; letter-spacing: .06em; color: var(--accent); margin: 0 0 .5rem; }
    h1 { font-size: clamp(1.75rem, 3vw, 2.35rem); margin: 0 0 .75rem; line-height: 1.2; }
    .lead { color: var(--muted); max-width: 68ch; margin: 0 0 1.25rem; }
    .links { display: flex; flex-wrap: wrap; gap: .75rem; font-size: .9rem; }
    .links a { color: var(--accent); text-decoration: underline; text-underline-offset: 3px; }
    .grid { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); margin: 1.5rem 0 2.5rem; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 1.1rem; display: flex; flex-direction: column; gap: .6rem; }
    .card-featured { border-color: var(--accent); margin: 1.25rem 0 2rem; }
    .card-head { display: flex; justify-content: space-between; align-items: baseline; gap: .5rem; flex-wrap: wrap; }
    .card h2 { margin: 0; font-size: 1rem; }
    .pkg { font-family: ui-monospace, SFMono-Regular, monospace; font-size: .75rem; color: var(--muted); }
    .card p { margin: 0; font-size: .9rem; color: var(--muted); }
    .tools { display: flex; flex-wrap: wrap; gap: .35rem; }
    .chip { font-family: ui-monospace, SFMono-Regular, monospace; font-size: .75rem; background: var(--code); border: 1px solid var(--border); border-radius: 5px; padding: .15rem .45rem; }
    .url-line { font-size: .78rem; color: var(--muted); word-break: break-all; margin-top: auto; padding-top: .35rem; }
    section { margin-top: 2rem; }
    section h2 { font-size: 1.15rem; margin: 0 0 .6rem; }
    pre { background: var(--code); border: 1px solid var(--border); border-radius: 8px; padding: 1rem; overflow-x: auto; font-size: .82rem; font-family: ui-monospace, SFMono-Regular, monospace; }
    code { font-family: ui-monospace, SFMono-Regular, monospace; }
    footer { margin-top: 3rem; padding-top: 1.25rem; border-top: 1px solid var(--border); font-size: .82rem; color: var(--muted); display: flex; justify-content: space-between; flex-wrap: wrap; gap: .5rem; }
    footer a { color: var(--accent); }
  </style>
</head>
<body>
  <main>
    <header>
      <p class="eyebrow">TravelKit.dev · Streamable HTTP · Read-Only · Zero API Keys</p>
      <h1>TravelKit Remote MCP Host</h1>
      <p class="lead">Six deterministic, read-only travel MCP servers hosted on Cloudflare Workers. Connect directly from Cursor, Claude Desktop, Claude Code, ChatGPT Connectors, VS Code or Codex — no signup and no API keys required.</p>
      <div class="links">
        <a href="https://travelkit.dev/mcp">Browse Travel MCPs</a>
        <a href="https://travelkit.dev/tools/mcp-config">Multi-MCP Config Generator</a>
        <a href="https://travelkit.dev/status">Live Telemetry Status</a>
        <a href="https://github.com/travelkitdev/mcp">GitHub (MIT / CC BY 4.0)</a>
        <a href="/index.json">JSON Discovery Index</a>
        <a href="/llms.txt">llms.txt</a>
      </div>
    </header>

    <section aria-label="Unified TravelKit MCP Endpoint">
      <h2>Unified Endpoint (Single URL — All ${UNIFIED_TOOLS.length} Tools + 50 Skills)</h2>
      ${unifiedCard}
    </section>

    <section aria-label="Modular MCP Endpoints">
      <h2>Modular Per-Server Endpoints (${SERVER_ROUTES.length})</h2>
      <div class="grid">${cards}</div>
    </section>

    <section>
      <h2>Quick Start — Cursor / VS Code / Claude Desktop / Codex (<code>mcp.json</code>)</h2>
      <pre><code>${escapeHtml(unifiedMcpJson)}</code></pre>
    </section>

    <section>
      <h2>Quick Start — Claude Code CLI</h2>
      <pre><code>${escapeHtml(claudeCmds)}</code></pre>
    </section>

    <footer>
      <span>Protocols: ${escapeHtml(SUPPORTED_VERSIONS.join(", "))} · Powered by <a href="https://bobin.tech">bobin.tech</a></span>
      <span>Health JSON: <a href="/health">/health</a> · Contact: <a href="mailto:hello@travelkit.dev">hello@travelkit.dev</a></span>
    </footer>
  </main>
</body>
</html>`;
}

function prefersHtml(request: Request): boolean {
  const accept = (request.headers.get("Accept") ?? "").toLowerCase();
  if (!accept.includes("text/html")) return false;
  // Respect explicit JSON preference over HTML (e.g. "application/json, text/html;q=0.5")
  const htmlIdx = accept.indexOf("text/html");
  const jsonIdx = accept.indexOf("application/json");
  return jsonIdx === -1 || htmlIdx < jsonIdx;
}

const MAX_BODY_BYTES = 256 * 1024;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 180;
const IP_WINDOWS_MAX_ENTRIES = 5_000;
const ipWindows = new Map<string, { count: number; resetAt: number }>();

function pruneIpWindows(now: number): void {
  for (const [key, value] of ipWindows) {
    if (now >= value.resetAt) {
      ipWindows.delete(key);
    }
  }
  if (ipWindows.size >= IP_WINDOWS_MAX_ENTRIES) {
    const targetSize = Math.floor(IP_WINDOWS_MAX_ENTRIES * 0.9);
    const excess = ipWindows.size - targetSize;
    let removed = 0;
    for (const key of ipWindows.keys()) {
      ipWindows.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

async function readBodyTextWithLimit(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; text: string } | { ok: false; reason: "too_large" | "read_error" }> {
  if (!request.body) {
    return { ok: true, text: "" };
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let totalBytes = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, reason: "too_large" };
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return { ok: true, text };
  } catch {
    await reader.cancel().catch(() => {});
    return { ok: false, reason: "read_error" };
  } finally {
    reader.releaseLock();
  }
}

function parseIpv4Octets(raw: string): [number, number, number, number] | null {
  const parts = raw.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number.parseInt(part, 10);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return [nums[0]!, nums[1]!, nums[2]!, nums[3]!];
}

function parseIpv6Groups(raw: string): number[] | null {
  const doubleColonParts = raw.split("::");
  if (doubleColonParts.length > 2) return null;

  const expandSide = (side: string): number[] | null => {
    if (side === "") return [];
    const tokens = side.split(":");
    const groups: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]!;
      if (token.includes(".")) {
        if (i !== tokens.length - 1) return null;
        const octets = parseIpv4Octets(token);
        if (!octets) return null;
        groups.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(token)) return null;
        groups.push(Number.parseInt(token, 16));
      }
    }
    return groups;
  };

  if (doubleColonParts.length === 1) {
    const groups = expandSide(doubleColonParts[0]!);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = expandSide(doubleColonParts[0]!);
  const right = expandSide(doubleColonParts[1]!);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function normalizeIpForRateLimit(rawIp: string): string {
  const trimmed = rawIp.trim().replace(/^\[|\]$/g, "").split("%")[0] ?? "";
  if (!trimmed.includes(":")) return trimmed;

  const groups = parseIpv6Groups(trimmed);
  if (!groups) return trimmed;

  if (
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff
  ) {
    const g6 = groups[6]!;
    const g7 = groups[7]!;
    return `${(g6 >> 8) & 0xff}.${g6 & 0xff}.${(g7 >> 8) & 0xff}.${g7 & 0xff}`;
  }

  return `${groups[0]!.toString(16)}:${groups[1]!.toString(16)}:${groups[2]!.toString(16)}:${groups[3]!.toString(16)}::/64`;
}

async function checkIpRateLimit(
  request: Request,
  env: McpWorkerEnv,
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  // Rely strictly on Cloudflare's edge-injected CF-Connecting-IP (never spoofable X-Forwarded-For)
  // and normalize IPv6 clients to their /64 prefix to prevent interface-ID rotation bypasses.
  const rawIp = request.headers.get("CF-Connecting-IP")?.trim() || "local";
  const ip = normalizeIpForRateLimit(rawIp);

  if (env.MCP_IP_LIMITER) {
    const edge = await env.MCP_IP_LIMITER.limit({ key: `mcp:${ip}` });
    if (!edge.success) {
      return { allowed: false, retryAfterSec: 60 };
    }
  }

  const now = Date.now();
  const entry = ipWindows.get(ip);
  if (!entry || now >= entry.resetAt) {
    if (entry) ipWindows.delete(ip);
    if (ipWindows.size >= IP_WINDOWS_MAX_ENTRIES) pruneIpWindows(now);
    ipWindows.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0 };
  }
  entry.count += 1;
  if (entry.count > RATE_LIMIT_MAX_REQUESTS) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

async function handleRequestInner(request: Request, env: McpWorkerEnv): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const rl = await checkIpRateLimit(request, env);
  if (!rl.allowed) {
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32029, message: "Rate limit exceeded" },
      },
      429,
      { "Retry-After": String(rl.retryAfterSec) },
    );
  }

  const url = new URL(request.url);
  const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;

  if (request.method === "GET" || request.method === "HEAD") {
    const isHead = request.method === "HEAD";
    const finalize = (res: Response): Response =>
      isHead ? new Response(null, { status: res.status, headers: res.headers }) : res;

    if (pathname === "/robots.txt") {
      return finalize(
        new Response(renderRobotsTxt(url.origin), {
          status: 200,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "X-Content-Type-Options": "nosniff",
            ...CORS_HEADERS,
          },
        }),
      );
    }
    if (pathname === "/llms.txt") {
      return finalize(
        new Response(renderLlmsTxt(url.origin), {
          status: 200,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "X-Content-Type-Options": "nosniff",
            ...CORS_HEADERS,
          },
        }),
      );
    }
    if (pathname === "/.well-known/mcp/server-card.json" || pathname === "/.well-known/mcp.json") {
      return finalize(jsonResponse(serverCard(url.origin)));
    }
    if (pathname === "/.well-known/openai-apps-challenge") {
      const challenge = env.OPENAI_APPS_CHALLENGE?.trim();
      if (!challenge) {
        return finalize(
          new Response("OpenAI apps verification challenge not configured", {
            status: 404,
            headers: {
              "Content-Type": "text/plain; charset=utf-8",
              "Cache-Control": "no-store",
              "X-Content-Type-Options": "nosniff",
              ...CORS_HEADERS,
            },
          }),
        );
      }
      return finalize(
        new Response(challenge, {
          status: 200,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            ...CORS_HEADERS,
          },
        }),
      );
    }
    if (pathname === "/health" || pathname === "/index.json") {
      return finalize(jsonResponse(discoveryIndex(url.origin)));
    }
    if (pathname === "/") {
      if (prefersHtml(request)) {
        return finalize(
          new Response(renderLandingHtml(url.origin), {
            status: 200,
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Content-Security-Policy":
                "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
              "X-Content-Type-Options": "nosniff",
              "X-Frame-Options": "DENY",
              "Referrer-Policy": "strict-origin-when-cross-origin",
              Link: '<https://mcp.travelkit.dev/llms.txt>; rel="alternate"; type="text/plain"',
              Vary: "Accept",
              ...CORS_HEADERS,
            },
          }),
        );
      }
      return finalize(jsonResponse(discoveryIndex(url.origin), 200, { Vary: "Accept" }));
    }
    const route = ROUTE_MAP.get(pathname);
    if (route) {
      const accept = (request.headers.get("Accept") ?? "").toLowerCase();
      if (accept.includes("text/event-stream")) {
        return finalize(
          jsonResponse(
            { error: "Method Not Allowed: SSE stream not offered on stateless endpoint" },
            405,
            { Allow: "POST, OPTIONS" },
          ),
        );
      }
      return finalize(
        jsonResponse({
          name: route.packageName,
          path: route.path,
          ...(route.unified
            ? {
                unified: true,
                includedServers: SERVER_ROUTES.map((r) => r.path),
              }
            : {}),
          description: route.description,
          transport: "streamable-http",
          method: "POST JSON-RPC 2.0 to this endpoint",
          protocolVersions: [...SUPPORTED_VERSIONS],
          ...(route.capabilities ? { capabilities: route.capabilities } : {}),
          tools: route.tools.map((t) => ({ name: t.name, title: t.title ?? t.name })),
        }),
      );
    }
    return finalize(
      jsonResponse(
        {
          error: "Not Found",
          availableEndpoints: ALL_ROUTES.map((r) => r.path),
        },
        404,
      ),
    );
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method Not Allowed" }, 405, { Allow: "GET, HEAD, POST, OPTIONS" });
  }

  // Intentionally open to any syntactically valid http(s) Origin: mcp.travelkit.dev serves
  // public, stateless, read-only, unauthenticated MCP endpoints (no cookies or credentials),
  // so browser playgrounds and third-party MCP clients can connect directly while malformed
  // or non-HTTP schemes (e.g. file://, javascript:, null) are rejected with 403.
  const originHeader = request.headers.get("Origin");
  if (originHeader !== null) {
    let validOrigin = false;
    try {
      const parsedOrigin = new URL(originHeader);
      validOrigin = parsedOrigin.protocol === "https:" || parsedOrigin.protocol === "http:";
    } catch {
      validOrigin = false;
    }
    if (!validOrigin) {
      return jsonResponse(
        { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Origin header" } },
        403,
      );
    }
  }

  if (!acceptsJson(request)) {
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Not Acceptable: Accept header must allow application/json" },
      },
      406,
    );
  }

  const route = ROUTE_MAP.get(pathname);
  if (!route) {
    return jsonResponse(
      {
        error: "Unknown MCP endpoint",
        availableEndpoints: ALL_ROUTES.map((r) => r.path),
      },
      404,
    );
  }

  const contentLength = Number(request.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: `Request body exceeds ${MAX_BODY_BYTES} bytes limit` },
      },
      413,
    );
  }

  const readResult = await readBodyTextWithLimit(request, MAX_BODY_BYTES);
  if (!readResult.ok) {
    if (readResult.reason === "too_large") {
      return jsonResponse(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32600, message: `Request body exceeds ${MAX_BODY_BYTES} bytes limit` },
        },
        413,
      );
    }
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      },
      400,
    );
  }
  const rawText = readResult.text;

  let body: unknown;
  try {
    body = JSON.parse(rawText);
  } catch {
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      },
      400,
    );
  }

  const headerVersion = request.headers.get("MCP-Protocol-Version")?.trim() || null;

  if (Array.isArray(body)) {
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32600,
          message:
            "Invalid Request: JSON-RPC batch arrays are not supported (removed in MCP 2025-06-18 / 2026-07-28; not enabled on this stateless server for legacy 2025-03-26 either)",
        },
      },
      400,
    );
  }

  const isInitializeRequest = isObject(body) && body.method === "initialize";
  if (
    headerVersion !== null &&
    !isInitializeRequest &&
    !(SUPPORTED_VERSIONS as readonly string[]).includes(headerVersion)
  ) {
    const reqId = isObject(body) && "id" in body ? ((body.id as string | number | null) ?? null) : null;
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: reqId,
        error: {
          code: -32022,
          message: "Unsupported protocol version",
          data: { supported: [...SUPPORTED_VERSIONS], requested: headerVersion },
        },
      },
      400,
      { "MCP-Protocol-Version": MODERN_VERSION },
    );
  }

  const negotiatedVersion = resolveNegotiatedVersion(body, headerVersion);
  const response = dispatchOne(route, body, headerVersion);
  if (response === null) {
    return new Response(null, {
      status: 202,
      headers: { ...CORS_HEADERS, "MCP-Protocol-Version": negotiatedVersion },
    });
  }
  return jsonResponse(response, 200, { "MCP-Protocol-Version": negotiatedVersion });
}

export async function handleRequest(request: Request, env: McpWorkerEnv = {}): Promise<Response> {
  try {
    return await handleRequestInner(request, env);
  } catch (err) {
    let pathname = "/";
    try {
      pathname = new URL(request.url).pathname;
    } catch {
      pathname = "<invalid-url>";
    }
    console.error(
      JSON.stringify({
        level: "error",
        event: "unhandled_worker_error",
        method: request.method,
        pathname,
        errorName: err instanceof Error ? err.name : typeof err,
        errorMessage:
          err instanceof Error
            ? err.message
            : typeof err === "string"
              ? err.slice(0, 500)
              : "Non-Error exception",
      }),
    );
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32603, message: "Internal error" },
      },
      500,
    );
  }
}

const worker = {
  fetch: handleRequest,
};

export default worker;
