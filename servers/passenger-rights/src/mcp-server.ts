/**
 * Offline, read-only MCP server for air passenger rights eligibility & compensation calculation
 * (EU261, UK261, Turkey SHY-YOLCU, and US DOT comparison).
 *
 * Transport-agnostic dual-era JSON-RPC handler (MCP 2026-07-28 + legacy 2025-11-25..2025-03-26).
 */
import {
  REGIME_IDS,
  evaluateEu261,
  evaluateShyYolcu,
  passengerRightsSummary,
  type CarrierRegion,
  type DisruptionType,
  type RegimeId,
  type ShyFlightType,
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

const DUTY_OF_CARE_OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    refreshments: { type: "boolean" },
    mealsAndRefreshments: { type: "boolean" },
    communications: { type: "boolean" },
    hotelIfOvernight: { type: "boolean" },
    refundOrReroutingOption: { type: "boolean" },
    thresholdMinutes: { type: "number" },
    notes: { type: "string" },
  },
  required: [
    "mealsAndRefreshments",
    "communications",
    "hotelIfOvernight",
    "refundOrReroutingOption",
    "thresholdMinutes",
    "notes",
  ],
} as const;

export const TOOLS = [
  {
    name: "evaluate_eu261",
    title: "Evaluate EU261 / UK261 compensation eligibility",
    description:
      "Deterministic eligibility and statutory cash compensation calculator for EU261 (EC 261/2004) and UK261 (SI 2019/278). Validates ISO 3166-1 alpha-2 country codes (including 'UK' -> 'GB' and 'EL' -> 'GR') and supports optional originAirport/destinationAirport (IATA/ICAO) to enforce airport-level exclusions such as Ercan (ECN / LCEN) in Northern Cyprus under Protocol No. 10. Returns structured eligibility, unconditionallyEligible/requiresVerification flags, statutory amount (€250/€400/€600 or £220/£350/£520 including 50% rerouting reductions), duty-of-care triggers, legal citation, and an informational non-legal-advice disclaimer.",
    inputSchema: {
      type: "object",
      properties: {
        originCountry: {
          type: "string",
          minLength: 2,
          maxLength: 2,
          description: "Origin ISO 3166-1 alpha-2 country code, e.g. 'DE', 'GB', 'GR' (or 'EL'), 'US', 'TR'",
        },
        destinationCountry: {
          type: "string",
          minLength: 2,
          maxLength: 2,
          description: "Destination ISO 3166-1 alpha-2 country code, e.g. 'FR', 'GB', 'US'",
        },
        originAirport: {
          type: "string",
          minLength: 3,
          maxLength: 4,
          description:
            "Optional 3-letter IATA or 4-letter ICAO origin airport code (e.g. 'ECN', 'LCEN', 'LCA', 'IST'); recommended for Cyprus ('CY') flights to distinguish Northern Cyprus (ECN, EU261 suspended under Protocol No. 10) from Republic of Cyprus airports (LCA, PFO)",
        },
        destinationAirport: {
          type: "string",
          minLength: 3,
          maxLength: 4,
          description:
            "Optional 3-letter IATA or 4-letter ICAO destination airport code (e.g. 'ECN', 'LCEN', 'LCA', 'FRA'); recommended for Cyprus ('CY') flights to distinguish Northern Cyprus (ECN, EU261 suspended under Protocol No. 10) from Republic of Cyprus airports (LCA, PFO)",
        },
        operatingCarrierRegion: {
          type: "string",
          enum: ["eu", "uk", "non-eu"],
          description:
            "Licensing region of the operating carrier: 'eu' (covers EU-27, EEA [IS, LI, NO], and Switzerland [CH] Community/EC 261/2004 carriers), 'uk' (UK-licensed carriers), or 'non-eu' (all other third-country carriers)",
        },
        distanceKm: {
          type: "number",
          minimum: 0,
          maximum: 25000,
          description: "Great-circle flight distance in kilometers",
        },
        arrivalDelayMinutes: {
          type: "number",
          minimum: 0,
          maximum: 100000,
          description: "Arrival delay at final destination in minutes (used for Art. 7 cash compensation)",
        },
        departureDelayMinutes: {
          type: "number",
          minimum: 0,
          maximum: 100000,
          description: "Optional expected departure delay in minutes (used for Art. 6 / Art. 9 duty of care and 5h refund trigger)",
        },
        disruptionType: {
          type: "string",
          enum: ["delay", "cancellation", "denied-boarding"],
          description: "Type of disruption",
        },
        noticeDaysBeforeDeparture: {
          type: "number",
          minimum: 0,
          maximum: 365,
          description: "Days of advance notice before scheduled departure (for cancellations)",
        },
        extraordinaryCircumstances: {
          type: "boolean",
          description: "Optional flag indicating whether proven extraordinary circumstances (e.g. severe weather, ATC strike) caused the disruption (omit if unknown to receive conditional status)",
        },
        rerouted: {
          type: "boolean",
          description: "Optional flag indicating whether the passenger was rerouted (omit if unknown on cancellations <14d to receive conditional status; used for Art. 5(1)(c) exemptions and Art. 7(2) 50% reduction)",
        },
        reroutedDepartureEarlierMinutes: {
          type: "number",
          minimum: 0,
          maximum: 1440,
          description: "Optional minutes earlier than original scheduled departure when rerouted (required to evaluate Art. 5(1)(c)(ii)-(iii) exemptions)",
        },
      },
      required: [
        "originCountry",
        "destinationCountry",
        "operatingCarrierRegion",
        "distanceKm",
        "arrivalDelayMinutes",
        "disruptionType",
      ],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        regime: { type: "string", enum: ["EU261", "UK261", "none"] },
        alternativeRegime: { oneOf: [{ type: "string", enum: ["EU261", "UK261"] }, { type: "null" }] },
        inScope: { type: "boolean" },
        eligible: { type: "boolean" },
        unconditionallyEligible: { type: "boolean" },
        requiresVerification: { type: "boolean" },
        eligibilityStatus: { type: "string", enum: ["eligible", "conditional", "ineligible", "unknown"] },
        actionRequired: { type: ["string", "null"] },
        assumptions: { type: "array", items: { type: "string" } },
        missingInputs: { type: "array", items: { type: "string" } },
        currency: { oneOf: [{ type: "string", enum: ["EUR", "GBP"] }, { type: "null" }] },
        baseAmount: { type: "number" },
        amount: { type: "number" },
        formattedAmount: { type: "string" },
        reductionApplied: { type: "boolean" },
        reductionReason: { type: ["string", "null"] },
        distanceBand: {
          type: "string",
          enum: ["<=1500km", "1500-3500km", ">3500km", "intra-eu>1500km"],
        },
        reason: { type: "string" },
        dutyOfCare: DUTY_OF_CARE_OUTPUT_SCHEMA,
        legalCitation: { type: "string" },
        disclaimer: { type: "string" },
      },
      required: [
        "regime",
        "alternativeRegime",
        "inScope",
        "eligible",
        "unconditionallyEligible",
        "requiresVerification",
        "eligibilityStatus",
        "actionRequired",
        "assumptions",
        "missingInputs",
        "currency",
        "baseAmount",
        "amount",
        "formattedAmount",
        "reductionApplied",
        "reductionReason",
        "distanceBand",
        "reason",
        "dutyOfCare",
        "legalCitation",
        "disclaimer",
      ],
    },
    annotations: READ_ONLY,
  },
  {
    name: "evaluate_shy_yolcu",
    title: "Evaluate Türkiye SHY-YOLCU passenger rights",
    description:
      "Deterministic eligibility and statutory compensation calculator for Türkiye's SHY-YOLCU air passenger rights regulation (domestic €100 flat; international <=1500km €250, 1500-3500km €400, >3500km €600 paid in TRY equivalent at TCMB rate), including Art. 2 scope verification, unconditionallyEligible/requiresVerification flags, duty-of-care triggers and informational disclaimer.",
    inputSchema: {
      type: "object",
      properties: {
        flightType: {
          type: "string",
          enum: ["domestic", "international"],
          description: "Whether the flight is 'domestic' (within Türkiye) or 'international'",
        },
        originCountry: {
          type: "string",
          minLength: 2,
          maxLength: 2,
          description: "Optional ISO 3166-1 alpha-2 origin country code (e.g. 'TR') to verify SHY-YOLCU Art. 2 territorial scope",
        },
        destinationCountry: {
          type: "string",
          minLength: 2,
          maxLength: 2,
          description: "Optional ISO 3166-1 alpha-2 destination country code (e.g. 'TR') to verify SHY-YOLCU Art. 2 territorial scope",
        },
        originAirport: {
          type: "string",
          minLength: 3,
          maxLength: 4,
          description: "Optional 3-letter IATA or 4-letter ICAO origin airport code (e.g. 'IST', 'ECN', 'LCEN')",
        },
        destinationAirport: {
          type: "string",
          minLength: 3,
          maxLength: 4,
          description: "Optional 3-letter IATA or 4-letter ICAO destination airport code (e.g. 'ECN', 'LCEN', 'FRA')",
        },
        operatingCarrierIsTurkish: {
          type: "boolean",
          description: "Optional flag indicating whether the operating carrier is licensed in Türkiye (required to confirm scope on inbound international flights arriving in Türkiye)",
        },
        distanceKm: {
          type: "number",
          minimum: 0,
          maximum: 25000,
          description: "Great-circle flight distance in kilometers",
        },
        arrivalDelayMinutes: {
          type: "number",
          minimum: 0,
          maximum: 100000,
          description: "Arrival delay at final destination in minutes (used for SHY-YOLCU Art. 8 cash compensation)",
        },
        departureDelayMinutes: {
          type: "number",
          minimum: 0,
          maximum: 100000,
          description: "Optional expected departure delay in minutes (used for SHY-YOLCU Art. 10 duty of care and 5h refund trigger)",
        },
        disruptionType: {
          type: "string",
          enum: ["delay", "cancellation", "denied-boarding"],
          description: "Type of disruption",
        },
        noticeDaysBeforeDeparture: {
          type: "number",
          minimum: 0,
          maximum: 365,
          description: "Days of advance notice before scheduled departure (for cancellations)",
        },
        extraordinaryCircumstances: {
          type: "boolean",
          description: "Optional flag indicating whether force majeure / extraordinary circumstances caused the disruption (omit if unknown to receive conditional status)",
        },
        rerouted: {
          type: "boolean",
          description: "Optional flag indicating whether the passenger was rerouted (omit if unknown on cancellations <14d to receive conditional status; used for Art. 6(1)(c) rerouting exemptions and Art. 8(3) 50% reduction)",
        },
        reroutedDepartureEarlierMinutes: {
          type: "number",
          minimum: 0,
          maximum: 1440,
          description: "Optional minutes earlier than original scheduled departure when rerouted (required to evaluate SHY-YOLCU Art. 6(1)(c) cancellation exemptions)",
        },
      },
      required: ["flightType", "distanceKm", "arrivalDelayMinutes", "disruptionType"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        regime: { type: "string", enum: ["TR-SHY-YOLCU", "none"] },
        inScope: { oneOf: [{ type: "boolean" }, { type: "string", enum: ["unknown"] }] },
        flightType: { type: "string", enum: ["domestic", "international"] },
        distanceBand: {
          type: "string",
          enum: ["domestic", "<=1500km", "1500-3500km", ">3500km"],
        },
        eligible: { type: "boolean" },
        unconditionallyEligible: { type: "boolean" },
        requiresVerification: { type: "boolean" },
        eligibilityStatus: { type: "string", enum: ["eligible", "conditional", "ineligible", "unknown"] },
        actionRequired: { type: ["string", "null"] },
        assumptions: { type: "array", items: { type: "string" } },
        missingInputs: { type: "array", items: { type: "string" } },
        currency: { type: "string", enum: ["EUR"] },
        settlementNote: { type: "string" },
        baseAmountEur: { type: "number" },
        amountEur: { type: "number" },
        formattedAmount: { type: "string" },
        reductionApplied: { type: "boolean" },
        reductionReason: { type: ["string", "null"] },
        reason: { type: "string" },
        dutyOfCare: DUTY_OF_CARE_OUTPUT_SCHEMA,
        legalCitation: { type: "string" },
        disclaimer: { type: "string" },
      },
      required: [
        "regime",
        "inScope",
        "flightType",
        "distanceBand",
        "eligible",
        "unconditionallyEligible",
        "requiresVerification",
        "eligibilityStatus",
        "actionRequired",
        "assumptions",
        "missingInputs",
        "currency",
        "settlementNote",
        "baseAmountEur",
        "amountEur",
        "formattedAmount",
        "reductionApplied",
        "reductionReason",
        "reason",
        "dutyOfCare",
        "legalCitation",
        "disclaimer",
      ],
    },
    annotations: READ_ONLY,
  },
  {
    name: "passenger_rights_summary",
    title: "Compare air passenger rights regimes",
    description:
      "Compare key delay, cancellation, denied boarding, refund, and duty-of-care thresholds across EU261, UK261, TR-SHY-YOLCU, and US-DOT.",
    inputSchema: {
      type: "object",
      properties: {
        regimes: {
          type: "array",
          items: { type: "string", enum: [...REGIME_IDS] },
          description: "Optional subset of regimes to compare (defaults to all four)",
        },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        regimes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              regime: { type: "string", enum: [...REGIME_IDS] },
              name: { type: "string" },
              jurisdiction: { type: "string" },
              legalCitation: { type: "string" },
              scopeSummary: { type: "string" },
              delayCompensationThreshold: { type: "string" },
              cancellationNoticeExemption: { type: "string" },
              statutoryAmounts: {
                type: "array",
                items: {
                  type: "object",
                  properties: { band: { type: "string" }, amount: { type: "string" } },
                  required: ["band", "amount"],
                },
              },
              reroutingReduction50Pct: { type: "string" },
              dutyOfCare: { type: "string" },
              extraordinaryCircumstancesExemption: { type: "string" },
              refundTrigger: { type: "string" },
            },
            required: [
              "regime",
              "name",
              "jurisdiction",
              "legalCitation",
              "scopeSummary",
              "delayCompensationThreshold",
              "cancellationNoticeExemption",
              "statutoryAmounts",
              "reroutingReduction50Pct",
              "dutyOfCare",
              "extraordinaryCircumstancesExemption",
              "refundTrigger",
            ],
          },
        },
        disclaimer: { type: "string" },
      },
      required: ["regimes", "disclaimer"],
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
): Record<string, unknown> {
  const args = raw === undefined ? {} : raw;
  if (!isObject(args)) throw new ToolInputError("arguments must be an object");
  const schema = tool.inputSchema as {
    properties?: Record<string, Record<string, unknown>>;
    required?: readonly string[];
  };
  const props = schema.properties ?? {};
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(props, key)) throw new ToolInputError(`unknown argument "${key}"`);
  }
  for (const [key, spec] of Object.entries(props)) {
    const value = args[key];
    if (value === undefined || value === null) {
      if (schema.required?.includes(key)) throw new ToolInputError(`"${key}" is required`);
      out[key] = spec.default;
      continue;
    }
    if (spec.type === "string") {
      if (typeof value !== "string") throw new ToolInputError(`"${key}" must be a string`);
      const trimmed = value.trim();
      if (
        (spec.minLength !== undefined && trimmed.length < (spec.minLength as number)) ||
        (spec.maxLength !== undefined && trimmed.length > (spec.maxLength as number))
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
    } else if (spec.type === "number") {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new ToolInputError(`"${key}" must be a finite number`);
      }
      if (
        (spec.minimum !== undefined && value < (spec.minimum as number)) ||
        (spec.maximum !== undefined && value > (spec.maximum as number))
      ) {
        throw new ToolInputError(`"${key}" is out of range`);
      }
      out[key] = value;
    } else if (spec.type === "boolean") {
      if (typeof value !== "boolean") throw new ToolInputError(`"${key}" must be a boolean`);
      out[key] = value;
    } else if (spec.type === "array") {
      if (!Array.isArray(value)) throw new ToolInputError(`"${key}" must be an array`);
      const itemSpec = spec.items as { enum?: readonly string[] } | undefined;
      const normalizedItems: string[] = [];
      for (const item of value) {
        if (typeof item !== "string") throw new ToolInputError(`"${key}" items must be strings`);
        const trimmedItem = item.trim();
        if (itemSpec?.enum) {
          const matched = matchEnum(itemSpec.enum, trimmedItem);
          if (!matched) {
            throw new ToolInputError(`"${key}" items must be one of ${itemSpec.enum.join(", ")}`);
          }
          normalizedItems.push(matched);
        } else {
          normalizedItems.push(trimmedItem);
        }
      }
      out[key] = normalizedItems;
    }
  }
  return out;
}

