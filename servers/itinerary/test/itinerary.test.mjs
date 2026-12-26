import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  ERROR,
  createMcpHandler,
  escapeIcsText,
  foldIcsLine,
  itineraryToIcs,
  parseIsoToUtcMs,
  validateItinerary,
} from "../dist/index.js";

const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "test", version: "0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

test("validate_itinerary accepts a clean multi-segment trip with hotel alignment", () => {
  const result = validateItinerary([
    {
      type: "flight",
      title: "TK1985 IST-LHR",
      originCode: "IST",
      destinationCode: "LHR",
      startTime: "2026-07-10T09:00:00",
      startTimezone: "Europe/Istanbul",
      endTime: "2026-07-10T11:10:00",
      endTimezone: "Europe/London",
    },
    {
      type: "hotel",
      title: "London Paddington Hotel",
      startTime: "2026-07-10T15:00:00",
      endTime: "2026-07-12T11:00:00",
      startTimezone: "Europe/London",
      endTimezone: "Europe/London",
      location: "London, UK",
    },
    {
      type: "flight",
      title: "TK1986 LHR-IST",
      originCode: "LHR",
      destinationCode: "IST",
      startTime: "2026-07-12T16:30:00",
      startTimezone: "Europe/London",
      endTime: "2026-07-12T22:25:00",
      endTimezone: "Europe/Istanbul",
    },
  ]);

  assert.equal(result.valid, true);
  assert.equal(result.summary.errorCount, 0);
  assert.equal(result.summary.warningCount, 0);
  assert.equal(result.normalizedTimeline.length, 3);
});

test("validate_itinerary detects tight domestic (<45m), international (<90m), and same-metro airport changes (<180m)", () => {
  // Tight domestic connection (35m at IST: ESB -> IST -> AYT)
  const domestic = validateItinerary([
    {
      type: "flight",
      originCode: "ESB",
      destinationCode: "IST",
      startTime: "2026-07-10T08:00:00+03:00",
      endTime: "2026-07-10T09:10:00+03:00",
    },
    {
      type: "flight",
      originCode: "IST",
      destinationCode: "AYT",
      startTime: "2026-07-10T09:45:00+03:00",
      endTime: "2026-07-10T11:00:00+03:00",
    },
  ]);
  assert.ok(domestic.issues.some((i) => i.code === "tight_connection" && i.details?.recommendedMinMinutes === 45));

  // Tight international connection (65m at LHR: IST -> LHR -> JFK)
  const intl = validateItinerary([
    {
      type: "flight",
      originCode: "IST",
      destinationCode: "LHR",
      startTime: "2026-07-10T07:00:00+03:00",
      endTime: "2026-07-10T09:00:00+01:00",
    },
    {
      type: "flight",
      originCode: "LHR",
      destinationCode: "JFK",
      startTime: "2026-07-10T10:05:00+01:00",
      endTime: "2026-07-10T13:00:00-04:00",
    },
  ]);
  assert.ok(intl.issues.some((i) => i.code === "tight_connection" && i.details?.recommendedMinMinutes === 90));

  // Same-metro airport change LHR -> LGW with 120m (< 180m)
  const metroChange = validateItinerary([
    {
      type: "flight",
      originCode: "IST",
      destinationCode: "LHR",
      startTime: "2026-07-10T07:00:00+03:00",
      endTime: "2026-07-10T09:00:00+01:00",
    },
    {
      type: "flight",
      originCode: "LGW",
      destinationCode: "BCN",
      startTime: "2026-07-10T11:00:00+01:00",
      endTime: "2026-07-10T14:15:00+02:00",
    },
  ]);
  assert.ok(
    metroChange.issues.some(
      (i) => i.code === "airport_change_tight_connection" && i.details?.metro === "LON",
    ),
  );
});

