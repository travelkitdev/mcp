import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  AIRPORTS,
  ERROR,
  EU261_COUNTRIES,
  METRO_AREAS,
  calculateAirportDistance,
  createMcpHandler,
  eu261DistanceBand,
  findNearbyAirports,
  lookupAirports,
  normalizeText,
  resolveAirport,
} from "../dist/index.js";

const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "test", version: "0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

test("dataset integrity: unique codes, valid coordinates, valid IANA timezones, valid metro refs", () => {
  assert.ok(AIRPORTS.length >= 100, `expected >= 100 airports, got ${AIRPORTS.length}`);
  assert.ok(METRO_AREAS.length >= 25, `expected >= 25 metro areas, got ${METRO_AREAS.length}`);

  const iatas = new Set();
  const icaos = new Set();
  for (const a of AIRPORTS) {
    assert.match(a.iata, /^[A-Z]{3}$/);
    assert.match(a.icao, /^[A-Z]{4}$/);
    assert.ok(!iatas.has(a.iata), `duplicate IATA ${a.iata}`);
    assert.ok(!icaos.has(a.icao), `duplicate ICAO ${a.icao}`);
    iatas.add(a.iata);
    icaos.add(a.icao);
    assert.ok(a.lat >= -90 && a.lat <= 90, `lat out of range for ${a.iata}`);
    assert.ok(a.lon >= -180 && a.lon <= 180, `lon out of range for ${a.iata}`);
    // Validate IANA timezone identifier
    assert.doesNotThrow(() => new Intl.DateTimeFormat("en-US", { timeZone: a.tz }));
  }

  for (const m of METRO_AREAS) {
    assert.match(m.code, /^[A-Z]{3}$/);
    assert.ok(m.airports.length >= 1);
    for (const code of m.airports) {
      assert.ok(iatas.has(code), `metro ${m.code} references missing airport ${code}`);
    }
  }
});

test("airport_lookup resolves IATA, ICAO, metro area, and city/country queries", () => {
  const ist = lookupAirports("ist");
  assert.equal(ist.matchType, "iata");
  assert.equal(ist.airports[0]?.iata, "IST");
  assert.equal(ist.metro?.code, "IST");
  assert.ok(ist.airports.some((a) => a.iata === "SAW"));

  const icao = lookupAirports("EGLL");
  assert.equal(icao.matchType, "icao");
  assert.equal(icao.airports[0]?.iata, "LHR");
  assert.equal(icao.metro?.code, "LON");

  const lon = lookupAirports("LON");
  assert.equal(lon.matchType, "metro");
  assert.equal(lon.airports.length, 5);
  assert.ok(lon.airports.some((a) => a.iata === "LGW"));

  const tokyo = lookupAirports("Tokyo");
  assert.equal(tokyo.matchType, "search");
  assert.ok(tokyo.airports.some((a) => a.iata === "HND"));
  assert.ok(tokyo.airports.some((a) => a.iata === "NRT"));

  const jp = lookupAirports("Japan");
  assert.ok(jp.airports.length >= 4);

  const none = lookupAirports("AtlantisXYZ");
  assert.equal(none.matchType, "none");
  assert.equal(none.total, 0);
});

