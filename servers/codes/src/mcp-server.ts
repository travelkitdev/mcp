/**
 * Offline, read-only MCP server for travel industry codes (ACRISS/SIPP, IATA meals/SSR,
 * hotel board types, cabin classes, GDS hotel chains, and major airlines).
 *
 * Transport-agnostic dual-era JSON-RPC handler (MCP 2026-07-28 + legacy 2025-11-25..2025-03-26).
 */
import {
  CODE_SYSTEM_IDS,
  decodeAcriss,
  listCodeSystems,
  lookupTravelCode,
  type CodeSystemId,
} from "./index.js";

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

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;

const ACRISS_CATEGORY_SCHEMA = {
  oneOf: [
    {
      type: "object",
      properties: { code: { type: "string" }, label: { type: "string" } },
      required: ["code", "label"],
      additionalProperties: false,
    },
    { type: "null" },
  ],
} as const;

const ACRISS_TRANS_SCHEMA = {
  oneOf: [
    {
      type: "object",
      properties: {
        code: { type: "string" },
        transmission: { type: "string" },
        drive: { type: "string" },
        label: { type: "string" },
      },
      required: ["code", "transmission", "drive", "label"],
      additionalProperties: false,
    },
    { type: "null" },
  ],
} as const;

const ACRISS_FUEL_SCHEMA = {
  oneOf: [
    {
      type: "object",
      properties: {
        code: { type: "string" },
        fuel: { type: "string" },
        airConditioning: { type: "boolean" },
        label: { type: "string" },
      },
      required: ["code", "fuel", "airConditioning", "label"],
      additionalProperties: false,
    },
    { type: "null" },
  ],
} as const;

export const TOOLS = [
  {
    name: "decode_acriss",
    title: "Decode 4-letter ACRISS / SIPP car rental code",
    description:
      "Decode any valid 4-letter ACRISS / SIPP car rental code (e.g. 'ECMR', 'CDAR', 'SFAR', 'IFAE') into Category, Type, Transmission/Drive, Fuel/AC, and a plain-English summary. Validates each position and clearly explains any invalid characters; when invalid, top-level decoded fields are null and individually valid characters appear under partialPositions.",
    inputSchema: {
      type: "object",
      properties: {
        code: {
          type: "string",
          minLength: 1,
          maxLength: 16,
          description: "4-letter ACRISS/SIPP vehicle code, e.g. 'ECMR' or 'SFAR'",
        },
      },
      required: ["code"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        code: { type: "string" },
        valid: { type: "boolean" },
        errors: { type: "array", items: { type: "string" } },
        category: ACRISS_CATEGORY_SCHEMA,
        type: ACRISS_CATEGORY_SCHEMA,
        transmissionDrive: ACRISS_TRANS_SCHEMA,
        fuelAc: ACRISS_FUEL_SCHEMA,
        partialPositions: {
          type: "object",
          properties: {
            category: ACRISS_CATEGORY_SCHEMA,
            type: ACRISS_CATEGORY_SCHEMA,
            transmissionDrive: ACRISS_TRANS_SCHEMA,
            fuelAc: ACRISS_FUEL_SCHEMA,
          },
          required: ["category", "type", "transmissionDrive", "fuelAc"],
          additionalProperties: false,
        },
        summary: { type: ["string", "null"] },
      },
      required: [
        "code",
        "valid",
        "errors",
        "category",
        "type",
        "transmissionDrive",
        "fuelAc",
        "summary",
      ],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: "lookup_travel_code",
    title: "Lookup travel industry code",
    description:
      "Lookup IATA special meal codes (VGML, KSML, MOML, GFML, ...), IATA SSR codes (WCHR, PETC, UMNR, BSCT, ...), hotel board types (RO, BB, HB, FB, AI, UAI, ...), cabin classes (Y, W, J, F), GDS hotel chains (MC, HH, HI, HY, RT, IC, AR, ...), or major airlines (TK, LH, BA, AF, EK, QR, SQ, DL, UA, AA, NH, JL, ...). Pass `code`, `query`, and/or `system`.",
    inputSchema: {
      type: "object",
      properties: {
        code: {
          type: "string",
          minLength: 1,
          maxLength: 10,
          description: "Exact code to look up (case-insensitive), e.g. 'VGML', 'WCHR', 'BB', 'TK'",
        },
        system: {
          type: "string",
          enum: [...CODE_SYSTEM_IDS],
          description: "Optional code table to restrict lookup",
        },
        query: {
          type: "string",
          minLength: 1,
          maxLength: 100,
          description: "Optional keyword search across code names, descriptions, and metadata",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 50,
          default: 20,
          description: "Maximum number of matching entries to return",
        },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        system: { type: "string" },
        code: { type: ["string", "null"] },
        query: { type: ["string", "null"] },
        total: { type: "integer" },
        matches: {
          type: "array",
          items: {
            type: "object",
            properties: {
              system: { type: "string" },
              code: { type: "string" },
              name: { type: "string" },
              description: { type: "string" },
              metadata: { type: "object" },
            },
            required: ["system", "code", "name", "description"],
            additionalProperties: false,
          },
        },
      },
      required: ["system", "code", "query", "total", "matches"],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: "list_code_systems",
    title: "List supported travel code systems",
    description: "List all supported travel code tables (ACRISS, meals, SSR, board types, cabin classes, hotel chains, airlines) and their entry counts.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        totalSystems: { type: "integer" },
        totalLookupEntries: { type: "integer" },
        systems: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              name: { type: "string" },
              description: { type: "string" },
              count: { type: "integer" },
              entryCount: { type: "integer" },
              tool: { type: "string", enum: ["decode_acriss", "lookup_travel_code"] },
              examples: { type: "array", items: { type: "string" } },
            },
            required: ["id", "name", "description", "count", "entryCount", "tool", "examples"],
            additionalProperties: false,
          },
        },
      },
      required: ["totalSystems", "totalLookupEntries", "systems"],
      additionalProperties: false,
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
  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(props, key)) throw new ToolInputError(`unknown argument "${key}"`);
  }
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
      ) {
        throw new ToolInputError(`"${key}" has an invalid length`);
      }
      if (Array.isArray(spec.enum)) {
        const matched = matchEnum(spec.enum as readonly string[], trimmed);
        if (!matched) {
          throw new ToolInputError(`"${key}" must be one of ${spec.enum.join(", ")}`);
        }
        out[key] = matched;
      } else {
        out[key] = trimmed;
      }
    } else if (spec.type === "integer") {
      if (typeof value !== "number" || !Number.isInteger(value)) {
        throw new ToolInputError(`"${key}" must be an integer`);
      }
      if (
        value < (spec.minimum as number) ||
        (spec.maximum !== undefined && value > (spec.maximum as number))
      ) {
        throw new ToolInputError(`"${key}" is out of range`);
      }
      out[key] = value;
    }
  }
  return out;
}