test("validate_itinerary detects impossible overlaps, out-of-order segments, and missing hotel coverage", () => {
  const res = validateItinerary([
    {
      type: "flight",
      title: "Second flight listed first",
      originCode: "LHR",
      destinationCode: "JFK",
      startTime: "2026-07-12T10:00:00Z",
      endTime: "2026-07-12T18:00:00Z",
    },
    {
      type: "flight",
      title: "First flight",
      originCode: "IST",
      destinationCode: "LHR",
      startTime: "2026-07-10T06:00:00Z",
      endTime: "2026-07-10T10:00:00Z",
    },
    {
      type: "train",
      title: "Overlapping Heathrow Express",
      startTime: "2026-07-10T09:30:00Z",
      endTime: "2026-07-10T10:15:00Z",
    },
  ]);

  assert.equal(res.valid, false);
  assert.ok(res.issues.some((i) => i.code === "out_of_order"));
  assert.ok(res.issues.some((i) => i.code === "impossible_overlap"));
  assert.ok(res.issues.some((i) => i.code === "missing_accommodation"));
});

test("itinerary_to_ics produces valid RFC 5545 .ics with CRLF, escaping, folding, UTC & TZID", () => {
  const result = itineraryToIcs({
    calendarName: "Istanbul & London; Trip, 2026",
    events: [
      {
        type: "flight",
        summary: "TK1985 Istanbul -> London (Terminal 2; Gate A, B)",
        startTime: "2026-07-10T06:00:00Z",
        endTime: "2026-07-10T10:10:00Z",
        location: "Istanbul Airport (IST), Turkey",
        description: "Seat 12A\nCheck-in opens 3h before departure.",
        confirmationCode: "ABC123",
      },
      {
        type: "hotel",
        summary: "Paddington Grand Hotel",
        startTime: "2026-07-10T15:00:00",
        endTime: "2026-07-12T11:00:00",
        timezone: "Europe/London",
        location: "London, United Kingdom",
      },
    ],
  });

  assert.equal(result.eventCount, 2);
  assert.ok(result.ics.startsWith("BEGIN:VCALENDAR\r\n"));
  assert.ok(result.ics.endsWith("END:VCALENDAR\r\n"));
  assert.ok(!/(?<!\r)\n/.test(result.ics), "must use CRLF line endings everywhere");
  assert.ok(result.ics.includes("DTSTART:20260710T060000Z\r\n"));
  assert.ok(result.ics.includes("DTSTART;TZID=Europe/London:20260710T150000\r\n"));
  const unfolded = result.ics.replace(/\r\n /g, "");
  assert.ok(unfolded.includes("Confirmation: ABC123"));
  assert.ok(unfolded.includes("\\;"));
  assert.ok(unfolded.includes("\\,"));
  assert.equal(escapeIcsText("a;b,c\\d\ne"), "a\\;b\\,c\\\\d\\ne");

  // Verify every folded physical line is <= 75 UTF-8 octets
  const encoder = new TextEncoder();
  for (const line of result.ics.split("\r\n")) {
    assert.ok(encoder.encode(line).length <= 75, `line exceeds 75 octets: ${line}`);
  }
  assert.ok(foldIcsLine("SUMMARY:" + "x".repeat(120)).includes("\r\n "));
  assert.equal(parseIsoToUtcMs("2026-07-10T09:00:00", "Europe/Istanbul"), Date.UTC(2026, 6, 10, 6, 0, 0));
});