test("airport_distance computes accurate Haversine distances and EU261 bands", () => {
  // LHR <-> CDG (~344 km -> <=1500km)
  const shortHaul = calculateAirportDistance("LHR", "CDG");
  assert.ok(shortHaul.distanceKm > 320 && shortHaul.distanceKm < 370);
  assert.equal(shortHaul.eu261Band, "<=1500km");
  assert.ok(shortHaul.distanceNm > 170 && shortHaul.distanceNm < 200);

  // IST <-> LHR (~2500 km -> 1500-3500km) using ICAO & IATA mixed
  const medHaul = calculateAirportDistance("LTFM", "LHR");
  assert.ok(medHaul.distanceKm > 2400 && medHaul.distanceKm < 2600);
  assert.equal(medHaul.eu261Band, "1500-3500km");

  // LHR <-> JFK (~5540 km -> >3500km)
  const longHaul = calculateAirportDistance("LHR", "JFK");
  assert.ok(longHaul.distanceKm > 5400 && longHaul.distanceKm < 5700);
  assert.equal(longHaul.eu261Band, ">3500km");
  assert.ok(longHaul.estimatedFlightMinutes >= 400);

  // CDG <-> JFK (~5835 km -> >3500km, non-intra-EU)
  const cdgJfk = calculateAirportDistance("CDG", "JFK");
  assert.ok(cdgJfk.distanceKm > 5700 && cdgJfk.distanceKm < 6000);
  assert.equal(cdgJfk.eu261Band, ">3500km");

  // KEF (IS, EEA) <-> ATH (GR, EU) (~4200.7 km -> intra-eu>1500km per EC 261/2004 Art. 7(1)(b))
  const kefAth = calculateAirportDistance("KEF", "ATH");
  assert.ok(kefAth.distanceKm > 4100 && kefAth.distanceKm < 4300);
  assert.equal(kefAth.eu261Band, "intra-eu>1500km");

  // OTP (RO, EU) <-> KEF (IS, EEA) (~3689.6 km -> intra-eu>1500km per EC 261/2004 Art. 7(1)(b))
  const otpKef = calculateAirportDistance("OTP", "KEF");
  assert.ok(otpKef.distanceKm > 3600 && otpKef.distanceKm < 3800);
  assert.equal(otpKef.eu261Band, "intra-eu>1500km");

  // Same airport -> 0
  const zero = calculateAirportDistance("IST", "IST");
  assert.equal(zero.distanceKm, 0);
  assert.equal(zero.estimatedFlightMinutes, 0);

  assert.equal(eu261DistanceBand(1500), "<=1500km");
  assert.equal(eu261DistanceBand(1500.1), "1500-3500km");
  assert.equal(eu261DistanceBand(3500), "1500-3500km");
  assert.equal(eu261DistanceBand(3500.1), ">3500km");
  assert.equal(
    eu261DistanceBand(4200, { fromCountry: "IS", toCountry: "GR" }),
    "intra-eu>1500km",
  );
  assert.equal(
    eu261DistanceBand(4200, { fromCountry: "ch", toCountry: "is" }),
    "intra-eu>1500km",
  );
  assert.equal(
    eu261DistanceBand(4200, { fromCountry: "GB", toCountry: "US" }),
    ">3500km",
  );
  assert.equal(
    eu261DistanceBand(2500, { fromCountry: "DE", toCountry: "GR" }),
    "1500-3500km",
  );

  // French outermost regions (TFEU Art. 355(1)) > 3,500 km to/from EU are intra-eu>1500km
  for (const code of ["RE", "GP", "MQ", "GF", "YT", "MF"]) {
    assert.ok(EU261_COUNTRIES.has(code), `EU261_COUNTRIES must include ${code}`);
    assert.equal(
      eu261DistanceBand(6850, { fromCountry: "FR", toCountry: code }),
      "intra-eu>1500km",
    );
  }
  assert.equal(
    eu261DistanceBand(9350, { fromCountry: "RE", toCountry: "FR" }),
    "intra-eu>1500km",
  );
  assert.equal(
    eu261DistanceBand(4000, { fromCountry: "RE", toCountry: "ZA" }),
    ">3500km",
  );

  assert.equal(resolveAirport("UNKNOWN"), undefined);
});

test("airports_nearby returns sorted airports within radius", () => {
  // Central London coordinates
  const nearLondon = findNearbyAirports(51.5074, -0.1278, 100, 10);
  assert.ok(nearLondon.total >= 5);
  assert.equal(nearLondon.airports[0]?.iata, "LCY");
  for (let i = 1; i < nearLondon.airports.length; i++) {
    assert.ok(nearLondon.airports[i].distanceKm >= nearLondon.airports[i - 1].distanceKm);
  }
});

