/**
 * `@travelkit/passenger-rights-mcp`: Deterministic, offline air passenger rights
 * eligibility & compensation evaluators for EU261, UK261, and Turkey SHY-YOLCU,
 * plus 4-regime comparison (incl. US DOT).
 */
import {
  DISCLAIMER,
  EU261_COUNTRIES,
  EU261_CYPRUS_VERIFIED_AIRPORTS,
  EU261_SUSPENDED_AIRPORTS,
  ISO_3166_ALPHA2_COUNTRIES,
  KNOWN_AIRPORT_COUNTRIES,
  REGIME_COMPARISONS,
  REGIME_IDS,
  TURKISH_AIRPORT_CODES,
  UK_COUNTRIES,
  type RegimeComparisonEntry,
  type RegimeId,
} from "./data.js";

export * from "./data.js";

/** Operating carrier licensing region: `'eu'` covers EU-27, EEA (`IS`, `LI`, `NO`), and Switzerland (`CH`) carriers. */
export type CarrierRegion = "eu" | "uk" | "non-eu";
export type DisruptionType = "delay" | "cancellation" | "denied-boarding";
export type ShyFlightType = "domestic" | "international";
export type EligibilityStatus = "eligible" | "conditional" | "ineligible" | "unknown";

export interface Eu261Input {
  readonly originCountry: string;
  readonly destinationCountry: string;
  /** Optional 3-letter IATA or 4-letter ICAO origin airport code (e.g. 'ECN', 'LCEN', 'LCA', 'IST') used to enforce airport-level EU261 territorial exclusions such as Northern Cyprus / Ercan under Protocol No. 10. */
  readonly originAirport?: string;
  /** Optional 3-letter IATA or 4-letter ICAO destination airport code (e.g. 'ECN', 'LCEN', 'LCA', 'FRA') used to enforce airport-level EU261 territorial exclusions such as Northern Cyprus / Ercan under Protocol No. 10. */
  readonly destinationAirport?: string;
  readonly operatingCarrierRegion: CarrierRegion;
  readonly distanceKm: number;
  readonly arrivalDelayMinutes: number;
  /** Expected departure delay in minutes (used for Art. 6 / Art. 9 duty of care; if omitted on delays, arrivalDelayMinutes is used as an estimate). */
  readonly departureDelayMinutes?: number;
  readonly disruptionType: DisruptionType;
  readonly noticeDaysBeforeDeparture?: number;
  readonly extraordinaryCircumstances?: boolean;
  readonly rerouted?: boolean;
  /** Minutes earlier than original scheduled departure when rerouted (used for Art. 5(1)(c)(ii)-(iii) exemptions). */
  readonly reroutedDepartureEarlierMinutes?: number;
}

export interface DutyOfCareInfo {
  readonly refreshments?: boolean;
  readonly mealsAndRefreshments: boolean;
  readonly communications: boolean;
  readonly hotelIfOvernight: boolean;
  readonly refundOrReroutingOption: boolean;
  readonly thresholdMinutes: number;
  readonly notes: string;
}

export interface Eu261Evaluation {
  readonly regime: "EU261" | "UK261" | "none";
  readonly alternativeRegime: "EU261" | "UK261" | null;
  readonly inScope: boolean;
  readonly eligible: boolean;
  readonly unconditionallyEligible: boolean;
  readonly requiresVerification: boolean;
  readonly eligibilityStatus: EligibilityStatus;
  readonly actionRequired: string | null;
  readonly assumptions: readonly string[];
  readonly missingInputs: readonly string[];
  readonly currency: "EUR" | "GBP" | null;
  readonly baseAmount: number;
  readonly amount: number;
  readonly formattedAmount: string;
  readonly reductionApplied: boolean;
  readonly reductionReason: string | null;
  readonly distanceBand: "<=1500km" | "1500-3500km" | ">3500km" | "intra-eu>1500km";
  readonly reason: string;
  readonly dutyOfCare: DutyOfCareInfo;
  readonly legalCitation: string;
  readonly disclaimer: string;
}

export interface ShyYolcuInput {
  readonly flightType: ShyFlightType;
  /** Optional ISO 3166-1 alpha-2 origin country (e.g. 'TR') used to verify SHY-YOLCU Art. 2 scope. */
  readonly originCountry?: string;
  /** Optional ISO 3166-1 alpha-2 destination country (e.g. 'TR') used to verify SHY-YOLCU Art. 2 scope. */
  readonly destinationCountry?: string;
  /** Optional 3-letter IATA or 4-letter ICAO origin airport code (e.g. 'IST', 'ECN', 'LCEN'). */
  readonly originAirport?: string;
  /** Optional 3-letter IATA or 4-letter ICAO destination airport code (e.g. 'ECN', 'LCEN', 'FRA'). */
  readonly destinationAirport?: string;
  /** Optional flag indicating whether the operating carrier is licensed in Türkiye (required for inbound international flights to Türkiye). */
  readonly operatingCarrierIsTurkish?: boolean;
  readonly distanceKm: number;
  readonly arrivalDelayMinutes: number;
  /** Expected departure delay in minutes (used for Art. 7 / Art. 10 duty of care; if omitted on delays, arrivalDelayMinutes is used as an estimate). */
  readonly departureDelayMinutes?: number;
  readonly disruptionType: DisruptionType;
  readonly noticeDaysBeforeDeparture?: number;
  readonly extraordinaryCircumstances?: boolean;
  readonly rerouted?: boolean;
  /** Minutes earlier than original scheduled departure when rerouted (used for Art. 6(1)(c) exemptions). */
  readonly reroutedDepartureEarlierMinutes?: number;
}

export interface ShyYolcuEvaluation {
  readonly regime: "TR-SHY-YOLCU" | "none";
  readonly inScope: boolean | "unknown";
  readonly flightType: ShyFlightType;
  readonly distanceBand: "domestic" | "<=1500km" | "1500-3500km" | ">3500km";
  readonly eligible: boolean;
  readonly unconditionallyEligible: boolean;
  readonly requiresVerification: boolean;
  readonly eligibilityStatus: EligibilityStatus;
  readonly actionRequired: string | null;
  readonly assumptions: readonly string[];
  readonly missingInputs: readonly string[];
  readonly currency: "EUR";
  readonly settlementNote: string;
  readonly baseAmountEur: number;
  readonly amountEur: number;
  readonly formattedAmount: string;
  readonly reductionApplied: boolean;
  readonly reductionReason: string | null;
  readonly reason: string;
  readonly dutyOfCare: DutyOfCareInfo;
  readonly legalCitation: string;
  readonly disclaimer: string;
}

