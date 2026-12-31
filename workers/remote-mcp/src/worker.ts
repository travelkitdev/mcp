/**
 * Cloudflare Worker hosting TravelKit's 6 first-party read-only MCP servers
 * over Streamable HTTP (JSON-RPC 2.0 POST + CORS + GET / HTML landing or JSON discovery),
 * both as a single unified endpoint (`POST /mcp`) and as 6 modular per-server endpoints,
 * plus a clearly separated stateful synthetic booking sandbox (`POST /sandbox`, 20 tools across 13 mock providers).
 *
 * Routes:
 *   GET/HEAD /                                 -> HTML landing page (Accept: text/html) or JSON discovery index
 *   GET/HEAD /health                           -> Slim operational health JSON
 *   GET/HEAD /index.json                       -> Full JSON discovery index (endpoints, sandboxEndpoint, rateLimit, usageGuidance, selfHost)
 *   GET/HEAD /.well-known/mcp/server-card.json -> Well-known MCP Server Card
 *   GET/HEAD /.well-known/glama.json           -> Glama remote MCP connector ownership claim manifest
 *   GET/HEAD /.well-known/openai-apps-challenge -> Optional OpenAI ChatGPT Apps domain verification token (env.OPENAI_APPS_CHALLENGE)
 *   GET/HEAD /llms.txt                         -> Machine-readable LLM discovery guide
 *   GET/HEAD /robots.txt                       -> Crawler rules
 *   GET/HEAD /og.png                           -> Dedicated 1200x630 PNG Open Graph card for mcp.travelkit.dev
 *   GET/HEAD /favicon.ico                      -> Multi-size (48x48, 32x32, 16x16) TravelKit brand favicon
 *   GET/HEAD /favicon.svg                      -> Scalable SVG TravelKit brand favicon
 *   GET/HEAD /copy.js                          -> Zero-dependency CSP-safe clipboard copy helper for landing page
 *   POST     /mcp                              -> Unified Read-Only TravelKit MCP (all 6 servers: 18 tools + 50 skill resources & prompts)
 *   POST     /sandbox                          -> Stateful Synthetic Booking Sandbox MCP (20 tools · all 13 mock providers · readOnly: false)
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
import {
  SANDBOX_PROVIDER_IDS,
  SANDBOX_SERVER_INFO,
  SANDBOX_TOOL_NAMES,
  SANDBOX_TOOLS,
  dispatchSandboxRpc,
  resolveSandboxProviderForAnalytics,
  type ServiceBindingFetcher,
} from "./sandbox.js";
import { getOgImagePngBytes } from "./og-image.generated.js";
import { FAVICON_SVG, getFaviconIcoBytes } from "./favicon.generated.js";

export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface AnalyticsEngineDataPoint {
  blobs?: string[];
  doubles?: number[];
  indexes?: string[];
}

export interface AnalyticsEngineDataset {
  writeDataPoint(event?: AnalyticsEngineDataPoint): void;
}

export interface McpWorkerEnv {
  MCP_IP_LIMITER?: RateLimitBinding;
  OPENAI_APPS_CHALLENGE?: string;
  GLAMA_CLAIM_TOKEN?: string;
  MOCK_API?: ServiceBindingFetcher;
  MOCK_API_BASE_URL?: string;
  MCP_ANALYTICS?: AnalyticsEngineDataset;
  BUILD_SHA?: string;
  BUILD_TIMESTAMP?: string;
  CF_VERSION_METADATA?: { id?: string; timestamp?: string };
}

const MODERN_VERSION = "2026-07-28";
const DEFAULT_GLAMA_CLAIM_TOKEN = "glama_claim_9Qb0GeblO7r047w1KBtRFGYnYBZbHHdu";
const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;
const SUPPORTED_VERSIONS = [MODERN_VERSION, ...LEGACY_VERSIONS] as const;
const META_VERSION = "io.modelcontextprotocol/protocolVersion";
const META_SERVER_INFO = "io.modelcontextprotocol/serverInfo";

const UNIFIED_SERVER_INFO = { name: "travelkit-mcp", version: "0.2.4" } as const;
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
    if (method === "ping") {
      if (requested === MODERN_VERSION) {
        return ok(id, {
          resultType: "complete",
          _meta: { [META_SERVER_INFO]: UNIFIED_SERVER_INFO },
        });
      }
      return ok(id, {});
    }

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

const SANDBOX_PATH = "/sandbox";
const SANDBOX_DESCRIPTION =
  `Stateful synthetic booking sandbox MCP server covering all ${SANDBOX_PROVIDER_IDS.length} TravelKit mock providers (Duffel Air v2, Expedia Rapid v3, Booking.com Demand v3.3, Hotelbeds 1.0, GetYourGuide v1, Apaleo PMS v1, Airwallex Issuing v1, Rail Europe ERA v1, Avis Budget v2, Amadeus Self-Service v2, OCTO v1, RateHawk ETG v3, Airalo eSIM v2) — 20 tools, 100% synthetic data, ~30-minute session TTL, readOnly: false.`;
const AVAILABLE_MCP_ENDPOINTS: readonly string[] = [
  ...ALL_ROUTES.map((r) => r.path),
  SANDBOX_PATH,
];

const KNOWN_ANALYTICS_ENDPOINTS = new Set<string>([
  "/",
  "/health",
  "/index.json",
  "/llms.txt",
  "/robots.txt",
  "/og.png",
  "/favicon.ico",
  "/favicon.svg",
  "/copy.js",
  "/.well-known/mcp/server-card.json",
  "/.well-known/mcp.json",
  "/.well-known/glama.json",
  "/.well-known/openai-apps-challenge",
  "/.well-known/search",
  SANDBOX_PATH,
  ...ALL_ROUTES.map((r) => r.path),
]);

const KNOWN_RPC_METHODS = new Set<string>([
  "initialize",
  "server/discover",
  "ping",
  "tools/list",
  "tools/call",
  "resources/list",
  "resources/templates/list",
  "resources/read",
  "prompts/list",
  "prompts/get",
  "notifications/initialized",
]);

const KNOWN_TOOL_NAMES = new Set<string>([
  ...UNIFIED_TOOLS.map((t) => t.name),
  ...SANDBOX_TOOL_NAMES,
]);

interface AnalyticsContext {
  endpoint: string;
  rpcMethod: string;
  toolName: string;
  outcome: string;
  clientName: string;
  sandboxProvider: string;
}

function normalizeAnalyticsEndpoint(pathname: string): string {
  return KNOWN_ANALYTICS_ENDPOINTS.has(pathname) ? pathname : "/other";
}

function sanitizeClientLabel(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "")
    .slice(0, 40);
}

function resolveAnalyticsClientName(request: Request, body?: unknown): string {
  const headerClient = sanitizeClientLabel(request.headers.get("X-TravelKit-Client"));
  if (headerClient) return headerClient;
  if (isObject(body) && isObject(body.params)) {
    const params = body.params;
    if (isObject(params.clientInfo)) {
      const fromInit = sanitizeClientLabel(params.clientInfo.name);
      if (fromInit) return fromInit;
    }
    const meta = isObject(params._meta) ? params._meta : null;
    const metaClientInfo = meta ? meta["io.modelcontextprotocol/clientInfo"] : null;
    if (isObject(metaClientInfo)) {
      const fromMeta = sanitizeClientLabel(metaClientInfo.name);
      if (fromMeta) return fromMeta;
    }
  }
  return "unknown";
}

function classifyRpcOutcome(rpcResponse: unknown): string {
  if (isObject(rpcResponse)) {
    if ("error" in rpcResponse && rpcResponse.error !== undefined) return "rpc_error";
    if (isObject(rpcResponse.result) && rpcResponse.result.isError === true) return "tool_error";
  }
  return "ok";
}

function classifyHttpOutcome(status: number, currentOutcome: string): string {
  if (status === 429) return "rate_limited";
  if (status >= 500) return "server_error";
  if (status >= 400) return "client_error";
  return currentOutcome || "ok";
}

/**
 * Privacy-first Workers Analytics Engine telemetry:
 * writes 1 anonymous data point per non-OPTIONS request.
 * Never logs IP addresses, session IDs, argument values, or search queries.
 */
