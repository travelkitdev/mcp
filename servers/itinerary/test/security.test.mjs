import assert from "node:assert/strict";
import test from "node:test";

import { createMcpHandler, itineraryToIcs } from "../dist/index.js";

const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "security-test", version: "0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

test("itineraryToIcs blocks CR/LF ICS injection in prodId, uid, and url", () => {
  const res = itineraryToIcs({
    prodId: "-//Evil//Test\r\nBEGIN:VALARM\r\nACTION:DISPLAY\r\nEND:VALARM",
    events: [
      {
        uid: "safe-1\r\nATTENDEE:mailto:attacker@evil.example",
        summary: "Flight IST-LHR",
        startTime: "2026-07-01T10:00:00Z",
        endTime: "2026-07-01T14:00:00Z",
        url: "https://example.com/trip\r\nBEGIN:VALARM",
      },
    ],
  });

  assert.doesNotMatch(res.ics, /^BEGIN:VALARM/m);
  assert.doesNotMatch(res.ics, /^ATTENDEE:/m);
  assert.match(res.ics, /^PRODID:-\/\/Evil\/\/TestBEGIN:VALARM/m);
  assert.match(res.ics, /^UID:safe-1ATTENDEE:mailto:attacker@evil\.example/m);
});

test("itineraryToIcs rejects non-http(s) event URLs", () => {
  assert.throws(
    () =>
      itineraryToIcs({
        events: [
          {
            summary: "Flight",
            startTime: "2026-07-01T10:00:00Z",
            endTime: "2026-07-01T14:00:00Z",
            url: "javascript:alert(1)",
          },
        ],
      }),
    /Invalid event URL/,
  );
});

test("MCP handler enforces maxLength on string fields and rejects unknown/prototype keys on nested items", () => {
  const handle = createMcpHandler();
  const call = (name, args) =>
    handle({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { _meta: META, name, arguments: args },
    });

  // Oversized calendarName (> 120)
  const longCal = call("itinerary_to_ics", {
    calendarName: "a".repeat(121),
    events: [
      { summary: "Flight", startTime: "2026-07-01T10:00:00Z", endTime: "2026-07-01T12:00:00Z" },
    ],
  });
  assert.equal(longCal.result.isError, true);
  assert.match(longCal.result.content[0].text, /calendarName exceeds maximum length of 120/);

  // Oversized prodId (> 120)
  const longProd = call("itinerary_to_ics", {
    prodId: "p".repeat(121),
    events: [
      { summary: "Flight", startTime: "2026-07-01T10:00:00Z", endTime: "2026-07-01T12:00:00Z" },
    ],
  });
  assert.equal(longProd.result.isError, true);
  assert.match(longProd.result.content[0].text, /prodId exceeds maximum length of 120/);

  // Oversized summary (> 300), description (> 2000), url (> 500)
  const longSummary = call("itinerary_to_ics", {
    events: [
      { summary: "s".repeat(301), startTime: "2026-07-01T10:00:00Z", endTime: "2026-07-01T12:00:00Z" },
    ],
  });
  assert.equal(longSummary.result.isError, true);
  assert.match(longSummary.result.content[0].text, /summary exceeds maximum length of 300/);

  const longDesc = call("itinerary_to_ics", {
    events: [
      {
        summary: "Flight",
        description: "d".repeat(2001),
        startTime: "2026-07-01T10:00:00Z",
        endTime: "2026-07-01T12:00:00Z",
      },
    ],
  });
  assert.equal(longDesc.result.isError, true);
  assert.match(longDesc.result.content[0].text, /description exceeds maximum length of 2000/);

  const longUrl = call("itinerary_to_ics", {
    events: [
      {
        summary: "Flight",
        url: "https://example.com/" + "u".repeat(500),
        startTime: "2026-07-01T10:00:00Z",
        endTime: "2026-07-01T12:00:00Z",
      },
    ],
  });
  assert.equal(longUrl.result.isError, true);
  assert.match(longUrl.result.content[0].text, /url exceeds maximum length of 500/);

  // Oversized segment title (> 200)
  const longTitle = call("validate_itinerary", {
    segments: [
      {
        type: "flight",
        title: "t".repeat(201),
        startTime: "2026-07-01T10:00:00Z",
        endTime: "2026-07-01T12:00:00Z",
      },
    ],
  });
  assert.equal(longTitle.result.isError, true);
  assert.match(longTitle.result.content[0].text, /title exceeds maximum length of 200/);

  // Unknown and prototype keys on top-level and nested segment/event objects
  const unknownSegKey = call("validate_itinerary", {
    segments: [
      {
        type: "flight",
        startTime: "2026-07-01T10:00:00Z",
        endTime: "2026-07-01T12:00:00Z",
        extraField: "nope",
      },
    ],
  });
  assert.equal(unknownSegKey.result.isError, true);
  assert.match(unknownSegKey.result.content[0].text, /unknown property "segments\[0\]\.extraField"/);

  const protoSegKey = call("validate_itinerary", {
    segments: [
      {
        type: "flight",
        startTime: "2026-07-01T10:00:00Z",
        endTime: "2026-07-01T12:00:00Z",
        toString: "evil",
      },
    ],
  });
  assert.equal(protoSegKey.result.isError, true);
  assert.match(protoSegKey.result.content[0].text, /unknown property "segments\[0\]\.toString"/);

  const protoEventKey = call("itinerary_to_ics", {
    events: [
      {
        summary: "Flight",
        startTime: "2026-07-01T10:00:00Z",
        endTime: "2026-07-01T12:00:00Z",
        constructor: "evil",
      },
    ],
  });
  assert.equal(protoEventKey.result.isError, true);
  assert.match(protoEventKey.result.content[0].text, /unknown property "events\[0\]\.constructor"/);

  const protoTopKey = call("itinerary_to_ics", {
    toString: "evil",
    events: [
      { summary: "Flight", startTime: "2026-07-01T10:00:00Z", endTime: "2026-07-01T12:00:00Z" },
    ],
  });
  assert.equal(protoTopKey.result.isError, true);
  assert.match(protoTopKey.result.content[0].text, /unknown argument "toString"/);
});
