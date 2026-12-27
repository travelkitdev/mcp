/**
 * `@travelkit/itinerary-mcp`: Offline, read-only travel itinerary validator
 * (chronology, overlaps, MCT, same-metro airport changes, hotel alignment)
 * and RFC 5545 `.ics` calendar generator.
 */
import { AIRPORT_REFS, MCT_MINUTES } from "./data.js";

export { AIRPORT_REFS, MCT_MINUTES, type AirportRef } from "./data.js";

export type SegmentType = "flight" | "train" | "hotel" | "activity" | "transfer";
export type IcsEventType = "flight" | "hotel" | "rail" | "train" | "activity" | "transfer" | "other";

export interface ItinerarySegment {
  readonly id?: string;
  readonly type: SegmentType;
  readonly title?: string;
  readonly startTime: string;
  readonly endTime: string;
  readonly startTimezone?: string;
  readonly endTimezone?: string;
  readonly originCode?: string;
  readonly destinationCode?: string;
  readonly originCountry?: string;
  readonly destinationCountry?: string;
  readonly location?: string;
  readonly isInternational?: boolean;
}

export interface ValidationIssue {
  readonly severity: "error" | "warning" | "info";
  readonly code: string;
  readonly message: string;
  readonly segmentIndices: readonly number[];
  readonly details?: Readonly<Record<string, unknown>>;
}

export type TimezoneResolutionStatus = "explicit" | "inferred" | "unknown";

export interface NormalizedSegment {
  readonly index: number;
  readonly id: string;
  readonly type: SegmentType;
  readonly title: string;
  readonly startUtc: string | null;
  readonly endUtc: string | null;
  readonly durationMinutes: number | null;
  readonly timezoneStatus: TimezoneResolutionStatus;
  readonly startLocal?: string;
  readonly endLocal?: string;
}

export interface ValidateItineraryResult {
  readonly valid: boolean;
  readonly summary: {
    readonly totalSegments: number;
    readonly errorCount: number;
    readonly warningCount: number;
    readonly infoCount: number;
  };
  readonly issues: readonly ValidationIssue[];
  readonly normalizedTimeline: readonly NormalizedSegment[];
}

export interface IcsEventInput {
  readonly uid?: string;
  readonly id?: string;
  readonly sequence?: number;
  readonly type?: IcsEventType;
  readonly summary: string;
  readonly startTime: string;
  readonly endTime: string;
  readonly timezone?: string;
  /** Optional IANA timezone for startTime (overrides `timezone` for DTSTART, e.g. departure airport timezone). */
  readonly startTimezone?: string;
  /** Optional IANA timezone for endTime (overrides `timezone` for DTEND, e.g. arrival airport timezone). */
  readonly endTimezone?: string;
  readonly allDay?: boolean;
  readonly location?: string;
  readonly description?: string;
  readonly confirmationCode?: string;
  readonly url?: string;
  readonly status?: "CONFIRMED" | "TENTATIVE" | "CANCELLED";
}

export interface ItineraryToIcsInput {
  /** Optional stable trip identifier used to scope deterministic UIDs across separate trips. */
  readonly tripId?: string;
  readonly calendarName?: string;
  readonly prodId?: string;
  /** Optional ISO 8601 timestamp for RFC 5545 DTSTAMP (defaults deterministically to earliest event start in UTC). */
  readonly generatedAt?: string;
  readonly events: readonly IcsEventInput[];
}

export interface ItineraryToIcsResult {
  readonly ics: string;
  readonly eventCount: number;
  readonly byteLength: number;
  readonly filename: string;
  readonly dtstamp: string;
  readonly dtstampNote: string;
  readonly warnings: readonly string[];
}

const EXPLICIT_TZ_OFFSET_RE = /(?:[Zz]|[+-]\d{2}:?\d{2})$/;
const ISO_DATETIME_TIME_RE = /[Tt ]\d{2}:\d{2}/;

function hasExplicitTimezoneOffset(iso: string): boolean {
  return EXPLICIT_TZ_OFFSET_RE.test(iso.trim());
}

function hasTimeComponent(iso: string): boolean {
  return ISO_DATETIME_TIME_RE.test(iso.trim());
}

function formatFloatingIcs(iso: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(iso.trim());
  if (!m) return null;
  return `${m[1]}${m[2]}${m[3]}T${m[4]}${m[5]}${m[6] ?? "00"}`;
}

const UTC_TIMEZONE_NAMES = new Set([
  "UTC",
  "ETC/UTC",
  "ETC/UCT",
  "ETC/ZULU",
  "ETC/UNIVERSAL",
  "UCT",
  "UNIVERSAL",
  "ZULU",
]);

function isUtcTimezone(tz: string): boolean {
  return UTC_TIMEZONE_NAMES.has(tz.trim().toUpperCase());
}

/** Validate an IANA timezone identifier (e.g. 'Europe/Istanbul'). */
export function isValidIanaTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function getTzParts(ms: number, timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const map: Record<string, string> = {};
  for (const part of fmt.formatToParts(new Date(ms))) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  const hour = map.hour === "24" ? "00" : (map.hour ?? "00");
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(hour),
    minute: Number(map.minute),
    second: Number(map.second),
    yearStr: map.year ?? "1970",
    monthStr: map.month ?? "01",
    dayStr: map.day ?? "01",
    hourStr: hour,
    minuteStr: map.minute ?? "00",
    secondStr: map.second ?? "00",
  };
}

/**
 * Parse an ISO 8601 timestamp (with offset/Z, or local wall time paired with an IANA timezone)
 * into UTC epoch milliseconds. Returns NaN on invalid input or nonexistent calendar dates.
 */
export function parseIsoToUtcMs(iso: string, timeZone?: string): number {
  const trimmed = iso.trim();
  if (!trimmed) return Number.NaN;

  // ISO 8601 date or datetime with optional Z or numeric offset (±HH:MM or ±HHMM)
  const m =
    /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?(?:([Zz])|([+-])(\d{2}):?(\d{2}))?$/.exec(
      trimmed,
    );
  if (!m) return Number.NaN;

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hasTime = m[4] !== undefined;
  const hour = Number(m[4] ?? "0");
  const minute = Number(m[5] ?? "0");
  const second = Number(m[6] ?? "0");
  const msPart = m[7] ? Number(m[7].slice(0, 3).padEnd(3, "0")) : 0;
  const isZulu = m[8] !== undefined;
  const offsetSign = m[9];
  const offsetHours = m[10] !== undefined ? Number(m[10]) : 0;
  const offsetMinutes = m[11] !== undefined ? Number(m[11]) : 0;

  if (!hasTime && (isZulu || offsetSign !== undefined)) {
    return Number.NaN;
  }

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    offsetHours > 23 ||
    offsetMinutes > 59
  ) {
    return Number.NaN;
  }

  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, second, msPart);
  const roundTrip = new Date(wallAsUtc);
  if (
    roundTrip.getUTCFullYear() !== year ||
    roundTrip.getUTCMonth() !== month - 1 ||
    roundTrip.getUTCDate() !== day
  ) {
    return Number.NaN;
  }

  if (isZulu) {
    return wallAsUtc;
  }
  if (offsetSign !== undefined) {
    const offsetMs = (offsetHours * 60 + offsetMinutes) * 60_000;
    return offsetSign === "+" ? wallAsUtc - offsetMs : wallAsUtc + offsetMs;
  }

  if (!timeZone || isUtcTimezone(timeZone)) {
    return wallAsUtc;
  }

  if (!isValidIanaTimezone(timeZone)) return Number.NaN;

  // Iteratively adjust by timezone offset to resolve exact UTC instant for the local wall time.
  let guess = wallAsUtc;
  for (let i = 0; i < 2; i++) {
    const parts = getTzParts(guess, timeZone);
    const renderedAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
      msPart,
    );
    const diff = wallAsUtc - renderedAsUtc;
    guess += diff;
    if (diff === 0) break;
  }
  return guess;
}

