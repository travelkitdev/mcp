import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  ERROR,
  EU261_COUNTRIES,
  TOOLS,
  createMcpHandler,
  evaluateEu261,
  evaluateShyYolcu,
  passengerRightsSummary,
} from "../dist/index.js";

const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "test", version: "0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

test("evaluate_eu261 handles EU261 tiers, Sturgeon 3-4h 50% reduction, extraordinary circumstances, and scope", () => {
  // Short-haul EU departure delayed 3h -> EUR 250
  const shortDelay = evaluateEu261({
    originCountry: "DE",
    destinationCountry: "FR",
    operatingCarrierRegion: "non-eu",
    distanceKm: 500,
    arrivalDelayMinutes: 185,
    disruptionType: "delay",
  });
  assert.equal(shortDelay.regime, "EU261");
  assert.equal(shortDelay.eligible, true);
  assert.equal(shortDelay.amount, 250);
  assert.equal(shortDelay.formattedAmount, "€250");
  assert.equal(shortDelay.dutyOfCare.mealsAndRefreshments, true);
  assert.match(shortDelay.disclaimer, /not legal advice/i);

  // Long-haul EU departure delayed 3h30m -> 50% reduction EUR 300
  const longHalf = evaluateEu261({
    originCountry: "FR",
    destinationCountry: "US",
    operatingCarrierRegion: "eu",
    distanceKm: 5800,
    arrivalDelayMinutes: 210,
    disruptionType: "delay",
  });
  assert.equal(longHalf.eligible, true);
  assert.equal(longHalf.baseAmount, 600);
  assert.equal(longHalf.amount, 300);
  assert.equal(longHalf.reductionApplied, true);

  // Long-haul EU departure delayed exactly 4h (240 min) -> 50% reduction (EUR 300) under Art. 7(2)(c)
  const longExact4h = evaluateEu261({
    originCountry: "FR",
    destinationCountry: "US",
    operatingCarrierRegion: "eu",
    distanceKm: 5800,
    arrivalDelayMinutes: 240,
    disruptionType: "delay",
    extraordinaryCircumstances: false,
  });
  assert.equal(longExact4h.amount, 300);
  assert.equal(longExact4h.reductionApplied, true);
  assert.equal(longExact4h.eligibilityStatus, "eligible");

  // Long-haul EU departure delayed 4h30m (omitted extraordinaryCircumstances -> conditional) -> full EUR 600
  const longFull = evaluateEu261({
    originCountry: "FR",
    destinationCountry: "US",
    operatingCarrierRegion: "eu",
    distanceKm: 5800,
    arrivalDelayMinutes: 270,
    disruptionType: "delay",
  });
  assert.equal(longFull.amount, 600);
  assert.equal(longFull.reductionApplied, false);
  assert.equal(longFull.eligibilityStatus, "conditional");
  assert.ok(longFull.missingInputs.includes("extraordinaryCircumstances"));

  // Extraordinary circumstances: no cash, duty of care still true
  const weather = evaluateEu261({
    originCountry: "ES",
    destinationCountry: "IT",
    operatingCarrierRegion: "eu",
    distanceKm: 1300,
    arrivalDelayMinutes: 240,
    disruptionType: "delay",
    extraordinaryCircumstances: true,
  });
  assert.equal(weather.eligible, false);
  assert.equal(weather.amount, 0);
  assert.equal(weather.dutyOfCare.mealsAndRefreshments, true);

  // Cancellation with >= 14 days notice -> not eligible
  const earlyCancel = evaluateEu261({
    originCountry: "NL",
    destinationCountry: "US",
    operatingCarrierRegion: "eu",
    distanceKm: 6000,
    arrivalDelayMinutes: 0,
    disruptionType: "cancellation",
    noticeDaysBeforeDeparture: 15,
  });
  assert.equal(earlyCancel.eligible, false);
  assert.equal(earlyCancel.amount, 0);

  // Out of scope: US -> EU on non-EU carrier
  const outOfScope = evaluateEu261({
    originCountry: "US",
    destinationCountry: "DE",
    operatingCarrierRegion: "non-eu",
    distanceKm: 6200,
    arrivalDelayMinutes: 300,
    disruptionType: "delay",
  });
  assert.equal(outOfScope.inScope, false);
  assert.equal(outOfScope.regime, "none");
  assert.equal(outOfScope.eligible, false);
});

test("evaluate_eu261 covers French outermost regions (TFEU Art. 355(1)) as intra-EU capped at €400", () => {
  for (const code of ["RE", "GP", "MQ", "GF", "YT", "MF"]) {
    assert.ok(EU261_COUNTRIES.has(code), `EU261_COUNTRIES must include ${code}`);
  }

  // FR -> RE (~9,350 km, >3,500 km intra-EU) delayed 4h10m -> €400 cap, NOT €600
  const parisReunion = evaluateEu261({
    originCountry: "FR",
    destinationCountry: "RE",
    operatingCarrierRegion: "eu",
    distanceKm: 9350,
    arrivalDelayMinutes: 250,
    disruptionType: "delay",
  });
  assert.equal(parisReunion.regime, "EU261");
  assert.equal(parisReunion.inScope, true);
  assert.equal(parisReunion.eligible, true);
  assert.equal(parisReunion.distanceBand, "intra-eu>1500km");
  assert.equal(parisReunion.baseAmount, 400);
  assert.equal(parisReunion.amount, 400);
  assert.equal(parisReunion.formattedAmount, "€400");
  assert.equal(parisReunion.reductionApplied, false);

  // FR -> MQ (~6,850 km) delayed 3h30m -> €400 with NO 50% Sturgeon >3500km reduction
  const parisMartinique = evaluateEu261({
    originCountry: "FR",
    destinationCountry: "MQ",
    operatingCarrierRegion: "eu",
    distanceKm: 6850,
    arrivalDelayMinutes: 210,
    disruptionType: "delay",
  });
  assert.equal(parisMartinique.distanceBand, "intra-eu>1500km");
  assert.equal(parisMartinique.amount, 400);
  assert.equal(parisMartinique.reductionApplied, false);

  // Departing French outermost region (GP -> US) on non-EU carrier is in scope of EU261
  const guadeloupeUs = evaluateEu261({
    originCountry: "GP",
    destinationCountry: "US",
    operatingCarrierRegion: "non-eu",
    distanceKm: 3000,
    arrivalDelayMinutes: 200,
    disruptionType: "delay",
  });
  assert.equal(guadeloupeUs.regime, "EU261");
  assert.equal(guadeloupeUs.inScope, true);
  assert.equal(guadeloupeUs.eligible, true);
  assert.equal(guadeloupeUs.amount, 400);

  // Tool schema clarifies 'eu' covers EEA (IS, LI, NO) and Switzerland (CH)
  const eu261Tool = TOOLS.find((t) => t.name === "evaluate_eu261");
  const regionDesc = eu261Tool?.inputSchema.properties.operatingCarrierRegion.description ?? "";
  assert.match(regionDesc, /EEA/i);
  assert.match(regionDesc, /Switzerland|CH/);
});

