/**
 * Reference jurisdiction data and statutory comparison tables for air passenger rights regimes:
 * EU261 (EC 261/2004), UK261 (SI 2019/278), TR-SHY-YOLCU (SHGM), and US-DOT (14 CFR Parts 250/259/260).
 */

export const DISCLAIMER =
  "Informational calculation only — not legal advice. Actual entitlement depends on operating-carrier records, single-ticket booking structure, extraordinary-circumstances evidence, and national enforcement body or court interpretation.";

/**
 * ISO 3166-1 alpha-2 codes covered by Regulation (EC) No 261/2004
 * (EU-27 + French outermost regions under TFEU Art. 355(1) + EEA + Switzerland).
 */
export const EU261_COUNTRIES = new Set<string>([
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

export const UK_COUNTRIES = new Set<string>(["GB", "UK"]);

/**
 * IATA/ICAO airport codes where EU law (including Regulation (EC) No 261/2004) is legally suspended
 * despite lying within an EU Member State ISO 3166-1 alpha-2 country code:
 * - ECN / LCEN: Ercan International Airport (Northern Cyprus), suspended under Protocol No. 10 to the 2003 Act of Accession.
 */
export const EU261_SUSPENDED_AIRPORTS: ReadonlySet<string> = new Set<string>(["ECN", "LCEN"]);

/**
 * Verified Republic of Cyprus commercial passenger airports where EU law (EC 261/2004) applies:
 * - LCA / LCLK: Larnaca International Airport
 * - PFO / LCPH: Paphos International Airport
 */
export const EU261_CYPRUS_VERIFIED_AIRPORTS: ReadonlySet<string> = new Set<string>([
  "LCA",
  "LCLK",
  "PFO",
  "LCPH",
]);

/**
 * Compact offline IATA/ICAO -> ISO 3166-1 alpha-2 country reference table used to detect
 * airport/country mismatches (e.g. passing originAirport/destinationAirport "IST" with country "CY").
 */
export const KNOWN_AIRPORT_COUNTRIES: Readonly<Record<string, string>> = {
  // Cyprus (Republic of Cyprus EU261 airports + Northern Cyprus Protocol No. 10 suspended ECN)
  LCA: "CY", LCLK: "CY", PFO: "CY", LCPH: "CY", ECN: "CY", LCEN: "CY",
  // Türkiye (all active DHMİ civil commercial airports + legacy ADA, IATA & ICAO)
  IST: "TR", LTFM: "TR", SAW: "TR", LTFJ: "TR", ESB: "TR", LTAC: "TR",
  AYT: "TR", LTAI: "TR", ADB: "TR", LTBJ: "TR", DLM: "TR", LTBS: "TR",
  BJV: "TR", LTFE: "TR", TZX: "TR", LTCG: "TR", GZT: "TR", LTAJ: "TR",
  ASR: "TR", LTAU: "TR", COV: "TR", LTDB: "TR", ADA: "TR", LTAF: "TR",
  NAV: "TR", LTAZ: "TR", GZP: "TR", LTFG: "TR", KYA: "TR", LTAN: "TR",
  SZF: "TR", LTFH: "TR", DIY: "TR", LTCC: "TR", ERZ: "TR", LTCE: "TR",
  VAN: "TR", LTCI: "TR",
  ADF: "TR", LTCP: "TR", AJI: "TR", LTCO: "TR", AOE: "TR", LTBY: "TR",
  BAL: "TR", LTCJ: "TR", BGG: "TR", LTCU: "TR", BZI: "TR", LTBF: "TR",
  CKZ: "TR", LTBH: "TR", DNZ: "TR", LTAY: "TR", EDO: "TR", LTFD: "TR",
  ERC: "TR", LTCD: "TR", EZS: "TR", LTCA: "TR", GKD: "TR", LTFK: "TR",
  GNY: "TR", LTCS: "TR", HTY: "TR", LTDA: "TR", IGD: "TR", LTCT: "TR",
  ISE: "TR", LTFC: "TR", KCM: "TR", LTCN: "TR", KCO: "TR", LTBQ: "TR",
  KFS: "TR", LTAL: "TR", KSY: "TR", LTCF: "TR", KZR: "TR", LTBZ: "TR",
  MLX: "TR", LTAT: "TR", MQM: "TR", LTCR: "TR", MSR: "TR", LTCK: "TR",
  MZH: "TR", LTAP: "TR", NKT: "TR", LTCV: "TR", NOP: "TR", LTCM: "TR",
  OGU: "TR", LTCB: "TR", ONQ: "TR", LTAS: "TR", RZV: "TR", LTFO: "TR",
  SXZ: "TR", LTCL: "TR", TEQ: "TR", LTBU: "TR", TJK: "TR", LTAW: "TR",
  USQ: "TR", LTBO: "TR", VAS: "TR", LTAR: "TR", YEI: "TR", LTBR: "TR",
  YKO: "TR", LTCW: "TR",
  // United Kingdom & Ireland
  LHR: "GB", EGLL: "GB", LGW: "GB", EGKK: "GB", STN: "GB", EGSS: "GB",
  LTN: "GB", EGGW: "GB", LCY: "GB", EGLC: "GB", MAN: "GB", EGCC: "GB",
  EDI: "GB", EGPH: "GB", BHX: "GB", GLA: "GB", BRS: "GB",
  DUB: "IE", EIDW: "IE",
  // EU / EEA / Switzerland major hubs
  FRA: "DE", EDDF: "DE", MUC: "DE", EDDM: "DE", BER: "DE", EDDB: "DE",
  DUS: "DE", EDDL: "DE", HAM: "DE", EDDH: "DE", STR: "DE", CGN: "DE",
  CDG: "FR", LFPG: "FR", ORY: "FR", LFPO: "FR", NCE: "FR", LFMN: "FR",
  LYS: "FR", MRS: "FR", TLS: "FR",
  AMS: "NL", EHAM: "NL", RTM: "NL", EIN: "NL",
  BRU: "BE", EBBR: "BE", CRL: "BE",
  ZRH: "CH", LSZH: "CH", GVA: "CH", LSGG: "CH", BSL: "CH",
  VIE: "AT", LOWW: "AT",
  MAD: "ES", LEMD: "ES", BCN: "ES", LEBL: "ES", PMI: "ES", AGP: "ES",
  LPA: "ES", TFS: "ES", ALC: "ES", VLC: "ES",
  LIS: "PT", LPPT: "PT", OPO: "PT", FAO: "PT", FNC: "PT",
  FCO: "IT", LIRF: "IT", CIA: "IT", MXP: "IT", LIMC: "IT", LIN: "IT",
  BGY: "IT", VCE: "IT", NAP: "IT", LIRN: "IT", BLQ: "IT",
  ATH: "GR", LGAV: "GR", SKG: "GR", HER: "GR", RHO: "GR", CFU: "GR",
  SPU: "HR", DBV: "HR", ZAG: "HR", LDZA: "HR",
  CPH: "DK", EKCH: "DK", ARN: "SE", ESSA: "SE", OSL: "NO", ENGM: "NO",
  HEL: "FI", EFHK: "FI", WAW: "PL", EPWA: "PL", KRK: "PL",
  PRG: "CZ", LKPR: "CZ", BUD: "HU", LHBP: "HU", OTP: "RO", LROP: "RO",
  SOF: "BG", LBSF: "BG", RIX: "LV", VNO: "LT", TLL: "EE", MLA: "MT", LUX: "LU", ELLX: "LU",
  KEF: "IS", BIKF: "IS",
  // French outermost regions (TFEU Art. 355(1))
  RUN: "RE", PTP: "GP", FDF: "MQ", CAY: "GF", DZA: "YT", SFG: "MF",
  // North America
  JFK: "US", KJFK: "US", EWR: "US", KEWR: "US", LGA: "US", KLGA: "US",
  LAX: "US", KLAX: "US", SFO: "US", KSFO: "US", ORD: "US", KORD: "US",
  ATL: "US", KATL: "US", DFW: "US", KDFW: "US", DEN: "US", KDEN: "US",
  SEA: "US", KSEA: "US", BOS: "US", KBOS: "US", MIA: "US", KMIA: "US",
  IAD: "US", KIAD: "US", DCA: "US", IAH: "US", PHX: "US", LAS: "US",
  MCO: "US", MSP: "US", DTW: "US", PHL: "US", HNL: "US",
  YYZ: "CA", CYYZ: "CA", YVR: "CA", YUL: "CA",
  MEX: "MX", CUN: "MX",
  // Middle East, Africa, Asia-Pacific, South America
  DXB: "AE", OMDB: "AE", DWC: "AE", AUH: "AE", OMAA: "AE",
  DOH: "QA", OTHH: "QA", RUH: "SA", JED: "SA",
  CAI: "EG", HECA: "EG", TLV: "IL", LLBG: "IL", AMM: "JO",
  JNB: "ZA", CPT: "ZA", ADD: "ET", NBO: "KE", CMN: "MA",
  HND: "JP", RJTT: "JP", NRT: "JP", RJAA: "JP", KIX: "JP",
  ICN: "KR", RKSI: "KR", GMP: "KR",
  PEK: "CN", PKX: "CN", PVG: "CN", SHA: "CN", CAN: "CN",
  HKG: "HK", VHHH: "HK", TPE: "TW",
  SIN: "SG", WSSS: "SG", BKK: "TH", VTBS: "TH", DMK: "TH",
  KUL: "MY", CGK: "ID", MNL: "PH", SGN: "VN",
  DEL: "IN", VIDP: "IN", BOM: "IN", BLR: "IN",
  SYD: "AU", YSSY: "AU", MEL: "AU", YMML: "AU", BNE: "AU", AKL: "NZ",
  GRU: "BR", GIG: "BR", EZE: "AR", BOG: "CO", LIM: "PE", SCL: "CL", PTY: "PA",
  SVO: "RU",
};

/**
 * Set of known Turkish airport IATA and ICAO codes (derived from `KNOWN_AIRPORT_COUNTRIES`),
 * used by SHY-YOLCU evaluation to detect domestic TR→TR itineraries even when `originCountry` /
 * `destinationCountry` are omitted or `flightType: "international"` is passed in error.
 */
export const TURKISH_AIRPORT_CODES: ReadonlySet<string> = new Set<string>(
  Object.entries(KNOWN_AIRPORT_COUNTRIES)
    .filter(([, country]) => country === "TR")
    .map(([code]) => code),
);

/**
 * Assigned ISO 3166-1 alpha-2 country/territory codes (249 official codes plus XK for Kosovo).
 * Common aliases 'UK' (-> 'GB') and 'EL' (-> 'GR') are normalized prior to lookup.
 */
export const ISO_3166_ALPHA2_COUNTRIES: ReadonlySet<string> = new Set<string>([
  "AD", "AE", "AF", "AG", "AI", "AL", "AM", "AO", "AQ", "AR", "AS", "AT", "AU", "AW", "AX", "AZ",
  "BA", "BB", "BD", "BE", "BF", "BG", "BH", "BI", "BJ", "BL", "BM", "BN", "BO", "BQ", "BR", "BS",
  "BT", "BV", "BW", "BY", "BZ", "CA", "CC", "CD", "CF", "CG", "CH", "CI", "CK", "CL", "CM", "CN",
  "CO", "CR", "CU", "CV", "CW", "CX", "CY", "CZ", "DE", "DJ", "DK", "DM", "DO", "DZ", "EC", "EE",
  "EG", "EH", "ER", "ES", "ET", "FI", "FJ", "FK", "FM", "FO", "FR", "GA", "GB", "GD", "GE", "GF",
  "GG", "GH", "GI", "GL", "GM", "GN", "GP", "GQ", "GR", "GS", "GT", "GU", "GW", "GY", "HK", "HM",
  "HN", "HR", "HT", "HU", "ID", "IE", "IL", "IM", "IN", "IO", "IQ", "IR", "IS", "IT", "JE", "JM",
  "JO", "JP", "KE", "KG", "KH", "KI", "KM", "KN", "KP", "KR", "KW", "KY", "KZ", "LA", "LB", "LC",
  "LI", "LK", "LR", "LS", "LT", "LU", "LV", "LY", "MA", "MC", "MD", "ME", "MF", "MG", "MH", "MK",
  "ML", "MM", "MN", "MO", "MP", "MQ", "MR", "MS", "MT", "MU", "MV", "MW", "MX", "MY", "MZ", "NA",
  "NC", "NE", "NF", "NG", "NI", "NL", "NO", "NP", "NR", "NU", "NZ", "OM", "PA", "PE", "PF", "PG",
  "PH", "PK", "PL", "PM", "PN", "PR", "PS", "PT", "PW", "PY", "QA", "RE", "RO", "RS", "RU", "RW",
  "SA", "SB", "SC", "SD", "SE", "SG", "SH", "SI", "SJ", "SK", "SL", "SM", "SN", "SO", "SR", "SS",
  "ST", "SV", "SX", "SY", "SZ", "TC", "TD", "TF", "TG", "TH", "TJ", "TK", "TL", "TM", "TN", "TO",
  "TR", "TT", "TV", "TW", "TZ", "UA", "UG", "UM", "US", "UY", "UZ", "VA", "VC", "VE", "VG", "VI",
  "VN", "VU", "WF", "WS", "XK", "YE", "YT", "ZA", "ZM", "ZW",
]);

export type RegimeId = "EU261" | "UK261" | "TR-SHY-YOLCU" | "US-DOT";

export const REGIME_IDS: readonly RegimeId[] = [
  "EU261",
  "UK261",
  "TR-SHY-YOLCU",
  "US-DOT",
] as const;

export interface RegimeComparisonEntry {
  readonly regime: RegimeId;
  readonly name: string;
  readonly jurisdiction: string;
  readonly legalCitation: string;
  readonly scopeSummary: string;
  readonly delayCompensationThreshold: string;
  readonly cancellationNoticeExemption: string;
  readonly statutoryAmounts: readonly { readonly band: string; readonly amount: string }[];
  readonly reroutingReduction50Pct: string;
  readonly dutyOfCare: string;
  readonly extraordinaryCircumstancesExemption: string;
  readonly refundTrigger: string;
}

export const REGIME_COMPARISONS: Readonly<Record<RegimeId, RegimeComparisonEntry>> = {
  EU261: {
    regime: "EU261",
    name: "EU Air Passenger Rights (EC 261/2004)",
    jurisdiction: "European Union, EEA (IS, LI, NO), and Switzerland",
    legalCitation:
      "Regulation (EC) No 261/2004; CJEU Joined Cases C-402/07 & C-432/07 (Sturgeon) & C-581/10 (Nelson). Upcoming reform: Regulation (EU) 2026/2202 applies from 23 October 2027; EC 261/2004 remains in force until then.",
    scopeSummary:
      "All flights departing an EU/EEA/CH airport (any carrier), plus flights arriving into EU/EEA/CH operated by an EU/EEA/CH carrier. Note: EU law (including EC 261/2004) is suspended in Northern Cyprus (Ercan / ECN) under Protocol No. 10 to the 2003 Act of Accession.",
    delayCompensationThreshold: "Arrival delay >= 3 hours (180 min) at final destination (until EU Regulation 2026/2202 takes effect on 23 Oct 2027).",
    cancellationNoticeExemption: "No cash compensation if notified >= 14 days before scheduled departure.",
    statutoryAmounts: [
      { band: "<= 1,500 km", amount: "EUR 250" },
      { band: "1,500 - 3,500 km (or intra-EU > 1,500 km)", amount: "EUR 400" },
      { band: "> 3,500 km (non-intra-EU)", amount: "EUR 600" },
    ],
    reroutingReduction50Pct:
      "50% reduction (Art. 7(2)) if rerouted arrival delay does not exceed 2h (<=1500km), 3h (1500-3500km / intra-EU), or 4h (>3500km); also applies to arrival delays of 3h to <=4h (<=240 min, Art. 7(2)(c) 'does not exceed four hours' per Sturgeon/Nelson) on >3500km flights.",
    dutyOfCare:
      "Meals/refreshments & 2 free communications at >=2h (<=1500km), >=3h (1500-3500km / intra-EU), >=4h (>3500km); hotel + transfer for overnight waits. Applies even in extraordinary circumstances.",
    extraordinaryCircumstancesExemption:
      "Exempts cash compensation for delays and cancellations (Art. 5(3)), but NOT involuntary denied boarding or duty of care.",
    refundTrigger: "Delay >= 5 hours (choice of full refund if passenger opts not to travel) or any cancellation.",
  },
  UK261: {
    regime: "UK261",
    name: "UK Air Passenger Rights (UK261)",
    jurisdiction: "United Kingdom",
    legalCitation:
      "Air Passenger Rights and Air Travel Organisers' Licensing (Amendment) (EU Exit) Regulations 2019 (SI 2019/278)",
    scopeSummary:
      "All flights departing a UK airport (any carrier), flights arriving into the UK operated by a UK or EU community carrier, and flights arriving into the EU from outside operated by a UK carrier (SI 2019/278 Art. 3(1)(b), unless already compensated under third-country law).",
    delayCompensationThreshold: "Arrival delay >= 3 hours (180 min) at final destination.",
    cancellationNoticeExemption: "No cash compensation if notified >= 14 days before scheduled departure.",
    statutoryAmounts: [
      { band: "<= 1,500 km", amount: "GBP 220" },
      { band: "1,500 - 3,500 km", amount: "GBP 350" },
      { band: "> 3,500 km", amount: "GBP 520" },
    ],
    reroutingReduction50Pct:
      "50% reduction (Art. 7(2)) if rerouted arrival delay <= 2h (<=1500km), <= 3h (1500-3500km), or <= 4h (>3500km); also applies to 3h-to-<4h delays on >3500km flights.",
    dutyOfCare:
      "Meals/refreshments & 2 free communications at >=2h (<=1500km), >=3h (1500-3500km), >=4h (>3500km); hotel + transfer for overnight waits. Applies even in extraordinary circumstances.",
    extraordinaryCircumstancesExemption:
      "Exempts cash compensation for delays and cancellations (Art. 5(3)), but NOT involuntary denied boarding or duty of care.",
    refundTrigger: "Delay >= 5 hours (choice of full refund if passenger opts not to travel) or any cancellation.",
  },
  "TR-SHY-YOLCU": {
    regime: "TR-SHY-YOLCU",
    name: "Türkiye Air Passenger Rights (SHY-YOLCU)",
    jurisdiction: "Republic of Türkiye (SHGM — Directorate General of Civil Aviation)",
    legalCitation:
      "Regulation on Air Passenger Rights (SHY-YOLCU), Official Gazette No. 28131 (3 Dec 2011) and Amendment Official Gazette No. 32748 (10 Dec 2024)",
    scopeSummary:
      "Flights departing Turkish airports (any carrier) and flights operated by Turkish-licensed carriers departing from or arriving in Türkiye.",
    delayCompensationThreshold:
      "Arrival delay >= 3 hours (180 min) due to technical/operational reasons (RG-10/12/2024-32748, Art. 7(3) — invokes Art. 8 & Art. 9 obligations).",
    cancellationNoticeExemption: "No cash compensation if notified >= 14 days before scheduled departure (Art. 6(1)(c)).",
    statutoryAmounts: [
      { band: "Domestic (Türkiye)", amount: "EUR 100 (TRY equivalent at TCMB rate)" },
      { band: "International <= 1,500 km", amount: "EUR 250 (TRY equivalent at TCMB rate)" },
      { band: "International 1,500 - 3,500 km", amount: "EUR 400 (TRY equivalent at TCMB rate)" },
      { band: "International > 3,500 km", amount: "EUR 600 (TRY equivalent at TCMB rate)" },
    ],
    reroutingReduction50Pct:
      "50% reduction (Art. 8(3)) if rerouted arrival delay <= 2h (domestic or <=1500km), <= 3h (1500-3500km), or <= 4h (>3500km).",
    dutyOfCare:
      "Art. 7 distance trigger thresholds: >=2h (domestic/<=1,500 km), >=3h (1,500–3,500 km), >=4h (>3,500 km). Once triggered, Art. 10 provides beverages (2–3h), meal (3–5h), extra snacks (5h+), 2 free communications, and hotel + airport transfer if overnight.",
    extraordinaryCircumstancesExemption:
      "Force majeure / extraordinary circumstances exempt cash compensation for delays and cancellations, but NOT duty of care or involuntary denied boarding (SHY-YOLCU Art. 2(1)(a), Art. 4(1)(n), Art. 5 & Art. 8 still require involuntary refusal against the passenger's will after calling for volunteers, a confirmed reservation, timely check-in, and absence of reasonable grounds such as health, safety, security, or inadequate travel documentation).",
    refundTrigger: "Departure delay >= 5 hours (Art. 7(1)(c) / Art. 9(1)(a) ticket reimbursement), cancellation, or technical/operational >= 3h arrival delay (Art. 7(3) / Art. 9).",
  },
  "US-DOT": {
    regime: "US-DOT",
    name: "US DOT Air Passenger Protections",
    jurisdiction: "United States (U.S. Department of Transportation)",
    legalCitation: "14 CFR Part 250 (Oversales / Involuntary Denied Boarding) & 14 CFR Parts 259 and 260 (Tarmac Delays & Automatic Cash Refunds)",
    scopeSummary:
      "14 CFR Part 250 (oversales / involuntary denied boarding compensation): domestic US flights and international flights departing from the United States on aircraft with 30 or more seats (US or foreign carriers; inbound foreign flights to the US are exempt). 14 CFR Parts 259 & 260 (tarmac delays and automatic cash refunds): flights to, from, or within the United States (US or foreign carriers).",
    delayCompensationThreshold:
      "No federal statutory cash compensation for flight delays or cancellations (refund only if passenger declines travel).",
    cancellationNoticeExemption:
      "No statutory cash compensation for cancellations; automatic cash refund required if passenger does not accept rebooking or voucher.",
    statutoryAmounts: [
      { band: "Involuntary Denied Boarding (>1h to <2h domestic / >1h to <4h intl)", amount: "200% of one-way fare (up to USD 1,075)" },
      { band: "Involuntary Denied Boarding (>=2h domestic / >=4h intl)", amount: "400% of one-way fare (up to USD 2,150)" },
      { band: "Flight Delays / Cancellations", amount: "USD 0 statutory cash compensation (automatic refund right only)" },
    ],
    reroutingReduction50Pct:
      "Not applicable; involuntary denied boarding uses 0% / 200% / 400% tiers based on arrival delay (0% if <=1h delay).",
    dutyOfCare:
      "No federal mandate for meals/hotels on delays; governed by each airline's Customer Service Plan (DOT Airline Cancellation and Delay Dashboard commitments for controllable disruptions).",
    extraordinaryCircumstancesExemption:
      "Involuntary denied boarding compensation applies to oversales (exempt for weight/balance on <=60-seat aircraft or safety/equipment downgauges).",
    refundTrigger:
      "Automatic cash refund required for cancellations or significant schedule changes/delays (>=3 hours domestic, >=6 hours international) if passenger chooses not to travel.",
  },
} as const;