function isTransport(type: SegmentType): boolean {
  return type === "flight" || type === "train" || type === "transfer";
}

function inferSegmentCountry(
  code: string | undefined,
  explicitCountry: string | undefined,
): string | undefined {
  if (explicitCountry) return explicitCountry.trim().toUpperCase();
  if (!code) return undefined;
  return AIRPORT_REFS[code.trim().toUpperCase()]?.country;
}

function isSegmentInternational(seg: ItinerarySegment): boolean | null {
  if (typeof seg.isInternational === "boolean") return seg.isInternational;
  const orig = inferSegmentCountry(seg.originCode, seg.originCountry);
  const dest = inferSegmentCountry(seg.destinationCode, seg.destinationCountry);
  if (orig && dest) return orig !== dest;
  return null;
}

interface ParsedEntry {
  readonly index: number;
  readonly id: string;
  readonly title: string;
  readonly segment: ItinerarySegment;
  readonly startMs: number;
  readonly endMs: number;
  readonly startTzResolved: boolean;
  readonly endTzResolved: boolean;
  readonly startDateOnly: boolean;
  readonly endDateOnly: boolean;
  readonly timezoneStatus: TimezoneResolutionStatus;
}

const MAX_GLOBAL_TZ_SPREAD_MS = 26 * 3_600_000;

function extractIsoDatePrefix(iso: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(iso.trim());
  return m ? m[1]! : null;
}