test("evaluate_eu261 evaluates UK261 GBP amounts and involuntary denied boarding", () => {
  const ukLong = evaluateEu261({
    originCountry: "GB",
    destinationCountry: "US",
    operatingCarrierRegion: "non-eu",
    distanceKm: 5540,
    arrivalDelayMinutes: 300,
    disruptionType: "delay",
  });
  assert.equal(ukLong.regime, "UK261");
  assert.equal(ukLong.currency, "GBP");
  assert.equal(ukLong.amount, 520);
  assert.equal(ukLong.formattedAmount, "£520");

  // Denied boarding is NOT exempted by extraordinary circumstances
  const idb = evaluateEu261({
    originCountry: "GB",
    destinationCountry: "DE",
    operatingCarrierRegion: "uk",
    distanceKm: 900,
    arrivalDelayMinutes: 90,
    disruptionType: "denied-boarding",
    extraordinaryCircumstances: true,
    rerouted: true,
  });
  assert.equal(idb.eligible, true);
  assert.equal(idb.baseAmount, 220);
  assert.equal(idb.amount, 110);
  assert.equal(idb.reductionApplied, true);
});

test("evaluate_shy_yolcu handles domestic and international Turkey tiers", () => {
  const domestic = evaluateShyYolcu({
    flightType: "domestic",
    distanceKm: 450,
    arrivalDelayMinutes: 200,
    disruptionType: "delay",
  });
  assert.equal(domestic.eligible, true);
  assert.equal(domestic.amountEur, 100);
  assert.equal(domestic.formattedAmount, "€100");
  assert.match(domestic.settlementNote, /TCMB/);

  const intlMed = evaluateShyYolcu({
    flightType: "international",
    distanceKm: 2500,
    arrivalDelayMinutes: 190,
    disruptionType: "delay",
  });
  assert.equal(intlMed.eligible, true);
  assert.equal(intlMed.amountEur, 400);

  const intlLongCancelRerouted = evaluateShyYolcu({
    flightType: "international",
    distanceKm: 8000,
    arrivalDelayMinutes: 180,
    disruptionType: "cancellation",
    noticeDaysBeforeDeparture: 3,
    rerouted: true,
  });
  assert.equal(intlLongCancelRerouted.eligible, true);
  assert.equal(intlLongCancelRerouted.baseAmountEur, 600);
  assert.equal(intlLongCancelRerouted.amountEur, 300);
  assert.equal(intlLongCancelRerouted.reductionApplied, true);
});

