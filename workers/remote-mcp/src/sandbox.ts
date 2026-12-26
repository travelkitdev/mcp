/**
 * Stateful Synthetic Booking Sandbox MCP Server (`/sandbox`).
 *
 * Strictly separated from TravelKit's read-only Unified (`/mcp`) and modular endpoints.
 * Bridges all 13 TravelKit mock providers via Cloudflare Workers Service Binding (`env.MOCK_API`)
 * or optional `MOCK_API_BASE_URL` / injected `mockFetch` (for local dev and unit tests).
 *
 * Supports dual-era MCP JSON-RPC 2.0 (`2026-07-28` + legacy `2025-11-25`..`2024-11-05`).
 */

export const MODERN_VERSION = "2026-07-28";
export const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;
export const SUPPORTED_VERSIONS = [MODERN_VERSION, ...LEGACY_VERSIONS] as const;

const META_VERSION = "io.modelcontextprotocol/protocolVersion";
const META_SERVER_INFO = "io.modelcontextprotocol/serverInfo";

const DEFAULT_MOCK_ORIGIN = "https://mock.travelkit.dev";
const SESSION_TTL_SECONDS = 1800;
const SESSION_ID_RE = /^[a-zA-Z0-9._-]{1,64}$/;

export const SANDBOX_SERVER_INFO = {
  name: "travelkit-sandbox-mcp",
  version: "0.2.2",
} as const;

export const SANDBOX_CAPABILITIES = {
  tools: { listChanged: false },
} as const;

export const SANDBOX_INSTRUCTIONS =
  "Stateful synthetic booking sandbox MCP server covering all 13 TravelKit mock providers (Duffel Air v2, Expedia Group Rapid v3, Booking.com Demand v3.3, Hotelbeds 1.0, GetYourGuide v1, Apaleo PMS v1, Airwallex Issuing v1, Rail Europe ERA v1, Avis Budget v2, Amadeus Self-Service v2, OCTO v1, RateHawk ETG v3, Airalo eSIM v2). All inventory, bookings, folios, and virtual cards are 100% synthetic (~30-minute session TTL). Reuse the returned session_id across turns (or via Mcp-Session-Id / X-TravelKit-Session) to chain search -> price check -> book -> retrieve -> cancel/refund flows, and inject deterministic failures with the scenario parameter. Never send real credentials or real passenger PII.";

export type SandboxProviderId =
  | "duffel"
  | "expedia-rapid"
  | "booking-com"
  | "hotelbeds"
  | "getyourguide"
  | "apaleo"
  | "airwallex"
  | "rail-europe"
  | "avis-budget"
  | "amadeus-self-service"
  | "octo"
  | "ratehawk"
  | "airalo";

export const SANDBOX_PROVIDER_IDS: readonly SandboxProviderId[] = [
  "duffel",
  "expedia-rapid",
  "booking-com",
  "hotelbeds",
  "getyourguide",
  "apaleo",
  "airwallex",
  "rail-europe",
  "avis-budget",
  "amadeus-self-service",
  "octo",
  "ratehawk",
  "airalo",
] as const;

const SANDBOX_PROVIDER_SET = new Set<string>(SANDBOX_PROVIDER_IDS);

export const HOTEL_PROVIDER_IDS = ["expedia-rapid", "booking-com", "hotelbeds"] as const;
export type HotelProviderId = (typeof HOTEL_PROVIDER_IDS)[number];

export const CANONICAL_SCENARIOS = [
  "happy-path",
  "empty-result",
  "price-changed",
  "sold-out",
  "token-expired",
  "payment-failed",
  "rate-limit",
  "timeout",
  "upstream-500",
] as const;

export const ACCEPTED_SCENARIOS = [
  ...CANONICAL_SCENARIOS,
  "server-error",
  "empty-results",
] as const;

const SCENARIO_ALIASES: Readonly<Record<string, (typeof CANONICAL_SCENARIOS)[number]>> = {
  "server-error": "upstream-500",
  "empty-results": "empty-result",
};

const PROVIDER_EXTRA_HEADERS: Readonly<Record<SandboxProviderId, Readonly<Record<string, string>>>> = {
  duffel: { "Duffel-Version": "v2" },
  "expedia-rapid": { "Customer-Ip": "203.0.113.10" },
  "booking-com": { "X-Affiliate-Id": "900001" },
  hotelbeds: {},
  getyourguide: {},
  apaleo: {},
  airwallex: {},
  "rail-europe": { "X-Point-Of-Sale": "FR-DEMO" },
  "avis-budget": { client_id: "tk_abg_demo_client" },
  "amadeus-self-service": {},
  octo: { "Octo-Capabilities": "octo/pricing" },
  ratehawk: {},
  airalo: {},
};

export interface ServiceBindingFetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface SandboxTransportOptions {
  mockApi?: ServiceBindingFetcher;
  mockApiBaseUrl?: string;
  mockFetch?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  headerSessionId?: string | null;
}

interface ProviderCatalogItem {
  readonly id: SandboxProviderId;
  readonly name: string;
  readonly vertical: string;
  readonly version: string;
  readonly tools: readonly string[];
  readonly workflow: readonly string[];
  readonly default_headers: readonly string[];
  readonly magic_fixtures: readonly { readonly trigger: string; readonly behavior: string }[];
}

const PROVIDER_CATALOG: readonly ProviderCatalogItem[] = [
  {
    id: "duffel",
    name: "Duffel Air v2",
    vertical: "flights",
    version: "v2",
    tools: ["sandbox_duffel_search", "sandbox_duffel_book", "sandbox_duffel_manage"],
    workflow: [
      "1. sandbox_duffel_search -> returns offer_id list",
      "2. sandbox_duffel_book(offer_id, session_id) -> instant or hold order + PNR",
      "3. sandbox_duffel_manage(action='get'|'cancel', order_id, session_id)",
    ],
    default_headers: ["Duffel-Version: v2", "X-TravelKit-Auth-Mode: permissive"],
    magic_fixtures: [
      { trigger: "destination=RL1", behavior: "429 rate_limit_exceeded" },
      { trigger: "destination=TO1", behavior: "504 airline_timeout" },
      { trigger: "destination=EM1", behavior: "201 Created with offers: []" },
      { trigger: "destination=PC1", behavior: "422 offer_price_changed on book" },
      { trigger: "destination=SO1", behavior: "422 offer_no_longer_available on book" },
      { trigger: "passenger_email=decline@mock.travelkit.dev", behavior: "402 insufficient_balance on book" },
    ],
  },
  {
    id: "expedia-rapid",
    name: "Expedia Group Rapid v3",
    vertical: "lodging",
    version: "v3",
    tools: [
      "sandbox_hotel_search",
      "sandbox_hotel_price_check",
      "sandbox_hotel_book",
      "sandbox_hotel_manage",
    ],
    workflow: [
      "1. sandbox_hotel_search(provider='expedia-rapid') -> returns price_check_href",
      "2. sandbox_hotel_price_check(provider='expedia-rapid', price_check_href) -> returns book_href",
      "3. sandbox_hotel_book(provider='expedia-rapid', book_href) -> returns booking_id + retrieve_token",
      "4. sandbox_hotel_manage(provider='expedia-rapid', action='get'|'cancel', booking_id, retrieve_token)",
    ],
    default_headers: ["Accept: application/json", "Customer-Ip: 203.0.113.10"],
    magic_fixtures: [
      { trigger: "property_ids=['99001']", behavior: "price_changed (+12%) on price check" },
      { trigger: "property_ids=['99002']", behavior: "sold_out on price check" },
      { trigger: "property_ids=['99003']", behavior: "429 rate limit on search" },
      { trigger: "property_ids=['99004']", behavior: "504 gateway timeout on search" },
      { trigger: "property_ids=['99005']", behavior: "200 empty availability []" },
      { trigger: "guest_email=decline@mock.travelkit.dev", behavior: "402 payment_failed on book" },
    ],
  },
  {
    id: "booking-com",
    name: "Booking.com Demand v3.3",
    vertical: "lodging-demand",
    version: "v3.3",
    tools: [
      "sandbox_hotel_search",
      "sandbox_hotel_price_check",
      "sandbox_hotel_book",
      "sandbox_hotel_manage",
    ],
    workflow: [
      "1. sandbox_hotel_search(provider='booking-com') -> returns product_id",
      "2. sandbox_hotel_price_check(provider='booking-com', product_id) -> returns order_token",
      "3. sandbox_hotel_book(provider='booking-com', order_token) -> returns booking_id (order_id)",
      "4. sandbox_hotel_manage(provider='booking-com', action='get'|'cancel', booking_id)",
    ],
    default_headers: ["X-Affiliate-Id: 900001"],
    magic_fixtures: [
      { trigger: "property_ids=['99001']", behavior: "price_changed (+12%) on preview" },
      { trigger: "property_ids=['99002']", behavior: "409 sold_out on preview" },
      { trigger: "property_ids=['99003']", behavior: "429 rate_limit_exceeded on search" },
      { trigger: "property_ids=['99005']", behavior: "200 empty data: []" },
      { trigger: "guest_email=decline@mock.travelkit.dev", behavior: "402 payment_failed on book" },
    ],
  },
  {
    id: "hotelbeds",
    name: "Hotelbeds Hotel API 1.0",
    vertical: "bedbank",
    version: "1.0",
    tools: [
      "sandbox_hotel_search",
      "sandbox_hotel_price_check",
      "sandbox_hotel_book",
      "sandbox_hotel_manage",
    ],
    workflow: [
      "1. sandbox_hotel_search(provider='hotelbeds') -> returns BOOKABLE and RECHECK rate_keys",
      "2. sandbox_hotel_price_check(provider='hotelbeds', rate_key) -> converts RECHECK into BOOKABLE rate_key",
      "3. sandbox_hotel_book(provider='hotelbeds', rate_key) -> returns booking_id (reference)",
      "4. sandbox_hotel_manage(provider='hotelbeds', action='get'|'cancel', booking_id)",
    ],
    default_headers: ["Accept: application/json"],
    magic_fixtures: [
      { trigger: "property_ids=['99001']", behavior: "+12% price update on checkrates" },
      { trigger: "property_ids=['99002']", behavior: "409 PRODUCT_NOT_AVAILABLE on checkrates" },
      { trigger: "property_ids=['99003']", behavior: "429 QUOTA_EXCEEDED on search" },
      { trigger: "property_ids=['99004']", behavior: "504 TIMEOUT on search" },
      { trigger: "property_ids=['99005']", behavior: "200 empty hotels list" },
      { trigger: "guest_family_name=DECLINE", behavior: "402 PAYMENT_ERROR on book" },
    ],
  },
  {
    id: "getyourguide",
    name: "GetYourGuide Partner v1",
    vertical: "activities",
    version: "v1",
    tools: ["sandbox_activity_search", "sandbox_activity_book_or_manage"],
    workflow: [
      "1. sandbox_activity_search(query='Istanbul') -> returns tour_id list",
      "2. sandbox_activity_search(tour_id=50001, date='YYYY-MM-DD') -> returns start_time slots",
      "3. sandbox_activity_book_or_manage(action='book', tour_id, start_time) -> creates cart + confirms booking",
      "4. sandbox_activity_book_or_manage(action='get'|'cancel', booking_id)",
    ],
    default_headers: ["Accept: application/json"],
    magic_fixtures: [
      { trigger: "tour_id=99001", behavior: "price_changed (+12%) on cart hold" },
      { trigger: "tour_id=99002", behavior: "409 NO_AVAILABILITY on cart hold" },
      { trigger: "tour_id=99003", behavior: "429 RATE_LIMIT_EXCEEDED on availability" },
      { trigger: "tour_id=99005", behavior: "200 empty availabilities: []" },
      { trigger: "traveler_email=decline@mock.travelkit.dev", behavior: "402 PAYMENT_FAILED on book" },
    ],
  },
  {
    id: "apaleo",
    name: "Apaleo PMS v1",
    vertical: "pms",
    version: "v1",
    tools: ["sandbox_pms_offers", "sandbox_pms_booking_and_folio"],
    workflow: [
      "1. sandbox_pms_offers(property_id='MUC', arrival, departure) -> returns rate_plan_id",
      "2. sandbox_pms_booking_and_folio(action='book', rate_plan_id, arrival, departure) -> returns reservation_id & folio_id",
      "3. sandbox_pms_booking_and_folio(action='get_reservation'|'get_folio'|'cancel', reservation_id/folio_id)",
    ],
    default_headers: ["Accept: application/json"],
    magic_fixtures: [
      { trigger: "property_id=TKRL", behavior: "429 Too Many Requests on offers" },
      { trigger: "property_id=TKEM", behavior: "200 empty offers: []" },
      { trigger: "property_id=TKPC", behavior: "+12% adjusted offer total" },
      { trigger: "rate_plan_id prefix TKSO", behavior: "422 Sold Out on book" },
      { trigger: "guest_email=decline@mock.travelkit.dev", behavior: "402 Payment Failed on book" },
    ],
  },
  {
    id: "airwallex",
    name: "Airwallex Issuing v1",
    vertical: "payments-vcc",
    version: "v1",
    tools: ["sandbox_vcc_issue", "sandbox_vcc_charge_or_manage"],
    workflow: [
      "1. sandbox_vcc_issue(amount, currency, single_use) -> issues synthetic VCC (test PAN 4242... / 4111...)",
      "2. sandbox_vcc_charge_or_manage(action='simulate_charge', card_id, amount, currency) -> tests limit/currency lock",
      "3. sandbox_vcc_charge_or_manage(action='get'|'close'|'activate', card_id)",
    ],
    default_headers: ["Accept: application/json"],
    magic_fixtures: [
      { trigger: "disallowed currency on simulate_charge", behavior: "402 DECLINED (CURRENCY_NOT_ALLOWED)" },
      { trigger: "amount > remaining limit", behavior: "402 DECLINED (LIMIT_EXCEEDED)" },
      { trigger: "2nd charge on SINGLE_USE card", behavior: "402 DECLINED (CARD_CLOSED)" },
      { trigger: "scenario='payment-failed'", behavior: "402 DECLINED (SCENARIO_DECLINED)" },
    ],
  },
  {
    id: "rail-europe",
    name: "Rail Europe ERA v1",
    vertical: "rail",
    version: "era-v1",
    tools: ["sandbox_rail_search", "sandbox_rail_book_or_manage"],
    workflow: [
      "1. sandbox_rail_search(origin='FR:paris', destination='GB:london', departure_date) -> returns offer_location",
      "2. sandbox_rail_book_or_manage(action='book', offer_location) -> prebooks + confirms tickets",
      "3. sandbox_rail_book_or_manage(action='get'|'refund', booking_id)",
    ],
    default_headers: ["X-Point-Of-Sale: FR-DEMO"],
    magic_fixtures: [
      { trigger: "destination=99001", behavior: "priceChanged (+12%) on prebook" },
      { trigger: "destination=99002", behavior: "409 seats_unavailable on prebook" },
      { trigger: "destination=99003", behavior: "429 rate_limit_exceeded on search" },
      { trigger: "destination=99005", behavior: "200 empty offers: []" },
    ],
  },
  {
    id: "avis-budget",
    name: "Avis Budget Group Cars v2",
    vertical: "car-rental",
    version: "v2",
    tools: ["sandbox_car_search", "sandbox_car_book_or_manage"],
    workflow: [
      "1. sandbox_car_search(keyword='London') or sandbox_car_search(pickup_location='LHR', pickup_date, dropoff_date) -> returns rate_code",
      "2. sandbox_car_book_or_manage(action='book', rate_code) -> returns confirmation_number",
      "3. sandbox_car_book_or_manage(action='get'|'cancel', confirmation_number)",
    ],
    default_headers: ["client_id: tk_abg_demo_client"],
    magic_fixtures: [
      { trigger: "pickup_location=LIMIT", behavior: "429 RATE_LIMIT_EXCEEDED on search" },
      { trigger: "pickup_location=EMPTY", behavior: "200 empty vehicles: []" },
      { trigger: "pickup_location=SOLDOUT", behavior: "409 VEHICLE_UNAVAILABLE on book" },
      { trigger: "pickup_location=RATECHG", behavior: "409 RATE_CHANGED (+15%) on book" },
      { trigger: "driver_email=decline@mock.travelkit.dev", behavior: "402 PAYMENT_DECLINED on book" },
    ],
  },
  {
    id: "amadeus-self-service",
    name: "Amadeus Self-Service Flight API v2",
    vertical: "flights",
    version: "v2",
    tools: ["sandbox_raw_request"],
    workflow: [
      "1. sandbox_raw_request(provider='amadeus-self-service', method='GET', path='/v2/shopping/flight-offers', query={originLocationCode:'IST',destinationLocationCode:'LHR',departureDate:'2027-07-01',adults:1})",
      "2. sandbox_raw_request(provider='amadeus-self-service', method='POST', path='/v1/shopping/flight-offers/pricing', body={data:{type:'flight-offers-pricing',flightOffers:[offer]}})",
      "3. sandbox_raw_request(provider='amadeus-self-service', method='POST', path='/v1/booking/flight-orders', body={...})",
    ],
    default_headers: ["X-TravelKit-Auth-Mode: permissive"],
    magic_fixtures: [
      { trigger: "destinationLocationCode=PC1", behavior: "+12% PRICE DISCREPANCY on pricing" },
      { trigger: "destinationLocationCode=SO1", behavior: "400 NO FARE APPLICABLE on pricing" },
      { trigger: "destinationLocationCode=EM1", behavior: "200 empty data: []" },
    ],
  },
  {
    id: "octo",
    name: "OCTO Open Connectivity API v1",
    vertical: "activities",
    version: "v1",
    tools: ["sandbox_raw_request"],
    workflow: [
      "1. sandbox_raw_request(provider='octo', method='GET', path='/products')",
      "2. sandbox_raw_request(provider='octo', method='POST', path='/availability', body={productId:'prod_tk_bosphorus_cruise',optionId:'opt_standard',localDateStart:'2027-07-01'})",
      "3. sandbox_raw_request(provider='octo', method='POST', path='/bookings', body={...}) -> POST /bookings/{uuid}/confirm",
    ],
    default_headers: ["Octo-Capabilities: octo/pricing", "X-TravelKit-Auth-Mode: permissive"],
    magic_fixtures: [
      { trigger: "productId=prod_tk_pricechange", behavior: "+12% pricing on hold" },
      { trigger: "productId=prod_tk_soldout", behavior: "400 AVAILABILITY_NOT_AVAILABLE" },
      { trigger: "productId=prod_tk_empty", behavior: "200 empty []" },
    ],
  },
  {
    id: "ratehawk",
    name: "RateHawk / ETG B2B Hotel API v3",
    vertical: "lodging-bedbank",
    version: "v3",
    tools: ["sandbox_raw_request"],
    workflow: [
      "1. sandbox_raw_request(provider='ratehawk', method='POST', path='/search/serp/region', body={checkin:'2027-07-01',checkout:'2027-07-03',residency:'gb',region_id:1639,currency:'EUR'})",
      "2. sandbox_raw_request(provider='ratehawk', method='POST', path='/hotel/prebook', body={hash})",
      "3. sandbox_raw_request(provider='ratehawk', method='POST', path='/hotel/order/booking/form', body={...}) -> /hotel/order/booking/finish",
    ],
    default_headers: ["X-TravelKit-Auth-Mode: permissive"],
    magic_fixtures: [
      { trigger: "region_id=99005", behavior: "429 endpoint_exceeded_limit" },
      { trigger: "region_id=99004", behavior: "200 empty hotels []" },
      { trigger: "user.email=decline@mock.travelkit.dev", behavior: "402 insufficient_b2b_balance" },
    ],
  },
  {
    id: "airalo",
    name: "Airalo Partner eSIM API v2",
    vertical: "esim",
    version: "v2",
    tools: ["sandbox_raw_request"],
    workflow: [
      "1. sandbox_raw_request(provider='airalo', method='GET', path='/v2/packages', query={'filter[country]':'JP'})",
      "2. sandbox_raw_request(provider='airalo', method='POST', path='/v2/orders', body={package_id:'moshi-moshi-7days-1gb',quantity:1})",
      "3. sandbox_raw_request(provider='airalo', method='GET', path='/v2/sims/{iccid}/usage')",
    ],
    default_headers: ["X-TravelKit-Auth-Mode: permissive"],
    magic_fixtures: [
      { trigger: "package_id=pkg_tk_soldout", behavior: "422 out of stock on order" },
      { trigger: "scenario=payment-failed", behavior: "402 partner credit declined" },
    ],
  },
];