test("MCP handler supports dual-era (2026-07-28 and legacy 2025-11-25) and validates errors", () => {
  const modernHandler = createMcpHandler();
  const listRes = modernHandler({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: { _meta: META },
  });
  assert.equal(listRes.result.resultType, "complete");
  assert.deepEqual(
    listRes.result.tools.map((t) => t.name),
    ["airport_lookup", "airport_distance", "airports_nearby"],
  );
  assert.ok(listRes.result.tools.every((t) => t.annotations.readOnlyHint === true));

  const callRes = modernHandler({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { _meta: META, name: "airport_distance", arguments: { from: "IST", to: "JFK" } },
  });
  assert.equal(callRes.result.isError, false);
  assert.equal(callRes.result.structuredContent.eu261Band, ">3500km");

  const badRes = modernHandler({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { _meta: META, name: "airport_distance", arguments: { from: "ZZZ", to: "LHR" } },
  });
  assert.equal(badRes.result.isError, true);

  // Prototype keys (toString / constructor) must be rejected as unknown arguments
  const protoToString = modernHandler({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { _meta: META, name: "airport_lookup", arguments: { query: "IST", toString: "x" } },
  });
  assert.equal(protoToString.result.isError, true);
  assert.match(protoToString.result.content[0].text, /unknown argument "toString"/);

  const protoCtor = modernHandler({
    jsonrpc: "2.0",
    id: 5,
    method: "tools/call",
    params: { _meta: META, name: "airport_lookup", arguments: { query: "IST", constructor: "x" } },
  });
  assert.equal(protoCtor.result.isError, true);
  assert.match(protoCtor.result.content[0].text, /unknown argument "constructor"/);

  const legacyHandler = createMcpHandler();
  const initRes = legacyHandler({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "0" } },
  });
  assert.equal(initRes.result.protocolVersion, "2025-11-25");
  assert.equal(legacyHandler({ jsonrpc: "2.0", method: "notifications/initialized" }), null);

  const legacyCall = legacyHandler({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "airports_nearby", arguments: { lat: 41.0082, lon: 28.9784, radiusKm: 100 } },
  });
  assert.equal(legacyCall.result.isError, false);
  assert.ok(!("resultType" in legacyCall.result));
  assert.ok(legacyCall.result.structuredContent.airports.some((a) => a.iata === "IST"));
});

test("stdio binary responds to JSON-RPC end to end", async () => {
  const bin = fileURLToPath(new URL("../dist/bin.js", import.meta.url));
  const messages = [
    { jsonrpc: "2.0", id: 1, method: "server/discover", params: { _meta: META } },
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { _meta: META, name: "airport_lookup", arguments: { query: "NYC" } },
    },
  ];

  const responses = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [bin], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) return reject(new Error(`exit ${code}`));
      resolve(out.split("\n").filter(Boolean).map((l) => JSON.parse(l)));
    });
    for (const m of messages) child.stdin.write(`${JSON.stringify(m)}\n`);
    child.stdin.end();
  });

  assert.equal(responses.length, 2);
  assert.ok(responses[0].result.supportedVersions.includes("2026-07-28"));
  assert.equal(responses[1].result.structuredContent.metro.code, "NYC");
});

test("metro areas explicitly distinguish official IATA metro codes from TravelKit groupings", () => {
  const sfo = METRO_AREAS.find((m) => m.code === "SFO");
  const mia = METRO_AREAS.find((m) => m.code === "MIA");
  const nyc = METRO_AREAS.find((m) => m.code === "NYC");
  const lon = METRO_AREAS.find((m) => m.code === "LON");

  assert.equal(sfo?.codeType, "travelkit-metro-group");
  assert.equal(mia?.codeType, "travelkit-metro-group");
  assert.equal(nyc?.codeType, "iata-metro");
  assert.equal(lon?.codeType, "iata-metro");
});

