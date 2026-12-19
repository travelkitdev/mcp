/**
 * `@travelkit/codes-mcp`: Offline, read-only travel code decoder & lookup library
 * (ACRISS/SIPP, IATA special meals, SSR, hotel board types, cabin classes, GDS hotel chains, airlines).
 */
import {
  ACRISS_CATEGORY,
  ACRISS_FUEL_AC,
  ACRISS_TRANSMISSION_DRIVE,
  ACRISS_TYPE,
  ALL_CODE_TABLES,
  CODE_SYSTEM_IDS,
  CODE_SYSTEM_META,
  type CodeSystemId,
  type CodeSystemSummary,
  type TravelCodeEntry,
} from "./data.js";

export * from "./data.js";

export interface AcrissPartialPositions {
  readonly category: { readonly code: string; readonly label: string } | null;
  readonly type: { readonly code: string; readonly label: string } | null;
  readonly transmissionDrive: {
    readonly code: string;
    readonly transmission: string;
    readonly drive: string;
    readonly label: string;
  } | null;
  readonly fuelAc: {
    readonly code: string;
    readonly fuel: string;
    readonly airConditioning: boolean;
    readonly label: string;
  } | null;
}

export interface AcrissDecodeResult {
  readonly code: string;
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly category: { readonly code: string; readonly label: string } | null;
  readonly type: { readonly code: string; readonly label: string } | null;
  readonly transmissionDrive: {
    readonly code: string;
    readonly transmission: string;
    readonly drive: string;
    readonly label: string;
  } | null;
  readonly fuelAc: {
    readonly code: string;
    readonly fuel: string;
    readonly airConditioning: boolean;
    readonly label: string;
  } | null;
  readonly partialPositions?: AcrissPartialPositions;
  readonly summary: string | null;
}

export interface TravelCodeLookupResult {
  readonly system: CodeSystemId | "all";
  readonly code: string | null;
  readonly query: string | null;
  readonly total: number;
  readonly matches: readonly TravelCodeEntry[];
}

export interface ListCodeSystemsResult {
  readonly totalSystems: number;
  readonly totalLookupEntries: number;
  readonly systems: readonly CodeSystemSummary[];
}

/**
 * Decode any 4-letter ACRISS / SIPP car rental code (e.g. ECMR, CDAR, SFAR, IFAE).
 * Validates each position individually and explains any invalid characters clearly.
 */
export function decodeAcriss(rawCode: string): AcrissDecodeResult {
  const code = rawCode.trim().toUpperCase();
  const errors: string[] = [];

  if (code.length !== 4) {
    errors.push(
      `ACRISS/SIPP code must be exactly 4 characters (received ${code.length}: "${code}").`,
    );
    return {
      code,
      valid: false,
      errors,
      category: null,
      type: null,
      transmissionDrive: null,
      fuelAc: null,
      summary: null,
    };
  }

  const c1 = code[0]!;
  const c2 = code[1]!;
  const c3 = code[2]!;
  const c4 = code[3]!;

  const catLabel = ACRISS_CATEGORY[c1];
  const typeLabel = ACRISS_TYPE[c2];
  const transEntry = ACRISS_TRANSMISSION_DRIVE[c3];
  const fuelEntry = ACRISS_FUEL_AC[c4];

  if (!catLabel) {
    errors.push(
      `Position 1 (Category) "${c1}" is invalid. Valid values: ${Object.keys(ACRISS_CATEGORY).join(", ")}.`,
    );
  }
  if (!typeLabel) {
    errors.push(
      `Position 2 (Type/Doors) "${c2}" is invalid. Valid values: ${Object.keys(ACRISS_TYPE).join(", ")}.`,
    );
  }
  if (!transEntry) {
    errors.push(
      `Position 3 (Transmission/Drive) "${c3}" is invalid. Valid values: ${Object.keys(ACRISS_TRANSMISSION_DRIVE).join(", ")}.`,
    );
  }
  if (!fuelEntry) {
    errors.push(
      `Position 4 (Fuel/AC) "${c4}" is invalid. Valid values: ${Object.keys(ACRISS_FUEL_AC).join(", ")}.`,
    );
  }

  const valid = errors.length === 0;
  const decodedCategory = catLabel ? { code: c1, label: catLabel } : null;
  const decodedType = typeLabel ? { code: c2, label: typeLabel } : null;
  const decodedTrans = transEntry ? { code: c3, ...transEntry } : null;
  const decodedFuel = fuelEntry ? { code: c4, ...fuelEntry } : null;

  if (!valid) {
    return {
      code,
      valid: false,
      errors,
      category: null,
      type: null,
      transmissionDrive: null,
      fuelAc: null,
      partialPositions: {
        category: decodedCategory,
        type: decodedType,
        transmissionDrive: decodedTrans,
        fuelAc: decodedFuel,
      },
      summary: null,
    };
  }

  const summary =
    catLabel && typeLabel && transEntry && fuelEntry
      ? `${catLabel} ${typeLabel}, ${transEntry.label}, ${fuelEntry.label}`
      : null;

  return {
    code,
    valid: true,
    errors,
    category: decodedCategory,
    type: decodedType,
    transmissionDrive: decodedTrans,
    fuelAc: decodedFuel,
    summary,
  };
}