function utcMsToCalendarDate(ms: number, timeZone?: string): string {
  if (timeZone && isValidIanaTimezone(timeZone)) {
    const p = getTzParts(ms, timeZone);
    return `${p.yearStr}-${p.monthStr}-${p.dayStr}`;
  }
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function enumerateCalendarDates(startDate: string, endDate: string, maxDays = 366): string[] {
  if (endDate <= startDate) return [];
  const startMs = Date.UTC(
    Number(startDate.slice(0, 4)),
    Number(startDate.slice(5, 7)) - 1,
    Number(startDate.slice(8, 10)),
  );
  const endMs = Date.UTC(
    Number(endDate.slice(0, 4)),
    Number(endDate.slice(5, 7)) - 1,
    Number(endDate.slice(8, 10)),
  );
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return [];
  const totalDays = Math.min(maxDays, Math.round((endMs - startMs) / 86_400_000));
  const dates: string[] = [];
  for (let d = 0; d < totalDays; d++) {
    dates.push(utcMsToCalendarDate(startMs + d * 86_400_000));
  }
  return dates;
}

/**
 * Validate a multi-segment travel itinerary for timestamp/timezone validity, chronology,
 * impossible overlaps, MCT connection thresholds (45m domestic / 90m international /
 * 180m same-metro airport change), and hotel check-in/check-out alignment.
 */
export function validateItinerary(segments: readonly ItinerarySegment[]): ValidateItineraryResult {
  const issues: ValidationIssue[] = [];
  const parsed: ParsedEntry[] = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    const id = seg.id?.trim() || `seg-${i + 1}`;
    const originCode = seg.originCode?.trim().toUpperCase() || undefined;
    const destCode = seg.destinationCode?.trim().toUpperCase() || undefined;
    const title =
      seg.title?.trim() ||
      (originCode && destCode
        ? `${seg.type.toUpperCase()} ${originCode}->${destCode}`
        : `${seg.type} #${i + 1}`);

    const startTzValid = seg.startTimezone ? isValidIanaTimezone(seg.startTimezone) : true;
    if (seg.startTimezone && !startTzValid) {
      issues.push({
        severity: "error",
        code: "invalid_timezone",
        message: `Segment "${title}" has invalid startTimezone "${seg.startTimezone}".`,
        segmentIndices: [i],
      });
    }
    const endTzValid = seg.endTimezone ? isValidIanaTimezone(seg.endTimezone) : true;
    if (seg.endTimezone && !endTzValid) {
      issues.push({
        severity: "error",
        code: "invalid_timezone",
        message: `Segment "${title}" has invalid endTimezone "${seg.endTimezone}".`,
        segmentIndices: [i],
      });
    }

    const originRefTz = originCode ? AIRPORT_REFS[originCode]?.tz : undefined;
    const destRefTz = destCode ? AIRPORT_REFS[destCode]?.tz : undefined;

    const startHasOffset = hasExplicitTimezoneOffset(seg.startTime);
    const endHasOffset = hasExplicitTimezoneOffset(seg.endTime);
    const startDateOnly = DATE_ONLY_RE.test(seg.startTime.trim());
    const endDateOnly = DATE_ONLY_RE.test(seg.endTime.trim());
    const isSameLocationSegment =
      seg.type === "hotel" || seg.type === "activity" || !destCode || destCode === originCode;

    let effectiveStartTz: string | undefined;
    let startTzStatus: TimezoneResolutionStatus = "unknown";
    if (startHasOffset) {
      startTzStatus = "explicit";
    } else if (seg.startTimezone) {
      effectiveStartTz = seg.startTimezone;
      startTzStatus = "explicit";
    } else if ((seg.type === "hotel" || seg.type === "activity") && seg.endTimezone && endTzValid) {
      effectiveStartTz = seg.endTimezone;
      startTzStatus = "explicit";
    } else if (!startDateOnly && originRefTz) {
      effectiveStartTz = originRefTz;
      startTzStatus = "inferred";
      issues.push({
        severity: "warning",
        code: "inferred_timezone",
        message: `Segment "${title}" startTime "${seg.startTime}" had no offset/timezone; inferred "${originRefTz}" from originCode "${originCode!}". Pass explicit ISO offset or startTimezone for unambiguous parsing.`,
        segmentIndices: [i],
      });
    } else if (!startDateOnly && (seg.type === "hotel" || seg.type === "activity") && destRefTz) {
      effectiveStartTz = destRefTz;
      startTzStatus = "inferred";
      issues.push({
        severity: "warning",
        code: "inferred_timezone",
        message: `Segment "${title}" startTime "${seg.startTime}" had no offset/timezone; inferred "${destRefTz}" from destinationCode "${destCode!}". Pass explicit ISO offset or startTimezone for unambiguous parsing.`,
        segmentIndices: [i],
      });
    }

    let effectiveEndTz: string | undefined;
    let endTzStatus: TimezoneResolutionStatus = "unknown";
    if (endHasOffset) {
      endTzStatus = "explicit";
    } else if (seg.endTimezone) {
      effectiveEndTz = seg.endTimezone;
      endTzStatus = "explicit";
    } else if (!endDateOnly && destRefTz) {
      effectiveEndTz = destRefTz;
      endTzStatus = "inferred";
      issues.push({
        severity: "warning",
        code: "inferred_timezone",
        message: `Segment "${title}" endTime "${seg.endTime}" had no offset/timezone; inferred "${destRefTz}" from destinationCode "${destCode!}". Pass explicit ISO offset or endTimezone for unambiguous parsing.`,
        segmentIndices: [i],
      });
    } else if (isSameLocationSegment && seg.startTimezone && startTzValid) {
      effectiveEndTz = seg.startTimezone;
      endTzStatus = "explicit";
    } else if (!endDateOnly && isSameLocationSegment && originRefTz) {
      effectiveEndTz = originRefTz;
      endTzStatus = "inferred";
    }

    const startTzResolved = startTzStatus !== "unknown" && startTzValid;
    const endTzResolved = endTzStatus !== "unknown" && endTzValid;
    const timezoneStatus: TimezoneResolutionStatus =
      !startTzResolved || !endTzResolved
        ? "unknown"
        : startTzStatus === "inferred" || endTzStatus === "inferred"
          ? "inferred"
          : "explicit";

    let emittedStartUnknownAirport = false;
    let emittedEndUnknownAirport = false;
    if (!startTzResolved && originCode && !originRefTz) {
      emittedStartUnknownAirport = true;
      issues.push({
        severity: "warning",
        code: "unknown_airport_timezone",
        message: `Segment "${title}" originCode "${originCode}" is not in the bundled airport timezone table and startTime "${seg.startTime}" has no UTC offset or startTimezone; treated as floating local time (UTC instant unknown) instead of assuming UTC. Provide an explicit ISO offset or IANA startTimezone.`,
        segmentIndices: [i],
        details: { airportCode: originCode, field: "startTime" },
      });
    }
    if (!endTzResolved && destCode && !destRefTz) {
      emittedEndUnknownAirport = true;
      issues.push({
        severity: "warning",
        code: "unknown_airport_timezone",
        message: `Segment "${title}" destinationCode "${destCode}" is not in the bundled airport timezone table and endTime "${seg.endTime}" has no UTC offset or endTimezone; treated as floating local time (UTC instant unknown) instead of borrowing origin timezone or assuming UTC. Provide an explicit ISO offset or IANA endTimezone.`,
        segmentIndices: [i],
        details: { airportCode: destCode, field: "endTime" },
      });
    }

    const startNeedsGenericWarn = !startTzResolved && !emittedStartUnknownAirport && startTzValid;
    const endNeedsGenericWarn = !endTzResolved && !emittedEndUnknownAirport && endTzValid;
    if (startNeedsGenericWarn && endNeedsGenericWarn) {
      if (startDateOnly && endDateOnly) {
        issues.push({
          severity: "warning",
          code: "missing_timezone",
          message: `Segment "${title}" (${seg.type}) uses date-only startTime/endTime without local clock times or IANA timezone; treated as floating property-local calendar dates instead of 00:00:00Z. Exact cross-timezone alignment checks were skipped — provide times with an explicit offset or IANA timezone.`,
          segmentIndices: [i],
        });
      } else {
        issues.push({
          severity: "warning",
          code: "missing_timezone",
          message: `Segment "${title}" (${seg.type}) has bare local startTime/endTime without a UTC offset or IANA timezone (startTimezone/endTimezone); treated as floating local time instead of assuming UTC. Cross-timezone overlap and alignment checks against timed segments were skipped — provide an explicit offset (e.g. +03:00) or IANA timezone.`,
          segmentIndices: [i],
        });
      }
    } else {
      if (startNeedsGenericWarn) {
        issues.push({
          severity: "warning",
          code: "missing_timezone",
          message: `Segment "${title}" startTime "${seg.startTime}" has no timezone offset or startTimezone; treated as floating local time (UTC instant unknown) instead of assuming UTC. Provide an explicit offset or IANA startTimezone.`,
          segmentIndices: [i],
        });
      }
      if (endNeedsGenericWarn) {
        issues.push({
          severity: "warning",
          code: "missing_timezone",
          message: `Segment "${title}" endTime "${seg.endTime}" has no timezone offset or endTimezone; treated as floating local time (UTC instant unknown) instead of assuming UTC. Provide an explicit offset or IANA endTimezone.`,
          segmentIndices: [i],
        });
      }
    }

    const startMs = parseIsoToUtcMs(seg.startTime, effectiveStartTz);
    const endMs = parseIsoToUtcMs(seg.endTime, effectiveEndTz);

    if (!Number.isFinite(startMs)) {
      issues.push({
        severity: "error",
        code: "invalid_timestamp",
        message: `Segment "${title}" has unparseable startTime "${seg.startTime}".`,
        segmentIndices: [i],
      });
      continue;
    }
    if (!Number.isFinite(endMs)) {
      issues.push({
        severity: "error",
        code: "invalid_timestamp",
        message: `Segment "${title}" has unparseable endTime "${seg.endTime}".`,
        segmentIndices: [i],
      });
      continue;
    }

    const canCheckExactDuration = startTzResolved && endTzResolved;
    const canCheckSameZoneWallDuration =
      isSameLocationSegment && !startTzResolved && !endTzResolved;
    if (canCheckExactDuration || canCheckSameZoneWallDuration) {
      if (endMs <= startMs) {
        issues.push({
          severity: "error",
          code: "negative_duration",
          message: `Segment "${title}" ends at or before it starts (${seg.startTime} -> ${seg.endTime}).`,
          segmentIndices: [i],
        });
      }
    } else if (endMs < startMs - MAX_GLOBAL_TZ_SPREAD_MS) {
      issues.push({
        severity: "error",
        code: "negative_duration",
        message: `Segment "${title}" ends before it starts even allowing for the maximum global timezone offset spread (${seg.startTime} -> ${seg.endTime}).`,
        segmentIndices: [i],
      });
    }

    parsed.push({
      index: i,
      id,
      title,
      segment: seg,
      startMs,
      endMs,
      startTzResolved,
      endTzResolved,
      startDateOnly,
      endDateOnly,
      timezoneStatus,
    });
  }

  // 1. Chronological order check on input sequence across resolved UTC start instants
  // (tracks last resolved segment so an unknown-timezone segment in between cannot mask out-of-order segments)
  let lastResolvedStart: ParsedEntry | null = null;
  for (const curr of parsed) {
    if (!curr.startTzResolved) continue;
    if (lastResolvedStart && curr.startMs < lastResolvedStart.startMs) {
      issues.push({
        severity: "warning",
        code: "out_of_order",
        message: `Segment "${curr.title}" starts before previous segment "${lastResolvedStart.title}" in input order.`,
        segmentIndices: [lastResolvedStart.index, curr.index],
      });
    }
    lastResolvedStart = curr;
  }

  // Sort copy chronologically by UTC start instant (or wall-clock fallback for floating segments)
  const sorted = [...parsed].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs || a.index - b.index);

  // 2. Impossible overlaps (between fully-resolved segments AND partially-resolved transport legs with known connection instants)
  const resolvedForOverlap = sorted.filter((e) => e.startTzResolved && e.endTzResolved);
  const flaggedOverlapPairs = new Set<string>();
  const overlapPairKey = (idxA: number, idxB: number) =>
    idxA < idxB ? `${idxA}:${idxB}` : `${idxB}:${idxA}`;

  for (let i = 0; i < resolvedForOverlap.length; i++) {
    const a = resolvedForOverlap[i]!;
    for (let j = i + 1; j < resolvedForOverlap.length; j++) {
      const b = resolvedForOverlap[j]!;
      if (b.startMs >= a.endMs) break; // sorted by startMs

      const overlapMinutes = Math.round((Math.min(a.endMs, b.endMs) - b.startMs) / 60_000);
      if (overlapMinutes <= 0) continue;

      if (isTransport(a.segment.type) && isTransport(b.segment.type)) {
        flaggedOverlapPairs.add(overlapPairKey(a.index, b.index));
        issues.push({
          severity: "error",
          code: "impossible_overlap",
          message: `Transport segments "${a.title}" and "${b.title}" overlap by ${overlapMinutes} minutes.`,
          segmentIndices: [a.index, b.index],
          details: { overlapMinutes },
        });
      } else if (
        (isTransport(a.segment.type) && b.segment.type === "activity") ||
        (a.segment.type === "activity" && isTransport(b.segment.type))
      ) {
        flaggedOverlapPairs.add(overlapPairKey(a.index, b.index));
        issues.push({
          severity: "error",
          code: "impossible_overlap",
          message: `Activity overlaps transport segment between "${a.title}" and "${b.title}" by ${overlapMinutes} minutes.`,
          segmentIndices: [a.index, b.index],
          details: { overlapMinutes },
        });
      } else if (a.segment.type === "hotel" && b.segment.type === "hotel") {
        // Overlapping hotel bookings (ignore brief <= 4h same-day check-out/check-in grace)
        if (overlapMinutes > 240) {
          issues.push({
            severity: "warning",
            code: "overlapping_hotels",
            message: `Hotel stays "${a.title}" and "${b.title}" overlap by ${Math.round(overlapMinutes / 60)} hours.`,
            segmentIndices: [a.index, b.index],
            details: { overlapMinutes },
          });
        }
      }
    }
  }

  // 2b. Catch overlaps involving partially-resolved transports whose connection instants ARE known in UTC
  const transports = sorted.filter((e) => e.segment.type === "flight" || e.segment.type === "train");
  for (const a of transports) {
    for (const b of transports) {
      if (a.index === b.index) continue;
      if (a.startTzResolved && a.endTzResolved && b.startTzResolved && b.endTzResolved) continue;
      const pk = overlapPairKey(a.index, b.index);
      if (flaggedOverlapPairs.has(pk)) continue;

      let overlapMinutes = 0;
      if (a.startTzResolved && a.endTzResolved && b.startTzResolved && a.startMs <= b.startMs && b.startMs < a.endMs) {
        // b starts while fully-resolved a is still in progress
        overlapMinutes = Math.round((a.endMs - b.startMs) / 60_000);
      } else if (
        !a.startTzResolved &&
        a.endTzResolved &&
        b.startTzResolved &&
        b.endTzResolved &&
        b.startMs < a.endMs &&
        a.endMs <= b.endMs
      ) {
        // a lands after fully-resolved b has already departed
        overlapMinutes = Math.round((a.endMs - b.startMs) / 60_000);
      } else if (a.endTzResolved && b.startTzResolved && a.index < b.index && b.startMs < a.endMs) {
        // Both outer endpoints unknown, but input-ordered connecting legs have negative layover at the same airport/metro
        const aDest = a.segment.destinationCode?.trim().toUpperCase();
        const bOrig = b.segment.originCode?.trim().toUpperCase();
        const sameSpot =
          Boolean(aDest && bOrig) &&
          (aDest === bOrig ||
            Boolean(
              AIRPORT_REFS[aDest!]?.metro &&
                AIRPORT_REFS[bOrig!]?.metro &&
                AIRPORT_REFS[aDest!]!.metro === AIRPORT_REFS[bOrig!]!.metro,
            ));
        if (sameSpot) {
          overlapMinutes = Math.round((a.endMs - b.startMs) / 60_000);
        }
      }

      if (overlapMinutes > 0) {
        flaggedOverlapPairs.add(pk);
        issues.push({
          severity: "error",
          code: "impossible_overlap",
          message: `Transport segments "${a.title}" and "${b.title}" overlap by ${overlapMinutes} minutes.`,
          segmentIndices: [a.index, b.index],
          details: { overlapMinutes },
        });
      }
    }
  }

  // 3. Connection times (MCT) & same-metro airport changes between consecutive flights/trains
  const resolvedTransports = transports.filter((t) => t.startTzResolved && t.endTzResolved);
  const checkedConnections = new Set<string>();

  const checkTransportConnection = (prev: ParsedEntry, next: ParsedEntry) => {
    const connKey = `${prev.index}->${next.index}`;
    if (checkedConnections.has(connKey)) return;
    checkedConnections.add(connKey);

    const gapMinutes = Math.round((next.startMs - prev.endMs) / 60_000);
    if (gapMinutes < 0) return; // already flagged as impossible_overlap

    const prevDest = prev.segment.destinationCode?.trim().toUpperCase();
    const nextOrig = next.segment.originCode?.trim().toUpperCase();

    if (prevDest && nextOrig) {
      if (prevDest === nextOrig) {
        const prevIntl = isSegmentInternational(prev.segment);
        const nextIntl = isSegmentInternational(next.segment);
        const isIntl = prevIntl === true || nextIntl === true || (prevIntl === null && nextIntl === null);
        const mct = isIntl ? MCT_MINUTES.international : MCT_MINUTES.domestic;

        if (gapMinutes < mct) {
          issues.push({
            severity: gapMinutes < 25 && prev.segment.type === "flight" && next.segment.type === "flight"
              ? "error"
              : "warning",
            code: "tight_connection",
            message: `Tight ${isIntl ? "international" : "domestic"} connection at ${prevDest} between "${prev.title}" and "${next.title}": ${gapMinutes} min (recommended minimum: ${mct} min).`,
            segmentIndices: [prev.index, next.index],
            details: {
              airportOrStation: prevDest,
              connectionType: isIntl ? "international" : "domestic",
              actualMinutes: gapMinutes,
              recommendedMinMinutes: mct,
            },
          });
        }
      } else {
        const prevRef = AIRPORT_REFS[prevDest];
        const nextRef = AIRPORT_REFS[nextOrig];
        const sameMetro = Boolean(prevRef?.metro && nextRef?.metro && prevRef.metro === nextRef.metro);

        if (sameMetro && gapMinutes < MCT_MINUTES.sameMetroAirportChange) {
          const isImpossible = gapMinutes < MCT_MINUTES.impossibleCrossAirportTransfer;
          issues.push({
            severity: isImpossible ? "error" : "warning",
            code: "airport_change_tight_connection",
            message: isImpossible
              ? `Impossible same-metro airport transfer (${prevDest} -> ${nextOrig} in ${prevRef!.metro}) between "${prev.title}" and "${next.title}": only ${gapMinutes} min (minimum feasible cross-airport transfer: ${MCT_MINUTES.impossibleCrossAirportTransfer} min; recommended: ${MCT_MINUTES.sameMetroAirportChange} min).`
              : `Same-metro airport change (${prevDest} -> ${nextOrig} in ${prevRef!.metro}) between "${prev.title}" and "${next.title}" has only ${gapMinutes} min (recommended minimum: ${MCT_MINUTES.sameMetroAirportChange} min).`,
            segmentIndices: [prev.index, next.index],
            details: {
              fromCode: prevDest,
              toCode: nextOrig,
              metro: prevRef!.metro,
              actualMinutes: gapMinutes,
              minimumFeasibleMinutes: MCT_MINUTES.impossibleCrossAirportTransfer,
              recommendedMinMinutes: MCT_MINUTES.sameMetroAirportChange,
            },
          });
        } else if (!sameMetro && gapMinutes < 24 * 60) {
          // Check if there is a transfer segment bridging the two
          const hasTransfer = resolvedForOverlap.some(
            (e) =>
              e.segment.type === "transfer" &&
              e.startMs >= prev.endMs &&
              e.endMs <= next.startMs,
          );
          if (!hasTransfer) {
            const isImpossible = gapMinutes < MCT_MINUTES.impossibleCrossAirportTransfer;
            issues.push({
              severity: isImpossible ? "error" : "warning",
              code: "disjoint_location",
              message: isImpossible
                ? `Impossible cross-airport transfer between ${prevDest} ("${prev.title}") and ${nextOrig} ("${next.title}") in ${gapMinutes} min with no transfer segment.`
                : `Arrival at ${prevDest} ("${prev.title}") does not match next departure from ${nextOrig} ("${next.title}") with no transfer segment in between.`,
              segmentIndices: [prev.index, next.index],
              details: {
                arrivalCode: prevDest,
                nextDepartureCode: nextOrig,
                actualMinutes: gapMinutes,
              },
            });
          }
        }
      }
    }
  };

  // 3a. Always check consecutive fully-resolved transports so an unknown-timezone flight
  // sitting between them can never mask a tight or impossible connection.
  for (let i = 1; i < resolvedTransports.length; i++) {
    checkTransportConnection(resolvedTransports[i - 1]!, resolvedTransports[i]!);
  }

  // 3b. Also check connections where at least one leg is partially resolved, as long as the
  // arrival instant of prev and departure instant of next are BOTH known in UTC and no other
  // resolved transport lies strictly between them.
  for (const prev of transports) {
    if (!prev.endTzResolved) continue;
    for (const next of transports) {
      if (next.index === prev.index || !next.startTzResolved) continue;
      if (prev.startTzResolved && prev.endTzResolved && next.startTzResolved && next.endTzResolved) {
        continue; // already evaluated in consecutive resolvedTransports pass (3a)
      }
      const gapMs = next.startMs - prev.endMs;
      if (gapMs < 0 || gapMs >= 24 * 3_600_000) continue;
      const hasInterveningResolved = resolvedTransports.some(
        (r) =>
          r.index !== prev.index &&
          r.index !== next.index &&
          r.startMs >= prev.endMs &&
          r.endMs <= next.startMs,
      );
      if (hasInterveningResolved) continue;
      checkTransportConnection(prev, next);
    }
  }

  // 4. Hotel check-in / check-out alignment against flights & trains
  const hotels = sorted.filter((e) => e.segment.type === "hotel");

  // 4a. Check every overnight calendar night between arrival and next departure for hotel coverage
  for (let i = 1; i < resolvedTransports.length; i++) {
    const arr = resolvedTransports[i - 1]!;
    const dep = resolvedTransports[i]!;
    const stayHours = (dep.startMs - arr.endMs) / 3_600_000;
    if (stayHours >= 18) {
      const arrDest = arr.segment.destinationCode?.trim().toUpperCase();
      const depOrig = dep.segment.originCode?.trim().toUpperCase();
      const stayTz =
        (arr.segment.endTimezone && isValidIanaTimezone(arr.segment.endTimezone)
          ? arr.segment.endTimezone
          : undefined) ??
        (arrDest ? AIRPORT_REFS[arrDest]?.tz : undefined) ??
        (dep.segment.startTimezone && isValidIanaTimezone(dep.segment.startTimezone)
          ? dep.segment.startTimezone
          : undefined) ??
        (depOrig ? AIRPORT_REFS[depOrig]?.tz : undefined);

      const arrDate = stayTz
        ? utcMsToCalendarDate(arr.endMs, stayTz)
        : (hasExplicitTimezoneOffset(arr.segment.endTime)
            ? extractIsoDatePrefix(arr.segment.endTime)
            : null) ?? utcMsToCalendarDate(arr.endMs);
      const depDate = stayTz
        ? utcMsToCalendarDate(dep.startMs, stayTz)
        : (hasExplicitTimezoneOffset(dep.segment.startTime)
            ? extractIsoDatePrefix(dep.segment.startTime)
            : null) ?? utcMsToCalendarDate(dep.startMs);

      const requiredNights = enumerateCalendarDates(arrDate, depDate);
      if (requiredNights.length === 0) continue;

      const coveredNights = new Set<string>();
      for (const h of hotels) {
        let checkInDate: string | null = null;
        let checkOutDate: string | null = null;
        if (h.startTzResolved && h.endTzResolved && !h.startDateOnly && !h.endDateOnly) {
          const hotelTz =
            (h.segment.startTimezone && isValidIanaTimezone(h.segment.startTimezone)
              ? h.segment.startTimezone
              : undefined) ??
            (h.segment.endTimezone && isValidIanaTimezone(h.segment.endTimezone)
              ? h.segment.endTimezone
              : undefined) ??
            stayTz;
          if (hotelTz) {
            checkInDate = utcMsToCalendarDate(h.startMs, hotelTz);
            checkOutDate = utcMsToCalendarDate(h.endMs, hotelTz);
          } else {
            checkInDate = extractIsoDatePrefix(h.segment.startTime) ?? utcMsToCalendarDate(h.startMs);
            checkOutDate = extractIsoDatePrefix(h.segment.endTime) ?? utcMsToCalendarDate(h.endMs);
          }
        } else {
          checkInDate = extractIsoDatePrefix(h.segment.startTime);
          checkOutDate = extractIsoDatePrefix(h.segment.endTime);
        }
        if (!checkInDate || !checkOutDate || checkOutDate <= checkInDate) continue;
        const overlapStart = checkInDate > arrDate ? checkInDate : arrDate;
        const overlapEnd = checkOutDate < depDate ? checkOutDate : depDate;
        for (const night of enumerateCalendarDates(overlapStart, overlapEnd)) {
          coveredNights.add(night);
        }
      }

      const uncoveredNights = requiredNights.filter((night) => !coveredNights.has(night));
      if (uncoveredNights.length > 0) {
        const coveredCount = requiredNights.length - uncoveredNights.length;
        issues.push({
          severity: "warning",
          code: "missing_accommodation",
          message:
            coveredCount === 0
              ? `No hotel/accommodation segment covers the ${requiredNights.length}-night (${Math.round(stayHours)}-hour) stay between "${arr.title}" and "${dep.title}" (uncovered nights: ${uncoveredNights.join(", ")}).`
              : `Partial hotel/accommodation coverage during the ${Math.round(stayHours)}-hour stay between "${arr.title}" and "${dep.title}": ${uncoveredNights.length} of ${requiredNights.length} nights lack coverage (${uncoveredNights.join(", ")}).`,
          segmentIndices: [arr.index, dep.index],
          details: {
            gapHours: Math.round(stayHours),
            totalNights: requiredNights.length,
            coveredNightCount: coveredCount,
            uncoveredNightCount: uncoveredNights.length,
            uncoveredNights,
          },
        });
      }
    }
  }

  // 4b. Check hotel check-in/check-out alignment against arriving/departing transport
  // Only run exact cross-segment alignment when BOTH the hotel and transport have resolved UTC instants
  // (never compare a floating local hotel check-in/out time as UTC against a timezone-aware flight).
  for (const hotel of hotels) {
    if (!hotel.startTzResolved || !hotel.endTzResolved) continue;
    if (hotel.startDateOnly || hotel.endDateOnly) continue;

    // Detect if the arriving transport into this stay lands AFTER hotel check-in starts.
    const priorArrival = [...resolvedTransports]
      .reverse()
      .find((t) => t.endMs <= hotel.startMs && t.endMs >= hotel.startMs - 24 * 3_600_000);
    const lateArrival = resolvedTransports.find(
      (t) =>
        t.endMs > hotel.startMs &&
        t.endMs <= hotel.endMs &&
        (t.startMs < hotel.startMs ||
          (!priorArrival &&
            t.endMs <= hotel.startMs + 24 * 3_600_000 &&
            t.startMs < hotel.endMs - 6 * 3_600_000)),
    );
    if (lateArrival) {
      const minutesBeforeArrival = Math.round((lateArrival.endMs - hotel.startMs) / 60_000);
      const hoursBeforeArrival = Math.round((minutesBeforeArrival / 60) * 10) / 10;
      issues.push({
        severity: "warning",
        code: "hotel_checkin_before_arrival",
        message: `Hotel "${hotel.title}" check-in starts ${minutesBeforeArrival >= 60 ? `${hoursBeforeArrival} hours` : `${minutesBeforeArrival} minutes`} before "${lateArrival.title}" arrives — verify check-in time or request a late-arrival hold.`,
        segmentIndices: [lateArrival.index, hotel.index],
        details: { minutesBeforeArrival, hoursBeforeArrival },
      });
    }

    // Find earliest transport departing after hotel check-in
    const departure = resolvedTransports.find(
      (t) => t.startMs >= hotel.startMs && t.startMs <= hotel.endMs + 24 * 3_600_000,
    );
    if (departure) {
      const checkOutAfterDepartureHours = (hotel.endMs - departure.startMs) / 3_600_000;
      if (checkOutAfterDepartureHours >= 6) {
        issues.push({
          severity: "warning",
          code: "hotel_checkout_alignment",
          message: `Hotel "${hotel.title}" check-out is ${Math.round(checkOutAfterDepartureHours)} hours after "${departure.title}" departs — verify checkout date.`,
          segmentIndices: [hotel.index, departure.index],
          details: { hoursAfterDeparture: Math.round(checkOutAfterDepartureHours) },
        });
      }
    }
  }

  const errorCount = issues.filter((x) => x.severity === "error").length;
  const warningCount = issues.filter((x) => x.severity === "warning").length;
  const infoCount = issues.filter((x) => x.severity === "info").length;

  const normalizedTimeline: NormalizedSegment[] = sorted.map((e) => ({
    index: e.index,
    id: e.id,
    type: e.segment.type,
    title: e.title,
    startUtc: e.startTzResolved ? new Date(e.startMs).toISOString() : null,
    endUtc: e.endTzResolved ? new Date(e.endMs).toISOString() : null,
    durationMinutes:
      e.startTzResolved && e.endTzResolved ? Math.round((e.endMs - e.startMs) / 60_000) : null,
    timezoneStatus: e.timezoneStatus,
    ...(!e.startTzResolved ? { startLocal: e.segment.startTime.trim() } : {}),
    ...(!e.endTzResolved ? { endLocal: e.segment.endTime.trim() } : {}),
  }));

  return {
    valid: errorCount === 0,
    summary: {
      totalSegments: segments.length,
      errorCount,
      warningCount,
      infoCount,
    },
    issues,
    normalizedTimeline,
  };
}

