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

test("validateItinerary handles unknown airport IATA codes without borrowing origin timezone, assuming UTC, or emitting false negative_duration", () => {
  // Known origin NRT (+09:00) -> Unknown destination ANC (-08:00), local arrival clock earlier than departure clock
  const nrtToAnc = validateItinerary([
    {
      type: "flight",
      title: "NRT to Anchorage",
      originCode: "NRT",
      destinationCode: "ANC",
      startTime: "2026-07-10T17:00:00",
      endTime: "2026-07-10T11:00:00",
    },
  ]);
  assert.equal(nrtToAnc.valid, true, `Must not emit false negative_duration, got: ${JSON.stringify(nrtToAnc.issues)}`);
  assert.equal(nrtToAnc.summary.errorCount, 0);
  assert.ok(
    nrtToAnc.issues.some((i) => i.code === "unknown_airport_timezone" && i.details?.airportCode === "ANC"),
    "Expected explicit unknown_airport_timezone warning for ANC",
  );
  assert.equal(nrtToAnc.normalizedTimeline[0].startUtc, "2026-07-10T08:00:00.000Z");
  assert.equal(nrtToAnc.normalizedTimeline[0].endUtc, null);
  assert.equal(nrtToAnc.normalizedTimeline[0].durationMinutes, null);
  assert.equal(nrtToAnc.normalizedTimeline[0].timezoneStatus, "unknown");
  assert.equal(nrtToAnc.normalizedTimeline[0].endLocal, "2026-07-10T11:00:00");

  // Unknown origin DPS -> Known destination NRT: must NOT parse DPS as UTC and trigger false negative_duration
  const dpsToNrt = validateItinerary([
    {
      type: "flight",
      title: "Bali to Tokyo",
      originCode: "DPS",
      destinationCode: "NRT",
      startTime: "2026-07-10T01:00:00",
      endTime: "2026-07-10T09:00:00",
    },
  ]);
  assert.equal(dpsToNrt.valid, true);
  assert.ok(
    dpsToNrt.issues.some((i) => i.code === "unknown_airport_timezone" && i.details?.airportCode === "DPS"),
  );
  assert.equal(dpsToNrt.normalizedTimeline[0].startUtc, null);
  assert.equal(dpsToNrt.normalizedTimeline[0].endUtc, "2026-07-10T00:00:00.000Z");
  assert.equal(dpsToNrt.normalizedTimeline[0].durationMinutes, null);
  assert.equal(dpsToNrt.normalizedTimeline[0].timezoneStatus, "unknown");

  // Truly impossible negative duration (>26h backwards even across Earth's max TZ spread) is still an error
  const impossibleUnknown = validateItinerary([
    {
      type: "flight",
      originCode: "DPS",
      destinationCode: "ANC",
      startTime: "2026-07-12T10:00:00",
      endTime: "2026-07-10T10:00:00",
    },
  ]);
  assert.equal(impossibleUnknown.valid, false);
  assert.ok(impossibleUnknown.issues.some((i) => i.code === "negative_duration"));
});