test("Turkish Unicode normalization matches Istanbul, Izmir, Cukurova, Nevsehir, and Diyarbakir", () => {
  assert.equal(normalizeText("İstanbul"), "istanbul");
  assert.equal(normalizeText("İSTANBUL"), "istanbul");
  assert.equal(normalizeText("Diyarbakır"), "diyarbakir");

  for (const variant of ["İstanbul", "Istanbul", "istanbul", "İSTANBUL"]) {
    const res = lookupAirports(variant);
    assert.equal(res.matchType, "search", `variant ${variant}`);
    assert.deepEqual(
      res.airports.map((a) => a.iata),
      ["IST", "SAW"],
      `expected exact [IST, SAW] for "${variant}"`,
    );
    assert.equal(res.metro?.code, "IST");
  }

  assert.equal(lookupAirports("İzmir").airports[0]?.iata, "ADB");
  assert.equal(lookupAirports("Çukurova").airports[0]?.iata, "COV");
  assert.equal(lookupAirports("Cukurova").airports[0]?.iata, "COV");
  assert.equal(lookupAirports("Nevşehir").airports[0]?.iata, "NAV");
  assert.equal(lookupAirports("Diyarbakır").airports[0]?.iata, "DIY");
});

test("expanded dataset includes Turkish civil airports, European hubs, and EU outermost-region airports", () => {
  assert.ok(AIRPORTS.length >= 200, `expected >= 200 airports, got ${AIRPORTS.length}`);

  for (const code of [
    "LUX", "ZAG", "SOF", "NAP",
    "DLM", "BJV", "TZX", "GZT", "ASR", "COV", "ADA", "NAV", "GZP", "ECN",
    "KYA", "SZF", "DIY", "ERZ", "VAN",
    "ADF", "AJI", "AOE", "BAL", "BGG", "BZI", "CKZ", "DNZ", "EDO", "ERC",
    "EZS", "GKD", "GNY", "HTY", "IGD", "ISE", "KCM", "KCO", "KFS", "KSY",
    "KZR", "MLX", "MQM", "MSR", "MZH", "NKT", "NOP", "OGU", "ONQ", "RZV",
    "SXZ", "TEQ", "TJK", "USQ", "VAS", "YEI", "YKO",
    "RUN", "PTP", "FDF", "LPA", "TFS", "FNC", "SVO", "RHO", "CFU", "SPU",
    "DBV", "FAO", "SSH", "HRG",
  ]) {
    const res = lookupAirports(code);
    assert.equal(res.matchType, "iata", `expected IATA match for ${code}`);
    assert.equal(res.airports[0]?.iata, code);
  }

  // Verify newly added European capitals/hubs resolve by ICAO and have accurate country/timezone
  assert.equal(resolveAirport("ELLX")?.iata, "LUX");
  assert.equal(resolveAirport("LDZA")?.iata, "ZAG");
  assert.equal(resolveAirport("LBSF")?.iata, "SOF");
  assert.equal(resolveAirport("LIRN")?.iata, "NAP");
  assert.equal(resolveAirport("RZV")?.icao, "LTFO");
  assert.equal(resolveAirport("YKO")?.icao, "LTCW");
  assert.equal(resolveAirport("NKT")?.icao, "LTCV");
  assert.equal(resolveAirport("KZR")?.icao, "LTBZ");
  assert.equal(resolveAirport("OGU")?.icao, "LTCB");

  // All Turkish airports use Europe/Istanbul timezone
  const trAirports = AIRPORTS.filter((a) => a.country === "TR");
  assert.ok(trAirports.length >= 54, `expected >= 54 Turkish airports, got ${trAirports.length}`);
  for (const tr of trAirports) {
    assert.equal(tr.tz, "Europe/Istanbul", `${tr.iata} should use Europe/Istanbul`);
  }

  // COV and ADA include clear notes distinguishing 2024 commercial transition
  const cov = resolveAirport("COV");
  const ada = resolveAirport("ADA");
  assert.ok(cov?.note?.includes("2024"));
  assert.ok(ada?.note?.includes("COV"));

  // CDG <-> RUN (>9,000 km intra-EU outermost region -> intra-eu>1500km)
  const cdgRun = calculateAirportDistance("CDG", "RUN");
  assert.ok(cdgRun.distanceKm > 9000 && cdgRun.distanceKm < 9600);
  assert.equal(cdgRun.eu261Band, "intra-eu>1500km");

  // CDG <-> PTP and CDG <-> FDF (>6,500 km intra-EU outermost regions -> intra-eu>1500km)
  assert.equal(calculateAirportDistance("CDG", "PTP").eu261Band, "intra-eu>1500km");
  assert.equal(calculateAirportDistance("CDG", "FDF").eu261Band, "intra-eu>1500km");

  // Marmaris nearby search finds DLM and BJV within 150 km
  const marmaris = findNearbyAirports(36.85, 28.27, 150, 10);
  const nearbyCodes = marmaris.airports.map((a) => a.iata);
  assert.ok(nearbyCodes.includes("DLM"), `expected DLM near Marmaris, got ${nearbyCodes}`);
  assert.ok(nearbyCodes.includes("BJV"), `expected BJV near Marmaris, got ${nearbyCodes}`);
});

