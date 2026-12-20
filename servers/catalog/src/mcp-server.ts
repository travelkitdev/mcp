/**
 * Local, read-only MCP server over the bundled TravelKit catalog snapshot.
 *
 * Transport-agnostic JSON-RPC handler; `bin.ts` wires it to stdio. No network access, no state
 * beyond which protocol era a legacy client opened with. Dual-era per MCP 2026-07-28
 * "Versioning: Backward Compatibility": requests carrying `_meta` protocol metadata are served
 * statelessly as 2026-07-28; an `initialize` request selects legacy semantics (2025-11-25 and
 * earlier) for the rest of the process.
 */
import {
  AUTH_FILTERS,
  HOSTING_FILTERS,
  type AuthFilter,
  type Catalog,
  type HostingFilter,
} from "./catalog.js";
import { RESOURCE_TYPES, type CatalogRecord, type ResourceType } from "./types.js";

export const MODERN_VERSION = "2026-07-28";
export const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;
export const SUPPORTED_VERSIONS = [MODERN_VERSION, ...LEGACY_VERSIONS] as const;

const META_VERSION = "io.modelcontextprotocol/protocolVersion";
const META_SERVER_INFO = "io.modelcontextprotocol/serverInfo";

export const ERROR = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  unsupportedVersion: -32022,
} as const;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };
type Id = string | number | null;

export type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: Id; result: JsonObject }
  | { jsonrpc: "2.0"; id: Id; error: { code: number; message: string; data?: Json } };

export type ServerInfo = { name: string; version: string };

const typeEnum = { type: "string", enum: [...RESOURCE_TYPES] } as const;
const authEnum = { type: "string", enum: [...AUTH_FILTERS] } as const;
const hostingEnum = { type: "string", enum: [...HOSTING_FILTERS] } as const;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;

const SUMMARY_ITEM_OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    id: { type: "string" },
    type: { type: "string", enum: [...RESOURCE_TYPES] },
    name: { type: "string" },
    summary: { type: "string" },
    provider: { type: ["string", "null"] },
    categories: { type: "array", items: { type: "string" } },
    verification: { type: "string" },
    url: { type: ["string", "null"] },
  },
  required: ["id", "type", "name", "summary", "provider", "categories", "verification", "url"],
} as const;