export interface PassengerRightsSummaryResult {
  readonly regimes: readonly RegimeComparisonEntry[];
  readonly disclaimer: string;
}

function normalizeCountry(code: string, fieldName: string): string {
  const c = code.trim().toUpperCase();
  const mapped = c === "UK" ? "GB" : c === "EL" ? "GR" : c;
  if (!ISO_3166_ALPHA2_COUNTRIES.has(mapped)) {
    if (EU261_SUSPENDED_AIRPORTS.has(c)) {
      throw new Error(
        `Invalid ${fieldName} "${code}": "${c}" is an airport code (Ercan, Northern Cyprus), not an ISO 3166-1 alpha-2 country code. Pass "${fieldName}: 'CY'" together with ${fieldName === "originCountry" ? "originAirport" : "destinationAirport"}: '${c}' (note: EU261 is suspended at ECN/LCEN under Protocol No. 10; flights between Türkiye and ECN are governed by SHY-YOLCU).`,
      );
    }
    throw new Error(
      `Invalid ${fieldName} "${code}": must be a valid ISO 3166-1 alpha-2 country code (e.g. 'DE', 'FR', 'GB', 'GR', 'TR', 'US'; aliases 'UK' and 'EL' are also accepted).`,
    );
  }
  return mapped;
}

function normalizeAirportCode(code: string | undefined, fieldName: string): string | undefined {
  if (code === undefined) return undefined;
  const normalized = code.trim().toUpperCase();
  if (!/^[A-Z]{3,4}$/.test(normalized)) {
    throw new Error(
      `Invalid ${fieldName} "${code}": must be a 3-letter IATA or 4-letter ICAO airport code (e.g. 'ECN', 'LCEN', 'LCA', 'IST').`,
    );
  }
  return normalized;
}

function validateAirportForCountry(
  airport: string | undefined,
  country: string | undefined,
  fieldName: string,
  countryFieldName: string,
): void {
  if (!airport || !country) return;
  const knownCountry = KNOWN_AIRPORT_COUNTRIES[airport];
  if (knownCountry && knownCountry !== country) {
    throw new Error(
      `Invalid ${fieldName} "${airport}" for ${countryFieldName} "${country}": airport "${airport}" belongs to country "${knownCountry}", not "${country}".`,
    );
  }
  if (
    country === "CY" &&
    !EU261_CYPRUS_VERIFIED_AIRPORTS.has(airport) &&
    !EU261_SUSPENDED_AIRPORTS.has(airport)
  ) {
    throw new Error(
      `Unrecognized Cyprus airport code "${airport}" for ${fieldName}: EU261 territorial coverage in Cyprus depends on the exact airport. Provide a verified Republic of Cyprus airport (LCA/LCLK, PFO/LCPH) or Northern Cyprus Ercan (ECN/LCEN, where EU261 is suspended under Protocol No. 10), or omit ${fieldName} for a conditional assessment requiring airport verification.`,
    );
  }
}

function buildVerificationFlags(
  eligible: boolean,
  eligibilityStatus: EligibilityStatus,
  missingInputs: readonly string[],
): {
  unconditionallyEligible: boolean;
  requiresVerification: boolean;
  actionRequired: string | null;
} {
  const unconditionallyEligible =
    eligible && eligibilityStatus === "eligible" && missingInputs.length === 0;
  const requiresVerification =
    eligibilityStatus === "conditional" ||
    eligibilityStatus === "unknown" ||
    missingInputs.length > 0;

  let actionRequired: string | null = null;
  if (requiresVerification) {
    if (eligibilityStatus === "unknown") {
      actionRequired = `Cannot determine eligibility until missing inputs are provided: ${missingInputs.join(", ")}.`;
    } else if (missingInputs.length > 0) {
      actionRequired = `Conditional eligibility — do not confirm payout without verifying missing inputs (${missingInputs.join(", ")}) and the stated assumptions.`;
    } else {
      actionRequired =
        "Conditional eligibility — do not confirm unconditional payout without verifying the stated statutory assumptions (e.g. involuntary denied boarding without reasonable grounds, confirmed reservation, and timely check-in).";
    }
  }

  return { unconditionallyEligible, requiresVerification, actionRequired };
}

/**
 * Evaluate EU261 (EC 261/2004) and UK261 (SI 2019/278) statutory eligibility, cash compensation,
 * 50% rerouting reductions, and duty-of-care triggers.
 */