test("validateItinerary treats timezone-less hotels as floating local time instead of UTC (no false LA/Tokyo alignment warnings)", () => {
  // Los Angeles trip: IST->LAX arrives 16:45-07:00 (23:45Z); hotel check-in 18:00 local (no timezone)
  // Previously parsed as 18:00Z -> false hotel_checkin_before_arrival (5.8h before arrival)!
  const laTrip = validateItinerary([
    {
      type: "flight",
      title: "TK9 IST-LAX",
      originCode: "IST",
      destinationCode: "LAX",
      startTime: "2026-07-10T13:00:00",
      endTime: "2026-07-10T16:45:00",
    },
    {
      type: "hotel",
      title: "Beverly Hills Hotel",
      location: "Los Angeles, CA",
      startTime: "2026-07-10T18:00:00",
      endTime: "2026-07-13T11:00:00",
    },
    {
      type: "flight",
      title: "TK10 LAX-IST",
      originCode: "LAX",
      destinationCode: "IST",
      startTime: "2026-07-13T18:30:00",
      endTime: "2026-07-14T17:30:00",
    },
  ]);
  assert.equal(laTrip.valid, true);
  assert.ok(!laTrip.issues.some((i) => i.code === "hotel_checkin_before_arrival"), "Must NOT misinterpret LA hotel 18:00 as 18:00Z");
  assert.ok(!laTrip.issues.some((i) => i.code === "hotel_checkout_alignment"));
  assert.ok(!laTrip.issues.some((i) => i.code === "missing_accommodation"), "Floating hotel still covers the overnight stay");
  assert.ok(laTrip.issues.some((i) => i.code === "missing_timezone" && i.segmentIndices.includes(1)));
  const laHotel = laTrip.normalizedTimeline.find((s) => s.type === "hotel");
  assert.equal(laHotel?.startUtc, null);
  assert.equal(laHotel?.endUtc, null);
  assert.equal(laHotel?.durationMinutes, null);
  assert.equal(laHotel?.timezoneStatus, "unknown");
  assert.equal(laHotel?.startLocal, "2026-07-10T18:00:00");
  assert.equal(laHotel?.endLocal, "2026-07-13T11:00:00");

  // Tokyo trip: hotel check-out 11:00 local (no tz), flight departs 14:00+09:00 (05:00Z)
  // Previously parsed as 11:00Z -> false hotel_checkout_alignment (6h after departure)!
  const tokyoTrip = validateItinerary([
    {
      type: "flight",
      originCode: "IST",
      destinationCode: "NRT",
      startTime: "2026-07-10T02:00:00+03:00",
      endTime: "2026-07-10T19:20:00+09:00",
    },
    {
      type: "hotel",
      title: "Shinjuku Grand Hotel",
      startTime: "2026-07-10T21:00:00",
      endTime: "2026-07-13T11:00:00",
    },
    {
      type: "flight",
      originCode: "NRT",
      destinationCode: "IST",
      startTime: "2026-07-13T14:00:00+09:00",
      endTime: "2026-07-13T20:30:00+03:00",
    },
  ]);
  assert.equal(tokyoTrip.valid, true);
  assert.ok(!tokyoTrip.issues.some((i) => i.code === "hotel_checkout_alignment"));
  assert.ok(!tokyoTrip.issues.some((i) => i.code === "missing_accommodation"));
  assert.ok(tokyoTrip.issues.some((i) => i.code === "missing_timezone" && i.segmentIndices.includes(1)));

  // Date-only hotel must NOT be treated as 00:00:00Z (no false hotel_checkin_before_arrival),
  // but reversed hotel dates still fail with negative_duration
  const dateOnlyHotel = validateItinerary([
    {
      type: "flight",
      originCode: "IST",
      destinationCode: "NRT",
      startTime: "2026-07-10T02:00:00+03:00",
      endTime: "2026-07-10T19:20:00+09:00",
    },
    {
      type: "hotel",
      title: "Tokyo Date-Only Hotel",
      startTime: "2026-07-10",
      endTime: "2026-07-13",
    },
  ]);
  assert.equal(dateOnlyHotel.valid, true);
  assert.ok(!dateOnlyHotel.issues.some((i) => i.code === "hotel_checkin_before_arrival"));
  assert.ok(dateOnlyHotel.issues.some((i) => i.code === "missing_timezone"));

  const reversedHotel = validateItinerary([
    {
      type: "hotel",
      title: "Reversed Stay",
      startTime: "2026-07-13T15:00:00",
      endTime: "2026-07-10T11:00:00",
    },
  ]);
  assert.equal(reversedHotel.valid, false);
  assert.ok(reversedHotel.issues.some((i) => i.code === "negative_duration"));

  // Hotel with only endTimezone inherits it for startTime too (same property)
  const endTzHotel = validateItinerary([
    {
      type: "hotel",
      title: "Tokyo End-TZ Hotel",
      startTime: "2026-07-10T15:00:00",
      endTime: "2026-07-12T11:00:00",
      endTimezone: "Asia/Tokyo",
    },
  ]);
  assert.equal(endTzHotel.valid, true);
  assert.equal(endTzHotel.summary.warningCount, 0);
  assert.equal(endTzHotel.normalizedTimeline[0].startUtc, "2026-07-10T06:00:00.000Z");
  assert.equal(endTzHotel.normalizedTimeline[0].endUtc, "2026-07-12T02:00:00.000Z");
  assert.equal(endTzHotel.normalizedTimeline[0].timezoneStatus, "explicit");
});

