/**
 * Offline, read-only MCP server for global airport lookup, great-circle distance,
 * EU261 distance bands, and nearby airport search.
 *
 * Transport-agnostic dual-era JSON-RPC handler (MCP 2026-07-28 + legacy 2025-11-25..2025-03-26).
 */
import {
  AIRPORTS,
  METRO_AREAS,
  calculateAirportDistance,
  findNearbyAirports,
  lookupAirports,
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

const AIRPORT_OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    iata: { type: "string" },
    icao: { type: "string" },
    name: { type: "string" },
    city: { type: "string" },
    country: { type: "string" },
    countryName: { type: "string" },
    lat: { type: "number" },
    lon: { type: "number" },
    tz: { type: "string" },
    metro: { type: "string" },
    euAcquisSuspended: { type: "boolean" },
    note: { type: "string" },
  },
  required: ["iata", "icao", "name", "city", "country", "countryName", "lat", "lon", "tz"],
} as const;

const METRO_OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    code: { type: "string" },
    codeType: { type: "string", enum: ["iata-metro", "travelkit-metro-group"] },
    name: { type: "string" },
    country: { type: "string" },
    countryName: { type: "string" },
    tz: { type: "string" },
    airports: { type: "array", items: { type: "string" } },
  },
  required: ["code", "codeType", "name", "country", "countryName", "tz", "airports"],
} as const;

export const TOOLS = [
  {
    name: "airport_lookup",
    title: "Lookup airport or metro area",
    description:
      "Lookup major global airports by 3-letter IATA code (e.g. 'IST', 'LHR'), 4-letter ICAO code (e.g. 'LTFM', 'KJFK'), IATA metropolitan area code (e.g. 'LON', 'NYC', 'TYO', 'PAR'), or search by city/country name. Returns coordinates, IANA timezone, country, and metro mapping.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          minLength: 1,
          maxLength: 100,
          description: "IATA code, ICAO code, metro code, city, or country name",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 25,
          default: 10,
          description: "Maximum number of airport records to return",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        matchType: { type: "string", enum: ["iata", "icao", "metro", "search", "none"] },
        metro: { oneOf: [METRO_OUTPUT_SCHEMA, { type: "null" }] },
        airports: { type: "array", items: AIRPORT_OUTPUT_SCHEMA },
        total: { type: "integer" },
        note: { type: "string" },
      },
      required: ["query", "matchType", "metro", "airports", "total"],
    },
    annotations: READ_ONLY,
  },
  {
    name: "airport_distance",
    title: "Calculate distance between two airports",
    description:
      "Calculate great-circle (Haversine) distance in kilometers, nautical miles, and statute miles between two IATA/ICAO airport codes, plus an estimated commercial flight duration and EU261 distance band (<=1500km, 1500-3500km, intra-eu>1500km for >3500 km intra-EU/EEA/CH flights under EC 261/2004 Art. 7(1)(b), or >3500km).",
    inputSchema: {
      type: "object",
      properties: {
        from: {
          type: "string",
          minLength: 3,
          maxLength: 4,
          description: "Origin 3-letter IATA or 4-letter ICAO code, e.g. 'IST' or 'LTFM'",
        },
        to: {
          type: "string",
          minLength: 3,
          maxLength: 4,
          description: "Destination 3-letter IATA or 4-letter ICAO code, e.g. 'LHR' or 'EGLL'",
        },
      },
      required: ["from", "to"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        from: AIRPORT_OUTPUT_SCHEMA,
        to: AIRPORT_OUTPUT_SCHEMA,
        distanceKm: { type: "number" },
        distanceNm: { type: "number" },
        distanceMiles: { type: "number" },
        estimatedFlightMinutes: { type: "integer" },
        estimatedFlightDuration: { type: "string" },
        eu261Band: {
          type: "string",
          enum: ["<=1500km", "1500-3500km", ">3500km", "intra-eu>1500km"],
        },
        note: { type: "string" },
      },
      required: [
        "from",
        "to",
        "distanceKm",
        "distanceNm",
        "distanceMiles",
        "estimatedFlightMinutes",
        "estimatedFlightDuration",
        "eu261Band",
      ],
    },
    annotations: READ_ONLY,
  },
  {
    name: "airports_nearby",
    title: "Find nearest major airports",
    description:
      "Find the nearest bundled major airports to a given WGS84 latitude and longitude within radiusKm (default 250 km), sorted by great-circle distance.",
    inputSchema: {
      type: "object",
      properties: {
        lat: {
          type: "number",
          minimum: -90,
          maximum: 90,
          description: "Latitude in decimal degrees (-90 to 90)",
        },
        lon: {
          type: "number",
          minimum: -180,
          maximum: 180,
          description: "Longitude in decimal degrees (-180 to 180)",
        },
        radiusKm: {
          type: "number",
          minimum: 1,
          maximum: 5000,
          default: 250,
          description: "Search radius in kilometers (default 250)",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 25,
          default: 10,
          description: "Maximum number of nearby airports to return",
        },
      },
      required: ["lat", "lon"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        origin: {
          type: "object",
          properties: { lat: { type: "number" }, lon: { type: "number" } },
          required: ["lat", "lon"],
        },
        radiusKm: { type: "number" },
        total: { type: "integer" },
        airports: {
          type: "array",
          items: {
            type: "object",
            properties: {
              ...AIRPORT_OUTPUT_SCHEMA.properties,
              distanceKm: { type: "number" },
              distanceNm: { type: "number" },
            },
            required: [...AIRPORT_OUTPUT_SCHEMA.required, "distanceKm", "distanceNm"],
          },
        },
      },
      required: ["origin", "radiusKm", "total", "airports"],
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
    } else if (spec.type === "number") {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new ToolInputError(`"${key}" must be a finite number`);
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
    case "airport_lookup":
      return lookupAirports(args.query as string, args.limit as number) as unknown as JsonObject;
    case "airport_distance": {
      try {
        return calculateAirportDistance(
          args.from as string,
          args.to as string,
        ) as unknown as JsonObject;
      } catch (err) {
        throw new ToolInputError(err instanceof Error ? err.message : String(err));
      }
    }
    case "airports_nearby":
      return findNearbyAirports(
        args.lat as number,
        args.lon as number,
        args.radiusKm as number,
        args.limit as number,
      ) as unknown as JsonObject;
  }
}

export function createMcpHandler(
  info: ServerInfo = { name: "@travelkit/airports-mcp", version: "0.2.2" },
) {
  const state = { legacy: null as string | null };
  const instructions = `Read-only, offline airport reference server (${AIRPORTS.length} major global airports, ${METRO_AREAS.length} IATA metro areas). Provides IATA/ICAO/metro lookup, Haversine great-circle distances, EU261 bands, and nearby airport search.`;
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