const CONTROL_INPUT_PROPS = {
  session_id: {
    type: "string",
    minLength: 1,
    maxLength: 64,
    description:
      "Stateful sandbox session ID (1-64 chars [a-zA-Z0-9._-], cannot start with 'ip-'). Omit to auto-generate a clean session_id and reuse the returned value on follow-up calls.",
  },
  scenario: {
    type: "string",
    enum: [...ACCEPTED_SCENARIOS],
    description:
      "Optional deterministic failure/edge-case scenario (e.g. happy-path, price-changed, sold-out, token-expired, payment-failed, rate-limit, timeout, upstream-500/server-error, empty-result/empty-results).",
  },
  seed: {
    type: "integer",
    description: "Optional deterministic integer seed for repeatable synthetic pricing and tokens.",
  },
  latency_ms: {
    type: "integer",
    minimum: 0,
    maximum: 5000,
    description:
      "Optional artificial delay in ms (0-5000). Pass 0 with scenario='timeout' to skip the default 3500ms timeout delay.",
  },
} as const;

const BASE_OUTPUT_PROPS = {
  synthetic: { type: "boolean" },
  session_id: { type: "string" },
  provider: { type: "string" },
  http_status: { type: "integer" },
  ok: { type: "boolean" },
  next_step: { type: "string" },
  retry_after: { type: "string" },
  scenario_applied: { type: "string" },
  error: {},
} as const;

const BASE_OUTPUT_REQUIRED = ["synthetic", "session_id", "provider", "http_status", "ok"] as const;

function makeOutputSchema(extraProps: Record<string, unknown> = {}) {
  return {
    type: "object" as const,
    properties: {
      ...BASE_OUTPUT_PROPS,
      ...extraProps,
    },
    required: [...BASE_OUTPUT_REQUIRED],
  };
}

const ANN_READ_ONLY_IDEMPOTENT = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const ANN_READ_ONLY_NON_IDEMPOTENT = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
} as const;

const ANN_STATEFUL_CREATE = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
} as const;

const ANN_STATEFUL_DESTRUCTIVE = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: false,
} as const;