// ---- RFC 5545 .ics generation ----------------------------------------------------------------

/** Escape text property values per RFC 5545 Section 3.3.11. */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

const utf8Encoder = new TextEncoder();

/** Fold an iCalendar content line at 75 octets per RFC 5545 Section 3.1. */
export function foldIcsLine(line: string): string {
  if (utf8Encoder.encode(line).length <= 75) return line;
  const chunks: string[] = [];
  let current = "";
  let currentBytes = 0;
  let maxBytes = 75;

  for (const ch of line) {
    const chBytes = utf8Encoder.encode(ch).length;
    if (currentBytes + chBytes > maxBytes) {
      chunks.push(current);
      current = ch;
      currentBytes = chBytes;
      maxBytes = 74; // continuation line starts with a 1-byte space
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current) chunks.push(current);
  return chunks.join("\r\n ");
}

function formatUtcIcs(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

function formatTzIcs(ms: number, tz: string): string {
  const p = getTzParts(ms, tz);
  return `${p.yearStr}${p.monthStr}${p.dayStr}T${p.hourStr}${p.minuteStr}${p.secondStr}`;
}

function getTzOffsetMinutes(ms: number, timeZone: string): number {
  const wholeSecMs = Math.floor(ms / 1000) * 1000;
  const p = getTzParts(wholeSecMs, timeZone);
  const localAsUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((localAsUtcMs - wholeSecMs) / 60_000);
}

function formatIcsOffset(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? "-" : "+";
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `${sign}${hh}${mm}`;
}

/**
 * Build a minimal RFC 5545 Section 3.6.5 VTIMEZONE component for a non-UTC IANA timezone,
 * computing exact UTC offsets at the referenced event timestamps via Intl.DateTimeFormat.
 */
function buildVtimezoneLines(tzid: string, instantsMs: readonly number[]): string[] {
  const sorted = [...instantsMs].sort((a, b) => a - b);
  const out: string[] = ["BEGIN:VTIMEZONE", `TZID:${tzid}`];

  let prevOffset: number | null = null;
  let prevStartLocal = "";

  for (const ms of sorted) {
    const offset = getTzOffsetMinutes(ms, tzid);
    if (prevOffset !== null && offset === prevOffset) continue;

    const startLocal = formatTzIcs(ms, tzid);
    if (prevOffset !== null && startLocal <= prevStartLocal) continue;

    const component = prevOffset !== null && offset > prevOffset ? "DAYLIGHT" : "STANDARD";
    const fromStr = formatIcsOffset(prevOffset ?? offset);
    const toStr = formatIcsOffset(offset);

    out.push(`BEGIN:${component}`);
    out.push(`DTSTART:${startLocal}`);
    out.push(`TZOFFSETFROM:${fromStr}`);
    out.push(`TZOFFSETTO:${toStr}`);
    out.push(`END:${component}`);

    prevOffset = offset;
    prevStartLocal = startLocal;
  }

  out.push("END:VTIMEZONE");
  return out;
}

function formatDateOnlyIcs(iso: string, ms: number): string {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (dateMatch) return `${dateMatch[1]}${dateMatch[2]}${dateMatch[3]}`;
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}

function nextCalendarDayIcs(yyyymmdd: string): string {
  const year = Number(yyyymmdd.slice(0, 4));
  const month = Number(yyyymmdd.slice(4, 6));
  const day = Number(yyyymmdd.slice(6, 8));
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${next.getUTCFullYear()}${pad(next.getUTCMonth() + 1)}${pad(next.getUTCDate())}`;
}

function deterministicUid(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i++) {
    const code = seed.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const hex2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `tk-${hex1}${hex2}@travelkit.dev`;
}

function sanitizeFilename(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug || "itinerary"}.ics`;
}

function sanitizeIcsLineValue(value: string): string {
  return value.replace(/[\r\n\x00-\x1f\x7f]+/g, "").trim();
}

function sanitizeIcsUrl(value: string): string {
  const cleaned = sanitizeIcsLineValue(value);
  if (!cleaned) return "";
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("URL must use http:// or https://");
    }
    return parsed.toString();
  } catch {
    throw new Error(`Invalid event URL "${cleaned}": must be a valid http(s) URL.`);
  }
}

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Convert structured travel itinerary events into a valid RFC 5545 `.ics` calendar string.
 */
