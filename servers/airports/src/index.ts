/**
 * `@travelkit/airports-mcp`: Offline, read-only airport lookup, Haversine distance,
 * EU261 distance band, and nearby airport search helpers.
 */
import { AIRPORTS, METRO_AREAS, type Airport, type MetroArea } from "./data.js";

export { AIRPORTS, METRO_AREAS, type Airport, type MetroArea } from "./data.js";

const EARTH_RADIUS_KM = 6371.0088;
const KM_PER_NM = 1.852;
const KM_PER_MILE = 1.609344;

const BY_IATA = new Map<string, Airport>(AIRPORTS.map((a) => [a.iata, a]));
const BY_ICAO = new Map<string, Airport>(AIRPORTS.map((a) => [a.icao, a]));
const BY_METRO = new Map<string, MetroArea>(METRO_AREAS.map((m) => [m.code, m]));

export type Eu261DistanceBand = "<=1500km" | "1500-3500km" | ">3500km" | "intra-eu>1500km";

/**
 * ISO 3166-1 alpha-2 codes covered by Regulation (EC) No 261/2004
 * (EU-27 + French outermost regions under TFEU Art. 355(1) + EEA + Switzerland).
 */
export const EU261_COUNTRIES: ReadonlySet<string> = new Set<string>([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR",
  "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL",
  "PL", "PT", "RO", "SK", "SI", "ES", "SE",
  // French outermost regions (TFEU Art. 355(1), covered by EC 261/2004)
  "RE", "GP", "MQ", "GF", "YT", "MF",
  // EEA non-EU
  "IS", "LI", "NO",
  // Switzerland (bilateral aviation agreement applying EC 261/2004)
  "CH",
]);

export interface Eu261DistanceBandOptions {
  readonly fromCountry?: string;
  readonly toCountry?: string;
  readonly fromEuAcquisSuspended?: boolean;
  readonly toEuAcquisSuspended?: boolean;
}

/**
 * Returns true if an airport qualifies as an EU/EEA/Switzerland territorial airport for EC 261/2004.
 * Explicitly excludes airports where the EU acquis is suspended (e.g. ECN under Protocol No. 10).
 */
export function isEu261TerritorialAirport(airport: Airport): boolean {
  return EU261_COUNTRIES.has(airport.country) && !airport.euAcquisSuspended;
}

export interface AirportLookupResult {
  readonly query: string;
  readonly matchType: "iata" | "icao" | "metro" | "search" | "none";
  readonly metro: MetroArea | null;
  readonly airports: readonly Airport[];
  readonly total: number;
  readonly note?: string;
}

export interface AirportDistanceResult {
  readonly from: Airport;
  readonly to: Airport;
  readonly distanceKm: number;
  readonly distanceNm: number;
  readonly distanceMiles: number;
  readonly estimatedFlightMinutes: number;
  readonly estimatedFlightDuration: string;
  readonly eu261Band: Eu261DistanceBand;
  readonly note?: string;
}

export interface NearbyAirport extends Airport {
  readonly distanceKm: number;
  readonly distanceNm: number;
}

export interface NearbyAirportsResult {
  readonly origin: { readonly lat: number; readonly lon: number };
  readonly radiusKm: number;
  readonly total: number;
  readonly airports: readonly NearbyAirport[];
}

/** Resolve a single airport by 3-letter IATA or 4-letter ICAO code (case-insensitive). */
export function resolveAirport(code: string): Airport | undefined {
  const normalized = code.trim().toUpperCase();
  if (normalized.length === 3) return BY_IATA.get(normalized);
  if (normalized.length === 4) return BY_ICAO.get(normalized);
  return undefined;
}

/** Resolve a 3-letter IATA metropolitan area code (case-insensitive). */
export function resolveMetro(code: string): MetroArea | undefined {
  return BY_METRO.get(code.trim().toUpperCase());
}

/** Calculate great-circle distance in kilometers using the Haversine formula. */
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_KM * c;
}

/**
 * Classify a flight distance in km into EU261 statutory distance bands (EC 261/2004 Art. 7(1)).
 * Flights > 3,500 km where both origin and destination are in EU-27, French outermost regions
 * (TFEU Art. 355(1): RE, GP, MQ, GF, YT, MF), EEA (IS, LI, NO), or CH return `"intra-eu>1500km"`
 * (capped at the €400 band under Art. 7(1)(b)).
 */