function runTool(name: string, rawArgs: unknown): JsonObject {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error("unreachable");
  const args = readArgs(tool, rawArgs);

  switch (tool.name) {
    case "evaluate_eu261":
      try {
        return evaluateEu261({
          originCountry: args.originCountry as string,
          destinationCountry: args.destinationCountry as string,
          originAirport: args.originAirport as string | undefined,
          destinationAirport: args.destinationAirport as string | undefined,
          operatingCarrierRegion: args.operatingCarrierRegion as CarrierRegion,
          distanceKm: args.distanceKm as number,
          arrivalDelayMinutes: args.arrivalDelayMinutes as number,
          departureDelayMinutes: args.departureDelayMinutes as number | undefined,
          disruptionType: args.disruptionType as DisruptionType,
          noticeDaysBeforeDeparture: args.noticeDaysBeforeDeparture as number | undefined,
          extraordinaryCircumstances: args.extraordinaryCircumstances as boolean | undefined,
          rerouted: args.rerouted as boolean | undefined,
          reroutedDepartureEarlierMinutes: args.reroutedDepartureEarlierMinutes as number | undefined,
        }) as unknown as JsonObject;
      } catch (err) {
        throw new ToolInputError(err instanceof Error ? err.message : String(err));
      }
    case "evaluate_shy_yolcu":
      try {
        return evaluateShyYolcu({
          flightType: args.flightType as ShyFlightType,
          originCountry: args.originCountry as string | undefined,
          destinationCountry: args.destinationCountry as string | undefined,
          originAirport: args.originAirport as string | undefined,
          destinationAirport: args.destinationAirport as string | undefined,
          operatingCarrierIsTurkish: args.operatingCarrierIsTurkish as boolean | undefined,
          distanceKm: args.distanceKm as number,
          arrivalDelayMinutes: args.arrivalDelayMinutes as number,
          departureDelayMinutes: args.departureDelayMinutes as number | undefined,
          disruptionType: args.disruptionType as DisruptionType,
          noticeDaysBeforeDeparture: args.noticeDaysBeforeDeparture as number | undefined,
          extraordinaryCircumstances: args.extraordinaryCircumstances as boolean | undefined,
          rerouted: args.rerouted as boolean | undefined,
          reroutedDepartureEarlierMinutes: args.reroutedDepartureEarlierMinutes as number | undefined,
        }) as unknown as JsonObject;
      } catch (err) {
        throw new ToolInputError(err instanceof Error ? err.message : String(err));
      }
    case "passenger_rights_summary":
      return passengerRightsSummary(
        (args.regimes as RegimeId[] | undefined) ?? REGIME_IDS,
      ) as unknown as JsonObject;
  }
}

export function createMcpHandler(
  info: ServerInfo = { name: "@travelkit/passenger-rights-mcp", version: "0.2.1" },
) {
  const state = { legacy: null as string | null };
  const instructions =
    "Read-only, offline deterministic air passenger rights calculator for EU261, UK261, Turkey SHY-YOLCU, and US DOT comparison. Outputs are informational estimates, not legal advice.";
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
