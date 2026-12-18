/**
 * `@travelkit/passenger-rights-mcp`: Deterministic, offline air passenger rights
 * eligibility & compensation evaluators for EU261, UK261, and Turkey SHY-YOLCU,
 * plus 4-regime comparison (incl. US DOT).
 */
import {
  DISCLAIMER,
  EU261_COUNTRIES,
  REGIME_COMPARISONS,
  REGIME_IDS,
  UK_COUNTRIES,
  type RegimeComparisonEntry,
  type RegimeId,
} from "./data.js";

export * from "./data.js";

/** Operating carrier licensing region: `'eu'` covers EU-27, EEA (`IS`, `LI`, `NO`), and Switzerland (`CH`) carriers. */
export type CarrierRegion = "eu" | "uk" | "non-eu";
export type DisruptionType = "delay" | "cancellation" | "denied-boarding";
export type ShyFlightType = "domestic" | "international";

export interface Eu261Input {
  readonly originCountry: string;
  readonly destinationCountry: string;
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

export interface ShyYolcuEvaluation {
  readonly regime: "TR-SHY-YOLCU";
  readonly flightType: ShyFlightType;
  readonly distanceBand: "domestic" | "<=1500km" | "1500-3500km" | ">3500km";
  readonly eligible: boolean;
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

function normalizeCountry(code: string): string {
  const c = code.trim().toUpperCase();
  return c === "UK" ? "GB" : c;
}

/**
 * Evaluate EU261 (EC 261/2004) and UK261 (SI 2019/278) statutory eligibility, cash compensation,
 * 50% rerouting reductions, and duty-of-care triggers.
 */
export function evaluateEu261(input: Eu261Input): Eu261Evaluation {
  const origin = normalizeCountry(input.originCountry);
  const destination = normalizeCountry(input.destinationCountry);
  const carrier = input.operatingCarrierRegion;
  const extraordinary = input.extraordinaryCircumstances ?? false;
  const rerouted = input.rerouted ?? false;

  const originEu = EU261_COUNTRIES.has(origin);
  const destEu = EU261_COUNTRIES.has(destination);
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
    return {
      regime: "none",
      alternativeRegime: null,
      inScope: false,
      eligible: false,
      currency: null,
      baseAmount: 0,
      amount: 0,
      formattedAmount: "N/A",
      reductionApplied: false,
      reductionReason: null,
      distanceBand,
      reason: `Flight from ${origin} to ${destination} on a ${carrier} carrier is outside the territorial scope of both EU261 and UK261.`,
      dutyOfCare: {
        mealsAndRefreshments: false,
        communications: false,
        hotelIfOvernight: false,
        refundOrReroutingOption: false,
        thresholdMinutes: dutyThresholdMin,
        notes: "Neither EU261 nor UK261 applies to this itinerary.",
      },
      legalCitation:
        "Regulation (EC) No 261/2004, Art. 3(1); UK261 (SI 2019/278), Art. 3(1)",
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
      ? `Art. 6 / Art. 9 duty of care applies (even during extraordinary circumstances)${careSourceNote}.${refundOrReroutingOption ? " Art. 8 right to refund or rerouting also applies." : ""}`
      : `Art. 6 / Art. 9 duty of care triggers once expected departure delay reaches ${dutyThresholdMin} minutes (${dutyThresholdMin / 60}h) for this distance band${careSourceNote}.`,
  };

  const legalCitation =
    regime === "EU261"
      ? "Regulation (EC) No 261/2004, Articles 4, 5, 6, 7, 8 & 9; CJEU Joined Cases C-402/07 & C-432/07 (Sturgeon)"
      : "UK261 — Air Passenger Rights and Air Travel Organisers' Licensing (Amendment) (EU Exit) Regulations 2019 (SI 2019/278), Articles 4-9";

  let eligible = false;
  let amount = 0;
  let reductionApplied = false;
  let reductionReason: string | null = null;
  let reason = "";

  if (input.disruptionType === "denied-boarding") {
    eligible = true;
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
    amount = 0;
    reason =
      "Not eligible for cash compensation because extraordinary circumstances apply (Art. 5(3)). Statutory duty of care (Art. 9) and refund/rerouting rights (Art. 8) remain unaffected.";
  } else if (input.disruptionType === "delay") {
    if (input.arrivalDelayMinutes >= 180) {
      eligible = true;
      amount = baseAmount;
      if (distanceBand === ">3500km" && input.arrivalDelayMinutes < 240) {
        amount = baseAmount / 2;
        reductionApplied = true;
        reductionReason =
          "50% reduction applies under Art. 7(2)(c) / Sturgeon for >3,500 km non-intra-EU flights with arrival delay between 3 hours and under 4 hours.";
      }
      reason = `Eligible for long-delay compensation because arrival delay (${input.arrivalDelayMinutes} min) is at least 180 minutes (3 hours).`;
    } else {
      eligible = false;
      amount = 0;
      reason = `Not eligible for cash compensation because arrival delay (${input.arrivalDelayMinutes} min) is below the 180-minute (3-hour) threshold.`;
    }
  } else {
    // cancellation
    const notice = input.noticeDaysBeforeDeparture;
    const departEarlierMin = input.reroutedDepartureEarlierMinutes ?? 0;
    if (notice !== undefined && notice >= 14) {
      eligible = false;
      amount = 0;
      reason = `Not eligible for cash compensation because cancellation notice (${notice} days) was given at least 14 days before scheduled departure (Art. 5(1)(c)(i)).`;
    } else if (
      rerouted &&
      notice !== undefined &&
      notice >= 7 &&
      departEarlierMin <= 120 &&
      input.arrivalDelayMinutes < 240
    ) {
      eligible = false;
      amount = 0;
      reason = `Not eligible for cash compensation under Art. 5(1)(c)(ii): notice was ${notice} days (7–13 days) and rerouting departed <=2h earlier (${departEarlierMin} min) and arrived <4h later (${input.arrivalDelayMinutes} min).`;
    } else if (
      rerouted &&
      notice !== undefined &&
      notice < 7 &&
      departEarlierMin <= 60 &&
      input.arrivalDelayMinutes < 120
    ) {
      eligible = false;
      amount = 0;
      reason = `Not eligible for cash compensation under Art. 5(1)(c)(iii): notice was ${notice} days (<7 days) and rerouting departed <=1h earlier (${departEarlierMin} min) and arrived <2h later (${input.arrivalDelayMinutes} min).`;
    } else {
      eligible = true;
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

  return {
    regime,
    alternativeRegime,
    inScope: true,
    eligible,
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
  const rerouted = input.rerouted ?? false;

  let distanceBand: ShyYolcuEvaluation["distanceBand"];
  let baseAmountEur: number;
  let rerouteReductionCapMin: number;

  if (input.flightType === "domestic") {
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
  const careDelayMin = input.departureDelayMinutes ?? input.arrivalDelayMinutes;
  const careTriggered =
    input.disruptionType === "cancellation" ||
    input.disruptionType === "denied-boarding" ||
    careDelayMin >= careThresholdMin;
  const mealsTriggered =
    input.disruptionType === "cancellation" ||
    input.disruptionType === "denied-boarding" ||
    (careTriggered && careDelayMin >= 180);
  const refundOrReroutingOption =
    input.disruptionType === "cancellation" ||
    input.disruptionType === "denied-boarding" ||
    careDelayMin >= 300;
  const careThresholdHrs = careThresholdMin / 60;

  const dutyOfCare: DutyOfCareInfo = {
    refreshments: careTriggered,
    mealsAndRefreshments: mealsTriggered,
    communications: careTriggered,
    hotelIfOvernight: refundOrReroutingOption,
    refundOrReroutingOption,
    thresholdMinutes: careThresholdMin,
    notes: refundOrReroutingOption
      ? "SHY-YOLCU Art. 7/10 care & Art. 9 refund/rerouting apply: beverages, meal appropriate to time of day, extra beverages & snacks (for >=5h delays), 2 free communications, hotel + airport transfer if an overnight stay is required, and refund or rerouting option."
      : mealsTriggered
        ? `SHY-YOLCU Art. 7/10 care applies (triggered at >=${careThresholdHrs}h for ${distanceBand}): beverages, meal appropriate to time of day (>=3h), and 2 free communications. Extra snacks, overnight hotel + transfer if required, and Art. 9 refund/rerouting trigger at >=5h (or upon cancellation/denied boarding).`
        : careTriggered
          ? `SHY-YOLCU Art. 7/10 refreshments & 2 free communications apply at >=${careThresholdHrs}h; full meals trigger at >=3h, and overnight hotel + transfer / Art. 9 refund or rerouting trigger at >=5h.`
          : `SHY-YOLCU Art. 7/10 care triggers at >=${careThresholdHrs}h for ${distanceBand} (beverages/communications; meals at >=3h once triggered; extra snacks, overnight hotel + transfer if required, and Art. 9 refund or rerouting at >=5h).`,
  };

  let eligible = false;
  let amountEur = 0;
  let reductionApplied = false;
  let reductionReason: string | null = null;
  let reason = "";

  if (input.disruptionType === "denied-boarding") {
    eligible = true;
    amountEur = baseAmountEur;
    if (rerouted && input.arrivalDelayMinutes <= rerouteReductionCapMin) {
      amountEur = baseAmountEur / 2;
      reductionApplied = true;
      reductionReason = `SHY-YOLCU Art. 8(3) 50% reduction applies because rerouted arrival delay (${input.arrivalDelayMinutes} min) is within ${rerouteReductionCapMin} min (${rerouteReductionCapMin / 60}h).`;
    }
    reason = "Eligible under SHY-YOLCU Art. 5 & Art. 8 for involuntary denied boarding.";
  } else if (extraordinary) {
    eligible = false;
    amountEur = 0;
    reason =
      "Not eligible for cash compensation due to force majeure / extraordinary circumstances. Art. 10 duty of care and Art. 9 refund/rerouting still apply.";
  } else if (input.disruptionType === "delay") {
    if (input.arrivalDelayMinutes >= 180) {
      eligible = true;
      amountEur = baseAmountEur;
      reason = `Eligible under SHY-YOLCU (as amended Dec 2024) because technical/operational arrival delay (${input.arrivalDelayMinutes} min) reached at least 180 minutes (3 hours).`;
    } else {
      eligible = false;
      amountEur = 0;
      reason = `Not eligible for delay cash compensation because arrival delay (${input.arrivalDelayMinutes} min) is under 180 minutes (3 hours).`;
    }
  } else {
    const notice = input.noticeDaysBeforeDeparture;
    const earlierDep = input.reroutedDepartureEarlierMinutes ?? 0;
    if (notice !== undefined && notice >= 14) {
      eligible = false;
      amountEur = 0;
      reason = `Not eligible for cash compensation because cancellation notice (${notice} days) was at least 14 days before departure (SHY-YOLCU Art. 6(2)).`;
    } else if (
      notice !== undefined &&
      notice >= 7 &&
      notice < 14 &&
      rerouted &&
      earlierDep <= 120 &&
      input.arrivalDelayMinutes < 240
    ) {
      eligible = false;
      amountEur = 0;
      reason = `Not eligible for cash compensation under SHY-YOLCU Art. 6(2): notice was ${notice} days before departure and rerouting departed <=2h earlier (${earlierDep} min) and arrived <4h later (${input.arrivalDelayMinutes} min).`;
    } else if (
      notice !== undefined &&
      notice < 7 &&
      rerouted &&
      earlierDep <= 60 &&
      input.arrivalDelayMinutes < 120
    ) {
      eligible = false;
      amountEur = 0;
      reason = `Not eligible for cash compensation under SHY-YOLCU Art. 6(2): notice was ${notice} days before departure and rerouting departed <=1h earlier (${earlierDep} min) and arrived <2h later (${input.arrivalDelayMinutes} min).`;
    } else {
      eligible = true;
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

  return {
    regime: "TR-SHY-YOLCU",
    flightType: input.flightType,
    distanceBand,
    eligible,
    currency: "EUR",
    settlementNote:
      "Paid in Turkish Lira (TRY) equivalent using the Central Bank of the Republic of Turkey (TCMB) foreign exchange selling rate on the date of payment.",
    baseAmountEur,
    amountEur,
    formattedAmount: `€${amountEur}`,
    reductionApplied,
    reductionReason,
    reason,
    dutyOfCare,
    legalCitation:
      "SHGM Regulation on Air Passenger Rights (SHY-YOLCU), Official Gazette No. 28131 (3 Dec 2011) & Amendment Official Gazette No. 32748 (10 Dec 2024), Articles 5-10",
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
