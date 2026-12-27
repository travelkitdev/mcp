import assert from "node:assert/strict";
import test from "node:test";

import { createMcpHandler, evaluateEu261, evaluateShyYolcu } from "../dist/index.js";

test("EU261 Art. 5(1)(c)(iii) exempts compensation when rerouted within <=1h early and <2h late", () => {
  const res = evaluateEu261({
    originCountry: "DE",
    destinationCountry: "ES",
    operatingCarrierRegion: "eu",
    distanceKm: 1800,
    arrivalDelayMinutes: 90,
    disruptionType: "cancellation",
    noticeDaysBeforeDeparture: 3,
    rerouted: true,
    reroutedDepartureEarlierMinutes: 30,
  });

  assert.equal(res.eligible, false);
  assert.equal(res.amount, 0);
  assert.match(res.reason, /Art\. 5\(1\)\(c\)\(iii\)/);
});

test("EU261 Art. 5(1)(c)(ii) exempts compensation when 7-13d notice reroutes within <=2h early and <4h late", () => {
  const res = evaluateEu261({
    originCountry: "FR",
    destinationCountry: "IT",
    operatingCarrierRegion: "eu",
    distanceKm: 1100,
    arrivalDelayMinutes: 180,
    disruptionType: "cancellation",
    noticeDaysBeforeDeparture: 10,
    rerouted: true,
    reroutedDepartureEarlierMinutes: 90,
  });

  assert.equal(res.eligible, false);
  assert.equal(res.amount, 0);
  assert.match(res.reason, /Art\. 5\(1\)\(c\)\(ii\)/);
});

test("EU261 Art. 6/9 care uses departureDelayMinutes separately from arrivalDelayMinutes", () => {
  const res = evaluateEu261({
    originCountry: "DE",
    destinationCountry: "FR",
    operatingCarrierRegion: "eu",
    distanceKm: 900,
    departureDelayMinutes: 150,
    arrivalDelayMinutes: 90,
    disruptionType: "delay",
  });

  assert.equal(res.eligible, false);
  assert.equal(res.amount, 0);
  assert.equal(res.dutyOfCare.mealsAndRefreshments, true);
  assert.equal(res.dutyOfCare.communications, true);
  assert.equal(res.dutyOfCare.refundOrReroutingOption, false);
  assert.doesNotMatch(res.dutyOfCare.notes, /estimated from arrivalDelayMinutes/);
});

test("EU261 Art. 6/9 care notes fallback when departureDelayMinutes is omitted", () => {
  const res = evaluateEu261({
    originCountry: "DE",
    destinationCountry: "FR",
    operatingCarrierRegion: "eu",
    distanceKm: 900,
    arrivalDelayMinutes: 190,
    disruptionType: "delay",
  });

  assert.equal(res.eligible, true);
  assert.equal(res.dutyOfCare.mealsAndRefreshments, true);
  assert.match(res.dutyOfCare.notes, /estimated from arrivalDelayMinutes/);
});

test("UK261 covers third-country to EU flights operated by a UK carrier (SI 2019/278 Art. 3(1)(b))", () => {
  const res = evaluateEu261({
    originCountry: "US",
    destinationCountry: "FR",
    operatingCarrierRegion: "uk",
    distanceKm: 5800,
    arrivalDelayMinutes: 260,
    disruptionType: "delay",
  });
  assert.equal(res.regime, "UK261");
  assert.equal(res.inScope, true);
  assert.equal(res.eligible, true);
  assert.equal(res.amount, 520);
  assert.equal(res.currency, "GBP");
});

test("SHY-YOLCU uses departureDelayMinutes for care and supports Art. 6 rerouting exemptions via MCP schema", () => {
  const careRes = evaluateShyYolcu({
    flightType: "international",
    distanceKm: 1200,
    departureDelayMinutes: 150,
    arrivalDelayMinutes: 90,
    disruptionType: "delay",
  });
  assert.equal(careRes.eligible, false);
  assert.equal(careRes.dutyOfCare.refreshments, true);
  assert.equal(careRes.dutyOfCare.communications, true);
  assert.equal(careRes.dutyOfCare.mealsAndRefreshments, false);
  assert.equal(careRes.dutyOfCare.hotelIfOvernight, true);
  assert.equal(careRes.dutyOfCare.refundOrReroutingOption, false);

  const handle = createMcpHandler();
  const rpcRes = handle({
    jsonrpc: "2.0",
    id: "shy-1",
    method: "tools/call",
    params: {
      _meta: {
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientInfo": { name: "test", version: "0" },
        "io.modelcontextprotocol/clientCapabilities": {},
      },
      name: "evaluate_shy_yolcu",
      arguments: {
        flightType: "international",
        distanceKm: 1800,
        arrivalDelayMinutes: 90,
        disruptionType: "cancellation",
        noticeDaysBeforeDeparture: 3,
        rerouted: true,
        reroutedDepartureEarlierMinutes: 30,
      },
    },
  });
  assert.equal(rpcRes.result.isError, false);
  assert.equal(rpcRes.result.structuredContent.eligible, false);
  assert.equal(rpcRes.result.structuredContent.amountEur, 0);
});