test("itinerary_to_ics emits RFC 5545 VTIMEZONE for every non-UTC TZID and Z for UTC/Etc/UTC", () => {
  const result = itineraryToIcs({
    calendarName: "Timezone Compliance Trip",
    events: [
      {
        summary: "UTC flight",
        startTime: "2026-07-10T06:00:00",
        endTime: "2026-07-10T08:00:00",
        timezone: "UTC",
      },
      {
        summary: "Etc/UTC transfer",
        startTime: "2026-07-10T09:00:00",
        endTime: "2026-07-10T10:00:00",
        timezone: "Etc/UTC",
      },
      {
        summary: "London Summer Hotel",
        startTime: "2026-07-10T15:00:00",
        endTime: "2026-07-12T11:00:00",
        timezone: "Europe/London",
      },
      {
        summary: "London Winter Meeting",
        startTime: "2026-01-15T09:00:00",
        endTime: "2026-01-15T10:30:00",
        timezone: "Europe/London",
      },
      {
        summary: "Mumbai Dinner",
        startTime: "2026-07-13T19:00:00",
        endTime: "2026-07-13T21:00:00",
        timezone: "Asia/Kolkata",
      },
      {
        summary: "New York Winter Flight",
        startTime: "2026-01-20T08:00:00",
        endTime: "2026-01-20T11:00:00",
        timezone: "America/New_York",
      },
      {
        summary: "All-Day Event Ignoring Timezone",
        startTime: "2026-07-14",
        endTime: "2026-07-15",
        timezone: "Pacific/Auckland",
        allDay: true,
      },
    ],
  });

  const unfolded = result.ics.replace(/\r\n /g, "");

  // UTC and Etc/UTC must emit Z without TZID or VTIMEZONE
  assert.ok(unfolded.includes("DTSTART:20260710T060000Z\r\n"));
  assert.ok(unfolded.includes("DTEND:20260710T080000Z\r\n"));
  assert.ok(unfolded.includes("DTSTART:20260710T090000Z\r\n"));
  assert.ok(unfolded.includes("DTEND:20260710T100000Z\r\n"));
  assert.doesNotMatch(unfolded, /TZID=(UTC|Etc\/UTC)/i);

  // All-day event must use VALUE=DATE and not emit an unreferenced VTIMEZONE
  assert.ok(unfolded.includes("DTSTART;VALUE=DATE:20260714\r\n"));
  assert.ok(unfolded.includes("DTEND;VALUE=DATE:20260715\r\n"));
  assert.ok(!unfolded.includes("TZID:Pacific/Auckland"));

  // RFC 5545 §3.6.1: same-day all-day events must advance non-inclusive DTEND to the next calendar day
  const sameDay = itineraryToIcs({
    events: [
      {
        summary: "Single-Day Conference",
        startTime: "2026-12-31",
        endTime: "2026-12-31",
        allDay: true,
      },
    ],
  });
  assert.ok(sameDay.ics.includes("DTSTART;VALUE=DATE:20261231\r\n"));
  assert.ok(sameDay.ics.includes("DTEND;VALUE=DATE:20270101\r\n"));

  // Extract all VTIMEZONE blocks and map TZID -> block text
  const vtzBlocks = new Map();
  for (const match of unfolded.matchAll(/BEGIN:VTIMEZONE\r\n([\s\S]*?)END:VTIMEZONE\r\n/g)) {
    const body = match[1];
    const tzidMatch = /^TZID:([^\r\n]+)$/m.exec(body);
    assert.ok(tzidMatch, "VTIMEZONE must contain TZID");
    const tzid = tzidMatch[1];
    assert.ok(!vtzBlocks.has(tzid), `duplicate VTIMEZONE emitted for ${tzid}`);
    assert.match(body, /^BEGIN:STANDARD\r\n/m, `VTIMEZONE ${tzid} must have STANDARD component`);
    assert.match(body, /^DTSTART:\d{8}T\d{6}\r\n/m, `VTIMEZONE ${tzid} must have local DTSTART`);
    assert.match(body, /^TZOFFSETFROM:[+-]\d{4}\r\n/m, `VTIMEZONE ${tzid} must have TZOFFSETFROM`);
    assert.match(body, /^TZOFFSETTO:[+-]\d{4}\r\n/m, `VTIMEZONE ${tzid} must have TZOFFSETTO`);
    assert.match(body, /^END:STANDARD\r\n/m, `VTIMEZONE ${tzid} must close STANDARD`);
    vtzBlocks.set(tzid, body);
  }

  // Every TZID referenced in VEVENT must have a matching VTIMEZONE
  const referencedTzids = new Set();
  for (const match of unfolded.matchAll(/^DT(?:START|END);TZID=([^:;]+):/gm)) {
    referencedTzids.add(match[1]);
  }
  assert.deepEqual(
    [...referencedTzids].sort(),
    ["America/New_York", "Asia/Kolkata", "Europe/London"],
  );
  for (const tzid of referencedTzids) {
    assert.ok(vtzBlocks.has(tzid), `missing VTIMEZONE for referenced TZID=${tzid}`);
  }

  // Verify exact computed UTC offsets
  assert.ok(vtzBlocks.get("Asia/Kolkata").includes("TZOFFSETFROM:+0530\r\nTZOFFSETTO:+0530\r\n"));
  assert.ok(vtzBlocks.get("America/New_York").includes("TZOFFSETFROM:-0500\r\nTZOFFSETTO:-0500\r\n"));
  // Europe/London covers both winter (+0000) and summer (+0100) observances
  const london = vtzBlocks.get("Europe/London");
  assert.ok(london.includes("TZOFFSETTO:+0000\r\n"));
  assert.ok(london.includes("TZOFFSETTO:+0100\r\n"));
});

