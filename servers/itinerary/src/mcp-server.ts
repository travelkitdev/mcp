/**
 * Offline, read-only MCP server for multi-segment travel itinerary validation and
 * RFC 5545 `.ics` calendar export.
 *
 * Transport-agnostic dual-era JSON-RPC handler (MCP 2026-07-28 + legacy 2025-11-25..2025-03-26).
 */
import {
  itineraryToIcs,
  validateItinerary,
  type IcsEventInput,
  type IcsEventType,
  type ItinerarySegment,
  type SegmentType,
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

const SEGMENT_TYPES: readonly SegmentType[] = [
  "flight",
  "train",
  "hotel",
  "activity",
  "transfer",
];

const ICS_EVENT_TYPES: readonly IcsEventType[] = [
  "flight",
  "hotel",
  "rail",
  "train",
  "activity",
  "transfer",
  "other",
];

const ICS_STATUSES = ["CONFIRMED", "TENTATIVE", "CANCELLED"] as const;

export const TOOLS = [
  {
    name: "validate_itinerary",
    title: "Validate a multi-segment travel itinerary",
    description:
      "Validate a multi-segment travel itinerary (flights, trains, hotels, activities, transfers) with ISO 8601 timestamps, IANA timezones, and IATA/station codes for chronological order, impossible overlaps, tight/insufficient connection times (<45m domestic, <90m international, <60m impossible cross-airport transfers as error, 60-180m same-metro airport changes like LHR->LGW or IST->SAW as warning), and hotel check-in/check-out alignment (including check-in before flight arrival).",
    inputSchema: {
      type: "object",
      properties: {
        segments: {
          type: "array",
          minItems: 1,
          maxItems: 200,
          description: "Ordered list of travel itinerary segments",
          items: {
            type: "object",
            properties: {
              id: { type: "string", maxLength: 100 },
              type: { type: "string", enum: [...SEGMENT_TYPES] },
              title: { type: "string", maxLength: 200 },
              startTime: { type: "string", maxLength: 64, description: "ISO 8601 start timestamp" },
              endTime: { type: "string", maxLength: 64, description: "ISO 8601 end timestamp" },
              startTimezone: { type: "string", maxLength: 64, description: "IANA timezone, e.g. 'Europe/Istanbul'" },
              endTimezone: { type: "string", maxLength: 64, description: "IANA timezone, e.g. 'Europe/London'" },
              originCode: { type: "string", maxLength: 10, description: "IATA airport or station code" },
              destinationCode: { type: "string", maxLength: 10, description: "IATA airport or station code" },
              originCountry: { type: "string", maxLength: 2 },
              destinationCountry: { type: "string", maxLength: 2 },
              location: { type: "string", maxLength: 200 },
              isInternational: { type: "boolean" },
            },
            required: ["type", "startTime", "endTime"],
            additionalProperties: false,
          },
        },
      },
      required: ["segments"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        valid: { type: "boolean" },
        summary: {
          type: "object",
          properties: {
            totalSegments: { type: "integer" },
            errorCount: { type: "integer" },
            warningCount: { type: "integer" },
            infoCount: { type: "integer" },
          },
          required: ["totalSegments", "errorCount", "warningCount", "infoCount"],
        },
        issues: {
          type: "array",
          items: {
            type: "object",
            properties: {
              severity: { type: "string", enum: ["error", "warning", "info"] },
              code: { type: "string" },
              message: { type: "string" },
              segmentIndices: { type: "array", items: { type: "integer" } },
              details: { type: "object" },
            },
            required: ["severity", "code", "message", "segmentIndices"],
          },
        },
        normalizedTimeline: {
          type: "array",
          items: {
            type: "object",
            properties: {
              index: { type: "integer" },
              id: { type: "string" },
              type: { type: "string", enum: [...SEGMENT_TYPES] },
              title: { type: "string" },
              startUtc: { type: ["string", "null"] },
              endUtc: { type: ["string", "null"] },
              durationMinutes: { type: ["integer", "null"] },
              timezoneStatus: { type: "string", enum: ["explicit", "inferred", "unknown"] },
              startLocal: { type: "string" },
              endLocal: { type: "string" },
            },
            required: [
              "index",
              "id",
              "type",
              "title",
              "startUtc",
              "endUtc",
              "durationMinutes",
              "timezoneStatus",
            ],
          },
        },
      },
      required: ["valid", "summary", "issues", "normalizedTimeline"],
    },
    annotations: READ_ONLY,
  },
  {
    name: "itinerary_to_ics",
    title: "Convert travel itinerary to RFC 5545 .ics calendar",
    description:
      "Convert a structured travel itinerary (flights, hotels, rail, activities) into a valid RFC 5545 .ics iCalendar string with CRLF line endings, 75-octet folding, RFC 5545 text escaping, deterministic UIDs, UTC or TZID DTSTART/DTEND (with matching VTIMEZONE components), SUMMARY, LOCATION, and DESCRIPTION. RFC 5545 DTSTAMP defaults deterministically to the earliest event start in UTC unless `generatedAt` is provided.",
    inputSchema: {
      type: "object",
      properties: {
        tripId: {
          type: "string",
          maxLength: 100,
          description: "Optional stable trip identifier used to scope deterministic UIDs across separate trips",
        },
        calendarName: {
          type: "string",
          maxLength: 120,
          description: "Optional calendar display name (X-WR-CALNAME)",
        },
        prodId: {
          type: "string",
          maxLength: 120,
          description: "Optional PRODID override",
        },
        generatedAt: {
          type: "string",
          maxLength: 64,
          description:
            "Optional ISO 8601 timestamp for RFC 5545 DTSTAMP in UTC (defaults deterministically to earliest event start in UTC when omitted)",
        },
        events: {
          type: "array",
          minItems: 1,
          maxItems: 200,
          description: "List of itinerary events to serialize as VEVENT blocks",
          items: {
            type: "object",
            properties: {
              uid: { type: "string", maxLength: 200 },
              id: {
                type: "string",
                maxLength: 100,
                description: "Optional stable event identifier used to derive a time-independent UID when uid is omitted",
              },
              sequence: {
                type: "integer",
                minimum: 0,
                maximum: 100000,
                description: "Optional RFC 5545 SEQUENCE revision number (0, 1, 2, ...) for calendar updates",
              },
              type: { type: "string", enum: [...ICS_EVENT_TYPES] },
              summary: { type: "string", minLength: 1, maxLength: 300 },
              startTime: { type: "string", maxLength: 64, description: "ISO 8601 start timestamp" },
              endTime: { type: "string", maxLength: 64, description: "ISO 8601 end timestamp" },
              timezone: { type: "string", maxLength: 64, description: "Optional IANA TZID for DTSTART/DTEND (fallback when startTimezone/endTimezone are omitted)" },
              startTimezone: { type: "string", maxLength: 64, description: "Optional IANA TZID for DTSTART (e.g. departure airport timezone, overrides timezone)" },
              endTimezone: { type: "string", maxLength: 64, description: "Optional IANA TZID for DTEND (e.g. arrival airport timezone, overrides timezone)" },
              allDay: { type: "boolean", default: false },
              location: { type: "string", maxLength: 300 },
              description: { type: "string", maxLength: 2000 },
              confirmationCode: { type: "string", maxLength: 64 },
              url: { type: "string", maxLength: 500 },
              status: { type: "string", enum: [...ICS_STATUSES] },
            },
            required: ["summary", "startTime", "endTime"],
            additionalProperties: false,
          },
        },
      },
      required: ["events"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        ics: { type: "string" },
        eventCount: { type: "integer" },
        byteLength: { type: "integer" },
        filename: { type: "string" },
        dtstamp: { type: "string" },
        dtstampNote: { type: "string" },
        warnings: { type: "array", items: { type: "string" } },
      },
      required: ["ics", "eventCount", "byteLength", "filename", "dtstamp", "dtstampNote", "warnings"],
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

function matchEnum<T extends string>(enumValues: readonly T[], raw: string): T | undefined {
  const lower = raw.trim().toLowerCase();
  return enumValues.find((v) => v.toLowerCase() === lower);
}

function optionalString(
  obj: Record<string, unknown>,
  key: string,
  ctx: string,
  maxLength?: number,
): string | undefined {
  const v = obj[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string") throw new ToolInputError(`${ctx}.${key} must be a string`);
  if (maxLength !== undefined && v.length > maxLength) {
    throw new ToolInputError(`${ctx}.${key} exceeds maximum length of ${maxLength}`);
  }
  return v;
}

function requiredString(
  obj: Record<string, unknown>,
  key: string,
  ctx: string,
  maxLength?: number,
): string {
  const v = obj[key];
  if (typeof v !== "string" || !v.trim()) {
    throw new ToolInputError(`${ctx}.${key} must be a non-empty string`);
  }
  if (maxLength !== undefined && v.length > maxLength) {
    throw new ToolInputError(`${ctx}.${key} exceeds maximum length of ${maxLength}`);
  }
  return v;
}

const VALIDATE_TOP_PROPS = TOOLS[0].inputSchema.properties;
const SEGMENT_ITEM_PROPS = TOOLS[0].inputSchema.properties.segments.items.properties;
const ICS_TOP_PROPS = TOOLS[1].inputSchema.properties;
const ICS_EVENT_PROPS = TOOLS[1].inputSchema.properties.events.items.properties;

function parseSegments(raw: unknown): ItinerarySegment[] {
  if (!isObject(raw)) throw new ToolInputError("arguments must be an object");
  for (const k of Object.keys(raw)) {
    if (!Object.hasOwn(VALIDATE_TOP_PROPS, k)) throw new ToolInputError(`unknown argument "${k}"`);
  }
  if (!Array.isArray(raw.segments) || raw.segments.length === 0) {
    throw new ToolInputError('"segments" must be a non-empty array');
  }
  if (raw.segments.length > 200) {
    throw new ToolInputError('"segments" exceeds maximum length of 200');
  }

  return raw.segments.map((item, idx) => {
    const ctx = `segments[${idx}]`;
    if (!isObject(item)) throw new ToolInputError(`${ctx} must be an object`);
    for (const k of Object.keys(item)) {
      if (!Object.hasOwn(SEGMENT_ITEM_PROPS, k)) {
        throw new ToolInputError(`unknown property "${ctx}.${k}"`);
      }
    }
    const rawType = requiredString(item, "type", ctx);
    const type = matchEnum(SEGMENT_TYPES, rawType);
    if (!type) {
      throw new ToolInputError(`${ctx}.type must be one of ${SEGMENT_TYPES.join(", ")}`);
    }
    const isInternational = item.isInternational;
    if (isInternational !== undefined && typeof isInternational !== "boolean") {
      throw new ToolInputError(`${ctx}.isInternational must be a boolean`);
    }
    return {
      id: optionalString(item, "id", ctx, SEGMENT_ITEM_PROPS.id.maxLength),
      type,
      title: optionalString(item, "title", ctx, SEGMENT_ITEM_PROPS.title.maxLength),
      startTime: requiredString(item, "startTime", ctx, SEGMENT_ITEM_PROPS.startTime.maxLength),
      endTime: requiredString(item, "endTime", ctx, SEGMENT_ITEM_PROPS.endTime.maxLength),
      startTimezone: optionalString(
        item,
        "startTimezone",
        ctx,
        SEGMENT_ITEM_PROPS.startTimezone.maxLength,
      ),
      endTimezone: optionalString(
        item,
        "endTimezone",
        ctx,
        SEGMENT_ITEM_PROPS.endTimezone.maxLength,
      ),
      originCode: optionalString(item, "originCode", ctx, SEGMENT_ITEM_PROPS.originCode.maxLength),
      destinationCode: optionalString(
        item,
        "destinationCode",
        ctx,
        SEGMENT_ITEM_PROPS.destinationCode.maxLength,
      ),
      originCountry: optionalString(
        item,
        "originCountry",
        ctx,
        SEGMENT_ITEM_PROPS.originCountry.maxLength,
      ),
      destinationCountry: optionalString(
        item,
        "destinationCountry",
        ctx,
        SEGMENT_ITEM_PROPS.destinationCountry.maxLength,
      ),
      location: optionalString(item, "location", ctx, SEGMENT_ITEM_PROPS.location.maxLength),
      isInternational,
    };
  });
}

function parseIcsArgs(raw: unknown): {
  tripId?: string;
  calendarName?: string;
  prodId?: string;
  generatedAt?: string;
  events: IcsEventInput[];
} {
  if (!isObject(raw)) throw new ToolInputError("arguments must be an object");
  for (const k of Object.keys(raw)) {
    if (!Object.hasOwn(ICS_TOP_PROPS, k)) {
      throw new ToolInputError(`unknown argument "${k}"`);
    }
  }
  if (!Array.isArray(raw.events) || raw.events.length === 0) {
    throw new ToolInputError('"events" must be a non-empty array');
  }
  if (raw.events.length > 200) {
    throw new ToolInputError('"events" exceeds maximum length of 200');
  }

  const events: IcsEventInput[] = raw.events.map((item, idx) => {
    const ctx = `events[${idx}]`;
    if (!isObject(item)) throw new ToolInputError(`${ctx} must be an object`);
    for (const k of Object.keys(item)) {
      if (!Object.hasOwn(ICS_EVENT_PROPS, k)) {
        throw new ToolInputError(`unknown property "${ctx}.${k}"`);
      }
    }
    const rawType = optionalString(item, "type", ctx);
    let type: IcsEventType | undefined;
    if (rawType !== undefined) {
      type = matchEnum(ICS_EVENT_TYPES, rawType);
      if (!type) {
        throw new ToolInputError(`${ctx}.type must be one of ${ICS_EVENT_TYPES.join(", ")}`);
      }
    }
    const rawStatus = optionalString(item, "status", ctx);
    let status: (typeof ICS_STATUSES)[number] | undefined;
    if (rawStatus !== undefined) {
      status = matchEnum(ICS_STATUSES, rawStatus);
      if (!status) {
        throw new ToolInputError(`${ctx}.status must be one of ${ICS_STATUSES.join(", ")}`);
      }
    }
    const allDay = item.allDay;
    if (allDay !== undefined && typeof allDay !== "boolean") {
      throw new ToolInputError(`${ctx}.allDay must be a boolean`);
    }
    const sequence = item.sequence;
    if (sequence !== undefined && (typeof sequence !== "number" || !Number.isInteger(sequence) || sequence < 0 || sequence > 100000)) {
      throw new ToolInputError(`${ctx}.sequence must be a non-negative integer`);
    }

    return {
      uid: optionalString(item, "uid", ctx, ICS_EVENT_PROPS.uid.maxLength),
      id: optionalString(item, "id", ctx, ICS_EVENT_PROPS.id.maxLength),
      sequence,
      type,
      summary: requiredString(item, "summary", ctx, ICS_EVENT_PROPS.summary.maxLength),
      startTime: requiredString(item, "startTime", ctx, ICS_EVENT_PROPS.startTime.maxLength),
      endTime: requiredString(item, "endTime", ctx, ICS_EVENT_PROPS.endTime.maxLength),
      timezone: optionalString(item, "timezone", ctx, ICS_EVENT_PROPS.timezone.maxLength),
      startTimezone: optionalString(
        item,
        "startTimezone",
        ctx,
        ICS_EVENT_PROPS.startTimezone.maxLength,
      ),
      endTimezone: optionalString(item, "endTimezone", ctx, ICS_EVENT_PROPS.endTimezone.maxLength),
      allDay,
      location: optionalString(item, "location", ctx, ICS_EVENT_PROPS.location.maxLength),
      description: optionalString(item, "description", ctx, ICS_EVENT_PROPS.description.maxLength),
      confirmationCode: optionalString(
        item,
        "confirmationCode",
        ctx,
        ICS_EVENT_PROPS.confirmationCode.maxLength,
      ),
      url: optionalString(item, "url", ctx, ICS_EVENT_PROPS.url.maxLength),
      status,
    };
  });

  return {
    tripId: optionalString(raw, "tripId", "arguments", ICS_TOP_PROPS.tripId.maxLength),
    calendarName: optionalString(
      raw,
      "calendarName",
      "arguments",
      ICS_TOP_PROPS.calendarName.maxLength,
    ),
    prodId: optionalString(raw, "prodId", "arguments", ICS_TOP_PROPS.prodId.maxLength),
    generatedAt: optionalString(
      raw,
      "generatedAt",
      "arguments",
      ICS_TOP_PROPS.generatedAt.maxLength,
    ),
    events,
  };
}

function runTool(name: string, rawArgs: unknown): JsonObject {
  switch (name) {
    case "validate_itinerary": {
      const segments = parseSegments(rawArgs);
      return validateItinerary(segments) as unknown as JsonObject;
    }
    case "itinerary_to_ics": {
      const parsed = parseIcsArgs(rawArgs);
      try {
        return itineraryToIcs(parsed) as unknown as JsonObject;
      } catch (err) {
        throw new ToolInputError(err instanceof Error ? err.message : String(err));
      }
    }
    default:
      throw new Error("unreachable");
  }
}

export function createMcpHandler(
  info: ServerInfo = { name: "@travelkit/itinerary-mcp", version: "0.2.4" },
) {
  const state = { legacy: null as string | null };
  const instructions =
    "Read-only, offline travel itinerary validation (chronology, overlaps, MCT, same-metro airport transfers, hotel alignment) and RFC 5545 .ics calendar generation.";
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