export const SANDBOX_TOOLS = [
  {
    name: "sandbox_list_providers",
    title: "List all 13 synthetic sandbox providers",
    description:
      "List all 13 TravelKit synthetic mock providers (flights, lodging, bedbank, activities, PMS, virtual cards, rail, car rental, eSIM), their MCP workflows, magic test fixtures, and supported failure-injection scenarios.",
    inputSchema: {
      type: "object",
      properties: {
        vertical: {
          type: "string",
          minLength: 1,
          maxLength: 40,
          description:
            "Optional vertical filter (e.g. flights, lodging, lodging-demand, bedbank, activities, pms, payments-vcc, rail, car-rental).",
        },
        session_id: CONTROL_INPUT_PROPS.session_id,
      },
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      provider_count: { type: "integer" },
      providers: { type: "array", items: { type: "object" } },
      scenarios: { type: "object" },
      session_info: { type: "object" },
    }),
    annotations: ANN_READ_ONLY_IDEMPOTENT,
  },
  {
    name: "sandbox_session_info",
    title: "Inspect or mint sandbox session ID",
    description:
      "Return the active stateful sandbox session_id (or mint a brand-new isolated session_id when reset=true), along with the ~30-minute TTL and multi-step usage guide.",
    inputSchema: {
      type: "object",
      properties: {
        session_id: CONTROL_INPUT_PROPS.session_id,
        reset: {
          type: "boolean",
          default: false,
          description: "When true, mints a fresh isolated session_id instead of reusing an existing one.",
        },
      },
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      is_new: { type: "boolean" },
      reset: { type: "boolean" },
      ttl_minutes: { type: "integer" },
      ttl_seconds: { type: "integer" },
      session_format: { type: "string" },
      usage_guide: { type: "string" },
    }),
    annotations: ANN_READ_ONLY_NON_IDEMPOTENT,
  },
  {
    name: "sandbox_duffel_search",
    title: "Search synthetic Duffel v2 flights",
    description:
      "Create a synthetic Duffel Air v2 offer request (POST /duffel/air/offer_requests) and return priced offers with offer_id, carrier, duration, timestamps, and total price. Supports magic destinations RL1, TO1, EM1, PC1, SO1.",
    inputSchema: {
      type: "object",
      properties: {
        origin: {
          type: "string",
          minLength: 3,
          maxLength: 3,
          description: "Origin 3-letter IATA airport code (e.g. IST, LHR, JFK).",
        },
        destination: {
          type: "string",
          minLength: 3,
          maxLength: 3,
          description: "Destination 3-char IATA code (e.g. LHR, CDG) or magic code (RL1, TO1, EM1, PC1, SO1).",
        },
        departure_date: {
          type: "string",
          minLength: 10,
          maxLength: 10,
          description: "Outbound departure date in YYYY-MM-DD format (must be today or future).",
        },
        return_date: {
          type: "string",
          minLength: 10,
          maxLength: 10,
          description: "Optional return date (YYYY-MM-DD) for a round-trip search.",
        },
        adults: {
          type: "integer",
          minimum: 1,
          maximum: 9,
          default: 1,
          description: "Number of adult passengers (1-9, default 1).",
        },
        cabin_class: {
          type: "string",
          enum: ["economy", "premium_economy", "business", "first"],
          default: "economy",
          description: "Cabin class: economy, premium_economy, business, or first.",
        },
        currency: {
          type: "string",
          minLength: 3,
          maxLength: 3,
          default: "EUR",
          description: "ISO 4217 currency code (e.g. EUR, USD, GBP).",
        },
        ...CONTROL_INPUT_PROPS,
      },
      required: ["origin", "destination", "departure_date"],
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      offer_request_id: { type: "string" },
      offers: { type: "array", items: { type: "object" } },
      raw: { type: "object" },
    }),
    annotations: ANN_STATEFUL_CREATE,
  },
  {
    name: "sandbox_duffel_book",
    title: "Book synthetic Duffel v2 flight order",
    description:
      "Book a synthetic Duffel Air v2 instant or hold order (POST /duffel/air/orders) from an offer_id created in the same session_id. Automatically resolves offer passenger count and exact payment amount for instant orders. Pass passenger_email='decline@mock.travelkit.dev' to test 402 payment failure.",
    inputSchema: {
      type: "object",
      properties: {
        offer_id: {
          type: "string",
          minLength: 3,
          maxLength: 128,
          description: "Offer ID (off_tk_...) returned by sandbox_duffel_search.",
        },
        passenger_given_name: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          default: "Ada",
          description: "Primary passenger first name (synthetic only).",
        },
        passenger_family_name: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          default: "Lovelace",
          description: "Primary passenger last name (synthetic only).",
        },
        passenger_email: {
          type: "string",
          minLength: 3,
          maxLength: 120,
          default: "ada.lovelace@example.com",
          description:
            "Passenger contact email (synthetic only; use decline@mock.travelkit.dev to trigger 402 payment failure).",
        },
        passenger_born_on: {
          type: "string",
          minLength: 10,
          maxLength: 10,
          default: "1990-05-15",
          description: "Passenger birth date in YYYY-MM-DD format.",
        },
        hold: {
          type: "boolean",
          default: false,
          description: "When true, creates a hold order (awaiting_payment=true) instead of an instant ticketed order.",
        },
        idempotency_key: {
          type: "string",
          minLength: 1,
          maxLength: 128,
          description: "Optional Idempotency-Key header for safe retry testing.",
        },
        ...CONTROL_INPUT_PROPS,
      },
      required: ["offer_id"],
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      order_id: { type: "string" },
      booking_reference: { type: "string" },
      order_type: { type: "string" },
      total_amount: { type: "string" },
      currency: { type: "string" },
      e_tickets: { type: "array", items: { type: "object" } },
      raw: { type: "object" },
    }),
    annotations: ANN_STATEFUL_CREATE,
  },
  {
    name: "sandbox_duffel_manage",
    title: "Retrieve or cancel synthetic Duffel v2 order",
    description:
      "Retrieve (action='get') or cancel (action='cancel') a synthetic Duffel Air v2 order in the active session. Cancellation automatically quotes (POST /air/order_cancellations) and confirms (POST /air/order_cancellations/{id}/actions/confirm).",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["get", "cancel"],
          description: "Operation to perform: 'get' or 'cancel'.",
        },
        order_id: {
          type: "string",
          minLength: 3,
          maxLength: 128,
          description: "Duffel order ID (ord_tk_...) returned by sandbox_duffel_book.",
        },
        ...CONTROL_INPUT_PROPS,
      },
      required: ["action", "order_id"],
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      action: { type: "string" },
      order_id: { type: "string" },
      cancellation_id: { type: "string" },
      refund_amount: { type: "string" },
      refund_currency: { type: "string" },
      raw: { type: "object" },
    }),
    annotations: ANN_STATEFUL_DESTRUCTIVE,
  },
  {
    name: "sandbox_hotel_search",
    title: "Search synthetic hotels (Expedia, Booking.com, Hotelbeds)",
    description:
      "Unified synthetic hotel search across Expedia Group Rapid v3, Booking.com Demand v3.3, and Hotelbeds Hotel API 1.0. Returns normalized property/room highlights plus the provider's next-step token/href (price_check_href, product_id, or rate_key) and raw response.",
    inputSchema: {
      type: "object",
      properties: {
        provider: {
          type: "string",
          enum: [...HOTEL_PROVIDER_IDS],
          description: "Lodging provider: 'expedia-rapid', 'booking-com', or 'hotelbeds'.",
        },
        checkin: {
          type: "string",
          minLength: 10,
          maxLength: 10,
          description: "Check-in date in YYYY-MM-DD format (today or future).",
        },
        checkout: {
          type: "string",
          minLength: 10,
          maxLength: 10,
          description: "Check-out date in YYYY-MM-DD format (1-28 nights after checkin).",
        },
        adults: {
          type: "integer",
          minimum: 1,
          maximum: 8,
          default: 2,
          description: "Adults per room (default 2).",
        },
        rooms: {
          type: "integer",
          minimum: 1,
          maximum: 8,
          default: 1,
          description: "Number of rooms (default 1).",
        },
        property_ids: {
          type: "array",
          items: { type: "string", minLength: 1, maxLength: 32 },
          description:
            "Optional list of synthetic property/hotel IDs (e.g. ['10001', '10002'], or magic fixtures '99001'..'99005').",
        },
        destination: {
          type: "string",
          minLength: 2,
          maxLength: 60,
          description:
            "Optional destination city or code (e.g. 'Istanbul', 'London', 'Paris', 'Amsterdam', or Hotelbeds codes 'IST', 'PMI', 'BCN', 'LON').",
        },
        currency: {
          type: "string",
          minLength: 3,
          maxLength: 3,
          default: "EUR",
          description: "ISO 4217 currency code (e.g. EUR, USD, GBP).",
        },
        ...CONTROL_INPUT_PROPS,
      },
      required: ["provider", "checkin", "checkout"],
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      results: { type: "array", items: { type: "object" } },
      raw: {},
    }),
    annotations: ANN_STATEFUL_CREATE,
  },
  {
    name: "sandbox_hotel_price_check",
    title: "Revalidate synthetic hotel price (Expedia, Booking.com, Hotelbeds)",
    description:
      "Revalidate rate availability and price before booking across Expedia Rapid v3 (price_check_href), Booking.com Demand v3.3 (product_id -> order_token), or Hotelbeds 1.0 (rate_key -> BOOKABLE confirmed_rate_key).",
    inputSchema: {
      type: "object",
      properties: {
        provider: {
          type: "string",
          enum: [...HOTEL_PROVIDER_IDS],
          description: "Lodging provider: 'expedia-rapid', 'booking-com', or 'hotelbeds'.",
        },
        price_check_href: {
          type: "string",
          minLength: 5,
          maxLength: 512,
          description: "Expedia Rapid HATEOAS price_check href from sandbox_hotel_search.",
        },
        product_id: {
          type: "string",
          minLength: 3,
          maxLength: 128,
          description: "Booking.com product/block ID from sandbox_hotel_search.",
        },
        rate_key: {
          type: "string",
          minLength: 3,
          maxLength: 256,
          description: "Hotelbeds rateKey from sandbox_hotel_search.",
        },
        ...CONTROL_INPUT_PROPS,
      },
      required: ["provider"],
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      status: { type: "string" },
      price_changed: { type: "boolean" },
      sold_out: { type: "boolean" },
      book_href: { type: "string" },
      order_token: { type: "string" },
      confirmed_rate_key: { type: "string" },
      total: {},
      currency: { type: "string" },
      raw: { type: "object" },
    }),
    annotations: ANN_STATEFUL_CREATE,
  },
  {
    name: "sandbox_hotel_book",
    title: "Book synthetic hotel (Expedia, Booking.com, Hotelbeds)",
    description:
      "Create a synthetic hotel reservation on Expedia Rapid v3 (book_href or book_token), Booking.com Demand v3.3 (order_token), or Hotelbeds 1.0 (BOOKABLE rate_key). Use guest_email='decline@mock.travelkit.dev' (Expedia/Booking.com) or guest_family_name='DECLINE' (Hotelbeds) to test 402 payment failure.",
    inputSchema: {
      type: "object",
      properties: {
        provider: {
          type: "string",
          enum: [...HOTEL_PROVIDER_IDS],
          description: "Lodging provider: 'expedia-rapid', 'booking-com', or 'hotelbeds'.",
        },
        book_href: {
          type: "string",
          minLength: 5,
          maxLength: 512,
          description: "Expedia Rapid book href (/v3/itineraries?token=...) returned by sandbox_hotel_price_check.",
        },
        book_token: {
          type: "string",
          minLength: 5,
          maxLength: 256,
          description: "Alternative to book_href for Expedia Rapid: raw booking token alone.",
        },
        order_token: {
          type: "string",
          minLength: 3,
          maxLength: 128,
          description: "Booking.com order_token returned by sandbox_hotel_price_check.",
        },
        rate_key: {
          type: "string",
          minLength: 3,
          maxLength: 256,
          description: "Hotelbeds BOOKABLE rate_key (from search or confirmed via sandbox_hotel_price_check).",
        },
        guest_given_name: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          default: "Ada",
          description: "Guest first name (synthetic only).",
        },
        guest_family_name: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          default: "Lovelace",
          description: "Guest surname (synthetic only; pass 'DECLINE' on Hotelbeds to trigger 402).",
        },
        guest_email: {
          type: "string",
          minLength: 3,
          maxLength: 120,
          default: "ada.lovelace@example.com",
          description: "Guest email (synthetic only; pass 'decline@mock.travelkit.dev' on Expedia/Booking.com to trigger 402).",
        },
        rooms: {
          type: "integer",
          minimum: 1,
          maximum: 8,
          default: 1,
          description: "Number of room guest entries (must match occupancy count searched on Expedia Rapid).",
        },
        client_reference: {
          type: "string",
          minLength: 1,
          maxLength: 64,
          description: "Optional idempotency/client reference (auto-generated if omitted).",
        },
        hold: {
          type: "boolean",
          default: false,
          description: "Optional hold flag for Expedia Rapid bookings.",
        },
        ...CONTROL_INPUT_PROPS,
      },
      required: ["provider"],
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      booking_id: { type: "string" },
      retrieve_token: { type: "string" },
      status: { type: "string" },
      raw: { type: "object" },
    }),
    annotations: ANN_STATEFUL_CREATE,
  },
  {
    name: "sandbox_hotel_manage",
    title: "Retrieve or cancel synthetic hotel booking",
    description:
      "Retrieve (action='get') or cancel (action='cancel') a synthetic hotel booking across Expedia Rapid v3 (requires retrieve_token), Booking.com Demand v3.3, or Hotelbeds 1.0.",
    inputSchema: {
      type: "object",
      properties: {
        provider: {
          type: "string",
          enum: [...HOTEL_PROVIDER_IDS],
          description: "Lodging provider: 'expedia-rapid', 'booking-com', or 'hotelbeds'.",
        },
        action: {
          type: "string",
          enum: ["get", "cancel"],
          description: "Operation to perform: 'get' or 'cancel'.",
        },
        booking_id: {
          type: "string",
          minLength: 1,
          maxLength: 128,
          description: "Expedia itinerary_id, Booking.com order_id, or Hotelbeds booking reference.",
        },
        retrieve_token: {
          type: "string",
          minLength: 1,
          maxLength: 256,
          description: "Required for Expedia Rapid retrieve/cancel (returned by sandbox_hotel_book).",
        },
        ...CONTROL_INPUT_PROPS,
      },
      required: ["provider", "action", "booking_id"],
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      action: { type: "string" },
      booking_id: { type: "string" },
      status: { type: "string" },
      raw: {},
    }),
    annotations: ANN_STATEFUL_DESTRUCTIVE,
  },
  {
    name: "sandbox_activity_search",
    title: "Search synthetic GetYourGuide tours or availability",
    description:
      "Search synthetic GetYourGuide Partner v1 tours (GET /getyourguide/1/tours?q=...) or inspect date slot availability when tour_id is provided (GET /getyourguide/1/tours/{tour_id}/availability?date=...).",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          minLength: 1,
          maxLength: 100,
          description: "Optional keyword/city filter for tour search (e.g. 'Istanbul', 'Rome', 'Barcelona').",
        },
        tour_id: {
          type: "integer",
          minimum: 1,
          maximum: 999999,
          description:
            "Optional tour ID (e.g. 50001, 50002, 50003, or magic 99001..99005). When supplied, fetches time-slot availability instead of catalog listing.",
        },
        date: {
          type: "string",
          minLength: 10,
          maxLength: 10,
          description: "Optional YYYY-MM-DD date when checking tour_id availability (defaults to 30 days from today).",
        },
        ...CONTROL_INPUT_PROPS,
      },
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      mode: { type: "string" },
      tours: { type: "array", items: { type: "object" } },
      availabilities: { type: "array", items: { type: "object" } },
      raw: { type: "object" },
    }),
    annotations: ANN_READ_ONLY_IDEMPOTENT,
  },
  {
    name: "sandbox_activity_book_or_manage",
    title: "Book, retrieve, or cancel synthetic GetYourGuide activity",
    description:
      "Book (creates cart via POST /1/carts then confirms POST /1/bookings), retrieve (GET /1/bookings/{id}), or cancel (DELETE /1/bookings/{id}) a synthetic GetYourGuide Partner v1 activity.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["book", "get", "cancel"],
          description: "Operation: 'book', 'get', or 'cancel'.",
        },
        tour_id: {
          type: "integer",
          minimum: 1,
          maximum: 999999,
          description: "Tour ID (required for action='book').",
        },
        start_time: {
          type: "string",
          minLength: 10,
          maxLength: 40,
          description: "ISO-8601 slot start_time from availability (required for action='book', e.g. '2027-06-15T10:00:00Z').",
        },
        participants: {
          type: "integer",
          minimum: 1,
          maximum: 50,
          default: 2,
          description: "Number of participants (1-50, default 2).",
        },
        traveler_first_name: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          default: "Ada",
          description: "Traveler first name (synthetic only).",
        },
        traveler_last_name: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          default: "Lovelace",
          description: "Traveler last name (synthetic only).",
        },
        traveler_email: {
          type: "string",
          minLength: 3,
          maxLength: 120,
          default: "ada.lovelace@example.com",
          description: "Traveler email (use decline@mock.travelkit.dev to trigger 402 payment failure).",
        },
        booking_id: {
          type: "string",
          minLength: 1,
          maxLength: 128,
          description: "Booking ID (required for action='get' or 'cancel').",
        },
        ...CONTROL_INPUT_PROPS,
      },
      required: ["action"],
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      action: { type: "string" },
      booking_id: { type: "string" },
      status: { type: "string" },
      voucher_code: { type: "string" },
      raw: { type: "object" },
    }),
    annotations: ANN_STATEFUL_DESTRUCTIVE,
  },
  {
    name: "sandbox_rail_search",
    title: "Search synthetic Rail Europe ERA v1 trains",
    description:
      "Search point-to-point synthetic Rail Europe ERA v1 offers (POST /rail-europe/offers/point-to-point/searches) using UIC station codes or aliases like FR:paris, GB:london, FR:lyon (or magic destinations 99001..99005).",
    inputSchema: {
      type: "object",
      properties: {
        origin: {
          type: "string",
          minLength: 2,
          maxLength: 64,
          description: "Origin station code or alias (e.g. 'FR:paris', '8727100', 'GB:london').",
        },
        destination: {
          type: "string",
          minLength: 2,
          maxLength: 64,
          description: "Destination station code/alias (e.g. 'GB:london', '7015400', 'FR:lyon', or magic '99001'..'99005').",
        },
        departure_date: {
          type: "string",
          minLength: 10,
          maxLength: 32,
          description: "Departure date (YYYY-MM-DD) or ISO timestamp (YYYY-MM-DDTHH:mm:ss).",
        },
        adults: {
          type: "integer",
          minimum: 1,
          maximum: 9,
          default: 1,
          description: "Number of adult travelers (1-9, default 1).",
        },
        ...CONTROL_INPUT_PROPS,
      },
      required: ["origin", "destination", "departure_date"],
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      search_id: { type: "string" },
      offers: { type: "array", items: { type: "object" } },
      raw: { type: "object" },
    }),
    annotations: ANN_STATEFUL_CREATE,
  },
  {
    name: "sandbox_rail_book_or_manage",
    title: "Book, retrieve, or refund synthetic Rail Europe booking",
    description:
      "Book (prebooks POST /rail-europe/bookings then confirms POST /rail-europe/bookings/{id}/checkout/confirm), retrieve (GET /rail-europe/bookings/{id}), or refund (POST /rail-europe/bookings/{id}/refunds) a synthetic Rail Europe ERA v1 booking.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["book", "get", "refund"],
          description: "Operation: 'book', 'get', or 'refund'.",
        },
        offer_location: {
          type: "string",
          minLength: 5,
          maxLength: 256,
          description: "Offer location path returned by sandbox_rail_search (required for action='book').",
        },
        traveler_first_name: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          default: "Ada",
          description: "Traveler first name (synthetic only).",
        },
        traveler_last_name: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          default: "Lovelace",
          description: "Traveler last name (synthetic only).",
        },
        traveler_email: {
          type: "string",
          minLength: 3,
          maxLength: 120,
          default: "ada.lovelace@example.com",
          description: "Traveler email (synthetic only).",
        },
        booking_id: {
          type: "string",
          minLength: 1,
          maxLength: 128,
          description: "Rail booking ID (required for action='get' or 'refund').",
        },
        ...CONTROL_INPUT_PROPS,
      },
      required: ["action"],
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      action: { type: "string" },
      booking_id: { type: "string" },
      booking_reference: { type: "string" },
      booking_status: { type: "string" },
      tickets: { type: "array", items: { type: "object" } },
      raw: { type: "object" },
    }),
    annotations: ANN_STATEFUL_DESTRUCTIVE,
  },
  {
    name: "sandbox_car_search",
    title: "Search synthetic Avis Budget cars or locations",
    description:
      "Search synthetic Avis Budget Group v2 vehicles (GET /avis-budget/cars/catalog/v2/vehicles) returning ACRISS vehicle classes and rate_codes, or search branch locations (GET /avis-budget/cars/locations/v2/keyword) when keyword is given without dates.",
    inputSchema: {
      type: "object",
      properties: {
        keyword: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          description: "Keyword for location lookup when pickup_date/dropoff_date are omitted (e.g. 'London', 'IST').",
        },
        country_code: {
          type: "string",
          minLength: 2,
          maxLength: 2,
          description: "Optional ISO 3166-1 alpha-2 country code filter for location lookup.",
        },
        pickup_location: {
          type: "string",
          minLength: 2,
          maxLength: 16,
          description: "Pickup branch/IATA code (e.g. 'LHR', 'IST', 'JFK', or magic 'LIMIT', 'EMPTY', 'SOLDOUT', 'RATECHG').",
        },
        dropoff_location: {
          type: "string",
          minLength: 2,
          maxLength: 16,
          description: "Optional drop-off location code (defaults to pickup_location).",
        },
        pickup_date: {
          type: "string",
          minLength: 10,
          maxLength: 32,
          description: "Pickup date (YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss).",
        },
        dropoff_date: {
          type: "string",
          minLength: 10,
          maxLength: 32,
          description: "Drop-off date (YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss; 1-90 days after pickup).",
        },
        brand: {
          type: "string",
          enum: ["Avis", "Budget", "Payless"],
          default: "Avis",
          description: "Rental brand: Avis, Budget, or Payless.",
        },
        vehicle_class_code: {
          type: "string",
          minLength: 4,
          maxLength: 4,
          description: "Optional 4-letter ACRISS vehicle class code filter (e.g. ECMR, CDAR, IFAR).",
        },
        currency: {
          type: "string",
          minLength: 3,
          maxLength: 3,
          default: "EUR",
          description: "ISO 4217 currency code (default EUR).",
        },
        ...CONTROL_INPUT_PROPS,
      },
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      mode: { type: "string" },
      locations: { type: "array", items: { type: "object" } },
      vehicles: { type: "array", items: { type: "object" } },
      raw: { type: "object" },
    }),
    annotations: ANN_READ_ONLY_IDEMPOTENT,
  },
  {
    name: "sandbox_car_book_or_manage",
    title: "Book, retrieve, or cancel synthetic Avis Budget car rental",
    description:
      "Create (POST /avis-budget/cars/reservation/v2), retrieve (GET /avis-budget/cars/reservation/v2/{confirmation_number}), or cancel (DELETE) a synthetic Avis Budget car rental reservation.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["book", "get", "cancel"],
          description: "Operation: 'book', 'get', or 'cancel'.",
        },
        rate_code: {
          type: "string",
          minLength: 3,
          maxLength: 64,
          description: "Rate code returned by sandbox_car_search (required for action='book').",
        },
        vehicle_class_code: {
          type: "string",
          minLength: 4,
          maxLength: 4,
          description: "Optional 4-letter ACRISS class code assertion on book.",
        },
        brand: {
          type: "string",
          enum: ["Avis", "Budget", "Payless"],
          description: "Optional brand override.",
        },
        driver_first_name: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          default: "Ada",
          description: "Driver first name (synthetic only).",
        },
        driver_last_name: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          default: "Lovelace",
          description: "Driver last name (synthetic only).",
        },
        driver_email: {
          type: "string",
          minLength: 3,
          maxLength: 120,
          default: "ada.lovelace@example.com",
          description: "Driver email (use decline@mock.travelkit.dev to trigger 402 payment failure).",
        },
        driver_age: {
          type: "integer",
          minimum: 18,
          maximum: 99,
          default: 32,
          description: "Driver age (18-99, default 32).",
        },
        confirmation_number: {
          type: "string",
          minLength: 3,
          maxLength: 64,
          description: "Car reservation confirmation number (required for action='get' or 'cancel').",
        },
        ...CONTROL_INPUT_PROPS,
      },
      required: ["action"],
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      action: { type: "string" },
      confirmation_number: { type: "string" },
      status: { type: "string" },
      raw: { type: "object" },
    }),
    annotations: ANN_STATEFUL_DESTRUCTIVE,
  },
  {
    name: "sandbox_pms_offers",
    title: "Query synthetic Apaleo PMS v1 room offers",
    description:
      "Query synthetic Apaleo PMS v1 room offers (GET /apaleo/booking/v1/offers) for a property_id (default 'MUC'; magic fixtures TKRL, TKEM, TKPC, TKSO), arrival, departure, and adults.",
    inputSchema: {
      type: "object",
      properties: {
        property_id: {
          type: "string",
          minLength: 2,
          maxLength: 32,
          default: "MUC",
          description: "Apaleo property code (default 'MUC'; magic: TKRL, TKEM, TKPC, TKSO).",
        },
        arrival: {
          type: "string",
          minLength: 10,
          maxLength: 10,
          description: "Arrival date in YYYY-MM-DD format (today or future).",
        },
        departure: {
          type: "string",
          minLength: 10,
          maxLength: 10,
          description: "Departure date in YYYY-MM-DD format (at least 1 night after arrival).",
        },
        adults: {
          type: "integer",
          minimum: 1,
          maximum: 50,
          default: 2,
          description: "Number of adults (1-50, default 2).",
        },
        ...CONTROL_INPUT_PROPS,
      },
      required: ["arrival", "departure"],
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      property: { type: "object" },
      offers: { type: "array", items: { type: "object" } },
      raw: { type: "object" },
    }),
    annotations: ANN_READ_ONLY_IDEMPOTENT,
  },
  {
    name: "sandbox_pms_booking_and_folio",
    title: "Manage synthetic Apaleo PMS booking and folio",
    description:
      "Book a PMS reservation (POST /apaleo/booking/v1/bookings), fetch reservation (get_reservation), inspect guest folio & balance (get_folio), or cancel reservation & close folio (cancel).",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["book", "get_reservation", "get_folio", "cancel"],
          description: "Operation: 'book', 'get_reservation', 'get_folio', or 'cancel'.",
        },
        arrival: {
          type: "string",
          minLength: 10,
          maxLength: 32,
          description: "Arrival date YYYY-MM-DD (required for action='book').",
        },
        departure: {
          type: "string",
          minLength: 10,
          maxLength: 32,
          description: "Departure date YYYY-MM-DD (required for action='book').",
        },
        rate_plan_id: {
          type: "string",
          minLength: 2,
          maxLength: 64,
          description: "Rate plan ID from sandbox_pms_offers (e.g. 'MUC-FLEX-BB'; required for action='book').",
        },
        adults: {
          type: "integer",
          minimum: 1,
          maximum: 50,
          default: 2,
          description: "Number of adults (default 2).",
        },
        guest_first_name: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          default: "Ada",
          description: "Guest first name (synthetic only).",
        },
        guest_last_name: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          default: "Lovelace",
          description: "Guest last name (synthetic only).",
        },
        guest_email: {
          type: "string",
          minLength: 3,
          maxLength: 120,
          default: "ada.lovelace@example.com",
          description: "Guest email (use decline@mock.travelkit.dev to trigger 402).",
        },
        reservation_id: {
          type: "string",
          minLength: 2,
          maxLength: 64,
          description: "Reservation ID (e.g. 'TK123456-1'; required for get_reservation, cancel, or fallback for get_folio).",
        },
        folio_id: {
          type: "string",
          minLength: 2,
          maxLength: 64,
          description: "Folio ID (e.g. 'TK123456-1-1'; used for action='get_folio').",
        },
        idempotency_key: {
          type: "string",
          minLength: 1,
          maxLength: 128,
          description: "Optional Idempotency-Key header for action='book'.",
        },
        ...CONTROL_INPUT_PROPS,
      },
      required: ["action"],
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      action: { type: "string" },
      booking_id: { type: "string" },
      reservation_id: { type: "string" },
      folio_id: { type: "string" },
      status: { type: "string" },
      raw: {},
    }),
    annotations: ANN_STATEFUL_DESTRUCTIVE,
  },
  {
    name: "sandbox_vcc_issue",
    title: "Issue synthetic Airwallex travel virtual card",
    description:
      "Issue a synthetic Airwallex Issuing v1 SINGLE_USE or MULTI_USE Travel Virtual Card (POST /airwallex/api/v1/issuing/cards/create) with a spend limit and currency lock. Emits static documentation test PANs (4242.../4111...) and CVV 000 only.",
    inputSchema: {
      type: "object",
      properties: {
        amount: {
          type: "number",
          minimum: 0.01,
          maximum: 1000000,
          description: "Card spend limit amount in major currency units (must be > 0).",
        },
        currency: {
          type: "string",
          minLength: 3,
          maxLength: 3,
          description: "ISO 4217 3-letter currency code (e.g. EUR, USD, GBP, JPY).",
        },
        cardholder_name: {
          type: "string",
          minLength: 1,
          maxLength: 100,
          description: "Optional synthetic cardholder/booking label.",
        },
        single_use: {
          type: "boolean",
          default: true,
          description: "When true (default), issues SINGLE_USE card that auto-closes after first approved charge; when false, issues MULTI_USE.",
        },
        allowed_currencies: {
          type: "array",
          items: { type: "string", minLength: 3, maxLength: 3 },
          description: "Optional list of allowed ISO 4217 currencies (defaults to [currency]).",
        },
        booking_reference: {
          type: "string",
          minLength: 1,
          maxLength: 64,
          description: "Optional associated synthetic booking reference.",
        },
        request_id: {
          type: "string",
          minLength: 1,
          maxLength: 128,
          description: "Optional idempotency request_id (auto-generated if omitted).",
        },
        ...CONTROL_INPUT_PROPS,
      },
      required: ["amount", "currency"],
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      card_id: { type: "string" },
      card_number: { type: "string" },
      last4: { type: "string" },
      expiry_month: { type: "integer" },
      expiry_year: { type: "integer" },
      cvv: { type: "string" },
      card_status: { type: "string" },
      usage: { type: "string" },
      currency: { type: "string" },
      limit_amount: { type: "number" },
      raw: { type: "object" },
    }),
    annotations: ANN_STATEFUL_CREATE,
  },
  {
    name: "sandbox_vcc_charge_or_manage",
    title: "Charge or manage synthetic Airwallex virtual card",
    description:
      "Simulate a merchant authorization charge (simulate_charge -> POST /api/v1/simulation/issuing/create), inspect card & transactions (get), close (close), or reactivate (activate) a synthetic Airwallex virtual card.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["simulate_charge", "get", "close", "activate"],
          description: "Operation: 'simulate_charge', 'get', 'close', or 'activate'.",
        },
        card_id: {
          type: "string",
          minLength: 3,
          maxLength: 128,
          description: "Virtual card ID (tk_vcc_...) returned by sandbox_vcc_issue.",
        },
        amount: {
          type: "number",
          minimum: 0.01,
          maximum: 1000000,
          description: "Charge amount in major currency units (required for action='simulate_charge').",
        },
        currency: {
          type: "string",
          minLength: 3,
          maxLength: 3,
          description: "Charge ISO 4217 currency code (required for action='simulate_charge').",
        },
        merchant_name: {
          type: "string",
          minLength: 1,
          maxLength: 128,
          default: "TK Demo Hotel Merchant",
          description: "Optional synthetic merchant name for action='simulate_charge'.",
        },
        ...CONTROL_INPUT_PROPS,
      },
      required: ["action", "card_id"],
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      action: { type: "string" },
      card_id: { type: "string" },
      card_status: { type: "string" },
      transaction_status: { type: "string" },
      remaining_limit: { type: "number" },
      raw: { type: "object" },
    }),
    annotations: ANN_STATEFUL_DESTRUCTIVE,
  },
  {
    name: "sandbox_raw_request",
    title: "Send raw HTTP request to any mock provider endpoint",
    description:
      "SSRF-safe escape hatch to invoke any supported endpoint on any of the 13 TravelKit mock providers (e.g. GET /v3/regions on expedia-rapid, POST /bookings on octo, GET /v2/packages on airalo, or GET /_endpoints on any provider). Rejects unknown providers, external URLs, and path traversal.",
    inputSchema: {
      type: "object",
      properties: {
        provider: {
          type: "string",
          enum: [...SANDBOX_PROVIDER_IDS],
          description: "Target mock provider ID.",
        },
        method: {
          type: "string",
          enum: ["GET", "POST", "PUT", "DELETE"],
          description: "HTTP method: GET, POST, PUT, or DELETE.",
        },
        path: {
          type: "string",
          minLength: 1,
          maxLength: 512,
          description:
            "Provider-relative path starting with '/' (e.g. '/v3/regions', '/air/offers/off_tk_123', '/_endpoints'). Must not contain '..' or external origins.",
        },
        query: {
          type: "object",
          description: "Optional flat key-value query parameters (strings, numbers, or booleans).",
          additionalProperties: {
            oneOf: [{ type: "string" }, { type: "number" }, { type: "boolean" }],
          },
        },
        body: {
          type: "object",
          description: "Optional JSON request body object for POST or PUT requests.",
        },
        ...CONTROL_INPUT_PROPS,
      },
      required: ["provider", "method", "path"],
      additionalProperties: false,
    },
    outputSchema: makeOutputSchema({
      method: { type: "string" },
      request_path: { type: "string" },
      raw: {},
    }),
    annotations: ANN_STATEFUL_DESTRUCTIVE,
  },
] as const;