test("evaluate_shy_yolcu dutyOfCare distinguishes <2h, 2h beverages, 3h meals, and >=5h/cancellation/denied-boarding thresholds", () => {
  // 90 min delay (<2h): no duty-of-care rights triggered yet
  const delay90 = evaluateShyYolcu({
    flightType: "international",
    distanceKm: 1200,
    arrivalDelayMinutes: 90,
    disruptionType: "delay",
  });
  assert.equal(delay90.dutyOfCare.refreshments, false);
  assert.equal(delay90.dutyOfCare.mealsAndRefreshments, false);
  assert.equal(delay90.dutyOfCare.communications, false);
  assert.equal(delay90.dutyOfCare.hotelIfOvernight, false);
  assert.equal(delay90.dutyOfCare.refundOrReroutingOption, false);
  assert.match(delay90.dutyOfCare.notes, /triggers at >=2h/);

  // 120 min (2h) delay on <=1,500 km: refreshments & communications only (no full meals, no hotel, no refund)
  const delay120 = evaluateShyYolcu({
    flightType: "international",
    distanceKm: 1200,
    arrivalDelayMinutes: 120,
    disruptionType: "delay",
  });
  assert.equal(delay120.dutyOfCare.thresholdMinutes, 120);
  assert.equal(delay120.dutyOfCare.refreshments, true);

  // SHY-YOLCU Art. 7 distance thresholds: 1,500-3,500 km triggers at >=3h (180m), >3,500 km triggers at >=4h (240m)
  const med150 = evaluateShyYolcu({
    flightType: "international",
    distanceKm: 2500,
    arrivalDelayMinutes: 150,
    disruptionType: "delay",
  });
  assert.equal(med150.dutyOfCare.thresholdMinutes, 180);
  assert.equal(med150.dutyOfCare.refreshments, false);

  const long210 = evaluateShyYolcu({
    flightType: "international",
    distanceKm: 5000,
    arrivalDelayMinutes: 210,
    disruptionType: "delay",
  });
  assert.equal(long210.dutyOfCare.thresholdMinutes, 240);
  assert.equal(long210.dutyOfCare.refreshments, false);

  const long240 = evaluateShyYolcu({
    flightType: "international",
    distanceKm: 5000,
    arrivalDelayMinutes: 240,
    disruptionType: "delay",
  });
  assert.equal(long240.dutyOfCare.refreshments, true);
  assert.equal(long240.dutyOfCare.mealsAndRefreshments, true);
  assert.equal(delay120.dutyOfCare.mealsAndRefreshments, false);
  assert.equal(delay120.dutyOfCare.communications, true);
  assert.equal(delay120.dutyOfCare.hotelIfOvernight, true);
  assert.equal(delay120.dutyOfCare.refundOrReroutingOption, false);
  assert.match(delay120.dutyOfCare.notes, /refreshments, 2 free communications, and hotel \+ transfer if overnight apply at >=2h/i);
  assert.match(delay120.dutyOfCare.notes, /full meals trigger at >=3h/i);

  // 180 min (3h) technical/operational delay: refreshments, meals, communications, hotel if overnight, and RG 32748 Art. 7(3) Art. 8/9 trigger
  const delay180 = evaluateShyYolcu({
    flightType: "international",
    originCountry: "TR",
    destinationCountry: "DE",
    distanceKm: 1200,
    arrivalDelayMinutes: 180,
    disruptionType: "delay",
    extraordinaryCircumstances: false,
  });
  assert.equal(delay180.inScope, true);
  assert.equal(delay180.eligibilityStatus, "eligible");
  assert.equal(delay180.dutyOfCare.refreshments, true);
  assert.equal(delay180.dutyOfCare.mealsAndRefreshments, true);
  assert.equal(delay180.dutyOfCare.communications, true);
  assert.equal(delay180.dutyOfCare.hotelIfOvernight, true);
  assert.equal(delay180.dutyOfCare.refundOrReroutingOption, true);
  assert.match(delay180.dutyOfCare.notes, /meal appropriate to time of day/i);
  assert.match(delay180.dutyOfCare.notes, /Art\. 7\(3\)/i);

  // SHY-YOLCU Art. 2 scope check: foreign carrier arriving in Türkiye from abroad is out of scope
  const shyOutOfScope = evaluateShyYolcu({
    flightType: "international",
    originCountry: "DE",
    destinationCountry: "TR",
    operatingCarrierIsTurkish: false,
    distanceKm: 2000,
    arrivalDelayMinutes: 240,
    disruptionType: "delay",
  });
  assert.equal(shyOutOfScope.inScope, false);
  assert.equal(shyOutOfScope.regime, "none");
  assert.equal(shyOutOfScope.eligible, false);
  assert.equal(shyOutOfScope.eligibilityStatus, "ineligible");
  assert.equal(shyOutOfScope.amountEur, 0);

  // 300 min (5h) delay: all care + overnight hotel if required + Art. 7(1)(c)/Art. 9(1)(a) reimbursement option
  const delay300 = evaluateShyYolcu({
    flightType: "international",
    distanceKm: 1200,
    arrivalDelayMinutes: 300,
    disruptionType: "delay",
  });
  assert.equal(delay300.dutyOfCare.refreshments, true);
  assert.equal(delay300.dutyOfCare.mealsAndRefreshments, true);
  assert.equal(delay300.dutyOfCare.communications, true);
  assert.equal(delay300.dutyOfCare.hotelIfOvernight, true);
  assert.equal(delay300.dutyOfCare.refundOrReroutingOption, true);
  assert.match(delay300.dutyOfCare.notes, /Art\. 9 refund\/rerouting apply/i);
  assert.match(delay300.dutyOfCare.notes, /hotel \+ airport transfer/i);
  assert.match(delay300.dutyOfCare.notes, /estimated from arrivalDelayMinutes/i);

  // Cancellation (even with 0 arrival delay): all duty-of-care & Art. 9 flags true
  const cancellation = evaluateShyYolcu({
    flightType: "domestic",
    distanceKm: 450,
    arrivalDelayMinutes: 0,
    disruptionType: "cancellation",
    noticeDaysBeforeDeparture: 2,
  });
  assert.equal(cancellation.dutyOfCare.refreshments, true);
  assert.equal(cancellation.dutyOfCare.mealsAndRefreshments, true);
  assert.equal(cancellation.dutyOfCare.communications, true);
  assert.equal(cancellation.dutyOfCare.hotelIfOvernight, true);
  assert.equal(cancellation.dutyOfCare.refundOrReroutingOption, true);

  // Denied boarding: all duty-of-care & Art. 9 flags true
  const deniedBoarding = evaluateShyYolcu({
    flightType: "domestic",
    distanceKm: 450,
    arrivalDelayMinutes: 60,
    disruptionType: "denied-boarding",
  });
  assert.equal(deniedBoarding.dutyOfCare.refreshments, true);
  assert.equal(deniedBoarding.dutyOfCare.mealsAndRefreshments, true);
  assert.equal(deniedBoarding.dutyOfCare.communications, true);
  assert.equal(deniedBoarding.dutyOfCare.hotelIfOvernight, true);
  assert.equal(deniedBoarding.dutyOfCare.refundOrReroutingOption, true);
});

test("passenger_rights_summary compares all 4 regimes and supports filtering", () => {
  const all = passengerRightsSummary();
  assert.deepEqual(
    all.regimes.map((r) => r.regime),
    ["EU261", "UK261", "TR-SHY-YOLCU", "US-DOT"],
  );
  assert.match(all.disclaimer, /not legal advice/i);

  const subset = passengerRightsSummary(["EU261", "TR-SHY-YOLCU"]);
  assert.equal(subset.regimes.length, 2);

  // Verify US-DOT scopeSummary distinguishes 14 CFR Part 250 (departing US, 30 or more seats, inbound exempt)
  // from 14 CFR Parts 259 & 260 (to, from, or within the US) while keeping the 14 CFR § 250.6(b) <=60-seat exemption
  const usDot = all.regimes.find((r) => r.regime === "US-DOT");
  assert.ok(usDot, "US-DOT regime entry must exist");
  assert.match(usDot.scopeSummary, /14 CFR Part 250/i);
  assert.match(usDot.scopeSummary, /departing from the United States/i);
  assert.match(usDot.scopeSummary, /30 or more seats/i);
  assert.match(usDot.scopeSummary, /inbound foreign flights to the US are exempt/i);
  assert.match(usDot.scopeSummary, /14 CFR Parts 259\s*&\s*260/i);
  assert.match(usDot.scopeSummary, /to, from, or within the United States/i);
  assert.match(usDot.extraordinaryCircumstancesExemption, /<=60-seat/i);
});