test("itinerary_to_ics handles hotel floating local times and rejects mixed offset/floating timestamps", () => {
  // Hotel without timezone or offset -> RFC 5545 floating local time (no Z) + warning
  const floatingHotel = itineraryToIcs({
    calendarName: "Tokyo Stay",
    events: [
      {
        type: "hotel",
        summary: "Shinjuku Grand Hotel",
        startTime: "2026-07-10T15:00:00",
        endTime: "2026-07-12T11:00:00",
        location: "Tokyo, Japan",
      },
    ],
  });
  assert.ok(floatingHotel.ics.includes("DTSTART:20260710T150000\r\n"));
  assert.ok(floatingHotel.ics.includes("DTEND:20260712T110000\r\n"));
  assert.ok(!floatingHotel.ics.includes("DTSTART:20260710T150000Z"));
  assert.equal(floatingHotel.warnings.length, 1);

  // Mixing explicit offset with bare local timestamp without timezone must throw instead of silently emitting UTC Z
  assert.throws(
    () =>
      itineraryToIcs({
        events: [
          {
            type: "hotel",
            summary: "Mixed Offset Hotel",
            startTime: "2026-07-10T15:00:00+09:00",
            endTime: "2026-07-12T11:00:00",
          },
        ],
      }),
    /mixes an explicit UTC offset with a bare local timestamp/i,
  );

  // Mixing date-only with date-time without allDay must throw instead of silently turning date into 00:00:00Z
  assert.throws(
    () =>
      itineraryToIcs({
        events: [
          {
            type: "hotel",
            summary: "Mixed Date Hotel",
            startTime: "2026-07-10",
            endTime: "2026-07-12T11:00:00",
          },
        ],
      }),
    /mixes a date-only timestamp with a date-time timestamp/i,
  );
});

test("validateItinerary still flags impossible 20-minute connections even when an unknown-timezone flight sits in between or is one of the legs", () => {
  // Case A: An unrelated unknown-timezone flight (DPS->ANC) sits chronologically between two known-TZ flights
  // whose connection at IST is an impossible 20 minutes -> MUST still be invalid with tight_connection error!
  const withInterveningUnknown = validateItinerary([
    {
      type: "flight",
      title: "TK1598 FRA-IST",
      originCode: "FRA",
      destinationCode: "IST",
      startTime: "2026-07-10T07:00:00Z",
      endTime: "2026-07-10T10:00:00Z",
    },
    {
      type: "flight",
      title: "Unknown TZ side leg",
      originCode: "DPS",
      destinationCode: "ANC",
      startTime: "2026-07-10T09:00:00",
      endTime: "2026-07-10T11:00:00",
    },
    {
      type: "flight",
      title: "TK2410 IST-AYT",
      originCode: "IST",
      destinationCode: "AYT",
      startTime: "2026-07-10T10:20:00Z",
      endTime: "2026-07-10T11:30:00Z",
    },
  ]);
  assert.equal(withInterveningUnknown.valid, false, "20-minute impossible connection must not be masked by unknown-TZ flight");
  const tightErr = withInterveningUnknown.issues.find(
    (i) => i.code === "tight_connection" && i.severity === "error",
  );
  assert.ok(tightErr, `Expected tight_connection error, got: ${JSON.stringify(withInterveningUnknown.issues)}`);
  assert.equal(tightErr.details?.actualMinutes, 20);
  assert.deepEqual(tightErr.segmentIndices, [0, 2]);

  // Case B: Connecting leg 2 departs known airport IST 20 minutes after leg 1 lands at IST,
  // while leg 2's destination ANC has an unknown timezone -> IST layover MUST STILL be caught as error!
  const unknownDestLeg = validateItinerary([
    {
      type: "flight",
      title: "TK1598 FRA-IST",
      originCode: "FRA",
      destinationCode: "IST",
      startTime: "2026-07-10T07:00:00Z",
      endTime: "2026-07-10T10:00:00Z",
    },
    {
      type: "flight",
      title: "XX101 IST-ANC",
      originCode: "IST",
      destinationCode: "ANC",
      startTime: "2026-07-10T13:20:00",
      endTime: "2026-07-10T15:00:00",
    },
  ]);
  assert.equal(unknownDestLeg.valid, false);
  const partialErr = unknownDestLeg.issues.find(
    (i) => i.code === "tight_connection" && i.severity === "error",
  );
  assert.ok(partialErr, `Expected tight_connection error for IST->ANC, got: ${JSON.stringify(unknownDestLeg.issues)}`);
  assert.equal(partialErr.details?.actualMinutes, 20);

  // Case C: Leg 1 originates at unknown-TZ airport DPS and lands at known IST 20m before leg 2 departs IST
  const unknownOriginLeg = validateItinerary([
    {
      type: "flight",
      title: "XX201 DPS-IST",
      originCode: "DPS",
      destinationCode: "IST",
      startTime: "2026-07-10T14:00:00",
      endTime: "2026-07-10T13:00:00",
    },
    {
      type: "flight",
      title: "TK1985 IST-LHR",
      originCode: "IST",
      destinationCode: "LHR",
      startTime: "2026-07-10T13:20:00",
      endTime: "2026-07-10T15:30:00",
    },
  ]);
  assert.equal(unknownOriginLeg.valid, false);
  assert.ok(
    unknownOriginLeg.issues.some((i) => i.code === "tight_connection" && i.severity === "error" && i.details?.actualMinutes === 20),
    `Expected 20m tight_connection error even when origin TZ is unknown, got: ${JSON.stringify(unknownOriginLeg.issues)}`,
  );
});