export const SANDBOX_TOOL_NAMES = new Set<string>(SANDBOX_TOOLS.map((t) => t.name));

const TOOL_FIXED_PROVIDER: Readonly<Record<string, SandboxProviderId | "all" | "sandbox">> = {
  sandbox_list_providers: "all",
  sandbox_session_info: "sandbox",
  sandbox_duffel_search: "duffel",
  sandbox_duffel_book: "duffel",
  sandbox_duffel_manage: "duffel",
  sandbox_activity_search: "getyourguide",
  sandbox_activity_book_or_manage: "getyourguide",
  sandbox_rail_search: "rail-europe",
  sandbox_rail_book_or_manage: "rail-europe",
  sandbox_car_search: "avis-budget",
  sandbox_car_book_or_manage: "avis-budget",
  sandbox_pms_offers: "apaleo",
  sandbox_pms_booking_and_folio: "apaleo",
  sandbox_vcc_issue: "airwallex",
  sandbox_vcc_charge_or_manage: "airwallex",
};

/**
 * Resolve a privacy-safe allowlisted provider label for analytics without leaking raw argument strings.
 */
export function resolveSandboxProviderForAnalytics(toolName: string, rawArgs: unknown): string {
  const fixed = TOOL_FIXED_PROVIDER[toolName];
  if (fixed) return fixed;
  if (isObject(rawArgs) && typeof rawArgs.provider === "string") {
    const normalized = rawArgs.provider.trim().toLowerCase();
    if (SANDBOX_PROVIDER_SET.has(normalized)) return normalized;
  }
  return "";
}

class ToolInputError extends Error {
  readonly provider?: string;
  constructor(message: string, provider?: string) {
    super(message);
    this.provider = provider;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidJsonRpcId(value: unknown): value is string | number | null {
  return (
    value === null ||
    typeof value === "string" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

function matchEnum(enumValues: readonly string[], raw: string): string | undefined {
  const lower = raw.trim().toLowerCase();
  return enumValues.find((v) => v.toLowerCase() === lower);
}

function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) {
    out += b.toString(16).padStart(2, "0");
  }
  return out;
}

function generateSessionId(): string {
  return `sbx_${randomHex(8)}`;
}

function isValidSessionId(value: string): boolean {
  return SESSION_ID_RE.test(value) && !/^ip-/i.test(value);
}

function resolveSessionId(
  argSessionId: string | undefined,
  headerSessionId: string | null | undefined,
  reset = false,
): { sessionId: string; isNew: boolean } {
  if (reset) {
    return { sessionId: generateSessionId(), isNew: true };
  }
  if (argSessionId !== undefined) {
    const trimmed = argSessionId.trim();
    if (!isValidSessionId(trimmed)) {
      throw new ToolInputError(
        'session_id must be 1-64 characters matching [a-zA-Z0-9._-] and must not start with "ip-"',
      );
    }
    return { sessionId: trimmed, isNew: false };
  }
  if (headerSessionId) {
    const trimmed = headerSessionId.trim();
    if (isValidSessionId(trimmed)) {
      return { sessionId: trimmed, isNew: false };
    }
  }
  return { sessionId: generateSessionId(), isNew: true };
}

function normalizeScenarioHeader(scenario: string | undefined): string | undefined {
  if (!scenario) return undefined;
  const lower = scenario.trim().toLowerCase();
  return SCENARIO_ALIASES[lower] ?? lower;
}

function futureDateIso(daysFromNow: number): string {
  const d = new Date(Date.now() + daysFromNow * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function readArgs(
  tool: (typeof SANDBOX_TOOLS)[number],
  raw: unknown,
): Record<string, unknown> {
  const args = raw === undefined ? {} : raw;
  if (!isObject(args)) throw new ToolInputError("arguments must be an object");
  const schema = tool.inputSchema as {
    properties?: Record<string, Record<string, unknown>>;
    required?: readonly string[];
  };
  const props = schema.properties ?? {};
  const out: Record<string, unknown> = {};

  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(props, key)) {
      throw new ToolInputError(`unknown argument "${key}"`);
    }
  }

  for (const [key, spec] of Object.entries(props)) {
    const value = args[key];
    if (value === undefined || value === null) {
      if (schema.required?.includes(key)) {
        throw new ToolInputError(`"${key}" is required`);
      }
      if ("default" in spec) {
        out[key] = spec.default;
      }
      continue;
    }

    const type = spec.type as string | undefined;
    if (type === "string") {
      if (typeof value !== "string") throw new ToolInputError(`"${key}" must be a string`);
      const trimmed = value.trim();
      const minLen = (spec.minLength as number | undefined) ?? 0;
      const maxLen = spec.maxLength as number | undefined;
      if (trimmed.length < minLen || (maxLen !== undefined && trimmed.length > maxLen)) {
        throw new ToolInputError(`"${key}" has an invalid length`);
      }
      if (Array.isArray(spec.enum)) {
        const matched = matchEnum(spec.enum as readonly string[], trimmed);
        if (!matched) {
          throw new ToolInputError(`"${key}" must be one of ${(spec.enum as string[]).join(", ")}`);
        }
        out[key] = matched;
      } else {
        out[key] = trimmed;
      }
    } else if (type === "integer") {
      if (typeof value !== "number" || !Number.isInteger(value)) {
        throw new ToolInputError(`"${key}" must be an integer`);
      }
      if (
        (spec.minimum !== undefined && value < (spec.minimum as number)) ||
        (spec.maximum !== undefined && value > (spec.maximum as number))
      ) {
        throw new ToolInputError(`"${key}" is out of range`);
      }
      out[key] = value;
    } else if (type === "number") {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new ToolInputError(`"${key}" must be a finite number`);
      }
      if (
        (spec.minimum !== undefined && value < (spec.minimum as number)) ||
        (spec.maximum !== undefined && value > (spec.maximum as number))
      ) {
        throw new ToolInputError(`"${key}" is out of range`);
      }
      out[key] = value;
    } else if (type === "boolean") {
      if (typeof value !== "boolean") {
        throw new ToolInputError(`"${key}" must be a boolean`);
      }
      out[key] = value;
    } else if (type === "array") {
      if (!Array.isArray(value)) {
        throw new ToolInputError(`"${key}" must be an array`);
      }
      if (value.length > 25) {
        throw new ToolInputError(`"${key}" exceeds maximum length of 25 items`);
      }
      const normalizedItems: string[] = [];
      for (const item of value) {
        if (typeof item === "string" && item.trim().length > 0) {
          normalizedItems.push(item.trim());
        } else if (typeof item === "number" && Number.isInteger(item)) {
          normalizedItems.push(String(item));
        } else {
          throw new ToolInputError(`"${key}" items must be non-empty strings`);
        }
      }
      out[key] = normalizedItems;
    } else if (type === "object") {
      if (!isObject(value)) {
        throw new ToolInputError(`"${key}" must be an object`);
      }
      out[key] = value;
    }
  }

  return out;
}

interface ControlOptions {
  sessionId: string;
  scenario?: string;
  seed?: number;
  latencyMs?: number;
  idempotencyKey?: string;
}

interface MockCallResult {
  ok: boolean;
  status: number;
  data: unknown;
  retryAfter?: string;
  scenarioApplied?: string;
  transportError?: boolean;
}

function getControlOptions(
  args: Record<string, unknown>,
  sessionId: string,
  extra?: { includeLatency?: boolean; includeScenario?: boolean; idempotencyKey?: string },
): ControlOptions {
  const includeLatency = extra?.includeLatency ?? true;
  const includeScenario = extra?.includeScenario ?? true;
  return {
    sessionId,
    scenario: includeScenario ? normalizeScenarioHeader(args.scenario as string | undefined) : undefined,
    seed: args.seed as number | undefined,
    latencyMs: includeLatency ? (args.latency_ms as number | undefined) : undefined,
    idempotencyKey: extra?.idempotencyKey,
  };
}

function resolveTransport(
  options: SandboxTransportOptions,
): { fetchFn: (req: Request) => Promise<Response>; baseOrigin: string } | null {
  if (options.mockFetch) {
    const baseOrigin = (options.mockApiBaseUrl?.trim() || DEFAULT_MOCK_ORIGIN).replace(/\/+$/, "");
    return {
      fetchFn: (req) => options.mockFetch!(req),
      baseOrigin,
    };
  }
  if (options.mockApi) {
    return {
      fetchFn: (req) => options.mockApi!.fetch(req),
      baseOrigin: DEFAULT_MOCK_ORIGIN,
    };
  }
  const baseUrl = options.mockApiBaseUrl?.trim();
  if (baseUrl) {
    try {
      const parsed = new URL(baseUrl);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return {
          fetchFn: (req) => fetch(req),
          baseOrigin: parsed.origin,
        };
      }
    } catch {
      return null;
    }
  }
  return null;
}

function assertSafeRelativePath(rawPath: string, fieldName: string): { pathname: string; search: string } {
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith("/")) {
    throw new ToolInputError(`${fieldName} must be a relative path starting with "/"`);
  }
  if (
    trimmed.startsWith("//") ||
    trimmed.includes("://") ||
    trimmed.includes("\\") ||
    trimmed.includes("@") ||
    trimmed.includes("#") ||
    /[\r\n\0]/.test(trimmed)
  ) {
    throw new ToolInputError(`${fieldName} contains disallowed URL characters or external host syntax`);
  }

  const qIdx = trimmed.indexOf("?");
  const pathnamePart = qIdx === -1 ? trimmed : trimmed.slice(0, qIdx);
  const searchPart = qIdx === -1 ? "" : trimmed.slice(qIdx + 1);

  let decodedPathname: string;
  try {
    decodedPathname = decodeURIComponent(pathnamePart);
  } catch {
    throw new ToolInputError(`${fieldName} contains malformed URL encoding`);
  }

  if (
    pathnamePart.includes("..") ||
    decodedPathname.includes("..") ||
    decodedPathname.includes("\\") ||
    decodedPathname.startsWith("//") ||
    /[\r\n\0]/.test(decodedPathname)
  ) {
    throw new ToolInputError(`${fieldName} must not contain path traversal segments ("..")`);
  }

  const segments = decodedPathname.split("/");
  if (segments.some((seg) => seg === "." || seg === "..")) {
    throw new ToolInputError(`${fieldName} must not contain dot path segments`);
  }

  return { pathname: pathnamePart, search: searchPart };
}

async function callMockApi(
  options: SandboxTransportOptions,
  provider: SandboxProviderId,
  method: "GET" | "POST" | "PUT" | "DELETE",
  fullPathWithQuery: string,
  control: ControlOptions,
  body?: unknown,
): Promise<MockCallResult> {
  const transport = resolveTransport(options);
  if (!transport) {
    return {
      ok: false,
      status: 503,
      transportError: true,
      data: {
        code: "sandbox_binding_unavailable",
        message:
          "TravelKit MOCK_API Cloudflare Service Binding is unavailable in this local environment. Run via deployed mcp.travelkit.dev or configure MOCK_API_BASE_URL / mockFetch.",
      },
    };
  }

  const targetUrl = new URL(fullPathWithQuery, transport.baseOrigin);
  if (targetUrl.origin !== transport.baseOrigin) {
    throw new ToolInputError("Target URL must remain on the TravelKit mock origin", provider);
  }
  if (targetUrl.pathname !== `/${provider}` && !targetUrl.pathname.startsWith(`/${provider}/`)) {
    throw new ToolInputError(`Target path must stay scoped under /${provider}/`, provider);
  }

  const headers = new Headers({
    Accept: "application/json",
    "X-TravelKit-Auth-Mode": "permissive",
    "X-TravelKit-Source": "mcp-sandbox",
    "X-TravelKit-Session": control.sessionId,
    ...PROVIDER_EXTRA_HEADERS[provider],
  });

  if (control.scenario) {
    headers.set("X-TravelKit-Scenario", control.scenario);
  }
  if (control.seed !== undefined) {
    headers.set("X-TravelKit-Seed", String(control.seed));
  }
  if (control.latencyMs !== undefined) {
    const clamped = Math.max(0, Math.min(5000, Math.trunc(control.latencyMs)));
    headers.set("X-TravelKit-Latency", String(clamped));
  }
  if (control.idempotencyKey) {
    headers.set("Idempotency-Key", control.idempotencyKey);
  }

  let bodyStr: string | undefined;
  if (body !== undefined && method !== "GET" && method !== "DELETE") {
    headers.set("Content-Type", "application/json");
    bodyStr = JSON.stringify(body);
  }

  const req = new Request(targetUrl.toString(), {
    method,
    headers,
    ...(bodyStr !== undefined ? { body: bodyStr } : {}),
  });

  let res: Response;
  try {
    res = await transport.fetchFn(req);
  } catch (err) {
    return {
      ok: false,
      status: 503,
      transportError: true,
      data: {
        code: "sandbox_upstream_unreachable",
        message: `Failed to reach TravelKit mock service: ${err instanceof Error ? err.message : String(err)}`,
      },
    };
  }

  const retryAfter = res.headers.get("Retry-After") ?? undefined;
  const scenarioApplied = res.headers.get("X-TravelKit-Scenario-Applied") ?? undefined;

  let data: unknown = null;
  if (res.status !== 204) {
    const text = await res.text();
    if (text.length > 0) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { message: text.slice(0, 1000) };
      }
    }
  }

  return {
    ok: res.ok,
    status: res.status,
    data,
    retryAfter,
    scenarioApplied,
  };
}

interface ToolRunOutput {
  structured: Record<string, unknown>;
  isError: boolean;
  sessionId: string;
}

function buildErrorResult(
  provider: string,
  sessionId: string,
  res: MockCallResult,
  extra?: Record<string, unknown>,
): ToolRunOutput {
  return {
    isError: true,
    sessionId,
    structured: {
      synthetic: true,
      session_id: sessionId,
      provider,
      http_status: res.status,
      ok: false,
      ...(res.retryAfter ? { retry_after: res.retryAfter } : {}),
      ...(res.scenarioApplied ? { scenario_applied: res.scenarioApplied } : {}),
      ...(extra ?? {}),
      error: res.data,
    },
  };
}

function buildOkResult(
  provider: string,
  sessionId: string,
  status: number,
  fields: Record<string, unknown>,
  scenarioApplied?: string,
): ToolRunOutput {
  return {
    isError: false,
    sessionId,
    structured: {
      synthetic: true,
      session_id: sessionId,
      provider,
      http_status: status,
      ok: true,
      ...(scenarioApplied ? { scenario_applied: scenarioApplied } : {}),
      ...fields,
    },
  };
}

const EXPEDIA_CITY_PROPERTY_MAP: Readonly<Record<string, readonly string[]>> = {
  istanbul: ["10001", "10002"],
  ist: ["10001", "10002"],
  london: ["10003", "10004"],
  lon: ["10003", "10004"],
  lhr: ["10003", "10004"],
  paris: ["10005", "10006"],
  par: ["10005", "10006"],
  "new york": ["10007", "10008"],
  nyc: ["10007", "10008"],
  tokyo: ["10009", "10010"],
  tyo: ["10009", "10010"],
  barcelona: ["10011"],
  bcn: ["10011"],
  dubai: ["10012"],
  dxb: ["10012"],
  amsterdam: ["10013"],
  ams: ["10013"],
  rome: ["10014"],
  rom: ["10014"],
  singapore: ["10015"],
  sin: ["10015"],
  antalya: ["10016"],
  ayt: ["10016"],
  berlin: ["10017"],
  ber: ["10017"],
  lisbon: ["10018"],
  lis: ["10018"],
  sydney: ["10019"],
  syd: ["10019"],
  zurich: ["10020"],
  zrh: ["10020"],
};

const BOOKING_CITY_ID_MAP: Readonly<Record<string, readonly number[]>> = {
  istanbul: [10001],
  ist: [10001],
  london: [10002],
  lon: [10002],
  amsterdam: [10003],
  ams: [10003],
};

const HOTELBEDS_CITY_DEST_MAP: Readonly<Record<string, string>> = {
  istanbul: "IST",
  majorca: "PMI",
  mallorca: "PMI",
  palma: "PMI",
  barcelona: "BCN",
  london: "LON",
};

function requireStringArg(args: Record<string, unknown>, key: string, provider?: string): string {
  const val = args[key];
  if (typeof val !== "string" || !val.trim()) {
    throw new ToolInputError(`"${key}" is required`, provider);
  }
  return val.trim();
}

function requireNumberArg(args: Record<string, unknown>, key: string, provider?: string): number {
  const val = args[key];
  if (typeof val !== "number" || !Number.isFinite(val)) {
    throw new ToolInputError(`"${key}" is required`, provider);
  }
  return val;
}