export function evaluateEu261(input: Eu261Input): Eu261Evaluation {
  const origin = normalizeCountry(input.originCountry, "originCountry");
  const destination = normalizeCountry(input.destinationCountry, "destinationCountry");
  const originAirport = normalizeAirportCode(input.originAirport, "originAirport");
  const destinationAirport = normalizeAirportCode(input.destinationAirport, "destinationAirport");
  validateAirportForCountry(originAirport, origin, "originAirport", "originCountry");
  validateAirportForCountry(destinationAirport, destination, "destinationAirport", "destinationCountry");
  const carrier = input.operatingCarrierRegion;
  const extraordinary = input.extraordinaryCircumstances ?? false;
  const reroutedExplicit = input.rerouted;
  const rerouted = reroutedExplicit ?? false;

  const originSuspended = originAirport ? EU261_SUSPENDED_AIRPORTS.has(originAirport) : false;
  const destSuspended = destinationAirport
    ? EU261_SUSPENDED_AIRPORTS.has(destinationAirport)
    : false;
  const anyProtocol10Suspended = originSuspended || destSuspended;

  const originEu = EU261_COUNTRIES.has(origin) && !originSuspended;
  const destEu = EU261_COUNTRIES.has(destination) && !destSuspended;
  const originUk = UK_COUNTRIES.has(origin);
  const destUk = UK_COUNTRIES.has(destination);

  let regime: "EU261" | "UK261" | "none" = "none";
  let alternativeRegime: "EU261" | "UK261" | null = null;

  if (originEu) {
    regime = "EU261";
    if (destUk && (carrier === "uk" || carrier === "eu")) {
      alternativeRegime = "UK261";
    }
  } else if (originUk) {
    regime = "UK261";
    if (destEu && carrier === "eu") {
      alternativeRegime = "EU261";
    }
  } else if (destEu && carrier === "eu") {
    regime = "EU261";
  } else if (destEu && carrier === "uk") {
    // UK261 (SI 2019/278 Art. 3(1)(b)) covers third-country -> EU flights operated by a UK carrier.
    regime = "UK261";
  } else if (destUk && (carrier === "uk" || carrier === "eu")) {
    regime = "UK261";
  }

  const intraEu = regime === "EU261" && originEu && destEu;
  let distanceBand: Eu261Evaluation["distanceBand"];
  if (input.distanceKm <= 1500) {
    distanceBand = "<=1500km";
  } else if (intraEu && input.distanceKm > 3500) {
    distanceBand = "intra-eu>1500km";
  } else if (input.distanceKm <= 3500) {
    distanceBand = "1500-3500km";
  } else {
    distanceBand = ">3500km";
  }

  const dutyThresholdMin =
    distanceBand === "<=1500km"
      ? 120
      : distanceBand === "1500-3500km" || distanceBand === "intra-eu>1500km"
        ? 180
        : 240;

  if (regime === "none") {
    const originLabel = originAirport ? `${origin} (${originAirport})` : origin;
    const destLabel = destinationAirport ? `${destination} (${destinationAirport})` : destination;
    const protocol10Note = anyProtocol10Suspended
      ? " Under Protocol No. 10 to the 2003 Act of Accession, EU law (including Regulation (EC) No 261/2004) is suspended in Northern Cyprus (Ercan / ECN); flights between Türkiye and ECN are governed by Türkiye's SHY-YOLCU regulation instead."
      : "";
    return {
      regime: "none",
      alternativeRegime: null,
      inScope: false,
      eligible: false,
      unconditionallyEligible: false,
      requiresVerification: false,
      eligibilityStatus: "ineligible",
      actionRequired: null,
      assumptions: [],
      missingInputs: [],
      currency: null,
      baseAmount: 0,
      amount: 0,
      formattedAmount: "N/A",
      reductionApplied: false,
      reductionReason: null,
      distanceBand,
      reason: `Flight from ${originLabel} to ${destLabel} on a ${carrier} carrier is outside the territorial scope of both EU261 and UK261.${protocol10Note}`,
      dutyOfCare: {
        mealsAndRefreshments: false,
        communications: false,
        hotelIfOvernight: false,
        refundOrReroutingOption: false,
        thresholdMinutes: dutyThresholdMin,
        notes: anyProtocol10Suspended
          ? "Neither EU261 nor UK261 applies to this itinerary (EU law is suspended at Ercan / ECN under Protocol No. 10; evaluate Türkiye–ECN flights under SHY-YOLCU)."
          : "Neither EU261 nor UK261 applies to this itinerary.",
      },
      legalCitation: anyProtocol10Suspended
        ? "Regulation (EC) No 261/2004, Art. 3(1) & Protocol No. 10 to the 2003 Act of Accession; UK261 (SI 2019/278), Art. 3(1)"
        : "Regulation (EC) No 261/2004, Art. 3(1); UK261 (SI 2019/278), Art. 3(1)",
      disclaimer: DISCLAIMER,
    };
  }

  const currency: "EUR" | "GBP" = regime === "EU261" ? "EUR" : "GBP";
  const symbol = currency === "EUR" ? "€" : "£";

  const baseAmount =
    regime === "EU261"
      ? distanceBand === "<=1500km"
        ? 250
        : distanceBand === "1500-3500km" || distanceBand === "intra-eu>1500km"
          ? 400
          : 600
      : distanceBand === "<=1500km"
        ? 220
        : distanceBand === "1500-3500km"
          ? 350
          : 520;

  const rerouteReductionCapMin =
    distanceBand === "<=1500km"
      ? 120
      : distanceBand === "1500-3500km" || distanceBand === "intra-eu>1500km"
        ? 180
        : 240;

  const careDelayMin = input.departureDelayMinutes ?? input.arrivalDelayMinutes;
  const careUsedEstimate =
    input.disruptionType === "delay" && input.departureDelayMinutes === undefined;
  const isCareTriggered =
    input.disruptionType === "cancellation" ||
    input.disruptionType === "denied-boarding" ||
    careDelayMin >= dutyThresholdMin;

  const refundOrReroutingOption =
    input.disruptionType === "cancellation" ||
    input.disruptionType === "denied-boarding" ||
    careDelayMin >= 300;

  const careSourceNote = careUsedEstimate
    ? " (estimated from arrivalDelayMinutes because departureDelayMinutes was omitted; Art. 6 triggers on expected departure delay)"
    : "";

  const dutyOfCare: DutyOfCareInfo = {
    mealsAndRefreshments: isCareTriggered,
    communications: isCareTriggered,
    hotelIfOvernight: isCareTriggered,
    refundOrReroutingOption,
    thresholdMinutes: dutyThresholdMin,
    notes: isCareTriggered
      ? `Art. 6 / Art. 9 duty of care applies (even during extraordinary circumstances)${careSourceNote}.${
          refundOrReroutingOption
            ? input.disruptionType === "delay"
              ? " Art. 6(1)(iii) / Art. 8(1)(a) right to ticket reimbursement (plus return flight if applicable) applies at >=5h departure delay when the passenger opts not to travel."
              : " Art. 8 right to choice of refund or rerouting also applies."
            : ""
        }`
      : `Art. 6 / Art. 9 duty of care triggers once expected departure delay reaches ${dutyThresholdMin} minutes (${dutyThresholdMin / 60}h) for this distance band${careSourceNote}.`,
  };

  const legalCitation =
    regime === "EU261"
      ? "Regulation (EC) No 261/2004, Articles 4, 5, 6, 7, 8 & 9; CJEU Joined Cases C-402/07 & C-432/07 (Sturgeon)"
      : "UK261 — Air Passenger Rights and Air Travel Organisers' Licensing (Amendment) (EU Exit) Regulations 2019 (SI 2019/278), Articles 4-9";

  const missingInputs: string[] = [];
  const assumptions: string[] = [
    "Assumes a confirmed reservation, timely check-in (Art. 3(2)), publicly available fare (Art. 3(3)), and no prior third-country compensation/benefits under Art. 3(1)(b).",
  ];
  if (anyProtocol10Suspended) {
    assumptions.push(
      "Northern Cyprus / Ercan (ECN / LCEN) is treated as a third-country airport because EU law (including EC 261/2004) is suspended there under Protocol No. 10 to the 2003 Act of Accession; coverage here arises solely from the other EU/UK endpoint and operating carrier.",
    );
  }
  if (origin === "CY" && !originAirport) {
    const originCyMatters =
      !destEu && !destUk
        ? true
        : (destEu && carrier === "non-eu") ||
          (destUk && carrier === "non-eu") ||
          (destEu && input.distanceKm > 3500) ||
          regime === "EU261";
    if (originCyMatters) {
      missingInputs.push("originAirport");
      assumptions.push(
        "originCountry 'CY' was supplied without originAirport: EU261 applies to Republic of Cyprus airports (LCA, PFO) but is suspended at Ercan (ECN / LCEN) in Northern Cyprus under Protocol No. 10 to the 2003 Act of Accession. Provide originAirport to confirm EU261 territorial scope.",
      );
    }
  }
  if (destination === "CY" && !destinationAirport) {
    const destCyMatters =
      (!originEu && !originUk) ||
      (originUk && carrier === "eu") ||
      (originEu && input.distanceKm > 3500);
    if (destCyMatters) {
      missingInputs.push("destinationAirport");
      assumptions.push(
        "destinationCountry 'CY' was supplied without destinationAirport: EU261 applies to Republic of Cyprus airports (LCA, PFO) but is suspended at Ercan (ECN / LCEN) in Northern Cyprus under Protocol No. 10 to the 2003 Act of Accession. Provide destinationAirport to confirm EU261 territorial scope.",
      );
    }
  }
  if (
    input.disruptionType !== "denied-boarding" &&
    input.extraordinaryCircumstances === undefined
  ) {
    missingInputs.push("extraordinaryCircumstances");
    assumptions.push(
      "extraordinaryCircumstances was omitted; result assumes no proven extraordinary circumstances exemption (Art. 5(3)).",
    );
  }

  let eligible = false;
  let eligibilityStatus: EligibilityStatus = "ineligible";
  let amount = 0;
  let reductionApplied = false;
  let reductionReason: string | null = null;
  let reason = "";

  if (input.disruptionType === "denied-boarding") {
    eligible = true;
    eligibilityStatus = "conditional";
    assumptions.push(
      "Assumes involuntary denied boarding without reasonable grounds (health, safety, security, or inadequate travel documents under Art. 2(j)/Art. 4).",
    );
    amount = baseAmount;
    if (rerouted && input.arrivalDelayMinutes <= rerouteReductionCapMin) {
      amount = baseAmount / 2;
      reductionApplied = true;
      reductionReason = `Art. 7(2) 50% reduction applies because rerouted arrival delay (${input.arrivalDelayMinutes} min) does not exceed ${rerouteReductionCapMin} min (${rerouteReductionCapMin / 60}h) for this distance band.`;
    }
    reason =
      "Eligible under Art. 4(3) for involuntary denied boarding. Extraordinary circumstances do not exempt involuntary denied boarding compensation.";
  } else if (extraordinary) {
    eligible = false;
    eligibilityStatus = "ineligible";
    amount = 0;
    reason =
      "Not eligible for cash compensation because extraordinary circumstances apply (Art. 5(3)). Statutory duty of care (Art. 9) and refund/rerouting rights (Art. 8) remain unaffected.";
  } else if (input.disruptionType === "delay") {
    if (input.arrivalDelayMinutes >= 180) {
      eligible = true;
      eligibilityStatus = missingInputs.length > 0 ? "conditional" : "eligible";
      amount = baseAmount;
      // Art. 7(2)(c) "does not exceed four hours" applied mutatis mutandis under Sturgeon/Nelson -> <= 240 min
      if (distanceBand === ">3500km" && input.arrivalDelayMinutes <= 240) {
        amount = baseAmount / 2;
        reductionApplied = true;
        reductionReason =
          "50% reduction applies under Art. 7(2)(c) / Sturgeon for >3,500 km non-intra-EU flights with arrival delay between 3 and 4 hours (<= 240 min).";
      }
      reason = `Eligible for long-delay compensation because arrival delay (${input.arrivalDelayMinutes} min) is at least 180 minutes (3 hours).`;
    } else {
      eligible = false;
      eligibilityStatus = "ineligible";
      amount = 0;
      reason = `Not eligible for cash compensation because arrival delay (${input.arrivalDelayMinutes} min) is below the 180-minute (3-hour) threshold.`;
    }
  } else {
    // cancellation
    const notice = input.noticeDaysBeforeDeparture;
    const departEarlierMin = input.reroutedDepartureEarlierMinutes;
    const unconditionallyExemptReroute =
      notice === undefined &&
      rerouted &&
      departEarlierMin !== undefined &&
      departEarlierMin <= 60 &&
      input.arrivalDelayMinutes < 120;

    if (notice === undefined && !unconditionallyExemptReroute) {
      missingInputs.push("noticeDaysBeforeDeparture");
      assumptions.push(
        "noticeDaysBeforeDeparture was omitted; assumes cancellation notice was under 14 days.",
      );
    }
    if (notice !== undefined && notice >= 14) {
      eligible = false;
      eligibilityStatus = "ineligible";
      amount = 0;
      reason = `Not eligible for cash compensation because cancellation notice (${notice} days) was given at least 14 days before scheduled departure (Art. 5(1)(c)(i)).`;
    } else if (unconditionallyExemptReroute) {
      eligible = false;
      eligibilityStatus = "ineligible";
      amount = 0;
      reason = `Not eligible for cash compensation under Art. 5(1)(c): even though noticeDaysBeforeDeparture was omitted, rerouting departed <=1h earlier (${departEarlierMin} min) and arrived <2h later (${input.arrivalDelayMinutes} min), satisfying the strictest (<7 days, Art. 5(1)(c)(iii)) exemption window and therefore exempt under all possible notice periods (>=14 days, 7–13 days, and <7 days).`;
    } else if (reroutedExplicit === undefined) {
      missingInputs.push("rerouted");
      const windowDesc =
        notice !== undefined && notice >= 7
          ? "Art. 5(1)(c)(ii) (depart <=2h earlier and arrive <4h later)"
          : "Art. 5(1)(c)(iii) (depart <=1h earlier and arrive <2h later)";
      assumptions.push(
        `rerouted (whether an alternative flight was offered) was omitted; compensation drops to ${currency === "GBP" ? "£0" : "€0"} if the airline offered rerouting within ${windowDesc}.`,
      );
      eligible = true;
      eligibilityStatus = "conditional";
      amount = baseAmount;
      reason =
        notice !== undefined
          ? `Conditionally eligible (up to ${currency === "GBP" ? "£" : "€"}${baseAmount}) for cancellation with ${notice} days notice — alternative flight / rerouting details were not provided; if compliant rerouting was offered within ${windowDesc}, statutory compensation is ${currency === "GBP" ? "£0" : "€0"}.`
          : `Conditionally eligible (up to ${currency === "GBP" ? "£" : "€"}${baseAmount}) — cancellation notice days and rerouting details were not provided; verify both before confirming payout.`;
    } else if (
      rerouted &&
      notice !== undefined &&
      notice >= 7 &&
      input.arrivalDelayMinutes < 240 &&
      departEarlierMin === undefined
    ) {
      missingInputs.push("reroutedDepartureEarlierMinutes");
      eligible = false;
      eligibilityStatus = "unknown";
      amount = 0;
      reason = `Cannot determine Art. 5(1)(c)(ii) exemption without reroutedDepartureEarlierMinutes: notice was ${notice} days (7–13 days) and rerouted arrival delay (${input.arrivalDelayMinutes} min) is <4h; provide how many minutes earlier the rerouted flight departed (exempt if <=120 min).`;
    } else if (
      rerouted &&
      notice !== undefined &&
      notice < 7 &&
      input.arrivalDelayMinutes < 120 &&
      departEarlierMin === undefined
    ) {
      missingInputs.push("reroutedDepartureEarlierMinutes");
      eligible = false;
      eligibilityStatus = "unknown";
      amount = 0;
      reason = `Cannot determine Art. 5(1)(c)(iii) exemption without reroutedDepartureEarlierMinutes: notice was ${notice} days (<7 days) and rerouted arrival delay (${input.arrivalDelayMinutes} min) is <2h; provide how many minutes earlier the rerouted flight departed (exempt if <=60 min).`;
    } else if (
      rerouted &&
      notice !== undefined &&
      notice >= 7 &&
      departEarlierMin !== undefined &&
      departEarlierMin <= 120 &&
      input.arrivalDelayMinutes < 240
    ) {
      eligible = false;
      eligibilityStatus = "ineligible";
      amount = 0;
      reason = `Not eligible for cash compensation under Art. 5(1)(c)(ii): notice was ${notice} days (7–13 days) and rerouting departed <=2h earlier (${departEarlierMin} min) and arrived <4h later (${input.arrivalDelayMinutes} min).`;
    } else if (
      rerouted &&
      notice !== undefined &&
      notice < 7 &&
      departEarlierMin !== undefined &&
      departEarlierMin <= 60 &&
      input.arrivalDelayMinutes < 120
    ) {
      eligible = false;
      eligibilityStatus = "ineligible";
      amount = 0;
      reason = `Not eligible for cash compensation under Art. 5(1)(c)(iii): notice was ${notice} days (<7 days) and rerouting departed <=1h earlier (${departEarlierMin} min) and arrived <2h later (${input.arrivalDelayMinutes} min).`;
    } else {
      eligible = true;
      eligibilityStatus = missingInputs.length > 0 ? "conditional" : "eligible";
      amount = baseAmount;
      if (rerouted && input.arrivalDelayMinutes <= rerouteReductionCapMin) {
        amount = baseAmount / 2;
        reductionApplied = true;
        reductionReason = `Art. 7(2) 50% reduction applies when rerouting arrives within ${rerouteReductionCapMin} min (${rerouteReductionCapMin / 60}h) of original scheduled arrival.`;
      }
      if (notice !== undefined && notice >= 7) {
        reason = `Eligible under Art. 5(1)(c)(ii) (notice ${notice} days before departure, between 7 and 13 days; rerouting did not meet the <=2h early / <4h late exemption window).`;
      } else if (notice !== undefined) {
        reason = `Eligible under Art. 5(1)(c)(iii) (notice ${notice} days before departure, under 7 days; rerouting did not meet the <=1h early / <2h late exemption window).`;
      } else {
        reason =
          "Eligible under Art. 5(1)(c) assuming cancellation notice was under 14 days and no exempting rerouting window was met.";
      }
    }
  }

  const verificationFlags = buildVerificationFlags(eligible, eligibilityStatus, missingInputs);

  return {
    regime,
    alternativeRegime,
    inScope: true,
    eligible,
    ...verificationFlags,
    eligibilityStatus,
    assumptions,
    missingInputs,
    currency,
    baseAmount,
    amount,
    formattedAmount: `${symbol}${amount}`,
    reductionApplied,
    reductionReason,
    distanceBand,
    reason,
    dutyOfCare,
    legalCitation,
    disclaimer: DISCLAIMER,
  };
}