test("validateItinerary detects uncovered nights on a 5-night trip with only 1 hotel night and stays silent when all 5 nights are covered", () => {
  const partialHotel = validateItinerary([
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
      title: "Night 1 Only Hotel",
      startTime: "2026-07-10T15:00:00",
      endTime: "2026-07-11T11:00:00",
      startTimezone: "Europe/London",
      endTimezone: "Europe/London",
    },
    {
      type: "flight",
      title: "TK1986 LHR-IST",
      originCode: "LHR",
      destinationCode: "IST",
      startTime: "2026-07-15T16:30:00",
      startTimezone: "Europe/London",
      endTime: "2026-07-15T22:25:00",
      endTimezone: "Europe/Istanbul",
    },
  ]);
  assert.equal(partialHotel.valid, true);
  const accIssue = partialHotel.issues.find((i) => i.code === "missing_accommodation");
  assert.ok(accIssue, `Expected missing_accommodation warning for 4 uncovered nights, got: ${JSON.stringify(partialHotel.issues)}`);
  assert.equal(accIssue.severity, "warning");
  assert.equal(accIssue.details?.totalNights, 5);
  assert.equal(accIssue.details?.coveredNightCount, 1);
  assert.equal(accIssue.details?.uncoveredNightCount, 4);
  assert.deepEqual(accIssue.details?.uncoveredNights, [
    "2026-07-11",
    "2026-07-12",
    "2026-07-13",
    "2026-07-14",
  ]);

  // All 5 nights covered (across two consecutive hotels) -> zero missing_accommodation warnings
  const fullCoverage = validateItinerary([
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
      title: "London Hotel Part 1",
      startTime: "2026-07-10T15:00:00",
      endTime: "2026-07-12T11:00:00",
      startTimezone: "Europe/London",
      endTimezone: "Europe/London",
    },
    {
      type: "hotel",
      title: "London Hotel Part 2",
      startTime: "2026-07-12T15:00:00",
      endTime: "2026-07-15T11:00:00",
      startTimezone: "Europe/London",
      endTimezone: "Europe/London",
    },
    {
      type: "flight",
      title: "TK1986 LHR-IST",
      originCode: "LHR",
      destinationCode: "IST",
      startTime: "2026-07-15T16:30:00",
      startTimezone: "Europe/London",
      endTime: "2026-07-15T22:25:00",
      endTimezone: "Europe/Istanbul",
    },
  ]);
  assert.equal(fullCoverage.valid, true);
  assert.equal(fullCoverage.summary.warningCount, 0);
  assert.ok(!fullCoverage.issues.some((i) => i.code === "missing_accommodation"));
});