async function runSandboxTool(
  name: string,
  rawArgs: unknown,
  options: SandboxTransportOptions,
): Promise<ToolRunOutput> {
  const tool = SANDBOX_TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error("unreachable");

  const args = readArgs(tool, rawArgs);

  // 1. sandbox_list_providers
  if (name === "sandbox_list_providers") {
    const { sessionId } = resolveSessionId(args.session_id as string | undefined, options.headerSessionId);
    const verticalFilter = (args.vertical as string | undefined)?.toLowerCase();
    const providers = verticalFilter
      ? PROVIDER_CATALOG.filter((p) => p.vertical.toLowerCase().includes(verticalFilter))
      : PROVIDER_CATALOG;

    return buildOkResult("all", sessionId, 200, {
      provider_count: providers.length,
      providers,
      scenarios: {
        canonical: [...CANONICAL_SCENARIOS],
        aliases: { ...SCENARIO_ALIASES },
      },
      session_info: {
        ttl_minutes: 30,
        ttl_seconds: SESSION_TTL_SECONDS,
        mock_header: "X-TravelKit-Session",
        mcp_header: "Mcp-Session-Id",
      },
      next_step:
        "Pick a provider tool (e.g. sandbox_duffel_search, sandbox_hotel_search, sandbox_vcc_issue) and pass the returned session_id across follow-up turns.",
    });
  }

  // 2. sandbox_session_info
  if (name === "sandbox_session_info") {
    const reset = Boolean(args.reset);
    const { sessionId, isNew } = resolveSessionId(
      args.session_id as string | undefined,
      options.headerSessionId,
      reset,
    );
    return buildOkResult("sandbox", sessionId, 200, {
      is_new: isNew,
      reset,
      ttl_minutes: 30,
      ttl_seconds: SESSION_TTL_SECONDS,
      session_format: '1-64 chars matching ^[a-zA-Z0-9._-]+$, cannot start with "ip-"',
      usage_guide:
        "Pass this session_id in the arguments of every subsequent sandbox tool call (or as the Mcp-Session-Id / X-TravelKit-Session HTTP header) so quotes, holds, bookings, folios, and virtual cards persist in the same isolated sandbox session (~30 min inactivity TTL).",
    });
  }

  // Resolve session for all provider-backed tools
  const { sessionId } = resolveSessionId(args.session_id as string | undefined, options.headerSessionId);

  // 3. sandbox_duffel_search
  if (name === "sandbox_duffel_search") {
    const origin = (args.origin as string).toUpperCase();
    const destination = (args.destination as string).toUpperCase();
    const departureDate = args.departure_date as string;
    const returnDate = args.return_date as string | undefined;
    const adults = (args.adults as number | undefined) ?? 1;
    const cabinClass = (args.cabin_class as string | undefined) ?? "economy";
    const currency = ((args.currency as string | undefined) ?? "EUR").toUpperCase();

    const slices = [{ origin, destination, departure_date: departureDate }];
    if (returnDate) {
      slices.push({ origin: destination, destination: origin, departure_date: returnDate });
    }
    const passengers = Array.from({ length: adults }, () => ({ type: "adult" }));

    const res = await callMockApi(
      options,
      "duffel",
      "POST",
      "/duffel/air/offer_requests",
      getControlOptions(args, sessionId),
      {
        data: {
          slices,
          passengers,
          cabin_class: cabinClass,
          currency,
        },
      },
    );
    if (!res.ok) return buildErrorResult("duffel", sessionId, res);

    const dataObj = isObject(res.data) && isObject(res.data.data) ? res.data.data : {};
    const rawOffers = Array.isArray(dataObj.offers) ? dataObj.offers : [];
    const offers = rawOffers.map((item) => {
      const o = isObject(item) ? item : {};
      const owner = isObject(o.owner) ? o.owner : {};
      const firstSlice = Array.isArray(o.slices) && isObject(o.slices[0]) ? o.slices[0] : {};
      const firstSeg =
        Array.isArray(firstSlice.segments) && isObject(firstSlice.segments[0])
          ? firstSlice.segments[0]
          : {};
      const conditions = isObject(o.conditions) ? o.conditions : {};
      const refundCond = isObject(conditions.refund_before_departure)
        ? conditions.refund_before_departure
        : {};
      const paxIds = Array.isArray(o.passengers)
        ? o.passengers
            .filter(isObject)
            .map((p) => p.id)
            .filter((id): id is string => typeof id === "string")
        : [];
      return {
        offer_id: o.id ?? null,
        carrier: owner.name ?? null,
        carrier_code: owner.iata_code ?? null,
        fare_brand: firstSlice.fare_brand_name ?? null,
        total_amount: o.total_amount ?? null,
        currency: o.total_currency ?? null,
        departing_at: firstSeg.departing_at ?? null,
        arriving_at: firstSeg.arriving_at ?? null,
        duration: firstSlice.duration ?? firstSeg.duration ?? null,
        slices_count: Array.isArray(o.slices) ? o.slices.length : 0,
        passenger_ids: paxIds,
        refundable: Boolean(refundCond.allowed),
      };
    });

    return buildOkResult(
      "duffel",
      sessionId,
      res.status,
      {
        offer_request_id: typeof dataObj.id === "string" ? dataObj.id : undefined,
        offers,
        next_step:
          offers.length > 0
            ? `Call sandbox_duffel_book with offer_id="${String(offers[0]?.offer_id ?? "")}" and session_id="${sessionId}".`
            : "No offers returned; adjust route, dates, or scenario.",
        raw: res.data,
      },
      res.scenarioApplied,
    );
  }

  // 4. sandbox_duffel_book
  if (name === "sandbox_duffel_book") {
    const offerId = args.offer_id as string;
    const givenName = (args.passenger_given_name as string | undefined) ?? "Ada";
    const familyName = (args.passenger_family_name as string | undefined) ?? "Lovelace";
    const email = (args.passenger_email as string | undefined) ?? "ada.lovelace@example.com";
    const bornOn = (args.passenger_born_on as string | undefined) ?? "1990-05-15";
    const hold = Boolean(args.hold);
    const idempotencyKey = args.idempotency_key as string | undefined;

    // Fetch offer first (without scenario/latency) so passenger count, IDs, and instant payment match exactly.
    let offerAmount = "0.00";
    let offerCurrency = "EUR";
    let offerPax: Array<{ id?: string; type?: string }> = [{ id: "pas_tk_1", type: "adult" }];

    const offerRes = await callMockApi(
      options,
      "duffel",
      "GET",
      `/duffel/air/offers/${encodeURIComponent(offerId)}`,
      getControlOptions(args, sessionId, { includeLatency: false, includeScenario: false }),
    );
    if (offerRes.transportError) {
      return buildErrorResult("duffel", sessionId, offerRes);
    }
    if (offerRes.ok && isObject(offerRes.data) && isObject(offerRes.data.data)) {
      const offerData = offerRes.data.data;
      if (typeof offerData.total_amount === "string") offerAmount = offerData.total_amount;
      if (typeof offerData.total_currency === "string") offerCurrency = offerData.total_currency;
      if (Array.isArray(offerData.passengers) && offerData.passengers.length > 0) {
        offerPax = offerData.passengers.filter(isObject).map((p, idx) => ({
          id: typeof p.id === "string" ? p.id : `pas_tk_${idx + 1}`,
          type: typeof p.type === "string" ? p.type : "adult",
        }));
      }
    }

    const passengers = offerPax.map((p, idx) => ({
      ...(p.id ? { id: p.id } : {}),
      given_name: idx === 0 ? givenName : `${givenName} ${idx + 1}`,
      family_name: familyName,
      born_on: bornOn,
      email,
      phone_number: "+442079460000",
      title: "ms",
      gender: "f",
    }));

    const orderPayload: Record<string, unknown> = {
      type: hold ? "hold" : "instant",
      selected_offers: [offerId],
      passengers,
    };
    if (!hold) {
      orderPayload.payments = [
        {
          type: "balance",
          amount: offerAmount,
          currency: offerCurrency,
        },
      ];
    }

    const res = await callMockApi(
      options,
      "duffel",
      "POST",
      "/duffel/air/orders",
      getControlOptions(args, sessionId, { idempotencyKey }),
      { data: orderPayload },
    );
    if (!res.ok) return buildErrorResult("duffel", sessionId, res);

    const order = isObject(res.data) && isObject(res.data.data) ? res.data.data : {};
    return buildOkResult(
      "duffel",
      sessionId,
      res.status,
      {
        order_id: typeof order.id === "string" ? order.id : undefined,
        booking_reference:
          typeof order.booking_reference === "string" ? order.booking_reference : undefined,
        order_type: typeof order.type === "string" ? order.type : hold ? "hold" : "instant",
        total_amount: typeof order.total_amount === "string" ? order.total_amount : undefined,
        currency: typeof order.total_currency === "string" ? order.total_currency : undefined,
        e_tickets: Array.isArray(order.documents) ? order.documents : [],
        next_step:
          typeof order.id === "string"
            ? `Call sandbox_duffel_manage with action="get" or "cancel", order_id="${order.id}", and session_id="${sessionId}".`
            : undefined,
        raw: res.data,
      },
      res.scenarioApplied,
    );
  }

  // 5. sandbox_duffel_manage
  if (name === "sandbox_duffel_manage") {
    const action = args.action as "get" | "cancel";
    const orderId = args.order_id as string;

    if (action === "get") {
      const res = await callMockApi(
        options,
        "duffel",
        "GET",
        `/duffel/air/orders/${encodeURIComponent(orderId)}`,
        getControlOptions(args, sessionId),
      );
      if (!res.ok) return buildErrorResult("duffel", sessionId, res);
      return buildOkResult(
        "duffel",
        sessionId,
        res.status,
        {
          action,
          order_id: orderId,
          raw: res.data,
        },
        res.scenarioApplied,
      );
    }

    // Two-step Duffel cancellation: quote then confirm
    const quoteRes = await callMockApi(
      options,
      "duffel",
      "POST",
      "/duffel/air/order_cancellations",
      getControlOptions(args, sessionId),
      { data: { order_id: orderId } },
    );
    if (!quoteRes.ok) return buildErrorResult("duffel", sessionId, quoteRes);

    const quoteData = isObject(quoteRes.data) && isObject(quoteRes.data.data) ? quoteRes.data.data : {};
    const cancelId = typeof quoteData.id === "string" ? quoteData.id : "";
    if (!cancelId) {
      return buildErrorResult("duffel", sessionId, {
        ok: false,
        status: 502,
        data: { code: "missing_cancellation_id", message: "Upstream cancellation quote omitted id." },
      });
    }

    const confirmRes = await callMockApi(
      options,
      "duffel",
      "POST",
      `/duffel/air/order_cancellations/${encodeURIComponent(cancelId)}/actions/confirm`,
      getControlOptions(args, sessionId, { includeLatency: false }),
      {},
    );
    if (!confirmRes.ok) {
      return buildErrorResult("duffel", sessionId, confirmRes, {
        action,
        order_id: orderId,
        cancellation_id: cancelId,
      });
    }

    const confirmed =
      isObject(confirmRes.data) && isObject(confirmRes.data.data) ? confirmRes.data.data : {};
    return buildOkResult(
      "duffel",
      sessionId,
      confirmRes.status,
      {
        action,
        order_id: orderId,
        cancellation_id: cancelId,
        refund_amount:
          typeof confirmed.refund_amount === "string" ? confirmed.refund_amount : undefined,
        refund_currency:
          typeof confirmed.refund_currency === "string" ? confirmed.refund_currency : undefined,
        raw: confirmRes.data,
      },
      confirmRes.scenarioApplied,
    );
  }

  // 6. sandbox_hotel_search
  if (name === "sandbox_hotel_search") {
    const provider = args.provider as HotelProviderId;
    const checkin = args.checkin as string;
    const checkout = args.checkout as string;
    const adults = (args.adults as number | undefined) ?? 2;
    const rooms = (args.rooms as number | undefined) ?? 1;
    const propertyIds = args.property_ids as string[] | undefined;
    const destination = args.destination as string | undefined;
    const currency = ((args.currency as string | undefined) ?? "EUR").toUpperCase();

    if (provider === "expedia-rapid") {
      const resolvedIds =
        propertyIds && propertyIds.length > 0
          ? propertyIds
          : destination && EXPEDIA_CITY_PROPERTY_MAP[destination.toLowerCase()]
            ? [...EXPEDIA_CITY_PROPERTY_MAP[destination.toLowerCase()]!]
            : ["10001", "10002"];

      const sp = new URLSearchParams({
        checkin,
        checkout,
        currency,
        country_code: "US",
        language: "en-US",
        sales_channel: "website",
        sales_environment: "hotel_only",
      });
      for (let i = 0; i < rooms; i++) {
        sp.append("occupancy", String(adults));
      }
      for (const id of resolvedIds) {
        sp.append("property_id", id);
      }

      const res = await callMockApi(
        options,
        "expedia-rapid",
        "GET",
        `/expedia-rapid/v3/properties/availability?${sp.toString()}`,
        getControlOptions(args, sessionId),
      );
      if (!res.ok) return buildErrorResult("expedia-rapid", sessionId, res);

      const list = Array.isArray(res.data) ? res.data : [];
      const results: Record<string, unknown>[] = [];
      for (const propItem of list) {
        if (!isObject(propItem)) continue;
        const propRooms = Array.isArray(propItem.rooms) ? propItem.rooms : [];
        for (const roomItem of propRooms) {
          if (!isObject(roomItem)) continue;
          const rates = Array.isArray(roomItem.rates) ? roomItem.rates : [];
          for (const rateItem of rates) {
            if (!isObject(rateItem)) continue;
            const bedGroups = isObject(rateItem.bed_groups) ? Object.values(rateItem.bed_groups) : [];
            const firstBg = isObject(bedGroups[0]) ? bedGroups[0] : {};
            const bgLinks = isObject(firstBg.links) ? firstBg.links : {};
            const pcLink = isObject(bgLinks.price_check) ? bgLinks.price_check : {};
            const occPricing = isObject(rateItem.occupancy_pricing)
              ? Object.values(rateItem.occupancy_pricing)[0]
              : undefined;
            const totals =
              isObject(occPricing) && isObject(occPricing.totals) ? occPricing.totals : {};
            const inclusive = isObject(totals.inclusive) ? totals.inclusive : {};
            const billable = isObject(inclusive.billable_currency)
              ? inclusive.billable_currency
              : {};
            results.push({
              property_id: propItem.property_id ?? null,
              room_id: roomItem.id ?? null,
              room_name: roomItem.room_name ?? null,
              rate_id: rateItem.id ?? null,
              refundable: Boolean(rateItem.refundable),
              total: billable.value ?? null,
              currency: billable.currency ?? currency,
              price_check_href: typeof pcLink.href === "string" ? pcLink.href : null,
            });
          }
        }
      }

      return buildOkResult(
        "expedia-rapid",
        sessionId,
        res.status,
        {
          results,
          next_step:
            results.length > 0 && typeof results[0]?.price_check_href === "string"
              ? `Call sandbox_hotel_price_check with provider="expedia-rapid", price_check_href="${results[0].price_check_href}", and session_id="${sessionId}".`
              : "No matching Expedia Rapid rates returned.",
          raw: res.data,
        },
        res.scenarioApplied,
      );
    }

    if (provider === "booking-com") {
      let accommodations: number[] | undefined;
      if (propertyIds && propertyIds.length > 0) {
        accommodations = propertyIds.map((id) => {
          const n = Number(id);
          if (!Number.isInteger(n) || n <= 0) {
            throw new ToolInputError(
              `Booking.com property_ids must be numeric accommodation IDs (invalid "${id}")`,
              "booking-com",
            );
          }
          return n;
        });
      } else if (destination && BOOKING_CITY_ID_MAP[destination.toLowerCase()]) {
        accommodations = [...BOOKING_CITY_ID_MAP[destination.toLowerCase()]!];
      }

      const body: Record<string, unknown> = {
        checkin,
        checkout,
        currency,
        booker: { country: "nl", platform: "desktop" },
        guests: { number_of_adults: adults, number_of_rooms: rooms },
      };
      if (accommodations) {
        body.accommodations = accommodations;
      }

      const res = await callMockApi(
        options,
        "booking-com",
        "POST",
        "/booking-com/3.3/accommodations/search",
        getControlOptions(args, sessionId),
        body,
      );
      if (!res.ok) return buildErrorResult("booking-com", sessionId, res);

      const dataList = isObject(res.data) && Array.isArray(res.data.data) ? res.data.data : [];
      const results: Record<string, unknown>[] = [];
      for (const acc of dataList) {
        if (!isObject(acc)) continue;
        const products = Array.isArray(acc.products) ? acc.products : [];
        for (const prod of products) {
          if (!isObject(prod)) continue;
          const price = isObject(prod.price) ? prod.price : {};
          results.push({
            property_id: acc.id !== undefined ? String(acc.id) : null,
            name: acc.name ?? null,
            review_score: acc.review_score ?? null,
            product_id: prod.id ?? null,
            room_name: prod.name ?? null,
            total: price.total ?? null,
            currency: price.currency ?? acc.currency ?? currency,
          });
        }
      }

      return buildOkResult(
        "booking-com",
        sessionId,
        res.status,
        {
          results,
          next_step:
            results.length > 0 && typeof results[0]?.product_id === "string"
              ? `Call sandbox_hotel_price_check with provider="booking-com", product_id="${results[0].product_id}", and session_id="${sessionId}".`
              : "No matching Booking.com products returned.",
          raw: res.data,
        },
        res.scenarioApplied,
      );
    }

    // hotelbeds
    const hbBody: Record<string, unknown> = {
      stay: { checkIn: checkin, checkOut: checkout },
      occupancies: [{ rooms, adults, children: 0 }],
    };
    if (propertyIds && propertyIds.length > 0) {
      hbBody.hotels = {
        hotel: propertyIds.map((id) => {
          const n = Number(id);
          if (!Number.isInteger(n) || n <= 0) {
            throw new ToolInputError(
              `Hotelbeds property_ids must be numeric hotel codes (invalid "${id}")`,
              "hotelbeds",
            );
          }
          return n;
        }),
      };
    } else if (destination) {
      const destCode =
        HOTELBEDS_CITY_DEST_MAP[destination.toLowerCase()] ?? destination.toUpperCase();
      hbBody.destination = { code: destCode };
    }

    const res = await callMockApi(
      options,
      "hotelbeds",
      "POST",
      "/hotelbeds/hotel-api/1.0/hotels",
      getControlOptions(args, sessionId),
      hbBody,
    );
    if (!res.ok) return buildErrorResult("hotelbeds", sessionId, res);

    const hotelsEnvelope =
      isObject(res.data) && isObject(res.data.hotels) ? res.data.hotels : {};
    const hotelsList = Array.isArray(hotelsEnvelope.hotels) ? hotelsEnvelope.hotels : [];
    const results: Record<string, unknown>[] = [];
    for (const h of hotelsList) {
      if (!isObject(h)) continue;
      const hRooms = Array.isArray(h.rooms) ? h.rooms : [];
      for (const rm of hRooms) {
        if (!isObject(rm)) continue;
        const rates = Array.isArray(rm.rates) ? rm.rates : [];
        for (const rt of rates) {
          if (!isObject(rt)) continue;
          results.push({
            property_id: h.code !== undefined ? String(h.code) : null,
            name: h.name ?? null,
            destination_code: h.destinationCode ?? null,
            room_name: rm.name ?? null,
            rate_key: rt.rateKey ?? null,
            rate_type: rt.rateType ?? null,
            board_code: rt.boardCode ?? null,
            total: rt.net ?? null,
            currency: h.currency ?? currency,
          });
        }
      }
    }

    const recheckSample = results.find((r) => r.rate_type === "RECHECK") ?? results[0];
    return buildOkResult(
      "hotelbeds",
      sessionId,
      res.status,
      {
        results,
        next_step:
          recheckSample && typeof recheckSample.rate_key === "string"
            ? recheckSample.rate_type === "RECHECK"
              ? `Call sandbox_hotel_price_check with provider="hotelbeds", rate_key="${recheckSample.rate_key}", and session_id="${sessionId}" before booking.`
              : `Call sandbox_hotel_book (or sandbox_hotel_price_check) with provider="hotelbeds", rate_key="${recheckSample.rate_key}", and session_id="${sessionId}".`
            : "No matching Hotelbeds rates returned.",
        raw: res.data,
      },
      res.scenarioApplied,
    );
  }

  // 7. sandbox_hotel_price_check
  if (name === "sandbox_hotel_price_check") {
    const provider = args.provider as HotelProviderId;

    if (provider === "expedia-rapid") {
      const href = requireStringArg(args, "price_check_href", "expedia-rapid");
      const safe = assertSafeRelativePath(href, "price_check_href");
      const stripped = safe.pathname.replace(/^\/expedia-rapid(?=\/|$)/i, "");
      if (!stripped.startsWith("/v3/properties/")) {
        throw new ToolInputError(
          'price_check_href must point to an Expedia Rapid "/v3/properties/..." price-check link',
          "expedia-rapid",
        );
      }
      const target = `/expedia-rapid${stripped}${safe.search ? `?${safe.search}` : ""}`;
      const res = await callMockApi(
        options,
        "expedia-rapid",
        "GET",
        target,
        getControlOptions(args, sessionId),
      );
      if (!res.ok) return buildErrorResult("expedia-rapid", sessionId, res);

      const obj = isObject(res.data) ? res.data : {};
      const status = typeof obj.status === "string" ? obj.status : "matched";
      const links = isObject(obj.links) ? obj.links : {};
      const bookLink = isObject(links.book) ? links.book : {};
      const bookHref = typeof bookLink.href === "string" ? bookLink.href : undefined;

      return buildOkResult(
        "expedia-rapid",
        sessionId,
        res.status,
        {
          status,
          price_changed: status === "price_changed",
          sold_out: status === "sold_out",
          ...(bookHref ? { book_href: bookHref } : {}),
          next_step: bookHref
            ? `Call sandbox_hotel_book with provider="expedia-rapid", book_href="${bookHref}", and session_id="${sessionId}".`
            : "No book_href returned (room may be sold out); search another rate.",
          raw: res.data,
        },
        res.scenarioApplied,
      );
    }

    if (provider === "booking-com") {
      const productId = requireStringArg(args, "product_id", "booking-com");
      const res = await callMockApi(
        options,
        "booking-com",
        "POST",
        "/booking-com/3.3/orders/preview",
        getControlOptions(args, sessionId),
        { products: [{ id: productId }] },
      );
      if (!res.ok) return buildErrorResult("booking-com", sessionId, res);

      const data = isObject(res.data) && isObject(res.data.data) ? res.data.data : {};
      const price = isObject(data.price) ? data.price : {};
      const orderToken = typeof data.order_token === "string" ? data.order_token : undefined;

      return buildOkResult(
        "booking-com",
        sessionId,
        res.status,
        {
          status: data.price_changed ? "price_changed" : "matched",
          price_changed: Boolean(data.price_changed),
          sold_out: false,
          ...(orderToken ? { order_token: orderToken } : {}),
          total: price.total ?? null,
          currency: typeof price.currency === "string" ? price.currency : undefined,
          next_step: orderToken
            ? `Call sandbox_hotel_book with provider="booking-com", order_token="${orderToken}", and session_id="${sessionId}".`
            : undefined,
          raw: res.data,
        },
        res.scenarioApplied,
      );
    }

    // hotelbeds
    const rateKey = requireStringArg(args, "rate_key", "hotelbeds");
    const res = await callMockApi(
      options,
      "hotelbeds",
      "POST",
      "/hotelbeds/hotel-api/1.0/checkrates",
      getControlOptions(args, sessionId),
      { rooms: [{ rateKey }] },
    );
    if (!res.ok) return buildErrorResult("hotelbeds", sessionId, res);

    const hotel = isObject(res.data) && isObject(res.data.hotel) ? res.data.hotel : {};
    const firstRoom =
      Array.isArray(hotel.rooms) && isObject(hotel.rooms[0]) ? hotel.rooms[0] : {};
    const firstRate =
      Array.isArray(firstRoom.rates) && isObject(firstRoom.rates[0]) ? firstRoom.rates[0] : {};
    const confirmedKey =
      typeof firstRate.rateKey === "string" ? firstRate.rateKey : undefined;
    const priceChanged = typeof firstRate.rateComments === "string" && firstRate.rateComments.length > 0;

    return buildOkResult(
      "hotelbeds",
      sessionId,
      res.status,
      {
        status: priceChanged ? "price_changed" : "matched",
        price_changed: priceChanged,
        sold_out: false,
        ...(confirmedKey ? { confirmed_rate_key: confirmedKey } : {}),
        total: hotel.totalNet ?? firstRate.net ?? null,
        currency: typeof hotel.currency === "string" ? hotel.currency : undefined,
        next_step: confirmedKey
          ? `Call sandbox_hotel_book with provider="hotelbeds", rate_key="${confirmedKey}", and session_id="${sessionId}".`
          : undefined,
        raw: res.data,
      },
      res.scenarioApplied,
    );
  }

  // 8. sandbox_hotel_book
  if (name === "sandbox_hotel_book") {
    const provider = args.provider as HotelProviderId;
    const givenName = (args.guest_given_name as string | undefined) ?? "Ada";
    const familyName = (args.guest_family_name as string | undefined) ?? "Lovelace";
    const email = (args.guest_email as string | undefined) ?? "ada.lovelace@example.com";
    const roomsCount = (args.rooms as number | undefined) ?? 1;
    const clientRef =
      (args.client_reference as string | undefined) ?? `tk_ref_${randomHex(6)}`;
    const hold = Boolean(args.hold);

    if (provider === "expedia-rapid") {
      const bookHref = args.book_href as string | undefined;
      const bookToken = args.book_token as string | undefined;
      let targetPath: string;
      if (bookHref) {
        const safe = assertSafeRelativePath(bookHref, "book_href");
        const stripped = safe.pathname.replace(/^\/expedia-rapid(?=\/|$)/i, "");
        if (stripped !== "/v3/itineraries" || !safe.search) {
          throw new ToolInputError(
            'book_href must point to "/v3/itineraries?token=..."',
            "expedia-rapid",
          );
        }
        targetPath = `/expedia-rapid${stripped}?${safe.search}`;
      } else if (bookToken) {
        targetPath = `/expedia-rapid/v3/itineraries?token=${encodeURIComponent(bookToken)}`;
      } else {
        throw new ToolInputError(
          'Either "book_href" or "book_token" is required for Expedia Rapid booking',
          "expedia-rapid",
        );
      }

      const body: Record<string, unknown> = {
        affiliate_reference_id: clientRef,
        hold,
        email,
        rooms: Array.from({ length: roomsCount }, (_, idx) => ({
          given_name: idx === 0 ? givenName : `${givenName} ${idx + 1}`,
          family_name: familyName,
        })),
      };
      if (!hold) {
        body.payments = [
          {
            type: "customer_card",
            number: "4242424242424242",
            security_code: "000",
            expiration_month: "12",
            expiration_year: "2028",
            billing_contact: {
              given_name: givenName,
              family_name: familyName,
              address: {
                line_1: "123 Synthetic Way",
                city: "London",
                country_code: "GB",
                postal_code: "SW1A 1AA",
              },
            },
          },
        ];
      }

      const res = await callMockApi(
        options,
        "expedia-rapid",
        "POST",
        targetPath,
        getControlOptions(args, sessionId),
        body,
      );
      if (!res.ok) return buildErrorResult("expedia-rapid", sessionId, res);

      const obj = isObject(res.data) ? res.data : {};
      const itineraryId = typeof obj.itinerary_id === "string" ? obj.itinerary_id : undefined;
      const links = isObject(obj.links) ? obj.links : {};
      const retrieveLink = isObject(links.retrieve) ? links.retrieve : {};
      const retrieveHref =
        typeof retrieveLink.href === "string" ? retrieveLink.href : undefined;
      let retrieveToken: string | undefined;
      if (retrieveHref) {
        try {
          retrieveToken =
            new URL(retrieveHref, DEFAULT_MOCK_ORIGIN).searchParams.get("token") ?? undefined;
        } catch {
          retrieveToken = undefined;
        }
      }

      return buildOkResult(
        "expedia-rapid",
        sessionId,
        res.status,
        {
          booking_id: itineraryId,
          ...(retrieveToken ? { retrieve_token: retrieveToken } : {}),
          status: hold ? "held" : "booked",
          next_step:
            itineraryId && retrieveToken
              ? `Call sandbox_hotel_manage with provider="expedia-rapid", action="get" or "cancel", booking_id="${itineraryId}", retrieve_token="${retrieveToken}", and session_id="${sessionId}".`
              : undefined,
          raw: res.data,
        },
        res.scenarioApplied,
      );
    }

    if (provider === "booking-com") {
      const orderToken = requireStringArg(args, "order_token", "booking-com");
      const res = await callMockApi(
        options,
        "booking-com",
        "POST",
        "/booking-com/3.3/orders/create",
        getControlOptions(args, sessionId),
        {
          order_token: orderToken,
          reservation_reference: clientRef,
          booker: {
            first_name: givenName,
            last_name: familyName,
            email,
          },
          payment: { method: "card" },
        },
      );
      if (!res.ok) return buildErrorResult("booking-com", sessionId, res);

      const data = isObject(res.data) && isObject(res.data.data) ? res.data.data : {};
      const bookingId = typeof data.order_id === "string" ? data.order_id : undefined;
      return buildOkResult(
        "booking-com",
        sessionId,
        res.status,
        {
          booking_id: bookingId,
          status: typeof data.status === "string" ? data.status : "booked",
          next_step: bookingId
            ? `Call sandbox_hotel_manage with provider="booking-com", action="get" or "cancel", booking_id="${bookingId}", and session_id="${sessionId}".`
            : undefined,
          raw: res.data,
        },
        res.scenarioApplied,
      );
    }

    // hotelbeds
    const rateKey = requireStringArg(args, "rate_key", "hotelbeds");
    const res = await callMockApi(
      options,
      "hotelbeds",
      "POST",
      "/hotelbeds/hotel-api/1.0/bookings",
      getControlOptions(args, sessionId),
      {
        holder: { name: givenName, surname: familyName },
        clientReference: clientRef,
        rooms: [
          {
            rateKey,
            paxes: [{ roomId: 1, type: "AD", name: givenName, surname: familyName }],
          },
        ],
      },
    );
    if (!res.ok) return buildErrorResult("hotelbeds", sessionId, res);

    const booking = isObject(res.data) && isObject(res.data.booking) ? res.data.booking : {};
    const reference = typeof booking.reference === "string" ? booking.reference : undefined;
    return buildOkResult(
      "hotelbeds",
      sessionId,
      res.status,
      {
        booking_id: reference,
        status: typeof booking.status === "string" ? booking.status : "CONFIRMED",
        next_step: reference
          ? `Call sandbox_hotel_manage with provider="hotelbeds", action="get" or "cancel", booking_id="${reference}", and session_id="${sessionId}".`
          : undefined,
        raw: res.data,
      },
      res.scenarioApplied,
    );
  }

  // 9. sandbox_hotel_manage
  if (name === "sandbox_hotel_manage") {
    const provider = args.provider as HotelProviderId;
    const action = args.action as "get" | "cancel";
    const bookingId = args.booking_id as string;

    if (provider === "expedia-rapid") {
      const retrieveToken = requireStringArg(args, "retrieve_token", "expedia-rapid");
      const method = action === "get" ? "GET" : "DELETE";
      const res = await callMockApi(
        options,
        "expedia-rapid",
        method,
        `/expedia-rapid/v3/itineraries/${encodeURIComponent(bookingId)}?token=${encodeURIComponent(retrieveToken)}`,
        getControlOptions(args, sessionId),
      );
      if (!res.ok) return buildErrorResult("expedia-rapid", sessionId, res);
      return buildOkResult(
        "expedia-rapid",
        sessionId,
        res.status,
        {
          action,
          booking_id: bookingId,
          status: action === "cancel" ? "canceled" : "retrieved",
          raw: res.data,
        },
        res.scenarioApplied,
      );
    }

    if (provider === "booking-com") {
      const path =
        action === "get"
          ? "/booking-com/3.3/orders/details"
          : "/booking-com/3.3/orders/cancel";
      const res = await callMockApi(
        options,
        "booking-com",
        "POST",
        path,
        getControlOptions(args, sessionId),
        { order: bookingId },
      );
      if (!res.ok) return buildErrorResult("booking-com", sessionId, res);
      const data = isObject(res.data) && isObject(res.data.data) ? res.data.data : {};
      return buildOkResult(
        "booking-com",
        sessionId,
        res.status,
        {
          action,
          booking_id: bookingId,
          status:
            typeof data.status === "string"
              ? data.status
              : action === "cancel"
                ? "cancelled"
                : "booked",
          raw: res.data,
        },
        res.scenarioApplied,
      );
    }

    // hotelbeds
    const method = action === "get" ? "GET" : "DELETE";
    const suffix = action === "cancel" ? "?cancellationFlag=CANCELLATION" : "";
    const res = await callMockApi(
      options,
      "hotelbeds",
      method,
      `/hotelbeds/hotel-api/1.0/bookings/${encodeURIComponent(bookingId)}${suffix}`,
      getControlOptions(args, sessionId),
    );
    if (!res.ok) return buildErrorResult("hotelbeds", sessionId, res);
    const booking = isObject(res.data) && isObject(res.data.booking) ? res.data.booking : {};
    return buildOkResult(
      "hotelbeds",
      sessionId,
      res.status,
      {
        action,
        booking_id: bookingId,
        status:
          typeof booking.status === "string"
            ? booking.status
            : action === "cancel"
              ? "CANCELLED"
              : "CONFIRMED",
        raw: res.data,
      },
      res.scenarioApplied,
    );
  }

  // 10. sandbox_activity_search
  if (name === "sandbox_activity_search") {
    const tourId = args.tour_id as number | undefined;
    const query = args.query as string | undefined;
    const date = (args.date as string | undefined) ?? futureDateIso(30);

    if (tourId !== undefined) {
      const res = await callMockApi(
        options,
        "getyourguide",
        "GET",
        `/getyourguide/1/tours/${tourId}/availability?date=${encodeURIComponent(date)}`,
        getControlOptions(args, sessionId),
      );
      if (!res.ok) return buildErrorResult("getyourguide", sessionId, res);
      const data = isObject(res.data) && isObject(res.data.data) ? res.data.data : {};
      const availabilities = Array.isArray(data.availabilities) ? data.availabilities : [];
      const firstSlot = isObject(availabilities[0]) ? availabilities[0] : undefined;
      return buildOkResult(
        "getyourguide",
        sessionId,
        res.status,
        {
          mode: "availability",
          availabilities,
          next_step:
            firstSlot && typeof firstSlot.start_time === "string"
              ? `Call sandbox_activity_book_or_manage with action="book", tour_id=${tourId}, start_time="${firstSlot.start_time}", and session_id="${sessionId}".`
              : "No open slots returned for this tour/date.",
          raw: res.data,
        },
        res.scenarioApplied,
      );
    }

    const qs = query ? `?q=${encodeURIComponent(query)}` : "";
    const res = await callMockApi(
      options,
      "getyourguide",
      "GET",
      `/getyourguide/1/tours${qs}`,
      getControlOptions(args, sessionId),
    );
    if (!res.ok) return buildErrorResult("getyourguide", sessionId, res);
    const data = isObject(res.data) && isObject(res.data.data) ? res.data.data : {};
    const tours = Array.isArray(data.tours) ? data.tours : [];
    const firstTour = isObject(tours[0]) ? tours[0] : undefined;
    return buildOkResult(
      "getyourguide",
      sessionId,
      res.status,
      {
        mode: "tours",
        tours,
        next_step:
          firstTour && typeof firstTour.tour_id === "number"
            ? `Call sandbox_activity_search with tour_id=${firstTour.tour_id} and date="YYYY-MM-DD" (or sandbox_activity_book_or_manage directly) using session_id="${sessionId}".`
            : "No tours matched; omit query to list all synthetic tours.",
        raw: res.data,
      },
      res.scenarioApplied,
    );
  }

  // 11. sandbox_activity_book_or_manage
  if (name === "sandbox_activity_book_or_manage") {
    const action = args.action as "book" | "get" | "cancel";

    if (action === "book") {
      const tourId = requireNumberArg(args, "tour_id", "getyourguide");
      const startTime = requireStringArg(args, "start_time", "getyourguide");
      const participants = (args.participants as number | undefined) ?? 2;
      const firstName = (args.traveler_first_name as string | undefined) ?? "Ada";
      const lastName = (args.traveler_last_name as string | undefined) ?? "Lovelace";
      const email = (args.traveler_email as string | undefined) ?? "ada.lovelace@example.com";

      const cartRes = await callMockApi(
        options,
        "getyourguide",
        "POST",
        "/getyourguide/1/carts",
        getControlOptions(args, sessionId),
        { tour_id: tourId, start_time: startTime, participants },
      );
      if (!cartRes.ok) return buildErrorResult("getyourguide", sessionId, cartRes);

      const cartData =
        isObject(cartRes.data) && isObject(cartRes.data.data) ? cartRes.data.data : {};
      const cartId = typeof cartData.cart_id === "string" ? cartData.cart_id : "";
      if (!cartId) {
        return buildErrorResult("getyourguide", sessionId, {
          ok: false,
          status: 502,
          data: { code: "missing_cart_id", message: "Upstream cart hold response omitted cart_id." },
        });
      }

      const bookRes = await callMockApi(
        options,
        "getyourguide",
        "POST",
        "/getyourguide/1/bookings",
        getControlOptions(args, sessionId, { includeLatency: false }),
        {
          cart_id: cartId,
          traveler: { first_name: firstName, last_name: lastName, email },
        },
      );
      if (!bookRes.ok) {
        return buildErrorResult("getyourguide", sessionId, bookRes, { cart_id: cartId });
      }

      const bookData =
        isObject(bookRes.data) && isObject(bookRes.data.data) ? bookRes.data.data : {};
      const booking = isObject(bookData.booking) ? bookData.booking : {};
      const bookingId = typeof booking.booking_id === "string" ? booking.booking_id : undefined;

      return buildOkResult(
        "getyourguide",
        sessionId,
        bookRes.status,
        {
          action,
          booking_id: bookingId,
          status: typeof booking.status === "string" ? booking.status : "confirmed",
          voucher_code:
            typeof booking.voucher_code === "string" ? booking.voucher_code : undefined,
          next_step: bookingId
            ? `Call sandbox_activity_book_or_manage with action="get" or "cancel", booking_id="${bookingId}", and session_id="${sessionId}".`
            : undefined,
          raw: bookRes.data,
        },
        bookRes.scenarioApplied ?? cartRes.scenarioApplied,
      );
    }

    const bookingId = requireStringArg(args, "booking_id", "getyourguide");
    const method = action === "get" ? "GET" : "DELETE";
    const res = await callMockApi(
      options,
      "getyourguide",
      method,
      `/getyourguide/1/bookings/${encodeURIComponent(bookingId)}`,
      getControlOptions(args, sessionId),
    );
    if (!res.ok) return buildErrorResult("getyourguide", sessionId, res);

    const data = isObject(res.data) && isObject(res.data.data) ? res.data.data : {};
    const booking = isObject(data.booking) ? data.booking : {};
    return buildOkResult(
      "getyourguide",
      sessionId,
      res.status,
      {
        action,
        booking_id: bookingId,
        status:
          typeof booking.status === "string"
            ? booking.status
            : action === "cancel"
              ? "cancelled"
              : "confirmed",
        raw: res.data,
      },
      res.scenarioApplied,
    );
  }

  // 12. sandbox_rail_search
  if (name === "sandbox_rail_search") {
    const origin = args.origin as string;
    const destination = args.destination as string;
    const rawDep = args.departure_date as string;
    const departure = rawDep.length === 10 ? `${rawDep}T09:00:00` : rawDep;
    const adults = (args.adults as number | undefined) ?? 1;

    const res = await callMockApi(
      options,
      "rail-europe",
      "POST",
      "/rail-europe/offers/point-to-point/searches",
      getControlOptions(args, sessionId),
      {
        legs: [
          {
            origin: { code: origin },
            destination: { code: destination },
            departure,
          },
        ],
        travelers: Array.from({ length: adults }, () => ({ age: 30 })),
      },
    );
    if (!res.ok) return buildErrorResult("rail-europe", sessionId, res);

    const obj = isObject(res.data) ? res.data : {};
    const rawOffers = Array.isArray(obj.offers) ? obj.offers : [];
    const offers = rawOffers.map((item) => {
      const o = isObject(item) ? item : {};
      const comfort = isObject(o.comfortCategory) ? o.comfortCategory : {};
      const prices = isObject(o.prices) ? o.prices : {};
      const total = isObject(prices.total) ? prices.total : {};
      const billing = isObject(total.billing) ? total.billing : {};
      return {
        offer_id: o.id ?? null,
        offer_location: o.location ?? null,
        carrier: o.carrier ?? null,
        train_number: o.trainNumber ?? null,
        comfort: comfort.code ?? null,
        departure: o.departure ?? null,
        arrival: o.arrival ?? null,
        amount: billing.value ?? null,
        currency: billing.currency ?? null,
      };
    });

    return buildOkResult(
      "rail-europe",
      sessionId,
      res.status,
      {
        search_id: typeof obj.id === "string" ? obj.id : undefined,
        offers,
        next_step:
          offers.length > 0 && typeof offers[0]?.offer_location === "string"
            ? `Call sandbox_rail_book_or_manage with action="book", offer_location="${offers[0].offer_location}", and session_id="${sessionId}".`
            : "No rail offers returned.",
        raw: res.data,
      },
      res.scenarioApplied,
    );
  }

  // 13. sandbox_rail_book_or_manage
  if (name === "sandbox_rail_book_or_manage") {
    const action = args.action as "book" | "get" | "refund";

    if (action === "book") {
      const offerLocation = requireStringArg(args, "offer_location", "rail-europe");
      const firstName = (args.traveler_first_name as string | undefined) ?? "Ada";
      const lastName = (args.traveler_last_name as string | undefined) ?? "Lovelace";
      const email = (args.traveler_email as string | undefined) ?? "ada.lovelace@example.com";

      const prebookRes = await callMockApi(
        options,
        "rail-europe",
        "POST",
        "/rail-europe/bookings",
        getControlOptions(args, sessionId),
        {
          items: [{ offerLocations: [offerLocation] }],
          travelers: [{ firstName, lastName, email }],
        },
      );
      if (!prebookRes.ok) return buildErrorResult("rail-europe", sessionId, prebookRes);

      const prebook = isObject(prebookRes.data) ? prebookRes.data : {};
      const bookingId = typeof prebook.id === "string" ? prebook.id : "";
      if (!bookingId) {
        return buildErrorResult("rail-europe", sessionId, {
          ok: false,
          status: 502,
          data: { code: "missing_booking_id", message: "Upstream rail prebook omitted booking id." },
        });
      }

      const confirmRes = await callMockApi(
        options,
        "rail-europe",
        "POST",
        `/rail-europe/bookings/${encodeURIComponent(bookingId)}/checkout/confirm`,
        getControlOptions(args, sessionId, { includeLatency: false }),
        {},
      );
      if (!confirmRes.ok) {
        return buildErrorResult("rail-europe", sessionId, confirmRes, { booking_id: bookingId });
      }

      const confirmed = isObject(confirmRes.data) ? confirmRes.data : {};
      return buildOkResult(
        "rail-europe",
        sessionId,
        confirmRes.status,
        {
          action,
          booking_id: bookingId,
          booking_reference:
            typeof confirmed.bookingReference === "string"
              ? confirmed.bookingReference
              : undefined,
          booking_status:
            typeof confirmed.bookingStatus === "string" ? confirmed.bookingStatus : "INVOICED",
          tickets: Array.isArray(confirmed.tickets) ? confirmed.tickets : [],
          next_step: `Call sandbox_rail_book_or_manage with action="get" or "refund", booking_id="${bookingId}", and session_id="${sessionId}".`,
          raw: confirmRes.data,
        },
        confirmRes.scenarioApplied ?? prebookRes.scenarioApplied,
      );
    }

    const bookingId = requireStringArg(args, "booking_id", "rail-europe");
    if (action === "get") {
      const res = await callMockApi(
        options,
        "rail-europe",
        "GET",
        `/rail-europe/bookings/${encodeURIComponent(bookingId)}`,
        getControlOptions(args, sessionId),
      );
      if (!res.ok) return buildErrorResult("rail-europe", sessionId, res);
      const obj = isObject(res.data) ? res.data : {};
      return buildOkResult(
        "rail-europe",
        sessionId,
        res.status,
        {
          action,
          booking_id: bookingId,
          booking_reference:
            typeof obj.bookingReference === "string" ? obj.bookingReference : undefined,
          booking_status: typeof obj.bookingStatus === "string" ? obj.bookingStatus : undefined,
          tickets: Array.isArray(obj.tickets) ? obj.tickets : [],
          raw: res.data,
        },
        res.scenarioApplied,
      );
    }

    // refund
    const res = await callMockApi(
      options,
      "rail-europe",
      "POST",
      `/rail-europe/bookings/${encodeURIComponent(bookingId)}/refunds`,
      getControlOptions(args, sessionId),
      {},
    );
    if (!res.ok) return buildErrorResult("rail-europe", sessionId, res);
    return buildOkResult(
      "rail-europe",
      sessionId,
      res.status,
      {
        action,
        booking_id: bookingId,
        booking_status: "REFUNDED",
        raw: res.data,
      },
      res.scenarioApplied,
    );
  }

  // 14. sandbox_car_search
  if (name === "sandbox_car_search") {
    const keyword = args.keyword as string | undefined;
    const countryCode = args.country_code as string | undefined;
    const pickupLocation = args.pickup_location as string | undefined;
    const dropoffLocation = args.dropoff_location as string | undefined;
    const pickupDate = args.pickup_date as string | undefined;
    const dropoffDate = args.dropoff_date as string | undefined;
    const brand = (args.brand as string | undefined) ?? "Avis";
    const vehicleClassCode = args.vehicle_class_code as string | undefined;
    const currency = ((args.currency as string | undefined) ?? "EUR").toUpperCase();

    if (keyword && !pickupDate && !dropoffDate) {
      const sp = new URLSearchParams({ keyword, brand });
      if (countryCode) sp.set("country_code", countryCode.toUpperCase());
      const res = await callMockApi(
        options,
        "avis-budget",
        "GET",
        `/avis-budget/cars/locations/v2/keyword?${sp.toString()}`,
        getControlOptions(args, sessionId),
      );
      if (!res.ok) return buildErrorResult("avis-budget", sessionId, res);
      const obj = isObject(res.data) ? res.data : {};
      const locations = Array.isArray(obj.locations) ? obj.locations : [];
      return buildOkResult(
        "avis-budget",
        sessionId,
        res.status,
        {
          mode: "locations",
          locations,
          next_step: `Call sandbox_car_search with pickup_location, pickup_date, dropoff_date, and session_id="${sessionId}".`,
          raw: res.data,
        },
        res.scenarioApplied,
      );
    }

    if (!pickupLocation || !pickupDate || !dropoffDate) {
      throw new ToolInputError(
        'Provide either "keyword" (for location lookup) or "pickup_location", "pickup_date", and "dropoff_date" (for vehicle search)',
        "avis-budget",
      );
    }

    const sp = new URLSearchParams({
      brand,
      pickup_location: pickupLocation.toUpperCase(),
      dropoff_location: (dropoffLocation ?? pickupLocation).toUpperCase(),
      pickup_date: pickupDate,
      dropoff_date: dropoffDate,
      currency,
    });
    if (vehicleClassCode) sp.set("vehicle_class_code", vehicleClassCode.toUpperCase());

    const res = await callMockApi(
      options,
      "avis-budget",
      "GET",
      `/avis-budget/cars/catalog/v2/vehicles?${sp.toString()}`,
      getControlOptions(args, sessionId),
    );
    if (!res.ok) return buildErrorResult("avis-budget", sessionId, res);

    const obj = isObject(res.data) ? res.data : {};
    const rawVehicles = Array.isArray(obj.vehicles) ? obj.vehicles : [];
    const vehicles = rawVehicles.map((item) => {
      const v = isObject(item) ? item : {};
      const cat = isObject(v.category) ? v.category : {};
      const rt = isObject(v.rate_totals) ? v.rate_totals : {};
      const rate = isObject(rt.rate) ? rt.rate : {};
      const payLater = isObject(rt.pay_later) ? rt.pay_later : {};
      const payNow = isObject(rt.pay_now) ? rt.pay_now : {};
      return {
        rate_code: rate.rate_code ?? null,
        vehicle_class_code: cat.vehicle_class_code ?? null,
        category: cat.name ?? null,
        make_model: cat.make_model ?? null,
        transmission: cat.vehicle_transmission ?? null,
        daily_rate: rate.daily_rate ?? null,
        pay_later_total: payLater.reservation_total ?? null,
        pay_now_total: payNow.reservation_total ?? null,
        currency: rate.currency ?? currency,
      };
    });

    return buildOkResult(
      "avis-budget",
      sessionId,
      res.status,
      {
        mode: "vehicles",
        vehicles,
        next_step:
          vehicles.length > 0 && typeof vehicles[0]?.rate_code === "string"
            ? `Call sandbox_car_book_or_manage with action="book", rate_code="${vehicles[0].rate_code}", and session_id="${sessionId}".`
            : "No vehicles returned.",
        raw: res.data,
      },
      res.scenarioApplied,
    );
  }

  // 15. sandbox_car_book_or_manage
  if (name === "sandbox_car_book_or_manage") {
    const action = args.action as "book" | "get" | "cancel";

    if (action === "book") {
      const rateCode = requireStringArg(args, "rate_code", "avis-budget");
      const firstName = (args.driver_first_name as string | undefined) ?? "Ada";
      const lastName = (args.driver_last_name as string | undefined) ?? "Lovelace";
      const email = (args.driver_email as string | undefined) ?? "ada.lovelace@example.com";
      const age = (args.driver_age as number | undefined) ?? 32;
      const brand = args.brand as string | undefined;
      const vehicleClassCode = args.vehicle_class_code as string | undefined;

      const body: Record<string, unknown> = {
        rate_code: rateCode,
        driver: { first_name: firstName, last_name: lastName, email, age },
      };
      if (brand) body.brand = brand;
      if (vehicleClassCode) body.vehicle_class_code = vehicleClassCode.toUpperCase();

      const res = await callMockApi(
        options,
        "avis-budget",
        "POST",
        "/avis-budget/cars/reservation/v2",
        getControlOptions(args, sessionId),
        body,
      );
      if (!res.ok) return buildErrorResult("avis-budget", sessionId, res);

      const reservation =
        isObject(res.data) && isObject(res.data.reservation) ? res.data.reservation : {};
      const confirmationNumber =
        typeof reservation.confirmationNumber === "string"
          ? reservation.confirmationNumber
          : undefined;

      return buildOkResult(
        "avis-budget",
        sessionId,
        res.status,
        {
          action,
          confirmation_number: confirmationNumber,
          status:
            typeof reservation.status === "string" ? reservation.status : "Confirmed",
          next_step: confirmationNumber
            ? `Call sandbox_car_book_or_manage with action="get" or "cancel", confirmation_number="${confirmationNumber}", and session_id="${sessionId}".`
            : undefined,
          raw: res.data,
        },
        res.scenarioApplied,
      );
    }

    const confirmationNumber = requireStringArg(args, "confirmation_number", "avis-budget");
    const method = action === "get" ? "GET" : "DELETE";
    const res = await callMockApi(
      options,
      "avis-budget",
      method,
      `/avis-budget/cars/reservation/v2/${encodeURIComponent(confirmationNumber)}`,
      getControlOptions(args, sessionId),
    );
    if (!res.ok) return buildErrorResult("avis-budget", sessionId, res);
    const reservation =
      isObject(res.data) && isObject(res.data.reservation) ? res.data.reservation : {};
    return buildOkResult(
      "avis-budget",
      sessionId,
      res.status,
      {
        action,
        confirmation_number: confirmationNumber,
        status:
          typeof reservation.status === "string"
            ? reservation.status
            : action === "cancel"
              ? "Cancelled"
              : "Confirmed",
        raw: res.data,
      },
      res.scenarioApplied,
    );
  }

  // 16. sandbox_pms_offers
  if (name === "sandbox_pms_offers") {
    const propertyId = ((args.property_id as string | undefined) ?? "MUC").toUpperCase();
    const arrival = args.arrival as string;
    const departure = args.departure as string;
    const adults = (args.adults as number | undefined) ?? 2;

    const sp = new URLSearchParams({
      propertyId,
      arrival,
      departure,
      adults: String(adults),
    });

    const res = await callMockApi(
      options,
      "apaleo",
      "GET",
      `/apaleo/booking/v1/offers?${sp.toString()}`,
      getControlOptions(args, sessionId),
    );
    if (!res.ok) return buildErrorResult("apaleo", sessionId, res);

    const obj = isObject(res.data) ? res.data : {};
    const rawOffers = Array.isArray(obj.offers) ? obj.offers : [];
    const offers = rawOffers.map((item) => {
      const o = isObject(item) ? item : {};
      const rp = isObject(o.ratePlan) ? o.ratePlan : {};
      const ug = isObject(o.unitGroup) ? o.unitGroup : {};
      const total = isObject(o.totalGrossAmount) ? o.totalGrossAmount : {};
      return {
        rate_plan_id: rp.id ?? null,
        rate_plan_name: rp.name ?? null,
        unit_group_code: ug.code ?? null,
        available_units: o.availableUnits ?? null,
        total_amount: total.amount ?? null,
        currency: total.currency ?? null,
      };
    });

    return buildOkResult(
      "apaleo",
      sessionId,
      res.status,
      {
        property: isObject(obj.property) ? obj.property : { id: propertyId },
        offers,
        next_step:
          offers.length > 0 && typeof offers[0]?.rate_plan_id === "string"
            ? `Call sandbox_pms_booking_and_folio with action="book", rate_plan_id="${offers[0].rate_plan_id}", arrival="${arrival}", departure="${departure}", and session_id="${sessionId}".`
            : "No PMS offers returned.",
        raw: res.data,
      },
      res.scenarioApplied,
    );
  }

  // 17. sandbox_pms_booking_and_folio
  if (name === "sandbox_pms_booking_and_folio") {
    const action = args.action as "book" | "get_reservation" | "get_folio" | "cancel";

    if (action === "book") {
      const arrival = requireStringArg(args, "arrival", "apaleo");
      const departure = requireStringArg(args, "departure", "apaleo");
      const ratePlanId = requireStringArg(args, "rate_plan_id", "apaleo");
      const adults = (args.adults as number | undefined) ?? 2;
      const firstName = (args.guest_first_name as string | undefined) ?? "Ada";
      const lastName = (args.guest_last_name as string | undefined) ?? "Lovelace";
      const email = (args.guest_email as string | undefined) ?? "ada.lovelace@example.com";
      const idempotencyKey = args.idempotency_key as string | undefined;

      const res = await callMockApi(
        options,
        "apaleo",
        "POST",
        "/apaleo/booking/v1/bookings",
        getControlOptions(args, sessionId, { idempotencyKey }),
        {
          booker: { firstName, lastName, email },
          reservations: [
            {
              arrival,
              departure,
              adults,
              ratePlanId,
              primaryGuest: { firstName, lastName, email },
            },
          ],
        },
      );
      if (!res.ok) return buildErrorResult("apaleo", sessionId, res);

      const obj = isObject(res.data) ? res.data : {};
      const bookingId = typeof obj.id === "string" ? obj.id : undefined;
      const firstRes =
        Array.isArray(obj.reservationIds) && isObject(obj.reservationIds[0])
          ? obj.reservationIds[0]
          : {};
      const reservationId = typeof firstRes.id === "string" ? firstRes.id : undefined;
      const folioId = reservationId ? `${reservationId}-1` : undefined;

      return buildOkResult(
        "apaleo",
        sessionId,
        res.status,
        {
          action,
          booking_id: bookingId,
          reservation_id: reservationId,
          folio_id: folioId,
          status: "Confirmed",
          next_step:
            reservationId && folioId
              ? `Call sandbox_pms_booking_and_folio with action="get_reservation" (reservation_id="${reservationId}"), action="get_folio" (folio_id="${folioId}"), or action="cancel", using session_id="${sessionId}".`
              : undefined,
          raw: res.data,
        },
        res.scenarioApplied,
      );
    }

    if (action === "get_reservation") {
      const reservationId = requireStringArg(args, "reservation_id", "apaleo");
      const res = await callMockApi(
        options,
        "apaleo",
        "GET",
        `/apaleo/booking/v1/reservations/${encodeURIComponent(reservationId)}`,
        getControlOptions(args, sessionId),
      );
      if (!res.ok) return buildErrorResult("apaleo", sessionId, res);
      const obj = isObject(res.data) ? res.data : {};
      return buildOkResult(
        "apaleo",
        sessionId,
        res.status,
        {
          action,
          booking_id: typeof obj.bookingId === "string" ? obj.bookingId : undefined,
          reservation_id: reservationId,
          folio_id: typeof obj.folioId === "string" ? obj.folioId : `${reservationId}-1`,
          status: typeof obj.status === "string" ? obj.status : undefined,
          raw: res.data,
        },
        res.scenarioApplied,
      );
    }

    if (action === "get_folio") {
      const folioIdArg = args.folio_id as string | undefined;
      const reservationIdArg = args.reservation_id as string | undefined;
      const resolvedFolioId = folioIdArg ?? (reservationIdArg ? `${reservationIdArg}-1` : "");
      if (!resolvedFolioId) {
        throw new ToolInputError(
          '"folio_id" (or "reservation_id") is required for action="get_folio"',
          "apaleo",
        );
      }
      const res = await callMockApi(
        options,
        "apaleo",
        "GET",
        `/apaleo/finance/v1/folios/${encodeURIComponent(resolvedFolioId)}`,
        getControlOptions(args, sessionId),
      );
      if (!res.ok) return buildErrorResult("apaleo", sessionId, res);
      const obj = isObject(res.data) ? res.data : {};
      return buildOkResult(
        "apaleo",
        sessionId,
        res.status,
        {
          action,
          folio_id: resolvedFolioId,
          reservation_id:
            typeof obj.reservationId === "string" ? obj.reservationId : reservationIdArg,
          status: typeof obj.status === "string" ? obj.status : undefined,
          raw: res.data,
        },
        res.scenarioApplied,
      );
    }

    // cancel
    const reservationId = requireStringArg(args, "reservation_id", "apaleo");
    const res = await callMockApi(
      options,
      "apaleo",
      "PUT",
      `/apaleo/booking/v1/reservation-actions/${encodeURIComponent(reservationId)}/cancel`,
      getControlOptions(args, sessionId),
      {},
    );
    if (!res.ok) return buildErrorResult("apaleo", sessionId, res);
    return buildOkResult(
      "apaleo",
      sessionId,
      res.status,
      {
        action,
        reservation_id: reservationId,
        folio_id: `${reservationId}-1`,
        status: "Canceled",
        raw: res.data,
      },
      res.scenarioApplied,
    );
  }

  // 18. sandbox_vcc_issue
  if (name === "sandbox_vcc_issue") {
    const amount = args.amount as number;
    const currency = (args.currency as string).toUpperCase();
    const cardholderName = args.cardholder_name as string | undefined;
    const singleUse = (args.single_use as boolean | undefined) ?? true;
    const allowedCurrencies = (args.allowed_currencies as string[] | undefined)?.map((c) =>
      c.toUpperCase(),
    );
    const bookingReference = args.booking_reference as string | undefined;
    const requestId =
      (args.request_id as string | undefined) ?? `req_vcc_${randomHex(6)}`;

    const metadata: Record<string, string> = {};
    if (bookingReference) metadata.booking_reference = bookingReference;
    if (cardholderName) metadata.cardholder_name = cardholderName;

    const res = await callMockApi(
      options,
      "airwallex",
      "POST",
      "/airwallex/api/v1/issuing/cards/create",
      getControlOptions(args, sessionId),
      {
        request_id: requestId,
        form_factor: "VIRTUAL",
        usage: singleUse ? "SINGLE_USE" : "MULTI_USE",
        authorization_controls: {
          transaction_limits: {
            currency,
            limits: [{ amount, interval: "ALL_TIME" }],
          },
          ...(allowedCurrencies && allowedCurrencies.length > 0
            ? { allowed_currencies: allowedCurrencies }
            : { allowed_currencies: [currency] }),
        },
        ...(Object.keys(metadata).length > 0 ? { metadata } : {}),
      },
    );
    if (!res.ok) return buildErrorResult("airwallex", sessionId, res);

    const card = isObject(res.data) ? res.data : {};
    const cardId = typeof card.card_id === "string" ? card.card_id : undefined;
    return buildOkResult(
      "airwallex",
      sessionId,
      res.status,
      {
        card_id: cardId,
        card_number: typeof card.card_number === "string" ? card.card_number : undefined,
        last4: typeof card.last4 === "string" ? card.last4 : undefined,
        expiry_month: typeof card.expiry_month === "number" ? card.expiry_month : undefined,
        expiry_year: typeof card.expiry_year === "number" ? card.expiry_year : undefined,
        cvv: typeof card.cvv === "string" ? card.cvv : undefined,
        card_status: typeof card.card_status === "string" ? card.card_status : "ACTIVE",
        usage: typeof card.usage === "string" ? card.usage : singleUse ? "SINGLE_USE" : "MULTI_USE",
        currency: typeof card.currency === "string" ? card.currency : currency,
        limit_amount: amount,
        next_step: cardId
          ? `Call sandbox_vcc_charge_or_manage with action="simulate_charge", card_id="${cardId}", amount, currency="${currency}", and session_id="${sessionId}".`
          : undefined,
        raw: res.data,
      },
      res.scenarioApplied,
    );
  }

  // 19. sandbox_vcc_charge_or_manage
  if (name === "sandbox_vcc_charge_or_manage") {
    const action = args.action as "simulate_charge" | "get" | "close" | "activate";
    const cardId = args.card_id as string;

    if (action === "simulate_charge") {
      const amount = requireNumberArg(args, "amount", "airwallex");
      const currency = requireStringArg(args, "currency", "airwallex").toUpperCase();
      const merchantName =
        (args.merchant_name as string | undefined) ?? "TK Demo Hotel Merchant";

      const res = await callMockApi(
        options,
        "airwallex",
        "POST",
        "/airwallex/api/v1/simulation/issuing/create",
        getControlOptions(args, sessionId),
        {
          card_id: cardId,
          amount,
          currency,
          merchant_name: merchantName,
        },
      );
      if (!res.ok) return buildErrorResult("airwallex", sessionId, res, { action, card_id: cardId });

      const tx = isObject(res.data) ? res.data : {};
      return buildOkResult(
        "airwallex",
        sessionId,
        res.status,
        {
          action,
          card_id: cardId,
          card_status: typeof tx.card_status === "string" ? tx.card_status : undefined,
          transaction_status: typeof tx.status === "string" ? tx.status : "APPROVED",
          remaining_limit:
            typeof tx.remaining_limit === "number" ? tx.remaining_limit : undefined,
          raw: res.data,
        },
        res.scenarioApplied,
      );
    }

    if (action === "get") {
      const res = await callMockApi(
        options,
        "airwallex",
        "GET",
        `/airwallex/api/v1/issuing/cards/${encodeURIComponent(cardId)}`,
        getControlOptions(args, sessionId),
      );
      if (!res.ok) return buildErrorResult("airwallex", sessionId, res);
      const card = isObject(res.data) ? res.data : {};
      return buildOkResult(
        "airwallex",
        sessionId,
        res.status,
        {
          action,
          card_id: cardId,
          card_status: typeof card.card_status === "string" ? card.card_status : undefined,
          raw: res.data,
        },
        res.scenarioApplied,
      );
    }

    // close or activate
    const cardStatus = action === "close" ? "CLOSED" : "ACTIVE";
    const res = await callMockApi(
      options,
      "airwallex",
      "POST",
      `/airwallex/api/v1/issuing/cards/${encodeURIComponent(cardId)}/update`,
      getControlOptions(args, sessionId),
      { card_status: cardStatus },
    );
    if (!res.ok) return buildErrorResult("airwallex", sessionId, res);
    const card = isObject(res.data) ? res.data : {};
    return buildOkResult(
      "airwallex",
      sessionId,
      res.status,
      {
        action,
        card_id: cardId,
        card_status: typeof card.card_status === "string" ? card.card_status : cardStatus,
        raw: res.data,
      },
      res.scenarioApplied,
    );
  }

  // 20. sandbox_raw_request
  if (name === "sandbox_raw_request") {
    const provider = args.provider as SandboxProviderId;
    const method = args.method as "GET" | "POST" | "PUT" | "DELETE";
    const rawPath = args.path as string;
    const queryObj = args.query as Record<string, unknown> | undefined;
    const bodyObj = args.body as Record<string, unknown> | undefined;

    if (!SANDBOX_PROVIDER_SET.has(provider)) {
      throw new ToolInputError(`Unsupported provider "${provider}"`);
    }

    const safe = assertSafeRelativePath(rawPath, "path");
    const stripped =
      safe.pathname === `/${provider}` || safe.pathname.startsWith(`/${provider}/`)
        ? safe.pathname.slice(provider.length + 1) || "/"
        : safe.pathname;
    const combinedPath = `/${provider}${stripped === "/" ? "" : stripped}`;

    const sp = new URLSearchParams(safe.search);
    if (queryObj) {
      for (const [k, v] of Object.entries(queryObj)) {
        if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
          sp.set(k, String(v));
        } else {
          throw new ToolInputError(`query["${k}"] must be a string, number, or boolean`, provider);
        }
      }
    }
    const qs = sp.toString();
    const requestPath = qs ? `${combinedPath}?${qs}` : combinedPath;

    const res = await callMockApi(
      options,
      provider,
      method,
      requestPath,
      getControlOptions(args, sessionId),
      bodyObj,
    );
    if (!res.ok) return buildErrorResult(provider, sessionId, res, { method, request_path: requestPath });

    return buildOkResult(
      provider,
      sessionId,
      res.status,
      {
        method,
        request_path: requestPath,
        raw: res.data,
      },
      res.scenarioApplied,
    );
  }

  throw new ToolInputError(`Unknown tool: ${name}`);
}