/**
 * Evaluate Turkey's SHY-YOLCU air passenger rights regulation (SHGM).
 * Domestic flights: €100; International: <=1500km €250, 1500-3500km €400, >3500km €600
 * (paid in Turkish Lira at TCMB foreign exchange selling rate on payment date).
 */
export function evaluateShyYolcu(input: ShyYolcuInput): ShyYolcuEvaluation {
  const extraordinary = input.extraordinaryCircumstances ?? false;
  const reroutedExplicit = input.rerouted;
  const rerouted = reroutedExplicit ?? false;

  // Verify SHY-YOLCU Art. 2 territorial & operating-carrier scope and detect domestic TR->TR routes
  // BEFORE computing compensation bands (even when caller passes flightType: "international").
  const originAirport = normalizeAirportCode(input.originAirport, "originAirport");
  const destinationAirport = normalizeAirportCode(input.destinationAirport, "destinationAirport");
  const originIsEcn = originAirport ? EU261_SUSPENDED_AIRPORTS.has(originAirport) : false;
  const destIsEcn = destinationAirport ? EU261_SUSPENDED_AIRPORTS.has(destinationAirport) : false;

  const origin = input.originCountry
    ? normalizeCountry(input.originCountry, "originCountry")
    : originAirport
      ? KNOWN_AIRPORT_COUNTRIES[originAirport]
      : undefined;
  const destination = input.destinationCountry
    ? normalizeCountry(input.destinationCountry, "destinationCountry")
    : destinationAirport
      ? KNOWN_AIRPORT_COUNTRIES[destinationAirport]
      : undefined;
  validateAirportForCountry(originAirport, origin, "originAirport", "originCountry");
  validateAirportForCountry(destinationAirport, destination, "destinationAirport", "destinationCountry");

  const originIsTurkishAirport = originAirport ? TURKISH_AIRPORT_CODES.has(originAirport) : false;
  const destIsTurkishAirport = destinationAirport ? TURKISH_AIRPORT_CODES.has(destinationAirport) : false;
  const isDetectedDomesticTr =
    (origin === "TR" && destination === "TR") ||
    (originIsTurkishAirport && destIsTurkishAirport);

  const effectiveFlightType: ShyFlightType =
    input.flightType === "international" && isDetectedDomesticTr ? "domestic" : input.flightType;
  const domesticOverrideApplied = input.flightType === "international" && effectiveFlightType === "domestic";

  let distanceBand: ShyYolcuEvaluation["distanceBand"];
  let baseAmountEur: number;
  let rerouteReductionCapMin: number;

  if (effectiveFlightType === "domestic") {
    distanceBand = "domestic";
    baseAmountEur = 100;
    rerouteReductionCapMin = 120;
  } else if (input.distanceKm <= 1500) {
    distanceBand = "<=1500km";
    baseAmountEur = 250;
    rerouteReductionCapMin = 120;
  } else if (input.distanceKm <= 3500) {
    distanceBand = "1500-3500km";
    baseAmountEur = 400;
    rerouteReductionCapMin = 180;
  } else {
    distanceBand = ">3500km";
    baseAmountEur = 600;
    rerouteReductionCapMin = 240;
  }

  const careThresholdMin =
    distanceBand === "domestic" || distanceBand === "<=1500km"
      ? 120
      : distanceBand === "1500-3500km"
        ? 180
        : 240; // SHY-YOLCU Art. 7 distance thresholds (2h / 3h / 4h)

  const missingInputs: string[] = [];
  const assumptions: string[] = [
    "Assumes a confirmed reservation and timely check-in (SHY-YOLCU Art. 2(1)(a)).",
  ];
  if (domesticOverrideApplied) {
    const routeDesc =
      originAirport && destinationAirport
        ? `${originAirport}–${destinationAirport}`
        : "TR–TR";
    assumptions.push(
      `Input flightType: "international" was overridden to "domestic" because both endpoints (${routeDesc}) are in Türkiye; SHY-YOLCU domestic compensation (€100) applies.`,
    );
  }

  let inScope: boolean | "unknown" = "unknown";
  if (effectiveFlightType === "domestic") {
    if (
      (origin && origin !== "TR") ||
      (destination && destination !== "TR") ||
      originIsEcn ||
      destIsEcn
    ) {
      inScope = false;
    } else {
      inScope = true;
    }
  } else if (origin === "TR") {
    inScope = true;
  } else if (destination === "TR") {
    if (input.operatingCarrierIsTurkish === true) {
      inScope = true;
    } else if (input.operatingCarrierIsTurkish === false) {
      inScope = false;
    } else {
      inScope = "unknown";
      missingInputs.push("operatingCarrierIsTurkish");
      assumptions.push(
        "operatingCarrierIsTurkish was omitted for an inbound flight to Türkiye; SHY-YOLCU Art. 2 covers inbound international flights only when operated by a Turkish-licensed carrier.",
      );
    }
  } else if (origin !== undefined && destination !== undefined) {
    inScope = false;
  } else {
    inScope = "unknown";
    if (!origin) missingInputs.push("originCountry");
    if (!destination) missingInputs.push("destinationCountry");
    assumptions.push(
      "originCountry/destinationCountry were omitted; SHY-YOLCU Art. 2 requires departure from Türkiye (any carrier) or arrival in Türkiye on a Turkish-licensed carrier.",
    );
  }

  if (inScope === false) {
    const ecnDomesticNote =
      effectiveFlightType === "domestic" && (originIsEcn || destIsEcn)
        ? " Ercan (ECN / LCEN, CY) is not a domestic Türkiye airport — re-evaluate Türkiye–ECN flights under SHY-YOLCU with flightType: 'international'."
        : "";
    return {
      regime: "none",
      inScope: false,
      flightType: effectiveFlightType,
      distanceBand,
      eligible: false,
      unconditionallyEligible: false,
      requiresVerification: false,
      eligibilityStatus: "ineligible",
      actionRequired: null,
      assumptions: [],
      missingInputs: [],
      currency: "EUR",
      settlementNote: "Not applicable outside SHY-YOLCU scope.",
      baseAmountEur: 0,
      amountEur: 0,
      formattedAmount: "€0",
      reductionApplied: false,
      reductionReason: null,
      reason: `Outside SHY-YOLCU Art. 2 scope: flight neither departs a Turkish airport nor arrives in Türkiye on a Turkish-licensed operating carrier.${ecnDomesticNote}`,
      dutyOfCare: {
        refreshments: false,
        mealsAndRefreshments: false,
        communications: false,
        hotelIfOvernight: false,
        refundOrReroutingOption: false,
        thresholdMinutes: careThresholdMin,
        notes: "SHY-YOLCU does not apply to this itinerary.",
      },
      legalCitation: "SHGM Regulation on Air Passenger Rights (SHY-YOLCU), Art. 2",
      disclaimer: DISCLAIMER,
    };
  }

  if (
    input.disruptionType !== "denied-boarding" &&
    input.extraordinaryCircumstances === undefined
  ) {
    missingInputs.push("extraordinaryCircumstances");
    assumptions.push(
      "extraordinaryCircumstances was omitted; result assumes no force majeure exemption.",
    );
  }
  if (input.disruptionType === "delay") {
    assumptions.push(
      "RG-10/12/2024-32748 Art. 7(3) applies specifically to technical or operational delays >= 3 hours at the final destination.",
    );
  }

  const careDelayMin = input.departureDelayMinutes ?? input.arrivalDelayMinutes;
  const careUsedEstimate =
    input.disruptionType === "delay" && input.departureDelayMinutes === undefined;
  const careTriggered =
    input.disruptionType === "cancellation" ||
    input.disruptionType === "denied-boarding" ||
    careDelayMin >= careThresholdMin;
  const mealsTriggered =
    input.disruptionType === "cancellation" ||
    input.disruptionType === "denied-boarding" ||
    (careTriggered && careDelayMin >= 180);
  const techOp3hArt9 =
    input.disruptionType === "delay" && !extraordinary && input.arrivalDelayMinutes >= 180;
  const refundOrReroutingOption =
    input.disruptionType === "cancellation" ||
    input.disruptionType === "denied-boarding" ||
    careDelayMin >= 300 ||
    techOp3hArt9;
  const careThresholdHrs = careThresholdMin / 60;
  const careSourceNote = careUsedEstimate
    ? " (estimated from arrivalDelayMinutes because departureDelayMinutes was omitted; Art. 7 care triggers on expected departure delay)"
    : "";

  const dutyOfCare: DutyOfCareInfo = {
    refreshments: careTriggered,
    mealsAndRefreshments: mealsTriggered,
    communications: careTriggered,
    hotelIfOvernight: careTriggered,
    refundOrReroutingOption,
    thresholdMinutes: careThresholdMin,
    notes:
      input.disruptionType === "cancellation" || input.disruptionType === "denied-boarding" || careDelayMin >= 300
        ? `SHY-YOLCU Art. 7/10 care & Art. 9 refund/rerouting apply${careSourceNote}: beverages, meal appropriate to time of day, extra beverages & snacks (for >=5h delays), 2 free communications, hotel + airport transfer if an overnight stay is required, and ${input.disruptionType === "delay" ? "Art. 7(1)(c)/Art. 9(1)(a) ticket reimbursement (plus return flight if applicable) when opting not to travel" : "Art. 9 choice of refund or rerouting"}.`
        : techOp3hArt9
          ? `SHY-YOLCU Art. 7/10 care (triggered at >=${careThresholdHrs}h for ${distanceBand})${careSourceNote}: beverages, meal appropriate to time of day (>=3h), 2 free communications, hotel + airport transfer if overnight; RG-10/12/2024-32748 Art. 7(3) also invokes Art. 8 & Art. 9 obligations for technical/operational arrival delays >=3h (general Art. 7(1)(c) reimbursement triggers at >=5h departure delay).`
          : mealsTriggered
            ? `SHY-YOLCU Art. 7/10 care applies (triggered at >=${careThresholdHrs}h for ${distanceBand})${careSourceNote}: beverages, meal appropriate to time of day (>=3h), 2 free communications, and hotel + transfer if an overnight stay is required. Extra snacks and general Art. 7(1)(c) ticket reimbursement trigger at >=5h departure delay.`
            : careTriggered
              ? `SHY-YOLCU Art. 7/10 refreshments, 2 free communications, and hotel + transfer if overnight apply at >=${careThresholdHrs}h${careSourceNote}; full meals trigger at >=3h, and general Art. 7(1)(c) reimbursement triggers at >=5h departure delay.`
              : `SHY-YOLCU Art. 7/10 care triggers at >=${careThresholdHrs}h for ${distanceBand}${careSourceNote} (beverages/communications and overnight hotel + transfer if required; meals at >=3h once triggered; general Art. 7(1)(c) reimbursement at >=5h departure delay).`,
  };

  let eligible = false;
  let eligibilityStatus: EligibilityStatus = "ineligible";
  let amountEur = 0;
  let reductionApplied = false;
  let reductionReason: string | null = null;
  let reason = "";

  if (input.disruptionType === "denied-boarding") {
    eligible = true;
    eligibilityStatus = "conditional";
    assumptions.push(
      "Assumes involuntary denied boarding against the passenger's will (not a volunteer after the carrier calls for volunteers), with a valid confirmed reservation and timely check-in, and without reasonable grounds for refusal such as health, safety, security, or inadequate travel documentation (SHY-YOLCU Art. 2(1)(a), Art. 4(1)(n), and Art. 5).",
    );
    amountEur = baseAmountEur;
    if (rerouted && input.arrivalDelayMinutes <= rerouteReductionCapMin) {
      amountEur = baseAmountEur / 2;
      reductionApplied = true;
      reductionReason = `SHY-YOLCU Art. 8(3) 50% reduction applies because rerouted arrival delay (${input.arrivalDelayMinutes} min) is within ${rerouteReductionCapMin} min (${rerouteReductionCapMin / 60}h).`;
    }
    reason =
      "Conditionally eligible under SHY-YOLCU Art. 5 & Art. 8 for involuntary denied boarding (against the passenger's will, with a confirmed reservation and timely check-in, and excluding reasonable grounds such as health, safety, security, or inadequate travel documentation). Force majeure / extraordinary circumstances do not exempt involuntary denied boarding compensation.";
  } else if (extraordinary) {
    eligible = false;
    eligibilityStatus = "ineligible";
    amountEur = 0;
    reason =
      "Not eligible for cash compensation due to force majeure / extraordinary circumstances. Art. 10 duty of care and Art. 9 refund/rerouting still apply.";
  } else if (input.disruptionType === "delay") {
    if (input.arrivalDelayMinutes >= 180) {
      eligible = true;
      eligibilityStatus = missingInputs.length > 0 ? "conditional" : "eligible";
      amountEur = baseAmountEur;
      reason = `Eligible under SHY-YOLCU Art. 7(3) (RG-10/12/2024-32748) assuming technical/operational arrival delay (${input.arrivalDelayMinutes} min >= 180 min) and in-scope route/carrier.`;
    } else {
      eligible = false;
      eligibilityStatus = "ineligible";
      amountEur = 0;
      reason = `Not eligible for delay cash compensation because arrival delay (${input.arrivalDelayMinutes} min) is under 180 minutes (3 hours).`;
    }
  } else {
    const notice = input.noticeDaysBeforeDeparture;
    const earlierDep = input.reroutedDepartureEarlierMinutes;
    const unconditionallyExemptReroute =
      notice === undefined &&
      rerouted &&
      earlierDep !== undefined &&
      earlierDep <= 60 &&
      input.arrivalDelayMinutes <= 120;

    if (notice === undefined && !unconditionallyExemptReroute) {
      missingInputs.push("noticeDaysBeforeDeparture");
      assumptions.push(
        "noticeDaysBeforeDeparture was omitted; assumes cancellation notice was under 14 days.",
      );
    }
    if (notice !== undefined && notice >= 14) {
      eligible = false;
      eligibilityStatus = "ineligible";
      amountEur = 0;
      reason = `Not eligible for cash compensation because cancellation notice (${notice} days) was at least 14 days before departure (SHY-YOLCU Art. 6(1)(c)).`;
    } else if (unconditionallyExemptReroute) {
      eligible = false;
      eligibilityStatus = "ineligible";
      amountEur = 0;
      reason = `Not eligible for cash compensation under SHY-YOLCU Art. 6(1)(c): even though noticeDaysBeforeDeparture was omitted, rerouting departed <=1h earlier (${earlierDep} min) and arrived <=2h later (${input.arrivalDelayMinutes} min, en fazla 2 saat), satisfying the strictest (<7 days) exemption window and therefore exempt under all possible notice periods (>=14 days, 7–13 days, and <7 days).`;
    } else if (reroutedExplicit === undefined) {
      missingInputs.push("rerouted");
      const windowDesc =
        notice !== undefined && notice >= 7
          ? "SHY-YOLCU Art. 6(1)(c) (depart <=2h earlier and arrive <=4h later)"
          : "SHY-YOLCU Art. 6(1)(c) (depart <=1h earlier and arrive <=2h later)";
      assumptions.push(
        `rerouted (whether an alternative flight was offered) was omitted; compensation drops to €0 if the airline offered rerouting within ${windowDesc}.`,
      );
      eligible = true;
      eligibilityStatus = "conditional";
      amountEur = baseAmountEur;
      reason =
        notice !== undefined
          ? `Conditionally eligible (up to €${baseAmountEur}) under SHY-YOLCU Art. 6 & Art. 8 (notice ${notice} days) — alternative flight / rerouting details were not provided; if compliant rerouting was offered within ${windowDesc}, statutory compensation is €0.`
          : `Conditionally eligible (up to €${baseAmountEur}) under SHY-YOLCU Art. 6 & Art. 8 — cancellation notice days and rerouting details were not provided; verify both before confirming payout.`;
    } else if (
      notice !== undefined &&
      notice >= 7 &&
      notice < 14 &&
      rerouted &&
      input.arrivalDelayMinutes <= 240 &&
      earlierDep === undefined
    ) {
      missingInputs.push("reroutedDepartureEarlierMinutes");
      eligible = false;
      eligibilityStatus = "unknown";
      amountEur = 0;
      reason = `Cannot determine SHY-YOLCU Art. 6(1)(c) rerouting exemption without reroutedDepartureEarlierMinutes: notice was ${notice} days (7–13 days) and arrival delay (${input.arrivalDelayMinutes} min) is <=4h (en fazla 4 saat); provide how many minutes earlier the rerouted flight departed (exempt if <=120 min).`;
    } else if (
      notice !== undefined &&
      notice < 7 &&
      rerouted &&
      input.arrivalDelayMinutes <= 120 &&
      earlierDep === undefined
    ) {
      missingInputs.push("reroutedDepartureEarlierMinutes");
      eligible = false;
      eligibilityStatus = "unknown";
      amountEur = 0;
      reason = `Cannot determine SHY-YOLCU Art. 6(1)(c) rerouting exemption without reroutedDepartureEarlierMinutes: notice was ${notice} days (<7 days) and arrival delay (${input.arrivalDelayMinutes} min) is <=2h (en fazla 2 saat); provide how many minutes earlier the rerouted flight departed (exempt if <=60 min).`;
    } else if (
      notice !== undefined &&
      notice >= 7 &&
      notice < 14 &&
      rerouted &&
      earlierDep !== undefined &&
      earlierDep <= 120 &&
      input.arrivalDelayMinutes <= 240
    ) {
      eligible = false;
      eligibilityStatus = "ineligible";
      amountEur = 0;
      reason = `Not eligible for cash compensation under SHY-YOLCU Art. 6(1)(c): notice was ${notice} days before departure and rerouting departed <=2h earlier (${earlierDep} min) and arrived <=4h later (${input.arrivalDelayMinutes} min, en fazla 4 saat).`;
    } else if (
      notice !== undefined &&
      notice < 7 &&
      rerouted &&
      earlierDep !== undefined &&
      earlierDep <= 60 &&
      input.arrivalDelayMinutes <= 120
    ) {
      eligible = false;
      eligibilityStatus = "ineligible";
      amountEur = 0;
      reason = `Not eligible for cash compensation under SHY-YOLCU Art. 6(1)(c): notice was ${notice} days before departure and rerouting departed <=1h earlier (${earlierDep} min) and arrived <=2h later (${input.arrivalDelayMinutes} min, en fazla 2 saat).`;
    } else {
      eligible = true;
      eligibilityStatus = missingInputs.length > 0 ? "conditional" : "eligible";
      amountEur = baseAmountEur;
      if (rerouted && input.arrivalDelayMinutes <= rerouteReductionCapMin) {
        amountEur = baseAmountEur / 2;
        reductionApplied = true;
        reductionReason = `SHY-YOLCU Art. 8(3) 50% reduction applies when rerouting arrives within ${rerouteReductionCapMin} min (${rerouteReductionCapMin / 60}h).`;
      }
      reason =
        notice !== undefined
          ? `Eligible under SHY-YOLCU Art. 6 & Art. 8 (cancellation notice ${notice} days before departure, under 14 days) unless exempting rerouting windows were met.`
          : "Eligible under SHY-YOLCU Art. 6 & Art. 8 assuming cancellation notice was under 14 days and no exempting rerouting window was met.";
    }
  }

  const verificationFlags = buildVerificationFlags(eligible, eligibilityStatus, missingInputs);

  return {
    regime: "TR-SHY-YOLCU",
    inScope,
    flightType: effectiveFlightType,
    distanceBand,
    eligible,
    ...verificationFlags,
    eligibilityStatus,
    assumptions,
    missingInputs,
    currency: "EUR",
    settlementNote:
      "Paid in Turkish Lira (TRY) equivalent using the Central Bank of the Republic of Türkiye (TCMB) foreign exchange selling rate on the date of payment.",
    baseAmountEur,
    amountEur,
    formattedAmount: `€${amountEur}`,
    reductionApplied,
    reductionReason,
    reason,
    dutyOfCare,
    legalCitation:
      "SHGM Regulation on Air Passenger Rights (SHY-YOLCU), Official Gazette No. 28131 (3 Dec 2011) & Amendment Official Gazette No. 32748 (10 Dec 2024), Articles 2, 5-10",
    disclaimer: DISCLAIMER,
  };
}

/** Compare statutory thresholds and remedies across EU261, UK261, TR-SHY-YOLCU, and US-DOT. */
export function passengerRightsSummary(
  regimes: readonly RegimeId[] = REGIME_IDS,
): PassengerRightsSummaryResult {
  const unique = [...new Set(regimes)];
  return {
    regimes: unique.map((id) => REGIME_COMPARISONS[id]),
    disclaimer: DISCLAIMER,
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