test("EU261 and SHY-YOLCU do NOT apply 50% rerouting reduction when rerouted is false", () => {
  const eu = evaluateEu261({
    originCountry: "DE",
    destinationCountry: "ES",
    operatingCarrierRegion: "eu",
    distanceKm: 1800,
    arrivalDelayMinutes: 60,
    disruptionType: "cancellation",
    noticeDaysBeforeDeparture: 3,
    rerouted: false,
  });
  assert.equal(eu.eligible, true);
  assert.equal(eu.amount, 400);
  assert.equal(eu.reductionApplied, false);

  const shy = evaluateShyYolcu({
    flightType: "international",
    distanceKm: 1800,
    arrivalDelayMinutes: 60,
    disruptionType: "cancellation",
    noticeDaysBeforeDeparture: 3,
    rerouted: false,
  });
  assert.equal(shy.eligible, true);
  assert.equal(shy.amountEur, 400);
  assert.equal(shy.reductionApplied, false);
});

test("SHY-YOLCU returns eligibilityStatus='unknown' when reroutedDepartureEarlierMinutes is omitted inside Art. 6(1)(c) window", () => {
  const shy = evaluateShyYolcu({
    flightType: "international",
    originCountry: "TR",
    destinationCountry: "DE",
    distanceKm: 1800,
    arrivalDelayMinutes: 180,
    disruptionType: "cancellation",
    noticeDaysBeforeDeparture: 10,
    rerouted: true,
    extraordinaryCircumstances: false,
  });
  assert.equal(shy.eligible, false);
  assert.equal(shy.eligibilityStatus, "unknown");
  assert.equal(shy.amountEur, 0);
  assert.ok(shy.missingInputs.includes("reroutedDepartureEarlierMinutes"));
  assert.match(shy.reason, /Art\. 6\(1\)\(c\)/);

  // Providing explicit reroutedDepartureEarlierMinutes: 60 (<= 120) confirms Art. 6(1)(c) exemption
  const shyExempt = evaluateShyYolcu({
    flightType: "international",
    originCountry: "TR",
    destinationCountry: "DE",
    distanceKm: 1800,
    arrivalDelayMinutes: 180,
    disruptionType: "cancellation",
    noticeDaysBeforeDeparture: 10,
    rerouted: true,
    reroutedDepartureEarlierMinutes: 60,
    extraordinaryCircumstances: false,
  });
  assert.equal(shyExempt.eligible, false);
  assert.equal(shyExempt.eligibilityStatus, "ineligible");
  assert.match(shyExempt.reason, /Art\. 6\(1\)\(c\)/);
});

test("Omitting rerouted on <14d cancellation returns conditional (NEVER unconditionallyEligible) and SHY-YOLCU cites Art. 8(3)", () => {
  // EU261 10-day cancellation without rerouted details -> conditional, requiresVerification=true
  const euMissingReroute = evaluateEu261({
    originCountry: "DE",
    destinationCountry: "ES",
    operatingCarrierRegion: "eu",
    distanceKm: 1800,
    arrivalDelayMinutes: 0,
    disruptionType: "cancellation",
    noticeDaysBeforeDeparture: 10,
    extraordinaryCircumstances: false,
  });
  assert.equal(euMissingReroute.eligibilityStatus, "conditional");
  assert.equal(euMissingReroute.unconditionallyEligible, false);
  assert.equal(euMissingReroute.requiresVerification, true);
  assert.ok(euMissingReroute.missingInputs.includes("rerouted"));
  assert.ok(euMissingReroute.actionRequired !== null);

  // SHY-YOLCU 10-day cancellation without rerouted details -> conditional, requiresVerification=true
  const shyMissingReroute = evaluateShyYolcu({
    flightType: "international",
    originCountry: "TR",
    destinationCountry: "DE",
    distanceKm: 1800,
    arrivalDelayMinutes: 0,
    disruptionType: "cancellation",
    noticeDaysBeforeDeparture: 10,
    extraordinaryCircumstances: false,
  });
  assert.equal(shyMissingReroute.eligibilityStatus, "conditional");
  assert.equal(shyMissingReroute.unconditionallyEligible, false);
  assert.equal(shyMissingReroute.requiresVerification, true);
  assert.ok(shyMissingReroute.missingInputs.includes("rerouted"));

  // SHY-YOLCU 50% reduction cites Art. 8(3) (not Art. 8(2))
  const shyHalf = evaluateShyYolcu({
    flightType: "international",
    originCountry: "TR",
    destinationCountry: "DE",
    distanceKm: 1200,
    arrivalDelayMinutes: 120,
    disruptionType: "denied-boarding",
    rerouted: true,
    extraordinaryCircumstances: false,
  });
  assert.equal(shyHalf.reductionApplied, true);
  assert.equal(shyHalf.amountEur, 125);
  assert.match(shyHalf.reductionReason ?? "", /Art\. 8\(3\)/);
});