test("MCP handler and stdio binary work end to end", async () => {
  const handle = createMcpHandler();
  const listRes = handle({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } });
  assert.deepEqual(
    listRes.result.tools.map((t) => t.name),
    ["evaluate_eu261", "evaluate_shy_yolcu", "passenger_rights_summary"],
  );
  assert.ok(listRes.result.tools.every((t) => t.annotations.readOnlyHint === true));

  const protoRes = handle({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { _meta: META, name: "passenger_rights_summary", arguments: { toString: "x" } },
  });
  assert.equal(protoRes.result.isError, true);
  assert.match(protoRes.result.content[0].text, /unknown argument "toString"/);

  const protoCtorRes = handle({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { _meta: META, name: "passenger_rights_summary", arguments: { constructor: "x" } },
  });
  assert.equal(protoCtorRes.result.isError, true);
  assert.match(protoCtorRes.result.content[0].text, /unknown argument "constructor"/);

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
        params: { _meta: META, name: "passenger_rights_summary", arguments: {} },
      })}\n`,
    );
    child.stdin.end();
  });
  assert.equal(responses.length, 1);
  assert.equal(responses[0].result.isError, false);
  assert.equal(responses[0].result.structuredContent.regimes.length, 4);
});

test("country aliases (EL -> GR, UK -> GB), invalid ISO country rejection, and conditional verification flags", () => {
  // EU Greece alias EL maps cleanly to GR and enters EU261 scope
  const greece = evaluateEu261({
    originCountry: "EL",
    destinationCountry: "DE",
    operatingCarrierRegion: "eu",
    distanceKm: 1800,
    arrivalDelayMinutes: 200,
    disruptionType: "delay",
    extraordinaryCircumstances: false,
  });
  assert.equal(greece.regime, "EU261");
  assert.equal(greece.inScope, true);
  assert.equal(greece.eligible, true);
  assert.equal(greece.unconditionallyEligible, true);
  assert.equal(greece.requiresVerification, false);
  assert.equal(greece.actionRequired, null);
  assert.equal(greece.amount, 400);

  // Conditional eligibility (missing extraordinaryCircumstances) sets requiresVerification=true and unconditionallyEligible=false
  const conditional = evaluateEu261({
    originCountry: "DE",
    destinationCountry: "FR",
    operatingCarrierRegion: "eu",
    distanceKm: 500,
    arrivalDelayMinutes: 210,
    disruptionType: "delay",
  });
  assert.equal(conditional.eligible, true);
  assert.equal(conditional.eligibilityStatus, "conditional");
  assert.equal(conditional.unconditionallyEligible, false);
  assert.equal(conditional.requiresVerification, true);
  assert.match(conditional.actionRequired ?? "", /extraordinaryCircumstances/);

  // Invalid country codes throw instead of silently returning regime: "none"
  assert.throws(
    () =>
      evaluateEu261({
        originCountry: "ZZ",
        destinationCountry: "DE",
        operatingCarrierRegion: "eu",
        distanceKm: 1000,
        arrivalDelayMinutes: 200,
        disruptionType: "delay",
      }),
    /Invalid originCountry "ZZ"/,
  );
  assert.throws(
    () =>
      evaluateShyYolcu({
        flightType: "international",
        originCountry: "TR",
        destinationCountry: "QQ",
        distanceKm: 1000,
        arrivalDelayMinutes: 200,
        disruptionType: "delay",
      }),
    /Invalid destinationCountry "QQ"/,
  );

  // MCP handler returns isError: true for invalid country codes, supports case-insensitive enums,
  // exposes outputSchema on all tools, and rejects invalid JSON-RPC id types
  const handle = createMcpHandler();
  const listRes = handle({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } });
  for (const tool of listRes.result.tools) {
    assert.equal(tool.outputSchema?.type, "object", `missing outputSchema on ${tool.name}`);
  }

  const badCountryRes = handle({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      _meta: META,
      name: "evaluate_eu261",
      arguments: {
        originCountry: "ZZ",
        destinationCountry: "DE",
        operatingCarrierRegion: "eu",
        distanceKm: 1000,
        arrivalDelayMinutes: 200,
        disruptionType: "delay",
      },
    },
  });
  assert.equal(badCountryRes.result.isError, true);
  assert.match(badCountryRes.result.content[0].text, /Invalid originCountry "ZZ"/);

  const upperEnumsRes = handle({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: {
      _meta: META,
      name: "evaluate_eu261",
      arguments: {
        originCountry: "EL",
        destinationCountry: "UK",
        operatingCarrierRegion: "Non-EU",
        distanceKm: 2400,
        arrivalDelayMinutes: 210,
        disruptionType: "DELAY",
        extraordinaryCircumstances: false,
      },
    },
  });
  assert.equal(upperEnumsRes.result.isError, false);
  assert.equal(upperEnumsRes.result.structuredContent.regime, "EU261");
  assert.equal(upperEnumsRes.result.structuredContent.amount, 400);

  const lowerRegimesRes = handle({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: {
      _meta: META,
      name: "passenger_rights_summary",
      arguments: { regimes: ["eu261", "tr-shy-yolcu"] },
    },
  });
  assert.equal(lowerRegimesRes.result.isError, false);
  assert.deepEqual(
    lowerRegimesRes.result.structuredContent.regimes.map((r) => r.regime),
    ["EU261", "TR-SHY-YOLCU"],
  );

  for (const badId of [{ bad: true }, true, [], Number.NaN]) {
    const res = handle({ jsonrpc: "2.0", id: badId, method: "ping" });
    assert.equal(res.id, null);
    assert.equal(res.error.code, ERROR.invalidRequest);
    assert.match(res.error.message, /"id"/);
  }
});

test("Ercan (ECN / LCEN) in Northern Cyprus is excluded from EU261 under Protocol No. 10 and covered by SHY-YOLCU on TR routes", () => {
  // IST -> ECN on EU or non-EU carrier: EU261 does NOT apply (never €250)
  for (const carrier of ["non-eu", "eu", "uk"]) {
    const istToEcn = evaluateEu261({
      originCountry: "TR",
      destinationCountry: "CY",
      originAirport: "IST",
      destinationAirport: "ECN",
      operatingCarrierRegion: carrier,
      distanceKm: 797,
      arrivalDelayMinutes: 210,
      disruptionType: "delay",
      extraordinaryCircumstances: false,
    });
    assert.equal(istToEcn.regime, "none", `IST->ECN (${carrier}) must not trigger EU261/UK261`);
    assert.equal(istToEcn.inScope, false);
    assert.equal(istToEcn.eligible, false);
    assert.equal(istToEcn.amount, 0);
    assert.match(istToEcn.reason, /Protocol No\. 10/i);
    assert.match(istToEcn.reason, /SHY-YOLCU/);
    assert.match(istToEcn.legalCitation, /Protocol No\. 10/i);
  }

  // ECN -> IST on non-EU or EU carrier (using ICAO LCEN too): EU261 does NOT apply
  const ecnToIst = evaluateEu261({
    originCountry: "CY",
    destinationCountry: "TR",
    originAirport: "LCEN",
    destinationAirport: "IST",
    operatingCarrierRegion: "non-eu",
    distanceKm: 797,
    arrivalDelayMinutes: 240,
    disruptionType: "delay",
    extraordinaryCircumstances: false,
  });
  assert.equal(ecnToIst.regime, "none");
  assert.equal(ecnToIst.inScope, false);
  assert.equal(ecnToIst.eligible, false);
  assert.equal(ecnToIst.amount, 0);
  assert.match(ecnToIst.reason, /Protocol No\. 10/i);

  // ECN -> FRA (EU) on non-EU carrier: ECN is NOT an EU departure airport -> out of EU261 scope
  const ecnToEuNonEuCarrier = evaluateEu261({
    originCountry: "CY",
    destinationCountry: "DE",
    originAirport: "ECN",
    destinationAirport: "FRA",
    operatingCarrierRegion: "non-eu",
    distanceKm: 2650,
    arrivalDelayMinutes: 240,
    disruptionType: "delay",
    extraordinaryCircumstances: false,
  });
  assert.equal(ecnToEuNonEuCarrier.regime, "none");
  assert.equal(ecnToEuNonEuCarrier.inScope, false);
  assert.equal(ecnToEuNonEuCarrier.eligible, false);
  assert.equal(ecnToEuNonEuCarrier.amount, 0);

  // ECN -> FRA (EU) on EU carrier: in scope ONLY via Art. 3(1)(b) inbound arrival into DE on EU carrier
  const ecnToEuCarrier = evaluateEu261({
    originCountry: "CY",
    destinationCountry: "DE",
    originAirport: "ECN",
    destinationAirport: "FRA",
    operatingCarrierRegion: "eu",
    distanceKm: 2650,
    arrivalDelayMinutes: 240,
    disruptionType: "delay",
    extraordinaryCircumstances: false,
  });
  assert.equal(ecnToEuCarrier.regime, "EU261");
  assert.equal(ecnToEuCarrier.inScope, true);
  assert.equal(ecnToEuCarrier.eligible, true);
  assert.equal(ecnToEuCarrier.amount, 400);
  assert.ok(ecnToEuCarrier.assumptions.some((a) => /Protocol No\. 10/i.test(a)));

  // LHR -> ECN on EU carrier: UK261 applies with NO EU261 alternativeRegime because ECN is not EU261
  const lhrToEcn = evaluateEu261({
    originCountry: "GB",
    destinationCountry: "CY",
    originAirport: "LHR",
    destinationAirport: "ECN",
    operatingCarrierRegion: "eu",
    distanceKm: 3250,
    arrivalDelayMinutes: 240,
    disruptionType: "delay",
    extraordinaryCircumstances: false,
  });
  assert.equal(lhrToEcn.regime, "UK261");
  assert.equal(lhrToEcn.alternativeRegime, null);

  // Republic of Cyprus (LCA -> IST) IS in EU261 scope
  const lcaToIst = evaluateEu261({
    originCountry: "CY",
    destinationCountry: "TR",
    originAirport: "LCA",
    destinationAirport: "IST",
    operatingCarrierRegion: "non-eu",
    distanceKm: 825,
    arrivalDelayMinutes: 210,
    disruptionType: "delay",
    extraordinaryCircumstances: false,
  });
  assert.equal(lcaToIst.regime, "EU261");
  assert.equal(lcaToIst.inScope, true);
  assert.equal(lcaToIst.eligible, true);
  assert.equal(lcaToIst.unconditionallyEligible, true);
  assert.equal(lcaToIst.amount, 250);

  // Cyprus ('CY') WITHOUT originAirport/destinationAirport must require verification (never unconditionallyEligible)
  const cyUnverified = evaluateEu261({
    originCountry: "CY",
    destinationCountry: "TR",
    operatingCarrierRegion: "non-eu",
    distanceKm: 800,
    arrivalDelayMinutes: 210,
    disruptionType: "delay",
    extraordinaryCircumstances: false,
  });
  assert.equal(cyUnverified.eligibilityStatus, "conditional");
  assert.equal(cyUnverified.unconditionallyEligible, false);
  assert.equal(cyUnverified.requiresVerification, true);
  assert.ok(cyUnverified.missingInputs.includes("originAirport"));
  assert.ok(cyUnverified.assumptions.some((a) => /Protocol No\. 10/i.test(a)));

  // SHY-YOLCU covers IST <-> ECN as international <=1500km (€250) and rejects domestic classification for ECN
  const shyIstEcn = evaluateShyYolcu({
    flightType: "international",
    originCountry: "TR",
    destinationCountry: "CY",
    originAirport: "IST",
    destinationAirport: "ECN",
    distanceKm: 797,
    arrivalDelayMinutes: 210,
    disruptionType: "delay",
    extraordinaryCircumstances: false,
  });
  assert.equal(shyIstEcn.regime, "TR-SHY-YOLCU");
  assert.equal(shyIstEcn.inScope, true);
  assert.equal(shyIstEcn.eligible, true);
  assert.equal(shyIstEcn.amountEur, 250);

  const shyEcnDomestic = evaluateShyYolcu({
    flightType: "domestic",
    originAirport: "IST",
    destinationAirport: "ECN",
    distanceKm: 797,
    arrivalDelayMinutes: 210,
    disruptionType: "delay",
    extraordinaryCircumstances: false,
  });
  assert.equal(shyEcnDomestic.inScope, false);
  assert.match(shyEcnDomestic.reason, /international/i);

  // MCP tool call rejects ECN under evaluate_eu261 via originAirport/destinationAirport
  const handle = createMcpHandler();
  const rpcRes = handle({
    jsonrpc: "2.0",
    id: "ecn-1",
    method: "tools/call",
    params: {
      _meta: META,
      name: "evaluate_eu261",
      arguments: {
        originCountry: "TR",
        destinationCountry: "CY",
        originAirport: "IST",
        destinationAirport: "ECN",
        operatingCarrierRegion: "eu",
        distanceKm: 797,
        arrivalDelayMinutes: 210,
        disruptionType: "delay",
        extraordinaryCircumstances: false,
      },
    },
  });
  assert.equal(rpcRes.result.isError, false);
  assert.equal(rpcRes.result.structuredContent.regime, "none");
  assert.equal(rpcRes.result.structuredContent.eligible, false);
  assert.equal(rpcRes.result.structuredContent.amount, 0);
});

test("SHY-YOLCU denied boarding is NEVER marked unconditionallyEligible and states Art. 2(1)(a), Art. 4(1)(n), Art. 5 & Art. 8 conditions", () => {
  // International TR departure denied boarding with all scope fields supplied
  const intlIdb = evaluateShyYolcu({
    flightType: "international",
    originCountry: "TR",
    destinationCountry: "DE",
    distanceKm: 1865,
    arrivalDelayMinutes: 240,
    disruptionType: "denied-boarding",
    rerouted: false,
    extraordinaryCircumstances: false,
  });
  assert.equal(intlIdb.regime, "TR-SHY-YOLCU");
  assert.equal(intlIdb.inScope, true);
  assert.equal(intlIdb.eligible, true);
  assert.equal(intlIdb.eligibilityStatus, "conditional");
  assert.equal(intlIdb.unconditionallyEligible, false);
  assert.equal(intlIdb.requiresVerification, true);
  assert.ok(intlIdb.actionRequired !== null);
  assert.equal(intlIdb.amountEur, 400);
  assert.match(intlIdb.reason, /Conditionally eligible/i);
  assert.match(intlIdb.reason, /against the passenger's will/i);
  assert.match(intlIdb.reason, /confirmed reservation/i);
  assert.match(intlIdb.reason, /timely check-in/i);
  assert.match(intlIdb.reason, /health, safety, security, or inadequate travel documentation/i);
  assert.ok(
    intlIdb.assumptions.some((a) => /Art\. 2\(1\)\(a\)/.test(a) && /Art\. 4\(1\)\(n\)/.test(a) && /inadequate travel documentation/i.test(a)),
  );
  assert.ok(
    intlIdb.assumptions.every((a) => !/Art\. 4\(1\)\(ğ\)/.test(a) && !/Art\. 2\(2\)/.test(a)),
    "Must not cite wrong SHY-YOLCU articles 4(1)(ğ) or 2(2)",
  );

  // passenger_rights_summary also cites Art. 2(1)(a) and Art. 4(1)(n), never 2(2) or 4(1)(ğ)
  const shySummary = passengerRightsSummary(["TR-SHY-YOLCU"]).regimes[0];
  assert.match(shySummary.extraordinaryCircumstancesExemption, /Art\. 2\(1\)\(a\)/);
  assert.match(shySummary.extraordinaryCircumstancesExemption, /Art\. 4\(1\)\(n\)/);
  assert.doesNotMatch(shySummary.extraordinaryCircumstancesExemption, /Art\. 4\(1\)\(ğ\)|Art\. 2\(2\)/);

  // Domestic TR denied boarding is ALSO conditional (never unconditional)
  const domesticIdb = evaluateShyYolcu({
    flightType: "domestic",
    originCountry: "TR",
    destinationCountry: "TR",
    distanceKm: 482,
    arrivalDelayMinutes: 180,
    disruptionType: "denied-boarding",
    rerouted: false,
  });
  assert.equal(domesticIdb.eligible, true);
  assert.equal(domesticIdb.eligibilityStatus, "conditional");
  assert.equal(domesticIdb.unconditionallyEligible, false);
  assert.equal(domesticIdb.requiresVerification, true);
  assert.ok(domesticIdb.actionRequired !== null);
  assert.equal(domesticIdb.amountEur, 100);
});

test("SHY-YOLCU Art. 6(2) cancellation rerouting bounds are inclusive at exact 240 min (7-13d) and 120 min (<7d)", () => {
  // 7-13 days notice, rerouted <=2h earlier and arrives EXACTLY 240 min ("en fazla 4 saat") -> €0 (exempt!)
  const exact240 = evaluateShyYolcu({
    flightType: "international",
    originCountry: "TR",
    destinationCountry: "DE",
    distanceKm: 2000,
    arrivalDelayMinutes: 240,
    disruptionType: "cancellation",
    noticeDaysBeforeDeparture: 10,
    extraordinaryCircumstances: false,
    rerouted: true,
    reroutedDepartureEarlierMinutes: 120,
  });
  assert.equal(exact240.eligible, false);
  assert.equal(exact240.eligibilityStatus, "ineligible");
  assert.equal(exact240.amountEur, 0);

  // 7-13 days notice, arrives 241 min -> triggers €400 compensation
  const over240 = evaluateShyYolcu({
    flightType: "international",
    originCountry: "TR",
    destinationCountry: "DE",
    distanceKm: 2000,
    arrivalDelayMinutes: 241,
    disruptionType: "cancellation",
    noticeDaysBeforeDeparture: 10,
    extraordinaryCircumstances: false,
    rerouted: true,
    reroutedDepartureEarlierMinutes: 120,
  });
  assert.equal(over240.eligible, true);
  assert.equal(over240.eligibilityStatus, "eligible");
  assert.equal(over240.amountEur, 400);

  // 7-13 days notice, exact 240 min without reroutedDepartureEarlierMinutes -> unknown (not €400!)
  const exact240MissingDep = evaluateShyYolcu({
    flightType: "international",
    originCountry: "TR",
    destinationCountry: "DE",
    distanceKm: 2000,
    arrivalDelayMinutes: 240,
    disruptionType: "cancellation",
    noticeDaysBeforeDeparture: 10,
    extraordinaryCircumstances: false,
    rerouted: true,
  });
  assert.equal(exact240MissingDep.eligible, false);
  assert.equal(exact240MissingDep.eligibilityStatus, "unknown");
  assert.equal(exact240MissingDep.amountEur, 0);
  assert.ok(exact240MissingDep.missingInputs.includes("reroutedDepartureEarlierMinutes"));

  // <7 days notice, rerouted <=1h earlier and arrives EXACTLY 120 min ("en fazla 2 saat") -> €0 (exempt!)
  const exact120 = evaluateShyYolcu({
    flightType: "international",
    originCountry: "TR",
    destinationCountry: "DE",
    distanceKm: 2000,
    arrivalDelayMinutes: 120,
    disruptionType: "cancellation",
    noticeDaysBeforeDeparture: 3,
    extraordinaryCircumstances: false,
    rerouted: true,
    reroutedDepartureEarlierMinutes: 60,
  });
  assert.equal(exact120.eligible, false);
  assert.equal(exact120.eligibilityStatus, "ineligible");
  assert.equal(exact120.amountEur, 0);

  // <7 days notice, arrives 121 min -> triggers compensation (€200 with Art. 8(3) 50% reduction for 1500-3500km <=180m)
  const over120 = evaluateShyYolcu({
    flightType: "international",
    originCountry: "TR",
    destinationCountry: "DE",
    distanceKm: 2000,
    arrivalDelayMinutes: 121,
    disruptionType: "cancellation",
    noticeDaysBeforeDeparture: 3,
    extraordinaryCircumstances: false,
    rerouted: true,
    reroutedDepartureEarlierMinutes: 60,
  });
  assert.equal(over120.eligible, true);
  assert.equal(over120.eligibilityStatus, "eligible");
  assert.equal(over120.amountEur, 200);
  assert.equal(over120.reductionApplied, true);

  // <7 days notice, exact 120 min without reroutedDepartureEarlierMinutes -> unknown (not €200!)
  const exact120MissingDep = evaluateShyYolcu({
    flightType: "international",
    originCountry: "TR",
    destinationCountry: "DE",
    distanceKm: 2000,
    arrivalDelayMinutes: 120,
    disruptionType: "cancellation",
    noticeDaysBeforeDeparture: 3,
    extraordinaryCircumstances: false,
    rerouted: true,
  });
  assert.equal(exact120MissingDep.eligible, false);
  assert.equal(exact120MissingDep.eligibilityStatus, "unknown");
  assert.equal(exact120MissingDep.amountEur, 0);
  assert.ok(exact120MissingDep.missingInputs.includes("reroutedDepartureEarlierMinutes"));
});

test("evaluate_eu261 validates Cyprus airport codes and rejects airport/country mismatches on TR -> CY routes", () => {
  // TR -> CY with destinationAirport "IST" (belongs to TR, not CY!) must throw, NEVER return €250
  assert.throws(
    () =>
      evaluateEu261({
        originCountry: "TR",
        destinationCountry: "CY",
        originAirport: "IST",
        destinationAirport: "IST",
        operatingCarrierRegion: "eu",
        distanceKm: 800,
        arrivalDelayMinutes: 210,
        disruptionType: "delay",
        extraordinaryCircumstances: false,
      }),
    /belongs to country "TR", not "CY"/i,
  );

  // TR -> CY with unknown destinationAirport "ZZZ" must throw, NEVER return €250
  assert.throws(
    () =>
      evaluateEu261({
        originCountry: "TR",
        destinationCountry: "CY",
        originAirport: "IST",
        destinationAirport: "ZZZ",
        operatingCarrierRegion: "eu",
        distanceKm: 800,
        arrivalDelayMinutes: 210,
        disruptionType: "delay",
        extraordinaryCircumstances: false,
      }),
    /Unrecognized Cyprus airport code "ZZZ"/i,
  );

  // General airport/country mismatch (DE + LHR) also throws
  assert.throws(
    () =>
      evaluateEu261({
        originCountry: "DE",
        destinationCountry: "FR",
        originAirport: "LHR",
        destinationAirport: "CDG",
        operatingCarrierRegion: "eu",
        distanceKm: 500,
        arrivalDelayMinutes: 210,
        disruptionType: "delay",
        extraordinaryCircumstances: false,
      }),
    /belongs to country "GB", not "DE"/i,
  );

  // TR -> CY with ECN: suspended under Protocol No. 10 -> regime: "none", amount: 0
  const trToEcn = evaluateEu261({
    originCountry: "TR",
    destinationCountry: "CY",
    originAirport: "IST",
    destinationAirport: "ECN",
    operatingCarrierRegion: "eu",
    distanceKm: 800,
    arrivalDelayMinutes: 210,
    disruptionType: "delay",
    extraordinaryCircumstances: false,
  });
  assert.equal(trToEcn.regime, "none");
  assert.equal(trToEcn.eligible, false);
  assert.equal(trToEcn.amount, 0);

  // TR -> CY with verified Republic of Cyprus airports (LCA, PFO) on EU carrier -> EU261 €250
  for (const cyAirport of ["LCA", "LCLK", "PFO", "LCPH"]) {
    const verified = evaluateEu261({
      originCountry: "TR",
      destinationCountry: "CY",
      originAirport: "IST",
      destinationAirport: cyAirport,
      operatingCarrierRegion: "eu",
      distanceKm: 800,
      arrivalDelayMinutes: 210,
      disruptionType: "delay",
      extraordinaryCircumstances: false,
    });
    assert.equal(verified.regime, "EU261");
    assert.equal(verified.eligible, true);
    assert.equal(verified.unconditionallyEligible, true);
    assert.equal(verified.amount, 250);
  }

  // MCP tool returns isError: true for TR -> CY with destinationAirport "ZZZ" or "IST"
  const handle = createMcpHandler();
  for (const badAirport of ["IST", "ZZZ"]) {
    const rpcRes = handle({
      jsonrpc: "2.0",
      id: `cy-bad-${badAirport}`,
      method: "tools/call",
      params: {
        _meta: META,
        name: "evaluate_eu261",
        arguments: {
          originCountry: "TR",
          destinationCountry: "CY",
          destinationAirport: badAirport,
          operatingCarrierRegion: "eu",
          distanceKm: 800,
          arrivalDelayMinutes: 210,
          disruptionType: "delay",
          extraordinaryCircumstances: false,
        },
      },
    });
    assert.equal(rpcRes.result.isError, true, `TR->CY with ${badAirport} must return isError: true`);
  }
});

test("evaluate_shy_yolcu detects domestic TR->TR routes even when flightType: 'international' is passed", () => {
  // Case 1: flightType: "international" with explicit TR->TR countries and IST->ESB airports -> €100 domestic
  const withCountries = evaluateShyYolcu({
    flightType: "international",
    originCountry: "TR",
    destinationCountry: "TR",
    originAirport: "IST",
    destinationAirport: "ESB",
    distanceKm: 365,
    arrivalDelayMinutes: 210,
    disruptionType: "delay",
    extraordinaryCircumstances: false,
  });
  assert.equal(withCountries.regime, "TR-SHY-YOLCU");
  assert.equal(withCountries.inScope, true);
  assert.equal(withCountries.flightType, "domestic");
  assert.equal(withCountries.distanceBand, "domestic");
  assert.equal(withCountries.baseAmountEur, 100);
  assert.equal(withCountries.amountEur, 100);
  assert.equal(withCountries.formattedAmount, "€100");
  assert.equal(withCountries.eligible, true);
  assert.equal(withCountries.eligibilityStatus, "eligible");
  assert.ok(
    withCountries.assumptions.some((a) => /overridden to "domestic"/i.test(a) && /IST–ESB/.test(a)),
  );

  // Case 2: flightType: "international" with ONLY IST->ESB airports (no originCountry/destinationCountry) -> €100 domestic
  const airportsOnly = evaluateShyYolcu({
    flightType: "international",
    originAirport: "IST",
    destinationAirport: "ESB",
    distanceKm: 365,
    arrivalDelayMinutes: 210,
    disruptionType: "delay",
    extraordinaryCircumstances: false,
  });
  assert.equal(airportsOnly.inScope, true);
  assert.equal(airportsOnly.flightType, "domestic");
  assert.equal(airportsOnly.distanceBand, "domestic");
  assert.equal(airportsOnly.baseAmountEur, 100);
  assert.equal(airportsOnly.amountEur, 100);
  assert.ok(airportsOnly.assumptions.some((a) => /overridden to "domestic"/i.test(a)));

  // Case 3: Regional DHMI Turkish airports (RZV -> YKO) and ICAO codes (LTFM -> LTAC) also detected as domestic
  const regional = evaluateShyYolcu({
    flightType: "international",
    originAirport: "RZV",
    destinationAirport: "YKO",
    distanceKm: 520,
    arrivalDelayMinutes: 200,
    disruptionType: "delay",
    extraordinaryCircumstances: false,
  });
  assert.equal(regional.flightType, "domestic");
  assert.equal(regional.amountEur, 100);

  const icaoTr = evaluateShyYolcu({
    flightType: "international",
    originAirport: "LTFM",
    destinationAirport: "LTAC",
    distanceKm: 365,
    arrivalDelayMinutes: 200,
    disruptionType: "delay",
    extraordinaryCircumstances: false,
  });
  assert.equal(icaoTr.flightType, "domestic");
  assert.equal(icaoTr.amountEur, 100);

  // Case 4: Countries TR->TR without airport codes -> €100 domestic
  const countriesOnly = evaluateShyYolcu({
    flightType: "international",
    originCountry: "TR",
    destinationCountry: "TR",
    distanceKm: 450,
    arrivalDelayMinutes: 200,
    disruptionType: "delay",
    extraordinaryCircumstances: false,
  });
  assert.equal(countriesOnly.flightType, "domestic");
  assert.equal(countriesOnly.amountEur, 100);

  // Case 5: IST -> ECN (Northern Cyprus) MUST remain international (€250), NEVER overridden to domestic
  const istEcn = evaluateShyYolcu({
    flightType: "international",
    originAirport: "IST",
    destinationAirport: "ECN",
    distanceKm: 797,
    arrivalDelayMinutes: 210,
    disruptionType: "delay",
    extraordinaryCircumstances: false,
  });
  assert.equal(istEcn.flightType, "international");
  assert.equal(istEcn.distanceBand, "<=1500km");
  assert.equal(istEcn.amountEur, 250);
});