export function itineraryToIcs(input: ItineraryToIcsInput): ItineraryToIcsResult {
  if (!input.events.length) {
    throw new Error("events must contain at least one event");
  }

  const calendarName = input.calendarName?.trim() || "TravelKit Itinerary";
  const prodId = sanitizeIcsLineValue(input.prodId ?? "") || "-//TravelKit//Itinerary MCP//EN";

  const parsedEvents = input.events.map((ev, idx) => {
    if (ev.timezone && !isValidIanaTimezone(ev.timezone)) {
      throw new Error(`Event #${idx + 1} ("${ev.summary}") has invalid IANA timezone "${ev.timezone}".`);
    }
    if (ev.startTimezone && !isValidIanaTimezone(ev.startTimezone)) {
      throw new Error(
        `Event #${idx + 1} ("${ev.summary}") has invalid IANA startTimezone "${ev.startTimezone}".`,
      );
    }
    if (ev.endTimezone && !isValidIanaTimezone(ev.endTimezone)) {
      throw new Error(
        `Event #${idx + 1} ("${ev.summary}") has invalid IANA endTimezone "${ev.endTimezone}".`,
      );
    }
    const rawStartTz = ev.startTimezone ?? ev.timezone;
    const rawEndTz = ev.endTimezone ?? ev.timezone;
    const startTrim = ev.startTime.trim();
    const endTrim = ev.endTime.trim();
    const startIsDateOnly = DATE_ONLY_RE.test(startTrim);
    const endIsDateOnly = DATE_ONLY_RE.test(endTrim);
    if (!ev.allDay && startIsDateOnly !== endIsDateOnly) {
      throw new Error(
        `Event #${idx + 1} ("${ev.summary}") mixes a date-only timestamp with a date-time timestamp; use date-only on both for all-day events or include local times on both.`,
      );
    }
    const startMs = parseIsoToUtcMs(ev.startTime, rawStartTz);
    const endMs = parseIsoToUtcMs(ev.endTime, rawEndTz);
    if (!Number.isFinite(startMs)) {
      throw new Error(`Event #${idx + 1} ("${ev.summary}") has invalid startTime "${ev.startTime}".`);
    }
    if (!Number.isFinite(endMs)) {
      throw new Error(`Event #${idx + 1} ("${ev.summary}") has invalid endTime "${ev.endTime}".`);
    }
    const startTzKnown = hasExplicitTimezoneOffset(startTrim) || Boolean(rawStartTz);
    const endTzKnown = hasExplicitTimezoneOffset(endTrim) || Boolean(rawEndTz);
    if (
      !ev.allDay &&
      hasTimeComponent(startTrim) &&
      hasTimeComponent(endTrim) &&
      startTzKnown !== endTzKnown
    ) {
      throw new Error(
        `Event #${idx + 1} ("${ev.summary}") mixes an explicit UTC offset with a bare local timestamp without a timezone; specify UTC offsets on both timestamps, omit offsets on both for RFC 5545 floating local time, or provide an IANA timezone (timezone / startTimezone / endTimezone).`,
      );
    }
    if (endMs < startMs) {
      throw new Error(`Event #${idx + 1} ("${ev.summary}") ends before it starts.`);
    }
    return { ev, idx, startMs, endMs, rawStartTz, rawEndTz };
  });

  // RFC 5545 DTSTAMP: use caller-supplied generatedAt (UTC) when provided, otherwise
  // anchor deterministically to the earliest event start in UTC so repeated calls are reproducible.
  let dtstamp: string;
  let dtstampNote: string;
  if (input.generatedAt !== undefined && input.generatedAt.trim() !== "") {
    const genMs = parseIsoToUtcMs(input.generatedAt);
    if (!Number.isFinite(genMs)) {
      throw new Error(
        `Invalid generatedAt timestamp "${input.generatedAt}": expected an ISO 8601 timestamp (e.g. "2026-07-01T12:00:00Z").`,
      );
    }
    dtstamp = formatUtcIcs(genMs);
    dtstampNote = "RFC 5545 DTSTAMP set from caller-supplied generatedAt in UTC.";
  } else {
    dtstamp = formatUtcIcs(Math.min(...parsedEvents.map((p) => p.startMs)));
    dtstampNote =
      "RFC 5545 DTSTAMP defaulted deterministically to earliest event start in UTC; pass generatedAt (ISO 8601) to set an explicit creation timestamp.";
  }

  // Collect distinct non-UTC TZIDs referenced by VEVENTs so every TZID has a matching VTIMEZONE (RFC 5545 §3.2.19).
  // Supports distinct startTimezone and endTimezone (valid RFC 5545 §3.8.2.2/§3.8.2.4, e.g. cross-timezone flights).
  // If a non-all-day same-timezone event crosses a DST offset transition, or an endpoint lands inside an
  // ambiguous fall-back hour (where local wall-clock time repeats), emit UTC timestamps (Z) per RFC 5545 §3.3.5
  // so every calendar client resolves the exact duration unambiguously.
  const referencedTimezones = new Map<string, number[]>();
  const registerTzInstant = (tz: string, ms: number) => {
    const instants = referencedTimezones.get(tz);
    if (instants) {
      instants.push(ms);
    } else {
      referencedTimezones.set(tz, [ms]);
    }
  };
  const isInFallbackRepeat = (ms: number, tz: string): boolean => {
    const off = getTzOffsetMinutes(ms, tz);
    return (
      getTzOffsetMinutes(ms - 3_600_000, tz) > off ||
      off > getTzOffsetMinutes(ms + 3_600_000, tz)
    );
  };

  const warnings: string[] = [];
  const resolvedEvents = parsedEvents.map(({ ev, idx, startMs, endMs, rawStartTz, rawEndTz }) => {
    const isAllDay =
      ev.allDay ??
      (DATE_ONLY_RE.test(ev.startTime.trim()) && DATE_ONLY_RE.test(ev.endTime.trim()));
    const safeStartTz = !isAllDay && rawStartTz ? sanitizeIcsLineValue(rawStartTz) : "";
    const safeEndTz = !isAllDay && rawEndTz ? sanitizeIcsLineValue(rawEndTz) : "";
    const isFloatingLocal =
      !isAllDay &&
      !safeStartTz &&
      !safeEndTz &&
      !hasExplicitTimezoneOffset(ev.startTime) &&
      !hasExplicitTimezoneOffset(ev.endTime) &&
      hasTimeComponent(ev.startTime) &&
      hasTimeComponent(ev.endTime);
    if (isFloatingLocal) {
      warnings.push(
        `Event #${idx + 1} ("${ev.summary}") omitted both timezone and ISO UTC offset; emitted RFC 5545 floating local time (no trailing 'Z') so it stays at wall-clock time in the viewer's calendar instead of shifting as UTC. Pass an IANA timezone (e.g. "Europe/Istanbul") or offset for fixed global instants.`,
      );
    }
    let effectiveStartTz = safeStartTz && !isUtcTimezone(safeStartTz) ? safeStartTz : null;
    let effectiveEndTz = safeEndTz && !isUtcTimezone(safeEndTz) ? safeEndTz : null;

    if (effectiveStartTz && effectiveStartTz === effectiveEndTz) {
      const startOff = getTzOffsetMinutes(startMs, effectiveStartTz);
      const endOff = getTzOffsetMinutes(endMs, effectiveStartTz);
      const localStart = formatTzIcs(startMs, effectiveStartTz);
      const localEnd = formatTzIcs(endMs, effectiveStartTz);
      const crossesDst = startOff !== endOff;
      const inFallback =
        isInFallbackRepeat(startMs, effectiveStartTz) ||
        isInFallbackRepeat(endMs, effectiveStartTz);
      if (crossesDst || inFallback || (endMs > startMs && localEnd <= localStart)) {
        effectiveStartTz = null;
        effectiveEndTz = null;
      }
    } else {
      if (effectiveStartTz && isInFallbackRepeat(startMs, effectiveStartTz)) {
        effectiveStartTz = null;
      }
      if (effectiveEndTz && isInFallbackRepeat(endMs, effectiveEndTz)) {
        effectiveEndTz = null;
      }
    }

    if (effectiveStartTz) registerTzInstant(effectiveStartTz, startMs);
    if (effectiveEndTz) registerTzInstant(effectiveEndTz, endMs);

    return { ev, idx, startMs, endMs, isAllDay, effectiveStartTz, effectiveEndTz, isFloatingLocal };
  });

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${prodId}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  for (const [tzid, instants] of referencedTimezones) {
    lines.push(...buildVtimezoneLines(tzid, instants));
  }

  // Scope deterministic UIDs to the trip (via explicit tripId or normalized calendarName) so
  // separate trips with generic ids ("flight-1") or identical route summaries never collide,
  // while rescheduling an event within the same trip preserves its UID.
  const normalizedTripId = input.tripId?.trim() ?? "";
  const normalizedCalName = input.calendarName?.trim().toLowerCase() ?? "";
  const tripScope = normalizedTripId
    ? `trip:${normalizedTripId}`
    : normalizedCalName
      ? `cal:${normalizedCalName}`
      : "";

  const identityOccurrences = new Map<string, number>();

  for (const {
    ev,
    startMs,
    endMs,
    isAllDay,
    effectiveStartTz,
    effectiveEndTz,
    isFloatingLocal,
  } of resolvedEvents) {
    if (ev.sequence !== undefined && (!Number.isInteger(ev.sequence) || ev.sequence < 0)) {
      throw new Error(`Event "${ev.summary}" has invalid sequence "${String(ev.sequence)}": must be a non-negative integer.`);
    }
    const explicitUid = sanitizeIcsLineValue(ev.uid ?? "");
    let uid: string;
    if (explicitUid) {
      uid = explicitUid;
    } else {
      // Derive deterministic UID from trip scope + stable event identity (NEVER time-of-day) so
      // rescheduling an event preserves its UID and calendar re-imports update in place, while
      // separate trips with distinct tripId/calendarName (or untitled trips on different dates) get distinct UIDs.
      const trimmedId = ev.id?.trim() ?? "";
      const trimmedConf = ev.confirmationCode?.trim() ?? "";
      let stableBase: string;
      if (trimmedId) {
        stableBase = tripScope ? `${tripScope}|id|${trimmedId}` : `id|${trimmedId}`;
      } else if (trimmedConf) {
        stableBase = `${tripScope ? `${tripScope}|` : ""}event|${ev.type ?? ""}|${trimmedConf}|${ev.summary.trim()}|${ev.location?.trim() ?? ""}`;
      } else if (tripScope) {
        stableBase = `${tripScope}|event|${ev.type ?? ""}|${ev.summary.trim()}|${ev.location?.trim() ?? ""}`;
      } else {
        const startDateKey = formatDateOnlyIcs(ev.startTime, startMs);
        stableBase = `date:${startDateKey}|event|${ev.type ?? ""}|${ev.summary.trim()}|${ev.location?.trim() ?? ""}`;
      }
      const occ = identityOccurrences.get(stableBase) ?? 0;
      identityOccurrences.set(stableBase, occ + 1);
      uid = deterministicUid(occ === 0 ? stableBase : `${stableBase}#${occ}`);
    }

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${dtstamp}`);
    if (ev.sequence !== undefined) {
      lines.push(`SEQUENCE:${ev.sequence}`);
    }

    if (isAllDay) {
      const startDate = formatDateOnlyIcs(ev.startTime, startMs);
      const rawEndDate = formatDateOnlyIcs(ev.endTime, endMs);
      // RFC 5545 §3.6.1: DTEND is non-inclusive and must be strictly later than DTSTART.
      const endDate = rawEndDate <= startDate ? nextCalendarDayIcs(startDate) : rawEndDate;
      lines.push(`DTSTART;VALUE=DATE:${startDate}`);
      lines.push(`DTEND;VALUE=DATE:${endDate}`);
    } else if (isFloatingLocal) {
      const floatStart = formatFloatingIcs(ev.startTime) ?? formatUtcIcs(startMs).replace(/Z$/, "");
      const floatEnd = formatFloatingIcs(ev.endTime) ?? formatUtcIcs(endMs).replace(/Z$/, "");
      lines.push(`DTSTART:${floatStart}`);
      lines.push(`DTEND:${floatEnd}`);
    } else {
      lines.push(
        effectiveStartTz
          ? `DTSTART;TZID=${effectiveStartTz}:${formatTzIcs(startMs, effectiveStartTz)}`
          : `DTSTART:${formatUtcIcs(startMs)}`,
      );
      lines.push(
        effectiveEndTz
          ? `DTEND;TZID=${effectiveEndTz}:${formatTzIcs(endMs, effectiveEndTz)}`
          : `DTEND:${formatUtcIcs(endMs)}`,
      );
    }

    lines.push(`SUMMARY:${escapeIcsText(ev.summary)}`);

    if (ev.location) {
      lines.push(`LOCATION:${escapeIcsText(ev.location)}`);
    }

    const descParts: string[] = [];
    if (ev.description) descParts.push(ev.description);
    if (ev.confirmationCode) descParts.push(`Confirmation: ${ev.confirmationCode}`);
    if (descParts.length > 0) {
      lines.push(`DESCRIPTION:${escapeIcsText(descParts.join("\n"))}`);
    }

    if (ev.type) {
      lines.push(`CATEGORIES:${escapeIcsText(ev.type.toUpperCase())}`);
    }
    if (ev.url) {
      const safeUrl = sanitizeIcsUrl(ev.url);
      if (safeUrl) lines.push(`URL:${safeUrl}`);
    }
    const safeStatus = sanitizeIcsLineValue(ev.status ?? "CONFIRMED") || "CONFIRMED";
    lines.push(`STATUS:${safeStatus}`);
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");

  const ics = `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
  return {
    ics,
    eventCount: parsedEvents.length,
    byteLength: utf8Encoder.encode(ics).length,
    filename: sanitizeFilename(calendarName),
    dtstamp,
    dtstampNote,
    warnings,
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