function runTool(name: string, rawArgs: unknown): JsonObject {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error("unreachable");
  const args = readArgs(tool, rawArgs);

  switch (tool.name) {
    case "decode_acriss":
      return decodeAcriss(args.code as string) as unknown as JsonObject;
    case "lookup_travel_code": {
      if (!args.code && !args.query && !args.system) {
        throw new ToolInputError('provide at least one of "code", "query", or "system"');
      }
      return lookupTravelCode({
        code: args.code as string | undefined,
        system: args.system as CodeSystemId | undefined,
        query: args.query as string | undefined,
        limit: args.limit as number,
      }) as unknown as JsonObject;
    }
    case "list_code_systems":
      return listCodeSystems() as unknown as JsonObject;
  }
}

export function createMcpHandler(
  info: ServerInfo = { name: "@travelkit/codes-mcp", version: "0.2.4" },
) {
  const state = { legacy: null as string | null };
  const instructions =
    "Read-only, offline travel industry code decoder and reference server: ACRISS/SIPP car rental codes, IATA special meals, IATA SSR codes, hotel board types, airline cabin classes, GDS hotel chains, and major airlines.";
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
    if (isNotification) return null;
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

    let modern: boolean;
    if (requested !== null) {
      if (requested !== MODERN_VERSION) {
        return fail(id, ERROR.unsupportedVersion, "Unsupported protocol version", {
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
        ERROR.invalidParams,
        `Missing _meta["${META_VERSION}"]; send it or call initialize first`,
        { supported: [...SUPPORTED_VERSIONS] },
      );
    }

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
        if (typeof name !== "string" || !TOOLS.some((t) => t.name === name)) {
          return fail(id, ERROR.invalidParams, `Unknown tool: ${String(name)}`);
        }
        try {
          const structured = runTool(name, params.arguments);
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