test("unknown 3-letter uppercase IATA codes return 0 results with note instead of substring matches", () => {
  for (const code of ["QQQ", "ZZZ", "XZY"]) {
    const res = lookupAirports(code);
    assert.equal(res.matchType, "none", `expected none for ${code}`);
    assert.equal(res.total, 0);
    assert.deepEqual(res.airports, []);
    assert.equal(typeof res.note, "string");
    assert.ok(res.note.includes(code));
  }

  // Lowercase/mixed-case city or country queries still use substring search
  const canada = lookupAirports("canada");
  assert.equal(canada.matchType, "search");
  assert.ok(canada.airports.some((a) => a.iata === "YYZ"));

  const vancouver = lookupAirports("vanc");
  assert.equal(vancouver.matchType, "search");
  assert.ok(vancouver.airports.some((a) => a.iata === "YVR"));
});

test("MCP handler exposes outputSchema on all tools and rejects invalid JSON-RPC id types", () => {
  const handle = createMcpHandler();
  const listRes = handle({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } });
  for (const tool of listRes.result.tools) {
    assert.equal(tool.outputSchema?.type, "object", `missing outputSchema on ${tool.name}`);
  }

  for (const badId of [{ bad: true }, true, [], Number.NaN]) {
    const res = handle({ jsonrpc: "2.0", id: badId, method: "ping" });
    assert.equal(res.id, null);
    assert.equal(res.error.code, ERROR.invalidRequest);
    assert.match(res.error.message, /"id"/);
  }
});

test("Ercan (ECN) is flagged euAcquisSuspended under Protocol No. 10 and excluded from intra-EU261 bands (unlike LCA/PFO)", () => {
  const ecn = resolveAirport("ECN");
  const lca = resolveAirport("LCA");
  const pfo = resolveAirport("PFO");
  assert.ok(ecn);
  assert.ok(lca);
  assert.ok(pfo);
  assert.equal(ecn.euAcquisSuspended, true);
  assert.match(ecn.note ?? "", /Protocol No\. 10/i);
  assert.match(ecn.note ?? "", /SHY-YOLCU/);
  assert.equal(lca.euAcquisSuspended, undefined);
  assert.equal(pfo.euAcquisSuspended, undefined);

  // IST -> ECN distance includes explicit Protocol No. 10 scope warning note
  const istEcn = calculateAirportDistance("IST", "ECN");
  assert.ok(istEcn.distanceKm > 750 && istEcn.distanceKm < 850);
  assert.equal(istEcn.eu261Band, "<=1500km");
  assert.match(istEcn.note ?? "", /Protocol No\. 10/i);
  assert.match(istEcn.note ?? "", /SHY-YOLCU/);

  // Long-haul ECN -> RUN (>3,500 km) must NOT be classified as intra-eu>1500km (unlike LCA -> RUN)
  const ecnRun = calculateAirportDistance("ECN", "RUN");
  assert.ok(ecnRun.distanceKm > 3500);
  assert.equal(ecnRun.eu261Band, ">3500km");
  assert.match(ecnRun.note ?? "", /Protocol No\. 10/i);

  const lcaRun = calculateAirportDistance("LCA", "RUN");
  assert.ok(lcaRun.distanceKm > 3500);
  assert.equal(lcaRun.eu261Band, "intra-eu>1500km");
  assert.equal(lcaRun.note, undefined);
});
