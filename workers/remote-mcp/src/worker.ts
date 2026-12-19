/**
 * Cloudflare Worker hosting TravelKit's 6 first-party read-only MCP servers
 * over Streamable HTTP (JSON-RPC 2.0 POST + CORS + GET / HTML landing or JSON discovery),
 * both as a single unified endpoint (`POST /mcp`) and as 6 modular per-server endpoints.
 *
 * Routes:
 *   GET/HEAD /                                 -> HTML landing page (Accept: text/html) or JSON discovery index
 *   GET/HEAD /health                           -> Slim operational health JSON
 *   GET/HEAD /index.json                       -> Full JSON discovery index (endpoints, rateLimit, usageGuidance, selfHost)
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
        isObject(message) && "id" in message && isValidJsonRpcId(message.id) ? message.id : null;
      return fail(id, -32600, "Invalid Request");
    }
    if (!("id" in message)) return null;
    if (!isValidJsonRpcId(message.id)) {
      return fail(null, -32600, 'Invalid Request: "id" must be a string, number, or null');
    }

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

function isValidJsonRpcId(value: unknown): value is string | number | null {
  return (
    value === null ||
    typeof value === "string" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

function hasJsonContentType(request: Request): boolean {
  const contentType = request.headers.get("Content-Type");
  if (!contentType) return false;
  const mediaType = contentType.split(";")[0]?.trim().toLowerCase();
  return mediaType === "application/json";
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
  if ("id" in rawMessage && !isValidJsonRpcId(rawMessage.id)) {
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

function healthPayload(origin: string) {
  return {
    name: "TravelKit Remote MCP",
    status: "ok",
    version: UNIFIED_SERVER_INFO.version,
    transport: "streamable-http",
    unifiedEndpoint: `${origin}${UNIFIED_ROUTE.path}`,
    serverCount: SERVER_ROUTES.length,
    toolCount: UNIFIED_TOOLS.length,
    auth: "none",
    readOnly: true,
  };
}

function discoveryIndex(origin: string) {
  return {
    name: "TravelKit Remote MCP",
    status: "ok",
    version: UNIFIED_SERVER_INFO.version,
    transport: "streamable-http",
    protocolVersions: [...SUPPORTED_VERSIONS],
    auth: "none",
    readOnly: true,
    baseUrl: origin,
    rateLimit: {
      requestsPerMinutePerIp: RATE_LIMIT_MAX_REQUESTS,
    },
    usageGuidance: {
      unified: `Use ${origin}${UNIFIED_ROUTE.path} (${UNIFIED_TOOLS.length} tools + 50 skills) for IDEs, connectors, and exploration behind one URL.`,
      modular: `Use individual modular endpoints (${SERVER_ROUTES.map((r) => r.path).join(", ")}; 2-4 tools each) for production agents to minimize tool-definition context-window overhead.`,
    },
    selfHost: {
      runtime: "Node.js >= 22.0.0",
      command: "npx -y @travelkit/<package>",
      packages: SERVER_ROUTES.map((r) => r.packageName),
      repository: "https://github.com/travelkitdev/mcp",
    },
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

const BRAND_LOGO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="28" height="28" fill="none" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#0f766e" /><path d="M15 20h34v6H35v22h-6V26H15v-6z" fill="#ffffff" /><circle cx="46" cy="43" r="5" fill="#5eead4" /></svg>';

const BRAND_FAVICON_DATA_URI =
  "data:image/svg+xml,%3Csvg%20xmlns%3D'http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg'%20viewBox%3D'0%200%2064%2064'%20width%3D'64'%20height%3D'64'%20fill%3D'none'%3E%3Crect%20width%3D'64'%20height%3D'64'%20rx%3D'14'%20fill%3D'%230f766e'%2F%3E%3Cpath%20d%3D'M15%2020h34v6H35v22h-6V26H15v-6z'%20fill%3D'%23ffffff'%2F%3E%3Ccircle%20cx%3D'46'%20cy%3D'43'%20r%3D'5'%20fill%3D'%235eead4'%2F%3E%3C%2Fsvg%3E";

function renderLandingHtml(origin: string): string {
  const canonicalOrigin = "https://mcp.travelkit.dev";
  const ogImageUrl = "https://travelkit.dev/opengraph-image";
  const unifiedUrl = `${origin}${UNIFIED_ROUTE.path}`;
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

  const claudeCodeCmd = `claude mcp add --transport http travelkit ${unifiedUrl}`;
  const cursorJson = JSON.stringify(
    {
      mcpServers: {
        travelkit: { url: unifiedUrl },
      },
    },
    null,
    2,
  );
  const vsCodeJson = JSON.stringify(
    {
      servers: {
        travelkit: { type: "http", url: unifiedUrl },
      },
    },
    null,
    2,
  );
  const codexToml = `[mcp_servers.travelkit]\nurl = "${unifiedUrl}"`;
  const sampleRpcCurl = [
    `curl -sS -X POST ${unifiedUrl} \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -H "Accept: application/json" \\`,
    `  -H "MCP-Protocol-Version: ${MODERN_VERSION}" \\`,
    `  -d '${JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "airport_distance", arguments: { from: "IST", to: "LHR" } },
    })}'`,
  ].join("\n");

  const unifiedCard = `<article class="card card-featured">
      <div class="card-head">
        <h3><code>POST ${escapeHtml(UNIFIED_ROUTE.path)}</code> — All ${UNIFIED_TOOLS.length} Tools + 50 Skills</h3>
        <span class="pkg">${escapeHtml(UNIFIED_ROUTE.packageName)}</span>
      </div>
      <p>${escapeHtml(UNIFIED_ROUTE.description)}</p>
      <div class="tools">${UNIFIED_TOOLS.map((t) => `<span class="chip">${escapeHtml(t.name)}</span>`).join("")}</div>
      <div class="url-line">Endpoint: <code>${escapeHtml(unifiedUrl)}</code></div>
    </article>`;

  const cards = SERVER_ROUTES.map(
    (r) => `<article class="card">
      <div class="card-head">
        <h3><code>POST ${escapeHtml(r.path)}</code></h3>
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
  <link rel="icon" type="image/svg+xml" href="${BRAND_FAVICON_DATA_URI}" />
  <link rel="canonical" href="${canonicalOrigin}" />
  <link rel="alternate" type="text/plain" href="${canonicalOrigin}/llms.txt" title="llms.txt" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="TravelKit" />
  <meta property="og:title" content="${pageTitle}" />
  <meta property="og:description" content="${pageDesc}" />
  <meta property="og:url" content="${canonicalOrigin}" />
  <meta property="og:image" content="${ogImageUrl}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${pageTitle}" />
  <meta name="twitter:description" content="${pageDesc}" />
  <meta name="twitter:image" content="${ogImageUrl}" />
  <script type="application/ld+json">${jsonLd}</script>
  <style>
    :root { color-scheme: light dark; --bg:#ffffff; --fg:#0f172a; --muted:#475569; --card:#f8fafc; --border:#e2e8f0; --accent:#0f766e; --code:#f1f5f9; }
    @media (prefers-color-scheme: dark) {
      :root { --bg:#0b1220; --fg:#f1f5f9; --muted:#cbd5e1; --card:#0f172a; --border:#1e293b; --accent:#5eead4; --code:#0f172a; }
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Geist, Inter, -apple-system, ui-sans-serif, system-ui, sans-serif; background: var(--bg); color: var(--fg); line-height: 1.55; }
    .brandbar { border-bottom: 1px solid var(--border); background: var(--card); }
    .brandbar-inner { max-width: 960px; margin: 0 auto; padding: .75rem 1.25rem; display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
    .brand-link { display: inline-flex; align-items: center; gap: .6rem; text-decoration: none; color: var(--fg); font-weight: 600; font-size: .95rem; }
    .brand-dev { color: var(--accent); font-family: "Geist Mono", ui-monospace, SFMono-Regular, monospace; }
    .brand-slash { color: var(--muted); font-family: "Geist Mono", ui-monospace, SFMono-Regular, monospace; font-weight: 400; }
    .brand-nav { display: flex; flex-wrap: wrap; gap: .9rem; font-size: .85rem; }
    .brand-nav a { color: var(--muted); text-decoration: none; }
    .brand-nav a:hover { color: var(--accent); text-decoration: underline; text-underline-offset: 3px; }
    main { max-width: 960px; margin: 0 auto; padding: 2rem 1.25rem 4rem; }
    header { margin-bottom: 1.75rem; }
    .eyebrow { font-family: "Geist Mono", ui-monospace, SFMono-Regular, monospace; font-size: .78rem; text-transform: uppercase; letter-spacing: .06em; color: var(--accent); margin: 0 0 .5rem; }
    h1 { font-size: clamp(1.75rem, 3vw, 2.35rem); margin: 0 0 .75rem; line-height: 1.2; }
    .lead { color: var(--muted); max-width: 68ch; margin: 0 0 1.1rem; }
    .links { display: flex; flex-wrap: wrap; gap: .8rem; font-size: .88rem; }
    .links a { color: var(--accent); text-decoration: underline; text-underline-offset: 3px; }
    .endpoint-banner { background: var(--card); border: 1px solid var(--accent); border-radius: 10px; padding: 1.15rem 1.25rem; margin: 1.25rem 0 1.5rem; }
    .endpoint-banner-top { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: .5rem; margin-bottom: .5rem; }
    .endpoint-url { font-family: "Geist Mono", ui-monospace, SFMono-Regular, monospace; font-size: 1rem; font-weight: 600; color: var(--accent); word-break: break-all; }
    .guidance { display: grid; gap: .75rem; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); margin-top: .85rem; font-size: .88rem; color: var(--muted); }
    .guidance div { background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: .75rem .9rem; }
    .guidance strong { color: var(--fg); }
    .qs-grid { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); margin-top: .85rem; }
    .qs-card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 1rem; display: flex; flex-direction: column; gap: .5rem; }
    .qs-card h3 { margin: 0; font-size: .95rem; display: flex; justify-content: space-between; align-items: baseline; gap: .5rem; flex-wrap: wrap; }
    .qs-path { font-family: "Geist Mono", ui-monospace, SFMono-Regular, monospace; font-size: .75rem; color: var(--accent); font-weight: 400; }
    .qs-note { margin: 0; font-size: .82rem; color: var(--muted); }
    .grid { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); margin: 1rem 0 2rem; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 1.1rem; display: flex; flex-direction: column; gap: .6rem; }
    .card-featured { border-color: var(--accent); margin: 1rem 0 1.75rem; }
    .card-head { display: flex; justify-content: space-between; align-items: baseline; gap: .5rem; flex-wrap: wrap; }
    .card h3 { margin: 0; font-size: .98rem; }
    .pkg { font-family: "Geist Mono", ui-monospace, SFMono-Regular, monospace; font-size: .75rem; color: var(--muted); }
    .card p { margin: 0; font-size: .88rem; color: var(--muted); }
    .tools { display: flex; flex-wrap: wrap; gap: .35rem; }
    .chip { font-family: "Geist Mono", ui-monospace, SFMono-Regular, monospace; font-size: .75rem; background: var(--code); border: 1px solid var(--border); border-radius: 5px; padding: .15rem .45rem; }
    .url-line { font-size: .78rem; color: var(--muted); word-break: break-all; margin-top: auto; padding-top: .35rem; }
    section { margin-top: 2rem; }
    section h2 { font-size: 1.15rem; margin: 0 0 .5rem; }
    pre { margin: 0; background: var(--code); border: 1px solid var(--border); border-radius: 8px; padding: .85rem; overflow-x: auto; font-size: .8rem; font-family: "Geist Mono", ui-monospace, SFMono-Regular, monospace; }
    code { font-family: "Geist Mono", ui-monospace, SFMono-Regular, monospace; }
    footer { margin-top: 3rem; padding-top: 1.25rem; border-top: 1px solid var(--border); font-size: .82rem; color: var(--muted); display: flex; justify-content: space-between; flex-wrap: wrap; gap: .5rem; }
    footer a { color: var(--accent); }
  </style>
</head>
<body>
  <nav class="brandbar" aria-label="TravelKit Navigation">
    <div class="brandbar-inner">
      <a class="brand-link" href="https://travelkit.dev">
        ${BRAND_LOGO_SVG}
        <span>TravelKit<span class="brand-dev">.dev</span> <span class="brand-slash">/ mcp</span></span>
      </a>
      <div class="brand-nav">
        <a href="https://travelkit.dev">Home</a>
        <a href="https://travelkit.dev/mcp">/mcp</a>
        <a href="https://travelkit.dev/mock">/mock</a>
        <a href="https://travelkit.dev/status">/status</a>
        <a href="https://github.com/travelkitdev/mcp">GitHub</a>
      </div>
    </div>
  </nav>
  <main>
    <header>
      <p class="eyebrow">Streamable HTTP · Read-Only · Zero API Keys · 180 req/min per IP</p>
      <h1>TravelKit Remote MCP Host</h1>
      <p class="lead">Six deterministic, read-only travel MCP servers hosted on Cloudflare Workers. Connect directly from Claude Code, Cursor, VS Code, Codex, Claude Desktop, or ChatGPT Connectors — zero signup, zero API keys, zero outbound network calls.</p>
      <div class="links">
        <a href="https://travelkit.dev/mcp">Browse Travel MCPs</a>
        <a href="https://travelkit.dev/tools/mcp-config">Multi-MCP Config Generator</a>
        <a href="https://travelkit.dev/status">Live Telemetry Status</a>
        <a href="https://github.com/travelkitdev/mcp">GitHub (MIT / CC BY 4.0)</a>
        <a href="/index.json">JSON Discovery Index</a>
        <a href="/llms.txt">llms.txt</a>
      </div>
    </header>

    <section aria-label="Unified Endpoint and Quick Start">
      <div class="endpoint-banner">
        <div class="endpoint-banner-top">
          <span><strong>Unified Endpoint</strong> (<code>POST ${escapeHtml(UNIFIED_ROUTE.path)}</code>)</span>
          <span class="pkg">Auth: None · Streamable HTTP</span>
        </div>
        <div class="endpoint-url">${escapeHtml(unifiedUrl)}</div>
        <div class="guidance">
          <div><strong>Unified <code>/mcp</code> (${UNIFIED_TOOLS.length} tools + 50 skills):</strong> Best for IDEs, Claude/ChatGPT Connectors, and interactive exploration behind a single keyless URL.</div>
          <div><strong>Modular endpoints (2–4 tools each):</strong> Best for production agents that need minimal tool-definition context-window overhead (<code>/catalog</code>, <code>/airports</code>, <code>/codes</code>, <code>/passenger-rights</code>, <code>/itinerary</code>, <code>/skills</code>).</div>
        </div>
      </div>

      <h2>Quick Start by Client</h2>
      <div class="qs-grid">
        <article class="qs-card">
          <h3>Claude Code CLI <span class="qs-path">terminal</span></h3>
          <pre><code>${escapeHtml(claudeCodeCmd)}</code></pre>
        </article>
        <article class="qs-card">
          <h3>Cursor <span class="qs-path">.cursor/mcp.json</span></h3>
          <pre><code>${escapeHtml(cursorJson)}</code></pre>
        </article>
        <article class="qs-card">
          <h3>VS Code <span class="qs-path">.vscode/mcp.json</span></h3>
          <pre><code>${escapeHtml(vsCodeJson)}</code></pre>
          <p class="qs-note">VS Code uses <code>"servers"</code>. Workspace Copilot / Claude Code <code>.mcp.json</code> uses <code>"mcpServers"</code> instead.</p>
        </article>
        <article class="qs-card">
          <h3>OpenAI Codex <span class="qs-path">~/.codex/config.toml</span></h3>
          <pre><code>${escapeHtml(codexToml)}</code></pre>
        </article>
        <article class="qs-card">
          <h3>Claude Desktop &amp; ChatGPT Connectors <span class="qs-path">Settings → Connectors</span></h3>
          <p class="qs-note">Open <strong>Settings → Connectors → Add custom connector</strong>, enter <code>${escapeHtml(unifiedUrl)}</code>, and select <strong>Authentication: None</strong>.</p>
          <p class="qs-note">Do <strong>not</strong> place remote HTTP URLs in <code>claude_desktop_config.json</code> (that file is for local <code>stdio</code> servers via <code>npx -y @travelkit/*</code> on Node.js &gt;= 22).</p>
        </article>
        <article class="qs-card">
          <h3>Sample JSON-RPC Call <span class="qs-path">airport_distance (IST → LHR)</span></h3>
          <pre><code>${escapeHtml(sampleRpcCurl)}</code></pre>
        </article>
      </div>
    </section>

    <section aria-label="Unified TravelKit MCP Endpoint">
      <h2>Unified Endpoint Tools (${UNIFIED_TOOLS.length} Tools + 50 Skills)</h2>
      ${unifiedCard}
    </section>

    <section aria-label="Modular MCP Endpoints">
      <h2>Modular Per-Server Endpoints (${SERVER_ROUTES.length})</h2>
      <div class="grid">${cards}</div>
    </section>

    <footer>
      <span>Protocols: ${escapeHtml(SUPPORTED_VERSIONS.join(", "))} · Powered by <a href="https://bobin.tech">bobin.tech</a></span>
      <span>Health: <a href="/health">/health</a> · Discovery: <a href="/index.json">/index.json</a> · Contact: <a href="mailto:hello@travelkit.dev">hello@travelkit.dev</a></span>
    </footer>
  </main>
</body>
</html>`;
}

function parseAcceptQuality(acceptHeader: string, targetType: string): number | null {
  let best: number | null = null;
  for (const rawRange of acceptHeader.split(",")) {
    const parts = rawRange
      .trim()
      .toLowerCase()
      .split(";")
      .map((p) => p.trim());
    if (parts[0] !== targetType) continue;
    let q = 1;
    for (const param of parts.slice(1)) {
      if (param.startsWith("q=")) {
        const parsed = Number.parseFloat(param.slice(2));
        if (Number.isFinite(parsed)) {
          q = Math.max(0, Math.min(1, parsed));
        }
      }
    }
    if (best === null || q > best) best = q;
  }
  return best;
}

function prefersHtml(request: Request): boolean {
  const accept = request.headers.get("Accept") ?? "";
  const htmlQ = parseAcceptQuality(accept, "text/html");
  if (htmlQ === null || htmlQ <= 0) return false;
  const jsonQ = parseAcceptQuality(accept, "application/json");
  if (jsonQ === null) return true;
  if (htmlQ !== jsonQ) return htmlQ > jsonQ;
  const lower = accept.toLowerCase();
  return lower.indexOf("text/html") < lower.indexOf("application/json");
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
    if (pathname === "/health") {
      return finalize(jsonResponse(healthPayload(url.origin)));
    }
    if (pathname === "/index.json") {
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

  if (!hasJsonContentType(request)) {
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32600,
          message: "Unsupported Media Type: Content-Type must be application/json",
        },
      },
      415,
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

  if (isObject(body) && "id" in body && !isValidJsonRpcId(body.id)) {
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32600,
          message: 'Invalid Request: "id" must be a string, number, or null',
        },
      },
      200,
      { "MCP-Protocol-Version": resolveNegotiatedVersion(body, headerVersion) },
    );
  }

  const isInitializeRequest = isObject(body) && body.method === "initialize";
  if (
    headerVersion !== null &&
    !isInitializeRequest &&
    !(SUPPORTED_VERSIONS as readonly string[]).includes(headerVersion)
  ) {
    const reqId =
      isObject(body) && "id" in body && isValidJsonRpcId(body.id) ? body.id : null;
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