export const TOOLS = [
  {
    name: "catalog_search",
    title: "Search the TravelKit catalog",
    description:
      "Search the bundled TravelKit catalog snapshot (travel MCP servers, APIs, agent skills, agent templates and providers) by English keywords and natural-language intent phrases (e.g. 'duffel sandbox', 'flight search no key', 'hotel booking no api key'). Supports optional filters for type, auth, category, and hosting. Returns total match count plus short summaries with record ids; call catalog_get for the full record. Note: the catalog is indexed in English and offline as of the snapshot date in catalog_info.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          minLength: 1,
          maxLength: 200,
          description: "English keywords or phrases, e.g. 'duffel sandbox' or 'flight search no key'",
        },
        type: { ...typeEnum, description: "Only records of this type" },
        auth: {
          ...authEnum,
          description: "Filter by authentication type ('none' for keyless servers, 'api-key', 'oauth2', 'basic', 'other')",
        },
        category: {
          type: "string",
          minLength: 1,
          maxLength: 60,
          description: "Filter by category id (e.g. 'flights', 'lodging', 'car-rental')",
        },
        hosting: {
          ...hostingEnum,
          description: "Filter MCP servers by hosting mode ('remote'/'hosted', 'local', or 'both')",
        },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 10 },
      },
      required: ["query"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        total: { type: "integer" },
        items: { type: "array", items: SUMMARY_ITEM_OUTPUT_SCHEMA },
        hint: { type: "string" },
        snapshotDate: { type: ["string", "null"] },
        license: { type: "string" },
        attribution: { type: "string" },
      },
      required: ["total", "items", "snapshotDate", "license", "attribution"],
    },
    annotations: READ_ONLY,
  },
  {
    name: "catalog_list",
    title: "List TravelKit catalog records",
    description:
      "List records in the bundled TravelKit catalog snapshot, filtered by type, category id (see catalog_info) and/or provider slug, in catalog order. Paginate with offset.",
    inputSchema: {
      type: "object",
      properties: {
        type: typeEnum,
        category: { type: "string", maxLength: 60, description: "Category id, e.g. 'flights'" },
        provider: {
          type: "string",
          maxLength: 120,
          description: "Provider slug or id, e.g. 'kiwi-com'",
        },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 25 },
        offset: { type: "integer", minimum: 0, default: 0 },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        total: { type: "integer" },
        offset: { type: "integer" },
        items: { type: "array", items: SUMMARY_ITEM_OUTPUT_SCHEMA },
        snapshotDate: { type: ["string", "null"] },
        license: { type: "string" },
        attribution: { type: "string" },
      },
      required: ["total", "offset", "items", "snapshotDate", "license", "attribution"],
    },
    annotations: READ_ONLY,
  },
  {
    name: "catalog_get",
    title: "Get one TravelKit record",
    description:
      "Return the full TravelKit record for an id such as 'mcp:kiwi-com-mcp', with its page URL. Unknown facts are null, never guessed; check `sources` and `verification`.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", minLength: 3, maxLength: 120 } },
      required: ["id"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        record: { type: "object" },
        url: { type: ["string", "null"] },
        attribution: { type: "string" },
        snapshotDate: { type: ["string", "null"] },
      },
      required: ["record", "url", "attribution", "snapshotDate"],
    },
    annotations: READ_ONLY,
  },
  {
    name: "catalog_info",
    title: "About this catalog snapshot",
    description:
      "Snapshot date, record counts per type, the category taxonomy, licence (CC BY 4.0) and the attribution line to use.",
    inputSchema: { type: "object", additionalProperties: false },
    outputSchema: {
      type: "object",
      properties: {
        catalogVersion: { type: "string" },
        source: { type: "string" },
        counts: { type: "object" },
        categories: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              label: { type: "string" },
              definition: { type: "string" },
            },
            required: ["id", "label", "definition"],
          },
        },
        licenseUrl: { type: "string" },
        snapshotDate: { type: ["string", "null"] },
        license: { type: "string" },
        attribution: { type: "string" },
      },
      required: [
        "catalogVersion",
        "source",
        "counts",
        "categories",
        "licenseUrl",
        "snapshotDate",
        "license",
        "attribution",
      ],
    },
    annotations: READ_ONLY,
  },
] as const;