test("itinerary_to_ics produces stable deterministic UIDs when startTime/endTime change and supports optional SEQUENCE", () => {
  const extractUids = (ics) =>
    [...ics.replace(/\r\n /g, "").matchAll(/^UID:([^\r\n]+)$/gm)].map((m) => m[1]);

  const original = itineraryToIcs({
    calendarName: "London Trip",
    events: [
      {
        type: "flight",
        summary: "TK1985 IST -> LHR",
        startTime: "2026-07-10T06:00:00Z",
        endTime: "2026-07-10T10:10:00Z",
        location: "IST",
        confirmationCode: "PNR777",
      },
      {
        type: "hotel",
        summary: "Paddington Grand Hotel",
        startTime: "2026-07-10T15:00:00Z",
        endTime: "2026-07-12T11:00:00Z",
        location: "London",
      },
    ],
  });

  // Reschedule BOTH events' startTime and endTime by +2 hours -> UIDs MUST stay identical!
  const rescheduled = itineraryToIcs({
    calendarName: "London Trip",
    events: [
      {
        type: "flight",
        summary: "TK1985 IST -> LHR",
        startTime: "2026-07-10T08:00:00Z",
        endTime: "2026-07-10T12:10:00Z",
        location: "IST",
        confirmationCode: "PNR777",
        sequence: 1,
      },
      {
        type: "hotel",
        summary: "Paddington Grand Hotel",
        startTime: "2026-07-10T17:00:00Z",
        endTime: "2026-07-13T11:00:00Z",
        location: "London",
        sequence: 2,
      },
    ],
  });

  assert.deepEqual(extractUids(rescheduled.ics), extractUids(original.ics));
  assert.ok(rescheduled.ics.includes("SEQUENCE:1\r\n"));
  assert.ok(rescheduled.ics.includes("SEQUENCE:2\r\n"));

  // Duplicate identical events in the same calendar still receive distinct UIDs
  const dupes = itineraryToIcs({
    events: [
      {
        type: "transfer",
        summary: "Airport Shuttle",
        startTime: "2026-07-10T10:30:00Z",
        endTime: "2026-07-10T11:15:00Z",
      },
      {
        type: "transfer",
        summary: "Airport Shuttle",
        startTime: "2026-07-15T12:00:00Z",
        endTime: "2026-07-15T12:45:00Z",
      },
    ],
  });
  const dupeUids = extractUids(dupes.ics);
  assert.equal(dupeUids.length, 2);
  assert.notEqual(dupeUids[0], dupeUids[1]);
});

test("itinerary_to_ics prevents UID collisions across distinct trips while keeping reschedule stability", () => {
  const extractUids = (ics) =>
    [...ics.replace(/\r\n /g, "").matchAll(/^UID:([^\r\n]+)$/gm)].map((m) => m[1]);

  // 1. Different calendarName with identical route/summary and generic id "flight-1" -> distinct UIDs
  const mayTrip = itineraryToIcs({
    calendarName: "May London Trip",
    events: [
      {
        id: "flight-1",
        type: "flight",
        summary: "TK1985 IST -> LHR",
        startTime: "2026-05-10T06:00:00Z",
        endTime: "2026-05-10T10:10:00Z",
      },
      {
        type: "hotel",
        summary: "Paddington Grand Hotel",
        startTime: "2026-05-10T15:00:00Z",
        endTime: "2026-05-12T11:00:00Z",
      },
    ],
  });

  const octTrip = itineraryToIcs({
    calendarName: "October London Trip",
    events: [
      {
        id: "flight-1",
        type: "flight",
        summary: "TK1985 IST -> LHR",
        startTime: "2026-10-10T06:00:00Z",
        endTime: "2026-10-10T10:10:00Z",
      },
      {
        type: "hotel",
        summary: "Paddington Grand Hotel",
        startTime: "2026-10-10T15:00:00Z",
        endTime: "2026-10-12T11:00:00Z",
      },
    ],
  });

  const mayUids = extractUids(mayTrip.ics);
  const octUids = extractUids(octTrip.ics);
  assert.notEqual(mayUids[0], octUids[0], "generic id 'flight-1' across different calendarNames must not collide");
  assert.notEqual(mayUids[1], octUids[1], "same hotel across different calendarNames must not collide");

  // 2. Different tripId with identical calendarName and event id -> distinct UIDs
  const tripA = itineraryToIcs({
    tripId: "trip-2026-a",
    calendarName: "Work Trip",
    events: [
      {
        id: "flight-1",
        summary: "IST -> FRA",
        startTime: "2026-06-01T08:00:00Z",
        endTime: "2026-06-01T11:00:00Z",
      },
    ],
  });
  const tripB = itineraryToIcs({
    tripId: "trip-2026-b",
    calendarName: "Work Trip",
    events: [
      {
        id: "flight-1",
        summary: "IST -> FRA",
        startTime: "2026-06-15T08:00:00Z",
        endTime: "2026-06-15T11:00:00Z",
      },
    ],
  });
  assert.notEqual(extractUids(tripA.ics)[0], extractUids(tripB.ics)[0]);

  // 3. Reschedule of the SAME tripId (even with renamed calendarName and new dates) keeps the SAME UID!
  const tripARescheduled = itineraryToIcs({
    tripId: "trip-2026-a",
    calendarName: "Work Trip (Updated)",
    events: [
      {
        id: "flight-1",
        summary: "IST -> FRA",
        startTime: "2026-06-02T14:00:00Z",
        endTime: "2026-06-02T17:00:00Z",
        sequence: 1,
      },
    ],
  });
  assert.deepEqual(extractUids(tripARescheduled.ics), extractUids(tripA.ics));

  // 4. Untitled trips (no tripId, no calendarName, no id, no confirmationCode) on different dates get distinct UIDs
  const untitledJuly = itineraryToIcs({
    events: [
      {
        summary: "IST -> LHR",
        startTime: "2026-07-10T06:00:00Z",
        endTime: "2026-07-10T10:00:00Z",
      },
    ],
  });
  const untitledSept = itineraryToIcs({
    events: [
      {
        summary: "IST -> LHR",
        startTime: "2026-09-10T06:00:00Z",
        endTime: "2026-09-10T10:00:00Z",
      },
    ],
  });
  assert.notEqual(extractUids(untitledJuly.ics)[0], extractUids(untitledSept.ics)[0]);
});