test("EU261 & SHY-YOLCU return ineligible (€0) when noticeDaysBeforeDeparture is omitted but rerouting satisfies the strictest (<7d) exemption window", () => {
  // EU261: notice omitted, rerouted <=60m early and <120m late -> exempt under ALL notice periods
  const euExempt = evaluateEu261({
    originCountry: "DE",
    destinationCountry: "ES",
    operatingCarrierRegion: "eu",
    distanceKm: 1800,
    arrivalDelayMinutes: 90,
    disruptionType: "cancellation",
    rerouted: true,
    reroutedDepartureEarlierMinutes: 45,
    extraordinaryCircumstances: false,
  });
  assert.equal(euExempt.eligible, false);
  assert.equal(euExempt.eligibilityStatus, "ineligible");
  assert.equal(euExempt.amount, 0);
  assert.equal(euExempt.reductionApplied, false);
  assert.equal(euExempt.requiresVerification, false);
  assert.ok(!euExempt.missingInputs.includes("noticeDaysBeforeDeparture"));
  assert.match(euExempt.reason, /all possible notice periods/i);

  // EU261 boundary: exact 120 min is NOT <120 min (exempt only for 7-13d, not <7d) -> remains conditional
  const euBoundary120 = evaluateEu261({
    originCountry: "DE",
    destinationCountry: "ES",
    operatingCarrierRegion: "eu",
    distanceKm: 1800,
    arrivalDelayMinutes: 120,
    disruptionType: "cancellation",
    rerouted: true,
    reroutedDepartureEarlierMinutes: 45,
    extraordinaryCircumstances: false,
  });
  assert.equal(euBoundary120.eligibilityStatus, "conditional");
  assert.ok(euBoundary120.missingInputs.includes("noticeDaysBeforeDeparture"));

  // SHY-YOLCU: notice omitted, rerouted <=60m early and <=120m late (inclusive 120m!) -> exempt under ALL notice periods
  const shyExempt = evaluateShyYolcu({
    flightType: "international",
    originCountry: "TR",
    destinationCountry: "DE",
    distanceKm: 1800,
    arrivalDelayMinutes: 120,
    disruptionType: "cancellation",
    rerouted: true,
    reroutedDepartureEarlierMinutes: 60,
    extraordinaryCircumstances: false,
  });
  assert.equal(shyExempt.eligible, false);
  assert.equal(shyExempt.eligibilityStatus, "ineligible");
  assert.equal(shyExempt.amountEur, 0);
  assert.equal(shyExempt.reductionApplied, false);
  assert.equal(shyExempt.requiresVerification, false);
  assert.ok(!shyExempt.missingInputs.includes("noticeDaysBeforeDeparture"));
  assert.match(shyExempt.reason, /all possible notice periods/i);

  // SHY-YOLCU boundary: 121 min is NOT <=120 min -> remains conditional
  const shyBoundary121 = evaluateShyYolcu({
    flightType: "international",
    originCountry: "TR",
    destinationCountry: "DE",
    distanceKm: 1800,
    arrivalDelayMinutes: 121,
    disruptionType: "cancellation",
    rerouted: true,
    reroutedDepartureEarlierMinutes: 60,
    extraordinaryCircumstances: false,
  });
  assert.equal(shyBoundary121.eligibilityStatus, "conditional");
  assert.ok(shyBoundary121.missingInputs.includes("noticeDaysBeforeDeparture"));
});