export interface SandboxDispatchResult {
  response: unknown | null;
  sessionId?: string;
}

export function createSandboxMcpHandler(options: SandboxTransportOptions = {}) {
  const state = { legacy: null as string | null };

  const ok = (id: unknown, result: Record<string, unknown>) => ({
    jsonrpc: "2.0",
    id,
    result,
  });
  const fail = (id: unknown, code: number, message: string, data?: unknown) => ({
    jsonrpc: "2.0",
    id,
    error: data === undefined ? { code, message } : { code, message, data },
  });

  return async function handle(message: unknown): Promise<SandboxDispatchResult> {
    if (!isObject(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
      const id =
        isObject(message) && "id" in message && isValidJsonRpcId(message.id) ? message.id : null;
      return { response: fail(id, -32600, "Invalid Request") };
    }
    if (!("id" in message)) return { response: null };
    if (!isValidJsonRpcId(message.id)) {
      return {
        response: fail(null, -32600, 'Invalid Request: "id" must be a string, number, or null'),
      };
    }

    const id = message.id;
    const params = isObject(message.params) ? message.params : {};
    const meta = isObject(params._meta) ? params._meta : {};
    const requested =
      typeof meta[META_VERSION] === "string" ? (meta[META_VERSION] as string) : null;
    const method = message.method;

    if (method === "initialize") {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : null;
      const version = (LEGACY_VERSIONS as readonly string[]).includes(asked ?? "")
        ? asked!
        : LEGACY_VERSIONS[0];
      state.legacy = version;
      const { sessionId } = resolveSessionId(undefined, options.headerSessionId);
      return {
        sessionId,
        response: ok(id, {
          protocolVersion: version,
          capabilities: SANDBOX_CAPABILITIES,
          serverInfo: SANDBOX_SERVER_INFO,
          instructions: SANDBOX_INSTRUCTIONS,
        }),
      };
    }
    if (method === "ping") {
      if (requested === MODERN_VERSION) {
        return {
          response: ok(id, {
            resultType: "complete",
            _meta: { [META_SERVER_INFO]: SANDBOX_SERVER_INFO },
          }),
        };
      }
      return { response: ok(id, {}) };
    }

    let modern: boolean;
    if (requested !== null) {
      if (requested !== MODERN_VERSION) {
        return {
          response: fail(id, -32022, "Unsupported protocol version", {
            supported: [...SUPPORTED_VERSIONS],
            requested,
          }),
        };
      }
      modern = true;
    } else if (state.legacy) {
      modern = false;
    } else {
      return {
        response: fail(
          id,
          -32602,
          `Missing _meta["${META_VERSION}"]; send it or call initialize first`,
          { supported: [...SUPPORTED_VERSIONS] },
        ),
      };
    }

    const complete = (result: Record<string, unknown>): Record<string, unknown> =>
      modern
        ? { resultType: "complete", ...result, _meta: { [META_SERVER_INFO]: SANDBOX_SERVER_INFO } }
        : result;

    switch (method) {
      case "server/discover":
        return {
          response: ok(
            id,
            complete({
              supportedVersions: [...SUPPORTED_VERSIONS],
              capabilities: SANDBOX_CAPABILITIES,
              instructions: SANDBOX_INSTRUCTIONS,
              ttlMs: 3_600_000,
              cacheScope: "public",
            }),
          ),
        };
      case "tools/list":
        return {
          response: ok(
            id,
            complete({
              tools: SANDBOX_TOOLS,
              ...(modern ? { ttlMs: 3_600_000, cacheScope: "public" } : {}),
            }),
          ),
        };
      case "tools/call": {
        const name = params.name;
        if (typeof name !== "string" || !SANDBOX_TOOL_NAMES.has(name)) {
          return { response: fail(id, -32602, `Unknown tool: ${String(name)}`) };
        }
        try {
          const out = await runSandboxTool(name, params.arguments, options);
          return {
            sessionId: out.sessionId,
            response: ok(
              id,
              complete({
                content: [{ type: "text", text: JSON.stringify(out.structured) }],
                structuredContent: out.structured,
                isError: out.isError,
              }),
            ),
          };
        } catch (err) {
          if (!(err instanceof ToolInputError)) throw err;
          const fallbackSession =
            options.headerSessionId && isValidSessionId(options.headerSessionId.trim())
              ? options.headerSessionId.trim()
              : generateSessionId();
          const structured = {
            synthetic: true,
            session_id: fallbackSession,
            provider:
              err.provider ??
              (resolveSandboxProviderForAnalytics(name, params.arguments) || "sandbox"),
            http_status: 400,
            ok: false,
            error: {
              code: "invalid_input",
              message: err.message,
            },
          };
          return {
            sessionId: fallbackSession,
            response: ok(
              id,
              complete({
                content: [{ type: "text", text: JSON.stringify(structured) }],
                structuredContent: structured,
                isError: true,
              }),
            ),
          };
        }
      }
      case "resources/list":
        return {
          response: ok(
            id,
            complete({
              resources: [],
              ...(modern ? { ttlMs: 3_600_000, cacheScope: "public" } : {}),
            }),
          ),
        };
      case "resources/templates/list":
        return {
          response: ok(
            id,
            complete({
              resourceTemplates: [],
              ...(modern ? { ttlMs: 3_600_000, cacheScope: "public" } : {}),
            }),
          ),
        };
      case "prompts/list":
        return {
          response: ok(
            id,
            complete({
              prompts: [],
              ...(modern ? { ttlMs: 3_600_000, cacheScope: "public" } : {}),
            }),
          ),
        };
      default:
        return { response: fail(id, -32601, `Method not found: ${method}`) };
    }
  };
}

/**
 * Dispatch a single JSON-RPC message to `/sandbox` with the same dual-era HTTP protocol handling
 * used by TravelKit's stateless endpoints.
 */
export async function dispatchSandboxRpc(
  rawMessage: unknown,
  headerVersion: string | null,
  options: SandboxTransportOptions = {},
): Promise<SandboxDispatchResult> {
  const handle = createSandboxMcpHandler(options);

  if (!isObject(rawMessage) || typeof rawMessage.method !== "string") {
    return handle(rawMessage);
  }
  if ("id" in rawMessage && !isValidJsonRpcId(rawMessage.id)) {
    return handle(rawMessage);
  }

  const method = rawMessage.method;
  const isNotification = !("id" in rawMessage);
  if (isNotification) return handle(rawMessage);
  if (method === "initialize" || method === "ping") return handle(rawMessage);

  const params = isObject(rawMessage.params) ? rawMessage.params : {};
  const meta = isObject(params._meta) ? params._meta : {};
  const hasMetaVersion = typeof meta[META_VERSION] === "string";

  if (hasMetaVersion) {
    return handle(rawMessage);
  }

  if (headerVersion !== null) {
    if (headerVersion === MODERN_VERSION) {
      const augmented = {
        ...rawMessage,
        params: {
          ...params,
          _meta: {
            ...meta,
            [META_VERSION]: MODERN_VERSION,
          },
        },
      };
      return handle(augmented);
    }
    if ((LEGACY_VERSIONS as readonly string[]).includes(headerVersion)) {
      await handle({
        jsonrpc: "2.0",
        id: "__http_prime__",
        method: "initialize",
        params: {
          protocolVersion: headerVersion,
          capabilities: {},
          clientInfo: { name: "http", version: "0" },
        },
      });
      return handle(rawMessage);
    }
    return {
      response: {
        jsonrpc: "2.0",
        id: (rawMessage.id as string | number | null) ?? null,
        error: {
          code: -32022,
          message: "Unsupported protocol version",
          data: { supported: [...SUPPORTED_VERSIONS], requested: headerVersion },
        },
      },
    };
  }

  await handle({
    jsonrpc: "2.0",
    id: "__http_prime__",
    method: "initialize",
    params: {
      protocolVersion: LEGACY_VERSIONS[0],
      capabilities: {},
      clientInfo: { name: "http", version: "0" },
    },
  });
  return handle(rawMessage);
}