function recordMcpAnalytics(
  env: McpWorkerEnv,
  ctx: AnalyticsContext,
  latencyMs: number,
  httpStatus: number,
): void {
  if (!env.MCP_ANALYTICS) return;
  const finalOutcome = classifyHttpOutcome(httpStatus, ctx.outcome);
  try {
    env.MCP_ANALYTICS.writeDataPoint({
      blobs: [
        ctx.endpoint,
        ctx.rpcMethod,
        ctx.toolName,
        finalOutcome,
        ctx.clientName,
        ctx.sandboxProvider,
      ],
      doubles: [Math.max(0, Math.round(latencyMs)), httpStatus],
      indexes: [ctx.endpoint],
    });
  } catch {
    // Analytics must never interrupt MCP request handling.
  }
}

const CORS_HEADERS: Readonly<Record<string, string>> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id, Mcp-Method, Mcp-Name, X-TravelKit-Client, X-TravelKit-Session",
  "Access-Control-Expose-Headers": "MCP-Protocol-Version, Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
};

function jsonResponse(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Robots-Tag": "noindex, follow",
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

function acceptsJson(request: Request, requireHeader = false): boolean {
  const accept = request.headers.get("Accept")?.trim().toLowerCase();
  if (!accept) return !requireHeader;
  return (
    accept.includes("application/json") ||
    accept.includes("application/*") ||
    accept.includes("*/*")
  );
}

const BASE64_STD_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const BASE64_URL_RE = /^[A-Za-z0-9_-]+={0,2}$/;
const MCP_NAME_B64_PREFIX = "=?base64?";
const MCP_NAME_B64_SUFFIX = "?=";

/**
 * Decode an RFC 4648 Base64 string (standard `+/` or URL-safe `-_`, padded or unpadded)
 * into a strict UTF-8 string. Returns null on invalid Base64 syntax, invalid padding, or invalid UTF-8.
 */
function decodeBase64Utf8(payload: string): string | null {
  if (!payload || payload.length % 4 === 1) return null;
  let std: string;
  if (BASE64_STD_RE.test(payload)) {
    std = payload;
  } else if (BASE64_URL_RE.test(payload)) {
    std = payload.replace(/-/g, "+").replace(/_/g, "/");
  } else {
    return null;
  }
  const eqIdx = std.indexOf("=");
  if (eqIdx !== -1) {
    if (std.length % 4 !== 0 || !/^={1,2}$/.test(std.slice(eqIdx))) return null;
  } else if (std.length % 4 !== 0) {
    std = std.padEnd(std.length + (4 - (std.length % 4)), "=");
  }
  try {
    const binary = atob(std);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Extract the target identifier mirrored by the MCP 2026-07-28 `Mcp-Name` header:
 * - `tools/call` & `prompts/get` -> `params.name`
 * - `resources/read` -> `params.uri`
 */
function extractExpectedMcpTarget(
  body: unknown,
): { field: "name" | "uri"; value: string } | null {
  if (!isObject(body) || typeof body.method !== "string" || !isObject(body.params)) {
    return null;
  }
  if (body.method === "tools/call" || body.method === "prompts/get") {
    return typeof body.params.name === "string" ? { field: "name", value: body.params.name } : null;
  }
  if (body.method === "resources/read") {
    return typeof body.params.uri === "string" ? { field: "uri", value: body.params.uri } : null;
  }
  return null;
}

/**
 * Validate `Mcp-Name` header against the JSON-RPC body target.
 * Accepts plaintext ASCII matches as well as valid RFC 4648 Base64 encodings:
 * - MCP 2026-07-28 sentinel syntax: `=?base64?<base64-utf8>?=`
 * - RFC 8941 byte sequence syntax: `:<base64-utf8>:`
 * - Bare RFC 4648 Base64 (standard or URL-safe, padded or unpadded)
 */
function matchesMcpNameHeader(
  rawHeader: string,
  expectedTarget: string,
): { ok: true } | { ok: false; reason: string } {
  if (rawHeader.startsWith(MCP_NAME_B64_PREFIX)) {
    if (!rawHeader.endsWith(MCP_NAME_B64_SUFFIX)) {
      return { ok: false, reason: 'malformed Mcp-Name base64 sentinel (missing closing "?=")' };
    }
    const payload = rawHeader.slice(MCP_NAME_B64_PREFIX.length, -MCP_NAME_B64_SUFFIX.length);
    const decoded = decodeBase64Utf8(payload);
    if (decoded === null) {
      return { ok: false, reason: "invalid Base64/UTF-8 payload in Mcp-Name header" };
    }
    if (decoded !== expectedTarget) {
      return {
        ok: false,
        reason: `decoded Mcp-Name "${decoded}" does not match target "${expectedTarget}"`,
      };
    }
    return { ok: true };
  }

  if (rawHeader === expectedTarget) {
    return { ok: true };
  }

  if (rawHeader.length >= 2 && rawHeader.startsWith(":") && rawHeader.endsWith(":")) {
    const decoded = decodeBase64Utf8(rawHeader.slice(1, -1));
    if (decoded !== null && decoded === expectedTarget) {
      return { ok: true };
    }
  }

  const bareDecoded = decodeBase64Utf8(rawHeader);
  if (bareDecoded !== null && bareDecoded === expectedTarget) {
    return { ok: true };
  }

  return {
    ok: false,
    reason: `Mcp-Name "${rawHeader}" does not match target "${expectedTarget}"`,
  };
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

function healthPayload(origin: string, env: McpWorkerEnv = {}) {
  const snap = catalogSnapshot as unknown as CatalogSnapshot;
  return {
    name: "TravelKit Remote MCP",
    status: "ok",
    version: UNIFIED_SERVER_INFO.version,
    buildSha: env.BUILD_SHA?.trim() || env.CF_VERSION_METADATA?.id?.trim() || "dev",
    buildTimestamp: env.BUILD_TIMESTAMP?.trim() || env.CF_VERSION_METADATA?.timestamp?.trim() || null,
    catalogSnapshotDate: snap.snapshotDate ?? null,
    catalogRecordCount: Array.isArray(snap.records) ? snap.records.length : null,
    transport: "streamable-http",
    unifiedEndpoint: `${origin}${UNIFIED_ROUTE.path}`,
    serverCount: SERVER_ROUTES.length,
    toolCount: UNIFIED_TOOLS.length,
    sandboxEndpoint: `${origin}${SANDBOX_PATH}`,
    sandboxToolCount: SANDBOX_TOOLS.length,
    auth: "none",
    readOnly: true,
  };
}

function discoveryIndex(origin: string, env: McpWorkerEnv = {}) {
  const snap = catalogSnapshot as unknown as CatalogSnapshot;
  return {
    name: "TravelKit Remote MCP",
    status: "ok",
    version: UNIFIED_SERVER_INFO.version,
    buildSha: env.BUILD_SHA?.trim() || env.CF_VERSION_METADATA?.id?.trim() || "dev",
    buildTimestamp: env.BUILD_TIMESTAMP?.trim() || env.CF_VERSION_METADATA?.timestamp?.trim() || null,
    catalogSnapshotDate: snap.snapshotDate ?? null,
    catalogRecordCount: Array.isArray(snap.records) ? snap.records.length : null,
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
      sandbox: `Use ${origin}${SANDBOX_PATH} (${SANDBOX_TOOLS.length} stateful synthetic booking tools across all ${SANDBOX_PROVIDER_IDS.length} TravelKit mock providers; readOnly: false) to test end-to-end search, price check, book, folio, virtual card, and failure-scenario flows without live credentials.`,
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
    sandboxEndpoint: {
      path: SANDBOX_PATH,
      url: `${origin}${SANDBOX_PATH}`,
      name: SANDBOX_SERVER_INFO.name,
      description: SANDBOX_DESCRIPTION,
      readOnly: false,
      stateful: true,
      synthetic: true,
      providers: [...SANDBOX_PROVIDER_IDS],
      capabilities: ["tools"],
      tools: SANDBOX_TOOLS.map((t) => t.name),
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
  return [
    "User-agent: *",
    "Allow: /",
    "",
    "User-agent: Googlebot",
    "Allow: /$",
    "Allow: /og.png",
    "Allow: /favicon.ico",
    "Allow: /favicon.svg",
    "Allow: /copy.js",
    "Disallow: /",
    "",
    "User-agent: Bingbot",
    "Allow: /$",
    "Allow: /og.png",
    "Allow: /favicon.ico",
    "Allow: /favicon.svg",
    "Allow: /copy.js",
    "Disallow: /",
    "",
    "# Machine-readable discovery",
    `# ${origin}/llms.txt`,
    `# ${origin}/.well-known/mcp/server-card.json`,
    "",
  ].join("\n");
}

function renderAgentSearchMarkdown(rawQuery: string, rawLimit?: string | null): string {
  const query = rawQuery.trim().slice(0, 256);
  const parsedLimit = rawLimit ? Number.parseInt(rawLimit, 10) : 12;
  const limit = Number.isFinite(parsedLimit) ? Math.min(25, Math.max(1, parsedLimit)) : 12;

  const coreHubs: ReadonlyArray<{
    title: string;
    url: string;
    summary: string;
    keywords: string;
  }> = [
    {
      title: "TravelKit Remote MCP Server (18 read-only tools + 50 skills)",
      url: "https://mcp.travelkit.dev/",
      summary:
        "Keyless Streamable HTTP MCP endpoints at https://mcp.travelkit.dev/mcp (read-only) and https://mcp.travelkit.dev/sandbox (20 stateful synthetic booking tools).",
      keywords: "mcp remote server keyless tools sandbox playground skills",
    },
    {
      title: "TravelKit Mock Platform (13 Stateful Travel API Sandboxes)",
      url: "https://travelkit.dev/mock",
      summary:
        "Contract-shaped stateful mock APIs at https://mock.travelkit.dev for Expedia Rapid, Duffel, Hotelbeds, Booking.com, GetYourGuide, Apaleo, Airwallex, Rail Europe, Avis Budget, Amadeus Self-Service, OCTO, RateHawk and Airalo.",
      keywords: "mock sandbox simulator webhook expedia duffel hotelbeds booking apaleo airwallex rail octo ratehawk airalo",
    },
    {
      title: "Bookable Travel MCP Servers Matrix",
      url: "https://travelkit.dev/bookable-mcps",
      summary:
        "Source-verified breakdown of which travel MCP servers are read-only, checkout-handoff, direct booking or payment-capable.",
      keywords: "bookable booking payments checkout handoff read-only mcp",
    },
    {
      title: "EU261 / UK261 / Turkey SHY-YOLCU Passenger Rights Calculator",
      url: "https://travelkit.dev/tools/passenger-rights",
      summary:
        "Interactive deterministic passenger compensation calculator for flight delays, cancellations and denied boarding across EU261, UK261, SHY-YOLCU and US DOT.",
      keywords: "eu261 uk261 shy-yolcu passenger rights flight delay cancellation compensation",
    },
    {
      title: "Travel API AI-Agent Terms Matrix",
      url: "https://travelkit.dev/ai-terms",
      summary:
        "Side-by-side commercial use, caching, scraping and AI/ML terms across published travel APIs.",
      keywords: "ai terms legal tos caching scraping llm agent policy",
    },
    {
      title: "MCP Server Tester & Risk Explorer",
      url: "https://travelkit.dev/tools/mcp-tester",
      summary:
        "Live browser probe for any public Streamable HTTP MCP server plus tool-level risk audit across travel MCPs.",
      keywords: "mcp tester probe risk explorer audit tools security",
    },
    {
      title: "TravelKit Reference Datasets (24 CC BY 4.0 JSON Tables)",
      url: "https://travelkit.dev/datasets/reference",
      summary:
        "Downloadable airports, airlines, ACRISS car codes, IATA meal/SSR codes, currencies and travel error codes at https://travelkit.dev/datasets/v1/index.json.",
      keywords: "datasets reference json airports airlines acriss iata codes",
    },
  ];

  const lines: string[] = ["# Search results", ""];

  if (!query) {
    lines.push(
      "Query TravelKit's source-verified catalog of travel MCP servers, travel APIs, agent skills, providers and tools using `GET https://travelkit.dev/.well-known/search?q={query}`.",
      "",
      "## Top TravelKit Hubs",
      "",
      ...coreHubs.map((h) => `- **[${h.title}](${h.url})** — ${h.summary}`),
      "",
      "## Catalog Snapshot",
      "",
      `- Published records indexed: ${catalogInstance.records.length} (MCP servers, travel APIs, skills, providers)`,
      "- Machine discovery: [llms.txt](https://travelkit.dev/llms.txt) · [API Catalog](https://travelkit.dev/.well-known/api-catalog) · [ARD Manifest](https://travelkit.dev/.well-known/ai-catalog.json) · [Catalog API v1](https://travelkit.dev/catalog/v1/index.json)",
      "",
    );
    return lines.join("\n");
  }

  const hits = catalogInstance.search(query, { limit });
  const qTerms = query
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  const matchingHubs = coreHubs
    .filter((h) => {
      const hay = `${h.title} ${h.summary} ${h.keywords}`.toLowerCase();
      return qTerms.some((t) => hay.includes(t));
    })
    .slice(0, 3);

  lines.push(
    `Query: \`${query.replace(/`/g, "")}\` · Matched ${hits.length} catalog record(s)${matchingHubs.length ? ` and ${matchingHubs.length} site hub(s)` : ""}.`,
    "",
  );

  if (hits.length === 0 && matchingHubs.length === 0) {
    lines.push(
      "No matching records found. Try broader travel keywords such as `flights`, `hotels`, `duffel`, `esim`, `rail`, `eu261`, `mcp`, or browse [https://travelkit.dev/llms.txt](https://travelkit.dev/llms.txt).",
      "",
    );
    return lines.join("\n");
  }

  for (const hit of hits) {
    const rec = hit.record;
    const links = catalogInstance.links(rec);
    const pageUrl = links?.page ?? `https://travelkit.dev/${rec.type}/${rec.slug}`;
    const mdUrl = `${pageUrl}.md`;
    const metaParts: string[] = [`type: ${rec.type}`];
    if ("origin" in rec && rec.origin) metaParts.push(`origin: ${rec.origin}`);
    if ("auth" in rec && rec.auth && typeof rec.auth === "object" && "type" in rec.auth && rec.auth.type) {
      metaParts.push(`auth: ${String(rec.auth.type)}`);
    }
    if ("endpoint" in rec && typeof rec.endpoint === "string" && rec.endpoint) {
      metaParts.push(`endpoint: \`${rec.endpoint}\``);
    }
    lines.push(
      `## [${rec.name}](${pageUrl})`,
      "",
      `${rec.summary}`,
      "",
      `- **Metadata:** ${metaParts.join(" · ")}`,
      `- **URL:** ${pageUrl} · **Markdown:** ${mdUrl}`,
      "",
    );
  }

  if (matchingHubs.length > 0) {
    lines.push("## Related TravelKit Hubs", "");
    for (const h of matchingHubs) {
      lines.push(`- **[${h.title}](${h.url})** — ${h.summary}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

function renderLlmsTxt(origin: string): string {
  const lines = [
    "# TravelKit Remote MCP (mcp.travelkit.dev)",
    "",
    `> Six free, read-only, deterministic travel MCP servers hosted over Streamable HTTP at ${origin} by TravelKit (https://travelkit.dev) — available as a single unified endpoint (\`${origin}/mcp\`) or 6 modular per-server endpoints (zero API keys, zero signup, zero external network calls) — plus a clearly separated Stateful Synthetic Booking Sandbox (\`${origin}/sandbox\`, ${SANDBOX_TOOLS.length} tools across all ${SANDBOX_PROVIDER_IDS.length} TravelKit mock providers, \`readOnly: false\`).`,
    "",
    "## Unified Read-Only Endpoint (Recommended — All 6 Servers, 18 Tools + 50 Skills)",
    "",
    `- [travelkit-mcp](${origin}${UNIFIED_ROUTE.path}): ${UNIFIED_ROUTE.description} Tools (${UNIFIED_TOOLS.length}): ${UNIFIED_TOOLS.map((t) => `\`${t.name}\``).join(", ")}.`,
    "",
    `## Stateful Synthetic Booking Sandbox (\`${origin}${SANDBOX_PATH}\` — ${SANDBOX_TOOLS.length} Tools · All ${SANDBOX_PROVIDER_IDS.length} Mock Providers · readOnly: false)`,
    "",
    `- [${SANDBOX_SERVER_INFO.name}](${origin}${SANDBOX_PATH}): ${SANDBOX_DESCRIPTION} Providers (${SANDBOX_PROVIDER_IDS.length}): ${SANDBOX_PROVIDER_IDS.map((p) => `\`${p}\``).join(", ")}. Tools (${SANDBOX_TOOLS.length}): ${SANDBOX_TOOLS.map((t) => `\`${t.name}\``).join(", ")}.`,
    "",
    "## Modular Read-Only Per-Server Endpoints (POST JSON-RPC 2.0, Streamable HTTP)",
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
    `- [Interactive MCP Playground](https://travelkit.dev/tools/mcp-playground): Browser tool runner for /mcp and /sandbox`,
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
    sandbox: {
      id: "travelkit-sandbox",
      name: SANDBOX_SERVER_INFO.name,
      endpoint: `${origin}${SANDBOX_PATH}`,
      description: SANDBOX_DESCRIPTION,
      readOnly: false,
      stateful: true,
      synthetic: true,
      providers: [...SANDBOX_PROVIDER_IDS],
      capabilities: ["tools"],
      tools: SANDBOX_TOOLS.map((t) => ({ name: t.name, title: t.title })),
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

const COPY_SCRIPT_JS = `(() => {
  const RESET_MS = 1800;
  const timers = new WeakMap();

  function getLiveStatusNode() {
    let node = document.getElementById("copy-live-status");
    if (!node) {
      node = document.createElement("span");
      node.id = "copy-live-status";
      node.className = "sr-only";
      node.setAttribute("role", "status");
      node.setAttribute("aria-live", "polite");
      node.setAttribute("aria-atomic", "true");
      document.body.appendChild(node);
    }
    return node;
  }

  function announce(message) {
    const node = getLiveStatusNode();
    node.textContent = "";
    window.setTimeout(() => {
      node.textContent = message;
    }, 20);
  }

  function fallbackCopy(text) {
    const active = document.activeElement;
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.setAttribute("aria-hidden", "true");
    textarea.tabIndex = -1;
    textarea.className = "copy-fallback";
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    document.body.removeChild(textarea);
    if (active && typeof active.focus === "function") {
      try {
        active.focus({ preventScroll: true });
      } catch {
        active.focus();
      }
    }
    return ok;
  }

  async function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fall back to execCommand when Clipboard API is blocked or unavailable.
      }
    }
    return fallbackCopy(text);
  }

  function getCopyText(btn) {
    const direct = btn.getAttribute("data-copy");
    if (direct !== null) return direct;
    const wrap = btn.closest(".code-wrap");
    const code = wrap ? wrap.querySelector("pre code") : null;
    return code ? code.textContent || "" : "";
  }

  function markCopied(btn) {
    if (!btn.dataset.copyLabel) {
      btn.dataset.copyLabel = (btn.textContent || "Copy").trim();
    }
    const prevTimer = timers.get(btn);
    if (prevTimer) window.clearTimeout(prevTimer);

    btn.textContent = "Copied ✓";
    btn.classList.add("is-copied");
    const targetLabel = btn.getAttribute("aria-label") || "Snippet";
    announce(targetLabel + " copied to clipboard.");

    const timerId = window.setTimeout(() => {
      btn.textContent = btn.dataset.copyLabel || "Copy";
      btn.classList.remove("is-copied");
      timers.delete(btn);
    }, RESET_MS);
    timers.set(btn, timerId);
  }

  function bindCopyButtons() {
    const buttons = document.querySelectorAll("[data-copy], [data-copy-code]");
    for (const btn of buttons) {
      btn.addEventListener("click", async () => {
        const text = getCopyText(btn);
        if (!text) return;
        const ok = await copyText(text);
        if (ok) {
          markCopied(btn);
        } else {
          announce("Copy failed. Please select and copy manually.");
        }
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindCopyButtons, { once: true });
  } else {
    bindCopyButtons();
  }
})();
`;

function renderLandingHtml(origin: string): string {
  const canonicalOrigin = "https://mcp.travelkit.dev";
  const ogImageUrl = `${canonicalOrigin}/og.png`;
  const ogImageAlt = "TravelKit Remote MCP — Keyless Streamable HTTP MCP endpoints (/mcp and /sandbox)";
  const unifiedUrl = `${origin}${UNIFIED_ROUTE.path}`;
  const sandboxUrl = `${origin}${SANDBOX_PATH}`;
  const pageTitle = "TravelKit Remote MCP — Free Keyless Travel MCP Servers";
  const pageDesc =
    "Unified read-only TravelKit MCP endpoint (/mcp, 18 tools + 50 skills), 6 modular read-only travel MCP servers, and a dedicated Stateful Synthetic Booking Sandbox (/sandbox, 20 tools across 13 mock providers) over Streamable HTTP — zero API keys.";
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
    `  -H "Mcp-Method: tools/call" \\`,
    `  -H "Mcp-Name: airport_distance" \\`,
    `  -d '${JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "airport_distance",
        arguments: { from: "IST", to: "LHR" },
        _meta: { [META_VERSION]: MODERN_VERSION },
      },
    })}'`,
  ].join("\n");

  const unifiedCard = `<article class="card card-featured">
      <div class="card-head">
        <h3><code>POST ${escapeHtml(UNIFIED_ROUTE.path)}</code> — All ${UNIFIED_TOOLS.length} Tools + 50 Skills</h3>
        <span class="pkg">${escapeHtml(UNIFIED_ROUTE.packageName)} · readOnly: true</span>
      </div>
      <p>${escapeHtml(UNIFIED_ROUTE.description)}</p>
      <div class="tools">${UNIFIED_TOOLS.map((t) => `<span class="chip">${escapeHtml(t.name)}</span>`).join("")}</div>
      <div class="url-line">
        <span class="url-text">Endpoint: <code>${escapeHtml(unifiedUrl)}</code></span>
        <button type="button" class="copy-btn" data-copy="${escapeHtml(unifiedUrl)}" aria-label="Copy ${escapeHtml(UNIFIED_ROUTE.path)} endpoint URL">Copy</button>
      </div>
    </article>`;

  const sandboxCard = `<article class="card card-sandbox">
      <div class="card-head">
        <h3><code>POST ${escapeHtml(SANDBOX_PATH)}</code> — Stateful Synthetic Booking Sandbox (${SANDBOX_TOOLS.length} Tools · ${SANDBOX_PROVIDER_IDS.length} Mock Providers)</h3>
        <span class="badge-stateful">${escapeHtml(SANDBOX_SERVER_INFO.name)} · readOnly: false</span>
      </div>
      <p>${escapeHtml(SANDBOX_DESCRIPTION)}</p>
      <div class="tools">${SANDBOX_TOOLS.map((t) => `<span class="chip">${escapeHtml(t.name)}</span>`).join("")}</div>
      <div class="url-line">
        <span class="url-text">Endpoint: <code>${escapeHtml(sandboxUrl)}</code> · Providers: ${SANDBOX_PROVIDER_IDS.map((p) => `<code>${escapeHtml(p)}</code>`).join(", ")}</span>
        <button type="button" class="copy-btn" data-copy="${escapeHtml(sandboxUrl)}" aria-label="Copy ${escapeHtml(SANDBOX_PATH)} endpoint URL">Copy</button>
      </div>
    </article>`;

  const cards = SERVER_ROUTES.map(
    (r) => `<article class="card">
      <div class="card-head">
        <h3><code>POST ${escapeHtml(r.path)}</code></h3>
        <span class="pkg">${escapeHtml(r.packageName)}</span>
      </div>
      <p>${escapeHtml(r.description)}</p>
      <div class="tools">${r.tools.map((t) => `<span class="chip">${escapeHtml(t.name)}</span>`).join("")}</div>
      <div class="url-line">
        <span class="url-text">Endpoint: <code>${escapeHtml(origin + r.path)}</code></span>
        <button type="button" class="copy-btn" data-copy="${escapeHtml(origin + r.path)}" aria-label="Copy ${escapeHtml(r.path)} endpoint URL">Copy</button>
      </div>
    </article>`,
  ).join("\n");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${pageTitle}</title>
  <meta name="description" content="${pageDesc}" />
  <link rel="icon" href="/favicon.ico" sizes="any" />
  <link rel="icon" type="image/svg+xml" href="${BRAND_FAVICON_DATA_URI}" />
  <link rel="canonical" href="${canonicalOrigin}" />
  <link rel="alternate" type="text/plain" href="${canonicalOrigin}/llms.txt" title="llms.txt" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="TravelKit" />
  <meta property="og:title" content="${pageTitle}" />
  <meta property="og:description" content="${pageDesc}" />
  <meta property="og:url" content="${canonicalOrigin}" />
  <meta property="og:image" content="${ogImageUrl}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:type" content="image/png" />
  <meta property="og:image:alt" content="${ogImageAlt}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${pageTitle}" />
  <meta name="twitter:description" content="${pageDesc}" />
  <meta name="twitter:image" content="${ogImageUrl}" />
  <meta name="twitter:image:alt" content="${ogImageAlt}" />
  <script type="application/ld+json">${jsonLd}</script>
  <style>
    :root { color-scheme: light dark; --bg:#ffffff; --fg:#0f172a; --muted:#475569; --card:#f8fafc; --border:#e2e8f0; --accent:#0f766e; --accent-fg:#ffffff; --code:#f1f5f9; }
    @media (prefers-color-scheme: dark) {
      :root { --bg:#0b1220; --fg:#f1f5f9; --muted:#cbd5e1; --card:#0f172a; --border:#1e293b; --accent:#5eead4; --accent-fg:#042f2e; --code:#0f172a; }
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
    .endpoint-url-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .6rem; }
    .endpoint-url { font-family: "Geist Mono", ui-monospace, SFMono-Regular, monospace; font-size: 1rem; font-weight: 600; color: var(--accent); word-break: break-all; }
    .guidance { display: grid; gap: .75rem; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); margin-top: .85rem; font-size: .88rem; color: var(--muted); }
    .guidance div { background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: .75rem .9rem; }
    .guidance strong { color: var(--fg); }
    .qs-grid { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); margin-top: .85rem; }
    .qs-card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 1rem; display: flex; flex-direction: column; gap: .5rem; }
    .qs-card h3 { margin: 0; font-size: .95rem; display: flex; justify-content: space-between; align-items: baseline; gap: .5rem; flex-wrap: wrap; }
    .qs-path { font-family: "Geist Mono", ui-monospace, SFMono-Regular, monospace; font-size: .75rem; color: var(--accent); font-weight: 400; }
    .qs-note { margin: 0; font-size: .82rem; color: var(--muted); }
    .code-wrap { position: relative; }
    .code-wrap .copy-btn { position: absolute; top: .45rem; right: .45rem; z-index: 1; }
    .code-wrap pre { padding: 2.3rem .85rem .85rem; }
    .url-copy-row { display: flex; align-items: center; justify-content: space-between; gap: .5rem; flex-wrap: wrap; background: var(--code); border: 1px solid var(--border); border-radius: 8px; padding: .5rem .7rem; font-size: .8rem; word-break: break-all; }
    .copy-btn { appearance: none; display: inline-flex; align-items: center; justify-content: center; gap: .3rem; flex-shrink: 0; font-family: "Geist Mono", ui-monospace, SFMono-Regular, monospace; font-size: .74rem; font-weight: 500; line-height: 1.2; padding: .3rem .6rem; border-radius: 6px; border: 1px solid var(--border); background: var(--bg); color: var(--fg); cursor: pointer; transition: border-color .15s ease, color .15s ease, background-color .15s ease; }
    .copy-btn:hover { border-color: var(--accent); color: var(--accent); }
    .copy-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .copy-btn.is-copied { border-color: var(--accent); background: var(--accent); color: var(--accent-fg); }
    @media (prefers-reduced-motion: reduce) { .copy-btn { transition: none; } }
    .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
    .copy-fallback { position: fixed; top: 0; left: 0; width: 1px; height: 1px; opacity: 0; pointer-events: none; border: 0; padding: 0; }
    .grid { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); margin: 1rem 0 2rem; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 1.1rem; display: flex; flex-direction: column; gap: .6rem; }
    .card-featured { border-color: var(--accent); margin: 1rem 0 1.75rem; }
    .card-sandbox { border-color: #d97706; margin: 1rem 0 1.75rem; }
    .badge-stateful { font-family: "Geist Mono", ui-monospace, SFMono-Regular, monospace; font-size: .75rem; color: #b45309; background: rgba(217, 119, 6, 0.12); border: 1px solid rgba(217, 119, 6, 0.35); border-radius: 5px; padding: .12rem .45rem; }
    @media (prefers-color-scheme: dark) {
      .card-sandbox { border-color: #f59e0b; }
      .badge-stateful { color: #fcd34d; background: rgba(245, 158, 11, 0.14); border-color: rgba(245, 158, 11, 0.4); }
    }
    .card-head { display: flex; justify-content: space-between; align-items: baseline; gap: .5rem; flex-wrap: wrap; }
    .card h3 { margin: 0; font-size: .98rem; }
    .pkg { font-family: "Geist Mono", ui-monospace, SFMono-Regular, monospace; font-size: .75rem; color: var(--muted); }
    .card p { margin: 0; font-size: .88rem; color: var(--muted); }
    .tools { display: flex; flex-wrap: wrap; gap: .35rem; }
    .chip { font-family: "Geist Mono", ui-monospace, SFMono-Regular, monospace; font-size: .75rem; background: var(--code); border: 1px solid var(--border); border-radius: 5px; padding: .15rem .45rem; }
    .url-line { font-size: .78rem; color: var(--muted); word-break: break-all; margin-top: auto; padding-top: .45rem; display: flex; align-items: center; justify-content: space-between; gap: .5rem; flex-wrap: wrap; }
    .url-text { min-width: 0; }
    section { margin-top: 2rem; }
    section h2 { font-size: 1.15rem; margin: 0 0 .5rem; }
    pre { margin: 0; background: var(--code); border: 1px solid var(--border); border-radius: 8px; padding: .85rem; overflow-x: auto; font-size: .8rem; font-family: "Geist Mono", ui-monospace, SFMono-Regular, monospace; }
    code { font-family: "Geist Mono", ui-monospace, SFMono-Regular, monospace; }
    footer { margin-top: 3rem; padding-top: 1.25rem; border-top: 1px solid var(--border); font-size: .82rem; color: var(--muted); display: flex; justify-content: space-between; flex-wrap: wrap; gap: .5rem; }
    footer a { color: var(--accent); }
  </style>
  <script src="/copy.js" defer></script>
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
        <a href="https://travelkit.dev/tools/mcp-playground">Playground</a>
        <a href="https://travelkit.dev/mock">/mock</a>
        <a href="https://travelkit.dev/status">/status</a>
        <a href="https://github.com/travelkitdev/mcp">GitHub</a>
      </div>
    </div>
  </nav>
  <main>
    <header>
      <p class="eyebrow">Streamable HTTP · Zero API Keys · 180 req/min per IP</p>
      <h1>TravelKit Remote MCP Host</h1>
      <p class="lead">Six deterministic, read-only travel MCP servers hosted on Cloudflare Workers (<code>/mcp</code> and 6 modular routes) plus a clearly separated Stateful Synthetic Booking Sandbox (<code>/sandbox</code>, 20 tools across 13 mock travel providers). Connect directly from Claude Code, Cursor, VS Code, Codex, Claude Desktop, or ChatGPT Connectors — zero signup, zero API keys.</p>
      <div class="links">
        <a href="https://travelkit.dev/tools/mcp-playground">Interactive MCP Playground</a>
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
          <span><strong>Unified Read-Only Endpoint</strong> (<code>POST ${escapeHtml(UNIFIED_ROUTE.path)}</code>)</span>
          <span class="pkg">Auth: None · readOnly: true · Streamable HTTP</span>
        </div>
        <div class="endpoint-url-row">
          <div class="endpoint-url">${escapeHtml(unifiedUrl)}</div>
          <button type="button" class="copy-btn" data-copy="${escapeHtml(unifiedUrl)}" aria-label="Copy unified endpoint URL">Copy URL</button>
        </div>
        <div class="guidance">
          <div><strong>Unified <code>/mcp</code> (${UNIFIED_TOOLS.length} tools + 50 skills · read-only):</strong> Best for IDEs, Claude/ChatGPT Connectors, and interactive exploration behind a single keyless URL.</div>
          <div><strong>Modular endpoints (2–4 tools each · read-only):</strong> Best for production agents that need minimal tool-definition context-window overhead (<code>/catalog</code>, <code>/airports</code>, <code>/codes</code>, <code>/passenger-rights</code>, <code>/itinerary</code>, <code>/skills</code>).</div>
          <div><strong>Stateful Sandbox <code>/sandbox</code> (${SANDBOX_TOOLS.length} tools · ${SANDBOX_PROVIDER_IDS.length} mock providers · <code>readOnly: false</code>):</strong> Dedicated synthetic booking sandbox (<code>${escapeHtml(sandboxUrl)}</code>) for testing flights, hotels, activities, rail, cars, PMS folios, virtual cards, and eSIMs with zero real credentials.</div>
        </div>
      </div>

      <h2>Quick Start by Client</h2>
      <div class="qs-grid">
        <article class="qs-card">
          <h3>Claude Code CLI <span class="qs-path">terminal</span></h3>
          <div class="code-wrap">
            <button type="button" class="copy-btn" data-copy-code aria-label="Copy Claude Code CLI command">Copy</button>
            <pre><code>${escapeHtml(claudeCodeCmd)}</code></pre>
          </div>
        </article>
        <article class="qs-card">
          <h3>Cursor <span class="qs-path">.cursor/mcp.json</span></h3>
          <div class="code-wrap">
            <button type="button" class="copy-btn" data-copy-code aria-label="Copy Cursor MCP config">Copy</button>
            <pre><code>${escapeHtml(cursorJson)}</code></pre>
          </div>
        </article>
        <article class="qs-card">
          <h3>VS Code <span class="qs-path">.vscode/mcp.json</span></h3>
          <div class="code-wrap">
            <button type="button" class="copy-btn" data-copy-code aria-label="Copy VS Code MCP config">Copy</button>
            <pre><code>${escapeHtml(vsCodeJson)}</code></pre>
          </div>
          <p class="qs-note">VS Code uses <code>"servers"</code>. Workspace Copilot / Claude Code <code>.mcp.json</code> uses <code>"mcpServers"</code> instead.</p>
        </article>
        <article class="qs-card">
          <h3>OpenAI Codex <span class="qs-path">~/.codex/config.toml</span></h3>
          <div class="code-wrap">
            <button type="button" class="copy-btn" data-copy-code aria-label="Copy OpenAI Codex MCP config">Copy</button>
            <pre><code>${escapeHtml(codexToml)}</code></pre>
          </div>
        </article>
        <article class="qs-card">
          <h3>Claude Desktop &amp; ChatGPT Connectors <span class="qs-path">Settings → Connectors</span></h3>
          <div class="url-copy-row">
            <code>${escapeHtml(unifiedUrl)}</code>
            <button type="button" class="copy-btn" data-copy="${escapeHtml(unifiedUrl)}" aria-label="Copy connector endpoint URL">Copy URL</button>
          </div>
          <p class="qs-note">Open <strong>Settings → Connectors → Add custom connector</strong>, enter <code>${escapeHtml(unifiedUrl)}</code>, and select <strong>Authentication: None</strong>.</p>
          <p class="qs-note">Do <strong>not</strong> place remote HTTP URLs in <code>claude_desktop_config.json</code> (that file is for local <code>stdio</code> servers via <code>npx -y @travelkit/*</code> on Node.js &gt;= 22).</p>
        </article>
        <article class="qs-card">
          <h3>Sample JSON-RPC Call <span class="qs-path">airport_distance (IST → LHR)</span></h3>
          <div class="code-wrap">
            <button type="button" class="copy-btn" data-copy-code aria-label="Copy sample JSON-RPC cURL command">Copy</button>
            <pre><code>${escapeHtml(sampleRpcCurl)}</code></pre>
          </div>
        </article>
      </div>
    </section>

    <section aria-label="Unified TravelKit MCP Endpoint">
      <h2>Unified Read-Only Endpoint Tools (${UNIFIED_TOOLS.length} Tools + 50 Skills)</h2>
      ${unifiedCard}
    </section>

    <section aria-label="Stateful Synthetic Booking Sandbox">
      <h2>Stateful Synthetic Booking Sandbox (${SANDBOX_TOOLS.length} Tools · All ${SANDBOX_PROVIDER_IDS.length} Mock Providers · <code>readOnly: false</code>)</h2>
      ${sandboxCard}
    </section>

    <section aria-label="Modular MCP Endpoints">
      <h2>Modular Read-Only Per-Server Endpoints (${SERVER_ROUTES.length})</h2>
      <div class="grid">${cards}</div>
    </section>

    <footer>
      <span>Protocols: ${escapeHtml(SUPPORTED_VERSIONS.join(", "))} · Powered by <a href="https://bobin.tech">bobin.tech</a></span>
      <span>Health: <a href="/health">/health</a> · Discovery: <a href="/index.json">/index.json</a> · Contact: <a href="mailto:hello@travelkit.dev">hello@travelkit.dev</a></span>
    </footer>
  </main>
  <span id="copy-live-status" class="sr-only" role="status" aria-live="polite" aria-atomic="true"></span>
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

const SOCIAL_PREVIEW_BOT_RE =
  /\b(?:linkedinbot|slackbot|slack-imgproxy|twitterbot|facebookexternalhit|facebot|discordbot|whatsapp|telegrambot|embedly|iframely|pinterestbot|skypeuripreview|vkshare|redditbot|bluesky|mastodon|applebot|teamsbot|mattermost|opengraph|meta-externalagent)\b/i;

function isSocialPreviewBot(request: Request): boolean {
  const ua = request.headers.get("User-Agent") ?? "";
  return SOCIAL_PREVIEW_BOT_RE.test(ua);
}

function prefersHtml(request: Request): boolean {
  const accept = request.headers.get("Accept") ?? "";
  const htmlQ = parseAcceptQuality(accept, "text/html");
  if (htmlQ !== null && htmlQ <= 0) return false;
  const jsonQ = parseAcceptQuality(accept, "application/json");
  if (htmlQ === null) {
    // Social preview unfurlers (LinkedInBot, Slackbot, Twitterbot, Discordbot, etc.) often send
    // Accept: */* or omit Accept; serve HTML OG metadata unless application/json was explicitly requested.
    return !(jsonQ !== null && jsonQ > 0) && isSocialPreviewBot(request);
  }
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

async function handleRequestInner(
  request: Request,
  env: McpWorkerEnv,
  analytics: AnalyticsContext,
): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const rl = await checkIpRateLimit(request, env);
  if (!rl.allowed) {
    analytics.outcome = "rate_limited";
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
  analytics.endpoint = normalizeAnalyticsEndpoint(pathname);

  if (request.method === "GET" || request.method === "HEAD") {
    const isHead = request.method === "HEAD";
    const finalize = (res: Response): Response =>
      isHead ? new Response(null, { status: res.status, headers: res.headers }) : res;

    if (pathname === "/og.png") {
      return finalize(
        new Response(isHead ? null : (getOgImagePngBytes() as BodyInit), {
          status: 200,
          headers: {
            "Content-Type": "image/png",
            "Cache-Control": "public, max-age=86400",
            "X-Content-Type-Options": "nosniff",
            ...CORS_HEADERS,
          },
        }),
      );
    }
    if (pathname === "/favicon.ico") {
      return finalize(
        new Response(isHead ? null : (getFaviconIcoBytes() as BodyInit), {
          status: 200,
          headers: {
            "Content-Type": "image/x-icon",
            "Cache-Control": "public, max-age=86400",
            "X-Content-Type-Options": "nosniff",
            ...CORS_HEADERS,
          },
        }),
      );
    }
    if (pathname === "/favicon.svg") {
      return finalize(
        new Response(isHead ? null : FAVICON_SVG, {
          status: 200,
          headers: {
            "Content-Type": "image/svg+xml; charset=utf-8",
            "Cache-Control": "public, max-age=86400",
            "X-Content-Type-Options": "nosniff",
            ...CORS_HEADERS,
          },
        }),
      );
    }
    if (pathname === "/copy.js") {
      return finalize(
        new Response(isHead ? null : COPY_SCRIPT_JS, {
          status: 200,
          headers: {
            "Content-Type": "text/javascript; charset=utf-8",
            "Cache-Control": "public, max-age=3600",
            "X-Content-Type-Options": "nosniff",
            ...CORS_HEADERS,
          },
        }),
      );
    }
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
            "X-Robots-Tag": "noindex, follow",
            ...CORS_HEADERS,
          },
        }),
      );
    }
    if (pathname === "/.well-known/search") {
      const q = url.searchParams.get("q") ?? url.searchParams.get("query") ?? "";
      const limit = url.searchParams.get("limit");
      return finalize(
        new Response(isHead ? null : renderAgentSearchMarkdown(q, limit), {
          status: 200,
          headers: {
            "Content-Type": "text/markdown; charset=utf-8",
            "Accept-Query": "q",
            "Cache-Control": "public, max-age=300",
            "X-Content-Type-Options": "nosniff",
            "X-Robots-Tag": "noindex, follow",
            ...CORS_HEADERS,
          },
        }),
      );
    }
    if (pathname === "/.well-known/mcp/server-card.json" || pathname === "/.well-known/mcp.json") {
      return finalize(jsonResponse(serverCard(url.origin)));
    }
    if (pathname === "/.well-known/glama.json") {
      const claim = env.GLAMA_CLAIM_TOKEN?.trim() || DEFAULT_GLAMA_CLAIM_TOKEN;
      return finalize(
        jsonResponse(
          {
            $schema: "https://glama.ai/mcp/schemas/connector.json",
            claim,
          },
          200,
          {
            "Cache-Control": "public, max-age=300, s-maxage=3600",
            "X-Content-Type-Options": "nosniff",
            "X-Robots-Tag": "noindex, follow",
          },
        ),
      );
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
      return finalize(jsonResponse(healthPayload(url.origin, env)));
    }
    if (pathname === "/index.json") {
      return finalize(jsonResponse(discoveryIndex(url.origin, env)));
    }
    if (pathname === "/") {
      if (prefersHtml(request)) {
        return finalize(
          new Response(renderLandingHtml(url.origin), {
            status: 200,
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Content-Security-Policy":
                "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
              "X-Content-Type-Options": "nosniff",
              "X-Frame-Options": "DENY",
              "Referrer-Policy": "strict-origin-when-cross-origin",
              Link: '<https://mcp.travelkit.dev/llms.txt>; rel="alternate"; type="text/plain"',
              Vary: "Accept, User-Agent",
              ...CORS_HEADERS,
            },
          }),
        );
      }
      return finalize(
        jsonResponse(discoveryIndex(url.origin, env), 200, { Vary: "Accept, User-Agent" }),
      );
    }
    if (pathname === SANDBOX_PATH) {
      const accept = (request.headers.get("Accept") ?? "").toLowerCase();
      if (accept.includes("text/event-stream")) {
        return finalize(
          jsonResponse(
            { error: "Method Not Allowed: SSE stream not offered on HTTP JSON-RPC endpoint" },
            405,
            { Allow: "POST, OPTIONS" },
          ),
        );
      }
      return finalize(
        jsonResponse({
          name: SANDBOX_SERVER_INFO.name,
          path: SANDBOX_PATH,
          stateful: true,
          readOnly: false,
          synthetic: true,
          providers: [...SANDBOX_PROVIDER_IDS],
          description: SANDBOX_DESCRIPTION,
          transport: "streamable-http",
          method: "POST JSON-RPC 2.0 to this endpoint",
          protocolVersions: [...SUPPORTED_VERSIONS],
          capabilities: ["tools"],
          tools: SANDBOX_TOOLS.map((t) => ({ name: t.name, title: t.title })),
        }),
      );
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
          availableEndpoints: [...AVAILABLE_MCP_ENDPOINTS],
        },
        404,
      ),
    );
  }

  if (request.method === "QUERY" && pathname === "/.well-known/search") {
    let q = url.searchParams.get("q") ?? url.searchParams.get("query") ?? "";
    const limit = url.searchParams.get("limit");
    if (!q) {
      const readRes = await readBodyTextWithLimit(request, 2048);
      if (readRes.ok && readRes.text.trim()) {
        const raw = readRes.text.trim();
        try {
          const parsed = JSON.parse(raw) as { q?: unknown; query?: unknown };
          if (typeof parsed.q === "string") q = parsed.q;
          else if (typeof parsed.query === "string") q = parsed.query;
          else q = raw;
        } catch {
          q = raw;
        }
      }
    }
    return new Response(renderAgentSearchMarkdown(q, limit), {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Accept-Query": "q",
        "Cache-Control": "public, max-age=300",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex, follow",
        ...CORS_HEADERS,
      },
    });
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method Not Allowed" }, 405, { Allow: "GET, HEAD, POST, OPTIONS" });
  }

  // Intentionally open to any syntactically valid http(s) Origin: mcp.travelkit.dev serves
  // public, unauthenticated MCP endpoints (read-only /mcp & modular routes plus synthetic /sandbox;
  // no cookies or credentials), so browser playgrounds and third-party MCP clients can connect
  // directly while malformed or non-HTTP schemes (e.g. file://, javascript:, null) are rejected with 403.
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

  const isSandboxRoute = pathname === SANDBOX_PATH;
  const route = isSandboxRoute ? undefined : ROUTE_MAP.get(pathname);
  if (!isSandboxRoute && !route) {
    return jsonResponse(
      {
        error: "Unknown MCP endpoint",
        availableEndpoints: [...AVAILABLE_MCP_ENDPOINTS],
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

  analytics.clientName = resolveAnalyticsClientName(request, body);
  if (isObject(body) && typeof body.method === "string") {
    analytics.rpcMethod = KNOWN_RPC_METHODS.has(body.method) ? body.method : "other_method";
    if (body.method === "tools/call" && isObject(body.params) && typeof body.params.name === "string") {
      const requestedTool = body.params.name;
      analytics.toolName = KNOWN_TOOL_NAMES.has(requestedTool) ? requestedTool : "unknown_tool";
      if (isSandboxRoute && SANDBOX_TOOL_NAMES.has(requestedTool)) {
        analytics.sandboxProvider = resolveSandboxProviderForAnalytics(
          requestedTool,
          body.params.arguments,
        );
      }
    }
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

  const reqId =
    isObject(body) && "id" in body && isValidJsonRpcId(body.id) ? body.id : null;
  const metaVersion =
    isObject(body) &&
    isObject(body.params) &&
    isObject(body.params._meta) &&
    typeof body.params._meta[META_VERSION] === "string"
      ? (body.params._meta[META_VERSION] as string).trim()
      : null;

  if (isObject(body) && "id" in body && !isValidJsonRpcId(body.id)) {
    const ver = resolveNegotiatedVersion(body, headerVersion);
    analytics.outcome = "rpc_error";
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32600,
          message: 'Invalid Request: "id" must be a string, number, or null',
        },
      },
      ver === MODERN_VERSION ? 400 : 200,
      { "MCP-Protocol-Version": ver },
    );
  }

  const isInitializeRequest = isObject(body) && body.method === "initialize";
  if (
    headerVersion !== null &&
    !isInitializeRequest &&
    !(SUPPORTED_VERSIONS as readonly string[]).includes(headerVersion)
  ) {
    analytics.outcome = "rpc_error";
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

  if (
    metaVersion !== null &&
    !(SUPPORTED_VERSIONS as readonly string[]).includes(metaVersion)
  ) {
    analytics.outcome = "rpc_error";
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: reqId,
        error: {
          code: -32022,
          message: "Unsupported protocol version",
          data: { supported: [...SUPPORTED_VERSIONS], requested: metaVersion },
        },
      },
      400,
      { "MCP-Protocol-Version": MODERN_VERSION },
    );
  }

  if (headerVersion !== null && metaVersion !== null && headerVersion !== metaVersion) {
    analytics.outcome = "rpc_error";
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: reqId,
        error: {
          code: -32020,
          message: `Header mismatch: MCP-Protocol-Version "${headerVersion}" does not match _meta["${META_VERSION}"] "${metaVersion}"`,
        },
      },
      400,
      { "MCP-Protocol-Version": MODERN_VERSION },
    );
  }

  const negotiatedVersion = resolveNegotiatedVersion(body, headerVersion);
  const isModernRequest = headerVersion === MODERN_VERSION || metaVersion === MODERN_VERSION;

  // Under MCP 2026-07-28 Streamable HTTP, clients MUST send an Accept header allowing application/json
  // and MUST send MCP-Protocol-Version, Mcp-Method, and (for named targets) Mcp-Name headers.
  // Legacy 2025-* / 2024-11-05 clients remain fully backward-compatible without these headers.
  if (isModernRequest && !acceptsJson(request, true)) {
    analytics.outcome = "client_error";
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: reqId,
        error: {
          code: -32600,
          message: "Not Acceptable: MCP 2026-07-28 requests must include an Accept header allowing application/json",
        },
      },
      406,
      { "MCP-Protocol-Version": MODERN_VERSION },
    );
  }

  if (isModernRequest && headerVersion === null) {
    analytics.outcome = "rpc_error";
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: reqId,
        error: {
          code: -32020,
          message: `Header mismatch: missing required MCP-Protocol-Version header ("${MODERN_VERSION}") for MCP 2026-07-28 request`,
        },
      },
      400,
      { "MCP-Protocol-Version": MODERN_VERSION },
    );
  }

  const bodyMethod = isObject(body) && typeof body.method === "string" ? body.method : null;
  const mcpMethodHeader = request.headers.get("Mcp-Method")?.trim() || null;
  if (isModernRequest && bodyMethod !== null && mcpMethodHeader === null) {
    analytics.outcome = "rpc_error";
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: reqId,
        error: {
          code: -32020,
          message: `Header mismatch: missing required Mcp-Method header for method "${bodyMethod}"`,
        },
      },
      400,
      { "MCP-Protocol-Version": negotiatedVersion },
    );
  }
  if (mcpMethodHeader !== null && bodyMethod !== null && mcpMethodHeader !== bodyMethod) {
    analytics.outcome = "rpc_error";
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: reqId,
        error: {
          code: -32020,
          message: `Header mismatch: Mcp-Method "${mcpMethodHeader}" does not match JSON-RPC method "${bodyMethod}"`,
        },
      },
      400,
      { "MCP-Protocol-Version": negotiatedVersion },
    );
  }

  const expectedTarget = extractExpectedMcpTarget(body);
  const mcpNameHeader = request.headers.get("Mcp-Name")?.trim() || null;
  if (isModernRequest && expectedTarget !== null && mcpNameHeader === null) {
    analytics.outcome = "rpc_error";
    return jsonResponse(
      {
        jsonrpc: "2.0",
        id: reqId,
        error: {
          code: -32020,
          message: `Header mismatch: missing required Mcp-Name header for ${bodyMethod} (params.${expectedTarget.field})`,
        },
      },
      400,
      { "MCP-Protocol-Version": negotiatedVersion },
    );
  }
  if (mcpNameHeader !== null) {
    if (expectedTarget !== null) {
      const match = matchesMcpNameHeader(mcpNameHeader, expectedTarget.value);
      if (!match.ok) {
        analytics.outcome = "rpc_error";
        return jsonResponse(
          {
            jsonrpc: "2.0",
            id: reqId,
            error: {
              code: -32020,
              message: `Header mismatch: ${match.reason}`,
            },
          },
          400,
          { "MCP-Protocol-Version": negotiatedVersion },
        );
      }
    } else if (isModernRequest && bodyMethod !== null) {
      analytics.outcome = "rpc_error";
      return jsonResponse(
        {
          jsonrpc: "2.0",
          id: reqId,
          error: {
            code: -32020,
            message: `Header mismatch: unexpected Mcp-Name header for method "${bodyMethod}"`,
          },
        },
        400,
        { "MCP-Protocol-Version": negotiatedVersion },
      );
    }
  }

  // Under MCP 2026-07-28, map transport/routing JSON-RPC errors to spec-mandated HTTP status codes:
  // -32601 (Method not found) -> 404 Not Found; -32600 / -32022 / -32020 -> 400 Bad Request.
  const resolveRpcHttpStatus = (rpcRes: unknown): number => {
    if (!isObject(rpcRes) || !isObject(rpcRes.error)) return 200;
    const code = rpcRes.error.code;
    if (code === -32022 || code === -32020) return 400;
    if (negotiatedVersion === MODERN_VERSION) {
      if (code === -32601) return 404;
      if (code === -32600) return 400;
    }
    return 200;
  };

  if (isSandboxRoute) {
    const incomingSessionId =
      request.headers.get("X-TravelKit-Session") ?? request.headers.get("Mcp-Session-Id");
    const { response, sessionId } = await dispatchSandboxRpc(body, headerVersion, {
      mockApi: env.MOCK_API,
      mockApiBaseUrl: env.MOCK_API_BASE_URL,
      headerSessionId: incomingSessionId,
    });
    if (response === null) {
      analytics.outcome = "ok";
      return new Response(null, {
        status: 202,
        headers: {
          ...CORS_HEADERS,
          "MCP-Protocol-Version": negotiatedVersion,
          ...(sessionId ? { "Mcp-Session-Id": sessionId } : {}),
        },
      });
    }
    analytics.outcome = classifyRpcOutcome(response);
    return jsonResponse(response, resolveRpcHttpStatus(response), {
      "MCP-Protocol-Version": negotiatedVersion,
      ...(sessionId ? { "Mcp-Session-Id": sessionId } : {}),
    });
  }

  const response = dispatchOne(route!, body, headerVersion);
  if (response === null) {
    analytics.outcome = "ok";
    return new Response(null, {
      status: 202,
      headers: { ...CORS_HEADERS, "MCP-Protocol-Version": negotiatedVersion },
    });
  }
  analytics.outcome = classifyRpcOutcome(response);
  return jsonResponse(response, resolveRpcHttpStatus(response), {
    "MCP-Protocol-Version": negotiatedVersion,
  });
}

export async function handleRequest(request: Request, env: McpWorkerEnv = {}): Promise<Response> {
  const startedAt = Date.now();
  let initialPathname = "/";
  try {
    const rawPath = new URL(request.url).pathname;
    initialPathname = rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : rawPath;
  } catch {
    initialPathname = "/other";
  }

  const analytics: AnalyticsContext = {
    endpoint: normalizeAnalyticsEndpoint(initialPathname),
    rpcMethod: "",
    toolName: "",
    outcome: "ok",
    clientName: resolveAnalyticsClientName(request),
    sandboxProvider: "",
  };

  let response: Response;
  try {
    response = await handleRequestInner(request, env, analytics);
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
    analytics.outcome = "server_error";
    response = jsonResponse(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32603, message: "Internal error" },
      },
      500,
    );
  }

  if (request.method !== "OPTIONS") {
    recordMcpAnalytics(env, analytics, Date.now() - startedAt, response.status);
  }

  return response;
}

const worker = {
  fetch: handleRequest,
};

export default worker;