test("parseIsoToUtcMs rejects nonexistent calendar dates instead of silently rolling over", () => {
  assert.ok(Number.isNaN(parseIsoToUtcMs("2026-02-30T10:00:00")));
  assert.ok(Number.isNaN(parseIsoToUtcMs("2026-02-30T10:00:00", "Europe/Istanbul")));
  assert.ok(Number.isNaN(parseIsoToUtcMs("2026-02-31T10:00:00Z")));
  assert.ok(Number.isNaN(parseIsoToUtcMs("2026-02-29T10:00:00Z")));
  assert.ok(Number.isNaN(parseIsoToUtcMs("2026-04-31T12:00:00+02:00")));
  assert.ok(Number.isNaN(parseIsoToUtcMs("2026-02-30")));

  // Valid leap day (2028) still parses cleanly
  assert.equal(parseIsoToUtcMs("2028-02-29T10:00:00Z"), Date.UTC(2028, 1, 29, 10, 0, 0));

  const invalidSeg = validateItinerary([
    {
      type: "flight",
      startTime: "2026-02-30T10:00:00",
      endTime: "2026-02-30T12:00:00",
    },
  ]);
  assert.equal(invalidSeg.valid, false);
  assert.ok(invalidSeg.issues.some((i) => i.code === "invalid_timestamp"));

  assert.throws(
    () =>
      itineraryToIcs({
        events: [
          {
            summary: "Impossible Feb 31 flight",
            startTime: "2026-02-31T10:00:00Z",
            endTime: "2026-02-31T12:00:00Z",
          },
        ],
      }),
    /invalid startTime/,
  );
});