/**
 * Lookup travel codes by exact code or keyword query across one or all supported code tables.
 */
export function lookupTravelCode(options: {
  code?: string;
  system?: CodeSystemId;
  query?: string;
  limit?: number;
}): TravelCodeLookupResult {
  const limit = options.limit ?? 20;
  const system: CodeSystemId | "all" = options.system ?? "all";
  const pool: readonly TravelCodeEntry[] =
    system === "all"
      ? CODE_SYSTEM_IDS.flatMap((id) => ALL_CODE_TABLES[id])
      : ALL_CODE_TABLES[system];

  const normalizedCode = options.code?.trim().toUpperCase() || null;
  const normalizedQuery = options.query?.trim().toLowerCase() || null;

  let filtered: readonly TravelCodeEntry[] = pool;

  if (normalizedCode) {
    filtered = filtered.filter((entry) => entry.code === normalizedCode);
  }

  if (normalizedQuery) {
    const scored: Array<{ entry: TravelCodeEntry; score: number }> = [];
    for (const entry of filtered) {
      const codeL = entry.code.toLowerCase();
      const nameL = entry.name.toLowerCase();
      const descL = entry.description.toLowerCase();
      const metaL = entry.metadata
        ? Object.values(entry.metadata).join(" ").toLowerCase()
        : "";

      let score = 0;
      if (codeL === normalizedQuery) score = 100;
      else if (nameL === normalizedQuery) score = 95;
      else if (nameL.includes(normalizedQuery)) score = 75;
      else if (descL.includes(normalizedQuery)) score = 50;
      else if (metaL.includes(normalizedQuery)) score = 40;

      if (score > 0) scored.push({ entry, score });
    }
    scored.sort((a, b) => b.score - a.score || a.entry.code.localeCompare(b.entry.code));
    filtered = scored.map((s) => s.entry);
  }

  return {
    system,
    code: normalizedCode,
    query: normalizedQuery,
    total: filtered.length,
    matches: filtered.slice(0, limit),
  };
}

/** List all supported code systems and their entry counts. */
export function listCodeSystems(): ListCodeSystemsResult {
  const totalLookupEntries = CODE_SYSTEM_IDS.reduce(
    (acc, id) => acc + ALL_CODE_TABLES[id].length,
    0,
  );
  return {
    totalSystems: CODE_SYSTEM_META.length,
    totalLookupEntries,
    systems: CODE_SYSTEM_META,
  };
}

export {
  createMcpHandler,
  TOOLS,
  MODERN_VERSION,
  LEGACY_VERSIONS,
  SUPPORTED_VERSIONS,
  ERROR,
  type JsonRpcResponse,
  type ServerInfo,
} from "./mcp-server.js";