test("itinerary_to_ics supports separate startTimezone and endTimezone for cross-timezone flights", () => {
  const res = itineraryToIcs({
    tripId: "ist-jfk-2026",
    calendarName: "New York Trip",
    events: [
      {
        id: "tk1",
        type: "flight",
        summary: "TK1 IST -> JFK",
        startTime: "2026-07-10T13:30:00",
        startTimezone: "Europe/Istanbul",
        endTime: "2026-07-10T17:15:00",
        endTimezone: "America/New_York",
        location: "IST -> JFK",
      },
      {
        id: "nh6",
        type: "flight",
        summary: "NH6 NRT -> LAX (arrives earlier local clock)",
        startTime: "2026-07-15T17:00:00",
        startTimezone: "Asia/Tokyo",
        endTime: "2026-07-15T11:00:00",
        endTimezone: "America/Los_Angeles",
      },
    ],
  });

  const unfolded = res.ics.replace(/\r\n /g, "");
  assert.ok(unfolded.includes("DTSTART;TZID=Europe/Istanbul:20260710T133000\r\n"));
  assert.ok(unfolded.includes("DTEND;TZID=America/New_York:20260710T171500\r\n"));
  assert.ok(unfolded.includes("DTSTART;TZID=Asia/Tokyo:20260715T170000\r\n"));
  assert.ok(unfolded.includes("DTEND;TZID=America/Los_Angeles:20260715T110000\r\n"));

  // Every referenced TZID must have a corresponding VTIMEZONE block
  for (const tz of ["Europe/Istanbul", "America/New_York", "Asia/Tokyo", "America/Los_Angeles"]) {
    assert.ok(unfolded.includes(`TZID:${tz}\r\n`), `expected VTIMEZONE for ${tz}`);
  }
  assert.equal(res.warnings.length, 0);

  // Also verify via MCP JSON-RPC handler
  const handle = createMcpHandler();
  const rpcRes = handle({
    jsonrpc: "2.0",
    id: "tz-flight-1",
    method: "tools/call",
    params: {
      _meta: META,
      name: "itinerary_to_ics",
      arguments: {
        tripId: "mcp-tz-trip",
        events: [
          {
            type: "flight",
            summary: "TK1 IST -> JFK",
            startTime: "2026-07-10T13:30:00",
            startTimezone: "Europe/Istanbul",
            endTime: "2026-07-10T17:15:00",
            endTimezone: "America/New_York",
          },
        ],
      },
    },
  });
  assert.equal(rpcRes.result.isError, false);
  const rpcIcs = rpcRes.result.structuredContent.ics.replace(/\r\n /g, "");
  assert.ok(rpcIcs.includes("DTSTART;TZID=Europe/Istanbul:20260710T133000\r\n"));
  assert.ok(rpcIcs.includes("DTEND;TZID=America/New_York:20260710T171500\r\n"));
});