test("MCP handler and stdio binary work end to end", async () => {
  const handle = createMcpHandler();
  const listRes = handle({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } });
  assert.deepEqual(
    listRes.result.tools.map((t) => t.name),
    ["validate_itinerary", "itinerary_to_ics"],
  );
  assert.ok(listRes.result.tools.every((t) => t.annotations.readOnlyHint === true));

  const bin = fileURLToPath(new URL("../dist/bin.js", import.meta.url));
  const responses = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [bin], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) return reject(new Error(`exit ${code}`));
      resolve(out.split("\n").filter(Boolean).map((l) => JSON.parse(l)));
    });
    child.stdin.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          _meta: META,
          name: "itinerary_to_ics",
          arguments: {
            calendarName: "Quick Trip",
            events: [
              {
                type: "flight",
                summary: "IST -> LHR",
                startTime: "2026-07-10T06:00:00Z",
                endTime: "2026-07-10T10:00:00Z",
              },
            ],
          },
        },
      })}\n`,
    );
    child.stdin.end();
  });

  assert.equal(responses.length, 1);
  assert.equal(responses[0].result.isError, false);
  assert.ok(responses[0].result.structuredContent.ics.includes("BEGIN:VCALENDAR"));
});

test("itinerary_to_ics treats date-only inputs as all-day VALUE=DATE events and uses version-agnostic PRODID", () => {
  const result = itineraryToIcs({
    calendarName: "Date Only Events",
    events: [
      {
        summary: "Single-day Conference",
        startTime: "2026-09-10",
        endTime: "2026-09-10",
      },
      {
        summary: "Multi-day Stay",
        startTime: "2026-09-10",
        endTime: "2026-09-13",
      },
    ],
  });

  assert.ok(result.ics.includes("PRODID:-//TravelKit//Itinerary MCP//EN\r\n"));
  assert.ok(result.ics.includes("DTSTART;VALUE=DATE:20260910\r\nDTEND;VALUE=DATE:20260911\r\n"));
  assert.ok(result.ics.includes("DTSTART;VALUE=DATE:20260910\r\nDTEND;VALUE=DATE:20260913\r\n"));
});

test("validate_itinerary escalates impossible cross-airport transfers (<60m) to error and flags hotel check-in before arrival", () => {
  // IST -> SAW with 35m gap -> error (valid: false)
  const istSaw35 = validateItinerary([
    {
      type: "flight",
      originCode: "LHR",
      destinationCode: "IST",
      startTime: "2026-07-10T06:00:00Z",
      endTime: "2026-07-10T10:00:00Z",
    },
    {
      type: "flight",
      originCode: "SAW",
      destinationCode: "AYT",
      startTime: "2026-07-10T10:35:00Z",
      endTime: "2026-07-10T11:50:00Z",
    },
  ]);
  assert.equal(istSaw35.valid, false);
  const istIssue = istSaw35.issues.find((i) => i.code === "airport_change_tight_connection");
  assert.ok(istIssue);
  assert.equal(istIssue.severity, "error");

  // LHR -> LGW with 40m gap -> error (valid: false)
  const lhrLgw40 = validateItinerary([
    {
      type: "flight",
      originCode: "IST",
      destinationCode: "LHR",
      startTime: "2026-07-10T06:00:00Z",
      endTime: "2026-07-10T10:00:00Z",
    },
    {
      type: "flight",
      originCode: "LGW",
      destinationCode: "BCN",
      startTime: "2026-07-10T10:40:00Z",
      endTime: "2026-07-10T12:50:00Z",
    },
  ]);
  assert.equal(lhrLgw40.valid, false);
  assert.equal(
    lhrLgw40.issues.find((i) => i.code === "airport_change_tight_connection")?.severity,
    "error",
  );

  // LHR -> LGW with 120m gap remains warning (valid: true)
  const lhrLgw120 = validateItinerary([
    {
      type: "flight",
      originCode: "IST",
      destinationCode: "LHR",
      startTime: "2026-07-10T06:00:00Z",
      endTime: "2026-07-10T10:00:00Z",
    },
    {
      type: "flight",
      originCode: "LGW",
      destinationCode: "BCN",
      startTime: "2026-07-10T12:00:00Z",
      endTime: "2026-07-10T14:10:00Z",
    },
  ]);
  assert.equal(lhrLgw120.valid, true);
  assert.equal(
    lhrLgw120.issues.find((i) => i.code === "airport_change_tight_connection")?.severity,
    "warning",
  );

  // Hotel check-in (15:00) before flight lands (18:00, 3h before arrival) -> warning hotel_checkin_before_arrival
  const earlyCheckin = validateItinerary([
    {
      type: "flight",
      title: "TK1985 IST-LHR",
      originCode: "IST",
      destinationCode: "LHR",
      startTime: "2026-07-10T14:00:00Z",
      endTime: "2026-07-10T18:00:00Z",
    },
    {
      type: "hotel",
      title: "London Hotel",
      startTime: "2026-07-10T15:00:00Z",
      endTime: "2026-07-12T11:00:00Z",
    },
  ]);
  assert.equal(earlyCheckin.valid, true);
  const checkinIssue = earlyCheckin.issues.find((i) => i.code === "hotel_checkin_before_arrival");
  assert.ok(checkinIssue, "expected hotel_checkin_before_arrival warning");
  assert.equal(checkinIssue.severity, "warning");
  assert.equal(checkinIssue.details?.minutesBeforeArrival, 180);
});

test("itinerary_to_ics supports optional generatedAt DTSTAMP, outputSchema, case-insensitive enums, and strict JSON-RPC id", () => {
  const customStamp = itineraryToIcs({
    generatedAt: "2026-07-01T12:34:56Z",
    events: [
      {
        type: "flight",
        summary: "IST-LHR",
        startTime: "2026-07-10T06:00:00Z",
        endTime: "2026-07-10T10:00:00Z",
      },
    ],
  });
  assert.equal(customStamp.dtstamp, "20260701T123456Z");
  assert.ok(customStamp.ics.includes("DTSTAMP:20260701T123456Z\r\n"));
  assert.match(customStamp.dtstampNote, /generatedAt/);

  const defaultStamp = itineraryToIcs({
    events: [
      {
        summary: "IST-LHR",
        startTime: "2026-07-10T06:00:00Z",
        endTime: "2026-07-10T10:00:00Z",
      },
    ],
  });
  assert.equal(defaultStamp.dtstamp, "20260710T060000Z");
  assert.match(defaultStamp.dtstampNote, /deterministic/i);

  const handle = createMcpHandler();
  const listRes = handle({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } });
  for (const tool of listRes.result.tools) {
    assert.equal(tool.outputSchema?.type, "object", `missing outputSchema on ${tool.name}`);
  }

  // Case-insensitive enum inputs
  const ciValidate = handle({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      _meta: META,
      name: "validate_itinerary",
      arguments: {
        segments: [
          {
            type: "FLIGHT",
            startTime: "2026-07-10T06:00:00Z",
            endTime: "2026-07-10T10:00:00Z",
          },
        ],
      },
    },
  });
  assert.equal(ciValidate.result.isError, false);
  assert.equal(ciValidate.result.structuredContent.valid, true);

  const ciIcs = handle({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: {
      _meta: META,
      name: "itinerary_to_ics",
      arguments: {
        events: [
          {
            type: "Hotel",
            status: "tentative",
            summary: "Test Stay",
            startTime: "2026-07-10T15:00:00Z",
            endTime: "2026-07-11T11:00:00Z",
          },
        ],
      },
    },
  });
  assert.equal(ciIcs.result.isError, false);
  assert.ok(ciIcs.result.structuredContent.ics.includes("STATUS:TENTATIVE\r\n"));

  for (const badId of [{ bad: true }, true, [], Number.NaN]) {
    const res = handle({ jsonrpc: "2.0", id: badId, method: "ping" });
    assert.equal(res.id, null);
    assert.equal(res.error.code, ERROR.invalidRequest);
    assert.match(res.error.message, /"id"/);
  }
});

test("itinerary_to_ics emits unambiguous UTC timestamps across winter DST fall-back so DTEND is never before DTSTART", () => {
  // Europe/Berlin falls back on 2026-10-25 from 03:00+02:00 to 02:00+01:00.
  // 02:30+02:00 (00:30Z) -> 02:15+01:00 (01:15Z) is a valid 45-minute event whose local wall-clock end looks earlier than start.
  const res = itineraryToIcs({
    calendarName: "DST Fallback Test",
    events: [
      {
        summary: "Overnight train across fall-back",
        startTime: "2026-10-25T02:30:00+02:00",
        endTime: "2026-10-25T02:15:00+01:00",
        timezone: "Europe/Berlin",
      },
    ],
  });
  assert.ok(res.ics.includes("DTSTART:20261025T003000Z\r\n"), `Expected UTC DTSTART, got:\n${res.ics}`);
  assert.ok(res.ics.includes("DTEND:20261025T011500Z\r\n"), `Expected UTC DTEND, got:\n${res.ics}`);
  assert.ok(!res.ics.includes("DTEND;TZID=Europe/Berlin:20261025T021500"), "Must not emit inverted local wall-clock DTEND");
});

test("validateItinerary infers airport IANA timezones for timezone-less NRT->LAX flight instead of false negative_duration", () => {
  const res = validateItinerary([
    {
      type: "flight",
      title: "NRT to LAX",
      originCode: "NRT",
      destinationCode: "LAX",
      startTime: "2026-07-10T17:00:00",
      endTime: "2026-07-10T11:00:00",
    },
  ]);
  assert.equal(res.valid, true, `Expected valid NRT->LAX flight, got issues: ${JSON.stringify(res.issues)}`);
  assert.equal(res.summary.errorCount, 0);
  assert.ok(res.normalizedTimeline[0].durationMinutes > 500, "Expected ~10h positive flight duration");
  assert.ok(res.issues.some((i) => i.code === "inferred_timezone" && i.severity === "warning"));
});

test("itinerary_to_ics emits RFC 5545 floating local time (no Z) with warning when neither timezone nor offset is given", () => {
  const res = itineraryToIcs({
    calendarName: "Istanbul Dinner",
    events: [
      {
        summary: "Dinner in Karakoy",
        startTime: "2026-07-10T19:00:00",
        endTime: "2026-07-10T21:00:00",
      },
    ],
  });
  assert.ok(res.ics.includes("DTSTART:20260710T190000\r\n"), `Expected floating local DTSTART, got:\n${res.ics}`);
  assert.ok(res.ics.includes("DTEND:20260710T210000\r\n"), `Expected floating local DTEND, got:\n${res.ics}`);
  assert.ok(!res.ics.includes("DTSTART:20260710T190000Z"), "Must NOT silently emit UTC Z for timezone-less local dinner");
  assert.ok(res.warnings.length > 0, "Expected explicit floating-time warning");
});