class ToolInputError extends Error {}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidJsonRpcId(value: unknown): value is Id {
  return (
    value === null ||
    typeof value === "string" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

function matchEnum(enumValues: readonly string[], raw: string): string | undefined {
  const lower = raw.trim().toLowerCase();
  return enumValues.find((v) => v.toLowerCase() === lower);
}

/** Validate arguments against the (small) input schemas above. Throws ToolInputError. */
function readArgs(
  tool: (typeof TOOLS)[number],
  raw: unknown,
): Record<string, string | number | undefined> {
  const args = raw === undefined ? {} : raw;
  if (!isObject(args)) throw new ToolInputError("arguments must be an object");
  const schema = tool.inputSchema as {
    properties?: Record<string, Record<string, unknown>>;
    required?: readonly string[];
  };
  const props = schema.properties ?? {};
  const out: Record<string, string | number | undefined> = {};
  for (const key of Object.keys(args))
    if (!Object.hasOwn(props, key)) throw new ToolInputError(`unknown argument "${key}"`);
  for (const [key, spec] of Object.entries(props)) {
    const value = args[key];
    if (value === undefined || value === null) {
      if (schema.required?.includes(key)) throw new ToolInputError(`"${key}" is required`);
      out[key] = spec.default as number | undefined;
      continue;
    }
    if (spec.type === "string") {
      if (typeof value !== "string") throw new ToolInputError(`"${key}" must be a string`);
      const trimmed = value.trim();
      if (
        trimmed.length < ((spec.minLength as number) ?? 0) ||
        trimmed.length > (spec.maxLength as number)
      )
        throw new ToolInputError(`"${key}" has an invalid length`);
      if (Array.isArray(spec.enum)) {
        const matched = matchEnum(spec.enum as readonly string[], trimmed);
        if (!matched) {
          throw new ToolInputError(`"${key}" must be one of ${spec.enum.join(", ")}`);
        }
        out[key] = matched;
      } else {
        out[key] = trimmed;
      }
    } else {
      if (typeof value !== "number" || !Number.isInteger(value))
        throw new ToolInputError(`"${key}" must be an integer`);
      if (
        value < (spec.minimum as number) ||
        (spec.maximum !== undefined && value > (spec.maximum as number))
      )
        throw new ToolInputError(`"${key}" is out of range`);
      out[key] = value;
    }
  }
  return out;
}

function summary(catalog: Catalog, r: CatalogRecord): JsonObject {
  const provider = r.providerId ? catalog.get(r.providerId) : undefined;
  return {
    id: r.id,
    type: r.type,
    name: r.name,
    summary: r.summary,
    provider: provider?.name ?? null,
    categories: r.categories,
    verification: r.verification.status,
    url: catalog.links(r)?.page ?? null,
  };
}

function runTool(catalog: Catalog, name: string, rawArgs: unknown): JsonObject {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error("unreachable");
  const args = readArgs(tool, rawArgs);
  const s = catalog.snapshot;
  const footer = { snapshotDate: s.snapshotDate, license: s.license, attribution: s.attribution };

  switch (tool.name) {
    case "catalog_search": {
      const allHits = catalog.search(args.query as string, {
        types: args.type ? [args.type as ResourceType] : undefined,
        auth: args.auth as AuthFilter | undefined,
        category: args.category as string | undefined,
        hosting: args.hosting as HostingFilter | undefined,
        limit: catalog.records.length,
      });
      const limit = args.limit as number;
      const items = allHits.slice(0, limit).map((h) => summary(catalog, h.record));
      const total = allHits.length;
      return {
        total,
        items,
        ...(total === 0
          ? {
              hint: "No matching records found. The TravelKit catalog is indexed in English — try shorter English keywords (e.g. 'flights', 'hotel', 'duffel') or combine with filters: type, auth ('none', 'api-key', 'oauth2', 'basic', 'other'), category, or hosting ('remote', 'local', 'both'). Call catalog_info to view valid category ids.",
            }
          : {}),
        ...footer,
      };
    }
    case "catalog_list": {
      let list: readonly CatalogRecord[] = catalog.records;
      if (args.type) list = list.filter((r) => r.type === args.type);
      if (args.category) list = list.filter((r) => r.categories.includes(args.category as string));
      if (args.provider) {
        const ids = new Set(catalog.byProvider(args.provider as string).map((r) => r.id));
        list = list.filter((r) => ids.has(r.id));
      }
      const offset = args.offset as number;
      return {
        total: list.length,
        offset,
        items: list.slice(offset, offset + (args.limit as number)).map((r) => summary(catalog, r)),
        ...footer,
      };
    }
    case "catalog_get": {
      const record = catalog.get(args.id as string);
      if (!record)
        throw new ToolInputError(
          `no record "${args.id}" in the snapshot; ids look like "mcp:kiwi-com-mcp" (use catalog_search)`,
        );
      return {
        record: record as unknown as JsonObject,
        url: catalog.links(record)?.page ?? null,
        attribution: catalog.attribution(record) ?? s.attribution,
        snapshotDate: s.snapshotDate,
      };
    }
    case "catalog_info":
      return {
        catalogVersion: s.catalogVersion,
        source: s.source,
        counts: s.counts as unknown as JsonObject,
        categories: s.categories.map((c) => ({
          id: c.id,
          label: c.label,
          definition: c.definition,
        })),
        licenseUrl: s.licenseUrl,
        ...footer,
      };
  }
}

/**
 * Handles one parsed JSON-RPC message. Returns the response, or null for notifications.
 * `state.legacy` records that the client opened with `initialize` (legacy era).
 */
export function createMcpHandler(catalog: Catalog, info: ServerInfo) {
  const state = { legacy: null as string | null };
  const instructions = `Read-only, offline search over the TravelKit catalog snapshot of ${catalog.snapshot.snapshotDate ?? "unknown date"}. Data is CC BY 4.0: credit "TravelKit" with the record's url.`;
  const capabilities = { tools: { listChanged: false } };

  const ok = (id: Id, result: JsonObject): JsonRpcResponse => ({ jsonrpc: "2.0", id, result });
  const fail = (id: Id, code: number, message: string, data?: Json): JsonRpcResponse => ({
    jsonrpc: "2.0",
    id,
    error: data === undefined ? { code, message } : { code, message, data },
  });

  return function handle(message: unknown): JsonRpcResponse | null {
    if (!isObject(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
      const id =
        isObject(message) && "id" in message && isValidJsonRpcId(message.id) ? message.id : null;
      return fail(id, ERROR.invalidRequest, "Invalid Request");
    }
    const isNotification = !("id" in message);
    if (isNotification) return null; // initialized, cancelled, …: nothing to do for a stateless reader.
    if (!isValidJsonRpcId(message.id)) {
      return fail(null, ERROR.invalidRequest, 'Invalid Request: "id" must be a string, number, or null');
    }
    const id = message.id;
    const params = isObject(message.params) ? message.params : {};
    const meta = isObject(params._meta) ? params._meta : {};
    const requested =
      typeof meta[META_VERSION] === "string" ? (meta[META_VERSION] as string) : null;
    const method = message.method;

    if (method === "initialize") {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : null;
      const version = (LEGACY_VERSIONS as readonly string[]).includes(asked ?? "")
        ? asked!
        : LEGACY_VERSIONS[0];
      state.legacy = version;
      return ok(id, { protocolVersion: version, capabilities, serverInfo: info, instructions });
    }
    if (method === "ping") return ok(id, {});

    // Modern requests carry the version in _meta; legacy ones rely on the initialize handshake.
    let modern: boolean;
    if (requested !== null) {
      if (requested !== MODERN_VERSION)
        return fail(id, ERROR.unsupportedVersion, "Unsupported protocol version", {
          supported: [...SUPPORTED_VERSIONS],
          requested,
        });
      modern = true;
    } else if (state.legacy) modern = false;
    else
      return fail(
        id,
        ERROR.invalidParams,
        `Missing _meta["${META_VERSION}"]; send it or call initialize first`,
        {
          supported: [...SUPPORTED_VERSIONS],
        },
      );

    const complete = (result: JsonObject): JsonObject =>
      modern ? { resultType: "complete", ...result, _meta: { [META_SERVER_INFO]: info } } : result;

    switch (method) {
      case "server/discover":
        return ok(
          id,
          complete({
            supportedVersions: [...SUPPORTED_VERSIONS],
            capabilities,
            instructions,
            ttlMs: 3_600_000,
            cacheScope: "public",
          }),
        );
      case "tools/list":
        return ok(
          id,
          complete({
            tools: TOOLS as unknown as Json[],
            ...(modern ? { ttlMs: 3_600_000, cacheScope: "public" } : {}),
          }),
        );
      case "tools/call": {
        const name = params.name;
        if (typeof name !== "string" || !TOOLS.some((t) => t.name === name))
          return fail(id, ERROR.invalidParams, `Unknown tool: ${String(name)}`);
        try {
          const structured = runTool(catalog, name, params.arguments);
          return ok(
            id,
            complete({
              content: [{ type: "text", text: JSON.stringify(structured) }],
              structuredContent: structured,
              isError: false,
            }),
          );
        } catch (error) {
          if (!(error instanceof ToolInputError)) throw error;
          return ok(
            id,
            complete({
              content: [{ type: "text", text: `Invalid input: ${error.message}` }],
              isError: true,
            }),
          );
        }
      }
      case "resources/list":
        return ok(
          id,
          complete({
            resources: [],
            ...(modern ? { ttlMs: 3_600_000, cacheScope: "public" } : {}),
          }),
        );
      case "resources/templates/list":
        return ok(
          id,
          complete({
            resourceTemplates: [],
            ...(modern ? { ttlMs: 3_600_000, cacheScope: "public" } : {}),
          }),
        );
      case "prompts/list":
        return ok(
          id,
          complete({
            prompts: [],
            ...(modern ? { ttlMs: 3_600_000, cacheScope: "public" } : {}),
          }),
        );
      default:
        return fail(id, ERROR.methodNotFound, `Method not found: ${method}`);
    }
  };
}