export function eu261DistanceBand(
  distanceKm: number,
  options?: Eu261DistanceBandOptions,
): Eu261DistanceBand {
  if (distanceKm <= 1500) return "<=1500km";
  if (distanceKm <= 3500) return "1500-3500km";
  const from = options?.fromCountry?.trim().toUpperCase();
  const to = options?.toCountry?.trim().toUpperCase();
  if (
    from &&
    to &&
    EU261_COUNTRIES.has(from) &&
    EU261_COUNTRIES.has(to) &&
    !options?.fromEuAcquisSuspended &&
    !options?.toEuAcquisSuspended
  ) {
    return "intra-eu>1500km";
  }
  return ">3500km";
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function formatDuration(minutes: number): string {
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins}m`;
  return `${hrs}h ${String(mins).padStart(2, "0")}m`;
}

/**
 * Normalize text for accent- and Turkish-case-insensitive matching
 * (`İ`, `I`, `ı` -> `i`; NFKD + diacritic stripping + lowercase).
 */
export function normalizeText(str: string): string {
  return str
    .replace(/İ/g, "i")
    .replace(/I/g, "i")
    .replace(/ı/g, "i")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

const UPPERCASE_IATA_RE = /^[A-Z]{3}$/;

/**
 * Lookup airports by IATA (3-letter), ICAO (4-letter), metro area code (e.g. LON, NYC, IST),
 * or free-text search across city, airport name, and country.
 */
export function lookupAirports(query: string, limit = 10): AirportLookupResult {
  const trimmed = query.trim();
  const upper = trimmed.toUpperCase();
  const normalizedQuery = normalizeText(trimmed);

  // Exact metro code (some codes like IST, SFO, DXB are also IATA airport codes).
  const metro = upper.length === 3 ? BY_METRO.get(upper) : undefined;
  const exactIata = upper.length === 3 ? BY_IATA.get(upper) : undefined;
  if (metro) {
    const resolved = metro.airports
      .map((code) => BY_IATA.get(code))
      .filter((a): a is Airport => a !== undefined);
    // If the code is both an IATA airport and a metro code (e.g. IST), keep the primary IATA first.
    if (exactIata) {
      const ordered = [exactIata, ...resolved.filter((a) => a.iata !== exactIata.iata)];
      return {
        query: trimmed,
        matchType: "iata",
        metro,
        airports: ordered.slice(0, limit),
        total: ordered.length,
      };
    }
    return {
      query: trimmed,
      matchType: "metro",
      metro,
      airports: resolved.slice(0, limit),
      total: resolved.length,
    };
  }

  if (exactIata) {
    const parentMetro = exactIata.metro ? (BY_METRO.get(exactIata.metro) ?? null) : null;
    return {
      query: trimmed,
      matchType: "iata",
      metro: parentMetro,
      airports: [exactIata],
      total: 1,
    };
  }

  const exactIcao = upper.length === 4 ? BY_ICAO.get(upper) : undefined;
  if (exactIcao) {
    const parentMetro = exactIcao.metro ? (BY_METRO.get(exactIcao.metro) ?? null) : null;
    return {
      query: trimmed,
      matchType: "icao",
      metro: parentMetro,
      airports: [exactIcao],
      total: 1,
    };
  }

  // If the query looks like a 3-letter uppercase IATA code and missed exact IATA/metro lookup,
  // do NOT fall back to substring matching across city/country/name (which causes false hits like "ADA" -> "Canada").
  if (UPPERCASE_IATA_RE.test(trimmed)) {
    return {
      query: trimmed,
      matchType: "none",
      metro: null,
      airports: [],
      total: 0,
      note: `Code "${trimmed}" is not in the bundled offline dataset (${AIRPORTS.length} major global airports, ${METRO_AREAS.length} metro areas). Substring fallback is skipped for 3-letter uppercase IATA codes to prevent false matches; try a city name, country name, or nearby coordinates with airports_nearby.`,
    };
  }

  // Scored text search across city, country, airport name, and codes (with Turkish/Unicode normalization).
  const scored: Array<{ airport: Airport; score: number }> = [];
  for (const airport of AIRPORTS) {
    const cityN = normalizeText(airport.city);
    const countryNameN = normalizeText(airport.countryName);
    const nameN = normalizeText(airport.name);
    let score = 0;

    if (cityN === normalizedQuery) score = 100;
    else if (airport.country === upper && upper.length === 2) score = 90;
    else if (countryNameN === normalizedQuery) score = 85;
    else if (cityN.startsWith(normalizedQuery)) score = 75;
    else if (nameN.includes(normalizedQuery)) score = 60;
    else if (cityN.includes(normalizedQuery)) score = 55;
    else if (countryNameN.includes(normalizedQuery)) score = 45;

    if (score > 0) scored.push({ airport, score });
  }

  scored.sort((a, b) => b.score - a.score || a.airport.iata.localeCompare(b.airport.iata));
  const matched = scored.map((s) => s.airport);
  const matchingMetro =
    METRO_AREAS.find((m) => normalizeText(m.name) === normalizedQuery) ?? null;

  return {
    query: trimmed,
    matchType: matched.length > 0 ? "search" : "none",
    metro: matchingMetro,
    airports: matched.slice(0, limit),
    total: matched.length,
  };
}

/** Calculate Haversine distance, rough flight time, and EU261 band between two airports. */
export function calculateAirportDistance(fromCode: string, toCode: string): AirportDistanceResult {
  const from = resolveAirport(fromCode);
  if (!from) {
    throw new Error(`Unknown origin airport code "${fromCode}". Use a bundled 3-letter IATA or 4-letter ICAO code.`);
  }
  const to = resolveAirport(toCode);
  if (!to) {
    throw new Error(`Unknown destination airport code "${toCode}". Use a bundled 3-letter IATA or 4-letter ICAO code.`);
  }

  const rawKm = from.iata === to.iata ? 0 : haversineKm(from.lat, from.lon, to.lat, to.lon);
  const distanceKm = round1(rawKm);
  const distanceNm = round1(rawKm / KM_PER_NM);
  const distanceMiles = round1(rawKm / KM_PER_MILE);

  // Rough commercial jet block-time heuristic: ~840 km/h cruise + 30 min taxi/climb/descent.
  const estimatedFlightMinutes = rawKm === 0 ? 0 : Math.round((rawKm / 840) * 60 + 30);

  const suspendedCodes = [from, to].filter((a) => a.euAcquisSuspended).map((a) => a.iata);
  const note =
    suspendedCodes.length > 0
      ? `EU law (including Regulation (EC) No 261/2004) is suspended at ${suspendedCodes.join(", ")} under Protocol No. 10 to the 2003 Act of Accession; eu261Band reflects distance only and does not imply EU261 territorial coverage (flights between Türkiye and ECN are governed by SHY-YOLCU).`
      : undefined;

  return {
    from,
    to,
    distanceKm,
    distanceNm,
    distanceMiles,
    estimatedFlightMinutes,
    estimatedFlightDuration: formatDuration(estimatedFlightMinutes),
    eu261Band: eu261DistanceBand(distanceKm, {
      fromCountry: from.country,
      toCountry: to.country,
      fromEuAcquisSuspended: from.euAcquisSuspended,
      toEuAcquisSuspended: to.euAcquisSuspended,
    }),
    ...(note ? { note } : {}),
  };
}

/** Find nearest bundled major airports to a WGS84 lat/lon coordinate within radiusKm. */
export function findNearbyAirports(
  lat: number,
  lon: number,
  radiusKm = 250,
  limit = 10,
): NearbyAirportsResult {
  const results: NearbyAirport[] = [];
  for (const airport of AIRPORTS) {
    const rawKm = haversineKm(lat, lon, airport.lat, airport.lon);
    if (rawKm <= radiusKm) {
      results.push({
        ...airport,
        distanceKm: round1(rawKm),
        distanceNm: round1(rawKm / KM_PER_NM),
      });
    }
  }
  results.sort((a, b) => a.distanceKm - b.distanceKm || a.iata.localeCompare(b.iata));
  return {
    origin: { lat, lon },
    radiusKm,
    total: results.length,
    airports: results.slice(0, limit),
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
