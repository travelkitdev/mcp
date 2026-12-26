import assert from "node:assert/strict";
import test from "node:test";

import worker, { handleRequest } from "../dist/worker.js";

const BASE = "https://mcp.travelkit.dev";
const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "sandbox-test-client", version: "1.0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

const EXPECTED_PROVIDERS = [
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
];

const EXPECTED_SANDBOX_TOOLS = [
  "sandbox_list_providers",
  "sandbox_session_info",
  "sandbox_duffel_search",
  "sandbox_duffel_book",
  "sandbox_duffel_manage",
  "sandbox_hotel_search",
  "sandbox_hotel_price_check",
  "sandbox_hotel_book",
  "sandbox_hotel_manage",
  "sandbox_activity_search",
  "sandbox_activity_book_or_manage",
  "sandbox_rail_search",
  "sandbox_rail_book_or_manage",
  "sandbox_car_search",
  "sandbox_car_book_or_manage",
  "sandbox_pms_offers",
  "sandbox_pms_booking_and_folio",
  "sandbox_vcc_issue",
  "sandbox_vcc_charge_or_manage",
  "sandbox_raw_request",
];

/**
 * Stateful in-memory mock service binding simulating all 9 TravelKit mock providers,
 * recording every outbound request for strict contract assertions.
 */
function createMockApiBinding() {
  const calls = [];
  const sessions = new Map();

  function getSession(sessionId) {
    let s = sessions.get(sessionId);
    if (!s) {
      s = {
        offers: new Map(),
        orders: new Map(),
        cancellations: new Map(),
        quotes: new Map(),
        itineraries: new Map(),
        bkOrders: new Map(),
        hbBookings: new Map(),
        gygCarts: new Map(),
        gygBookings: new Map(),
        railBookings: new Map(),
        carReservations: new Map(),
        pmsReservations: new Map(),
        cards: new Map(),
      };
      sessions.set(sessionId, s);
    }
    return s;
  }

  function json(body, status = 200, extraHeaders = {}) {
    return new Response(body === null ? null : JSON.stringify(body), {
      status,
      headers: {
        ...(body === null ? {} : { "Content-Type": "application/json" }),
        ...extraHeaders,
      },
    });
  }

  const binding = {
    calls,
    async fetch(input, init) {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url);
      const headersObj = Object.fromEntries(req.headers.entries());
      const rawBody = req.method === "GET" || req.method === "DELETE" ? "" : await req.text();
      const parsedBody = rawBody ? JSON.parse(rawBody) : null;

      calls.push({
        method: req.method,
        url: req.url,
        pathname: url.pathname,
        search: url.search,
        headers: headersObj,
        body: parsedBody,
      });

      const sessionId = req.headers.get("X-TravelKit-Session") ?? "default";
      const scenario = req.headers.get("X-TravelKit-Scenario");
      const sess = getSession(sessionId);

      // Global simulated error contracts
      if (scenario === "rate-limit") {
        return json(
          { error: { code: "rate_limit_exceeded", message: "Simulated 429 rate limit" } },
          429,
          { "Retry-After": "15", "X-TravelKit-Scenario-Applied": "rate-limit" },
        );
      }
      if (scenario === "upstream-500") {
        return json(
          { error: { code: "internal_error", message: "Simulated 500 error" } },
          500,
          { "X-TravelKit-Scenario-Applied": "upstream-500" },
        );
      }
      if (scenario === "timeout") {
        return json(
          { error: { code: "gateway_timeout", message: "Simulated 504 timeout" } },
          504,
          { "X-TravelKit-Scenario-Applied": "timeout" },
        );
      }

      const p = url.pathname;

      // 1. DUFFEL
      if (p === "/duffel/air/offer_requests" && req.method === "POST") {
        if (scenario === "empty-result") {
          return json({ data: { id: "orq_tk_empty", offers: [] } }, 201, {
            "X-TravelKit-Scenario-Applied": "empty-result",
          });
        }
        const paxCount = parsedBody?.data?.passengers?.length ?? 1;
        const passengers = Array.from({ length: paxCount }, (_, i) => ({
          id: `pas_tk_${i + 1}`,
          type: "adult",
        }));
        const offer = {
          id: "off_tk_1001",
          owner: { id: "arl_tk_zz", iata_code: "ZZ", name: "TravelKit Demo Airways" },
          total_amount: "320.50",
          total_currency: parsedBody?.data?.currency ?? "EUR",
          passengers,
          slices: [
            {
              duration: "PT4H05M",
              fare_brand_name: "Standard Flex",
              segments: [
                {
                  departing_at: "2027-06-15T13:15:00+03:00",
                  arriving_at: "2027-06-15T15:20:00+01:00",
                  duration: "PT4H05M",
                },
              ],
            },
          ],
          conditions: { refund_before_departure: { allowed: true } },
        };
        sess.offers.set(offer.id, offer);
        return json({ data: { id: "orq_tk_1", offers: [offer] } }, 201);
      }
      if (p.startsWith("/duffel/air/offers/") && req.method === "GET") {
        const offerId = decodeURIComponent(p.slice("/duffel/air/offers/".length));
        const offer = sess.offers.get(offerId);
        if (!offer) return json({ errors: [{ code: "not_found", message: "Offer not found" }] }, 404);
        return json({ data: offer }, 200);
      }
      if (p === "/duffel/air/orders" && req.method === "POST") {
        const data = parsedBody?.data ?? {};
        const offerId = data.selected_offers?.[0];
        const offer = sess.offers.get(offerId);
        if (!offer) return json({ errors: [{ code: "offer_expired", message: "Offer not found" }] }, 422);
        if (
          scenario === "payment-failed" ||
          data.passengers?.some((px) => px.email === "decline@mock.travelkit.dev")
        ) {
          return json(
            { errors: [{ code: "insufficient_balance", message: "Payment declined" }] },
            402,
            { "X-TravelKit-Scenario-Applied": "payment-failed" },
          );
        }
        if (scenario === "sold-out") {
          return json(
            { errors: [{ code: "offer_no_longer_available", message: "Sold out" }] },
            422,
            { "X-TravelKit-Scenario-Applied": "sold-out" },
          );
        }
        if (data.type === "instant") {
          assert.equal(data.payments?.[0]?.amount, offer.total_amount);
          assert.equal(data.payments?.[0]?.currency, offer.total_currency);
        }
        const order = {
          id: "ord_tk_5001",
          booking_reference: "TK7X9Q",
          type: data.type ?? "instant",
          total_amount: offer.total_amount,
          total_currency: offer.total_currency,
          documents:
            data.type === "hold"
              ? []
              : [{ type: "electronic_ticket", unique_identifier: "999-1234567890" }],
        };
        sess.orders.set(order.id, order);
        return json({ data: order }, 201);
      }
      if (p.startsWith("/duffel/air/orders/") && req.method === "GET") {
        const orderId = decodeURIComponent(p.slice("/duffel/air/orders/".length));
        const order = sess.orders.get(orderId);
        if (!order) return json({ errors: [{ code: "not_found" }] }, 404);
        return json({ data: order }, 200);
      }
      if (p === "/duffel/air/order_cancellations" && req.method === "POST") {
        const orderId = parsedBody?.data?.order_id;
        if (!sess.orders.has(orderId)) return json({ errors: [{ code: "not_found" }] }, 404);
        const cancellation = {
          id: "ore_tk_7001",
          order_id: orderId,
          refund_amount: "320.50",
          refund_currency: "EUR",
          confirmed_at: null,
        };
        sess.cancellations.set(cancellation.id, cancellation);
        return json({ data: cancellation }, 201);
      }
      if (
        p.startsWith("/duffel/air/order_cancellations/") &&
        p.endsWith("/actions/confirm") &&
        req.method === "POST"
      ) {
        const cancelId = decodeURIComponent(
          p.slice("/duffel/air/order_cancellations/".length, -"/actions/confirm".length),
        );
        const c = sess.cancellations.get(cancelId);
        if (!c) return json({ errors: [{ code: "not_found" }] }, 404);
        c.confirmed_at = "2027-06-01T12:00:00Z";
        return json({ data: c }, 200);
      }

      // 2. EXPEDIA RAPID
      if (p === "/expedia-rapid/v3/properties/availability" && req.method === "GET") {
        const propId = url.searchParams.get("property_id") ?? "10001";
        return json(
          [
            {
              property_id: propId,
              status: "available",
              rooms: [
                {
                  id: `${propId}01`,
                  room_name: "Standard Double Room",
                  rates: [
                    {
                      id: "202",
                      refundable: true,
                      bed_groups: {
                        bg_queen: {
                          links: {
                            price_check: {
                              method: "GET",
                              href: `/v3/properties/${propId}/rooms/${propId}01/rates/202?token=tk_er_pc_abc`,
                            },
                          },
                        },
                      },
                      occupancy_pricing: {
                        "2": {
                          totals: {
                            inclusive: {
                              billable_currency: { value: "420.00", currency: "EUR" },
                            },
                          },
                        },
                      },
                    },
                  ],
                },
              ],
            },
          ],
          200,
        );
      }
      if (/^\/expedia-rapid\/v3\/properties\/[^/]+\/rooms\/[^/]+\/rates\/[^/]+$/.test(p) && req.method === "GET") {
        if (scenario === "sold-out") {
          return json({ status: "sold_out" }, 200, { "X-TravelKit-Scenario-Applied": "sold-out" });
        }
        return json(
          {
            status: scenario === "price-changed" ? "price_changed" : "matched",
            links: { book: { method: "POST", href: "/v3/itineraries?token=tk_er_bk_xyz" } },
          },
          200,
        );
      }
      if (p === "/expedia-rapid/v3/itineraries" && req.method === "POST") {
        if (scenario === "payment-failed" || parsedBody?.email === "decline@mock.travelkit.dev") {
          return json({ type: "payment_failed", message: "Card declined" }, 402);
        }
        sess.itineraries.set("9000111122223", {
          itinerary_id: "9000111122223",
          token: "tk_er_it_ret1",
          status: "booked",
        });
        return json(
          {
            itinerary_id: "9000111122223",
            links: {
              retrieve: { method: "GET", href: "/v3/itineraries/9000111122223?token=tk_er_it_ret1" },
              cancel: { method: "DELETE", href: "/v3/itineraries/9000111122223?token=tk_er_it_ret1" },
            },
          },
          201,
        );
      }
      if (p.startsWith("/expedia-rapid/v3/itineraries/")) {
        const id = decodeURIComponent(p.slice("/expedia-rapid/v3/itineraries/".length));
        const itn = sess.itineraries.get(id);
        if (!itn) return json({ type: "not_found" }, 404);
        if (url.searchParams.get("token") !== itn.token) return json({ type: "unauthorized" }, 401);
        if (req.method === "GET") return json({ itinerary_id: id, status: itn.status }, 200);
        if (req.method === "DELETE") {
          itn.status = "canceled";
          return json(null, 204);
        }
      }

      // 3. BOOKING.COM
      if (p === "/booking-com/3.3/accommodations/search" && req.method === "POST") {
        return json(
          {
            request_id: "tk_bk_req_1",
            data: [
              {
                id: 10001,
                name: "TK Demo Bosphorus Grand Hotel",
                currency: "EUR",
                review_score: 9.1,
                products: [
                  {
                    id: "1000101_tk_bk_blk_1",
                    name: "Deluxe Double Room",
                    price: { total: 390, currency: "EUR" },
                  },
                ],
              },
            ],
          },
          200,
        );
      }
      if (p === "/booking-com/3.3/orders/preview" && req.method === "POST") {
        if (scenario === "sold-out") {
          return json({ error: { code: "sold_out", message: "No availability" } }, 409);
        }
        return json(
          {
            request_id: "tk_bk_req_2",
            data: {
              order_token: "tk_bk_ord_tok1",
              price_changed: scenario === "price-changed",
              price: { total: 390, currency: "EUR" },
            },
          },
          200,
        );
      }
      if (p === "/booking-com/3.3/orders/create" && req.method === "POST") {
        if (scenario === "payment-failed" || parsedBody?.booker?.email === "decline@mock.travelkit.dev") {
          return json({ error: { code: "payment_failed" } }, 402);
        }
        const order = {
          order_id: "bk_ord_1234567890",
          reservation_id: 9876543210,
          pin_code: "4321",
          status: "booked",
        };
        sess.bkOrders.set(order.order_id, order);
        return json({ request_id: "tk_bk_req_3", data: order }, 201);
      }
      if (p === "/booking-com/3.3/orders/details" && req.method === "POST") {
        const order = sess.bkOrders.get(parsedBody?.order);
        if (!order) return json({ error: { code: "not_found" } }, 404);
        return json({ request_id: "tk_bk_req_4", data: order }, 200);
      }
      if (p === "/booking-com/3.3/orders/cancel" && req.method === "POST") {
        const order = sess.bkOrders.get(parsedBody?.order);
        if (!order) return json({ error: { code: "not_found" } }, 404);
        order.status = "cancelled";
        return json({ request_id: "tk_bk_req_5", data: order }, 200);
      }

      // 4. HOTELBEDS
      if (p === "/hotelbeds/hotel-api/1.0/hotels" && req.method === "POST") {
        return json(
          {
            hotels: {
              total: 1,
              hotels: [
                {
                  code: 10001,
                  name: "TK Demo Bosphorus Grand Hotel",
                  destinationCode: "IST",
                  currency: "EUR",
                  rooms: [
                    {
                      code: "DBL.ST",
                      name: "DOUBLE STANDARD",
                      rates: [
                        {
                          rateKey: "20270615|20270618|W|10001|DBL.ST|NOR|BB|tk_hb_rk_1",
                          rateType: "RECHECK",
                          net: "410.00",
                          boardCode: "BB",
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          },
          200,
        );
      }
      if (p === "/hotelbeds/hotel-api/1.0/checkrates" && req.method === "POST") {
        return json(
          {
            hotel: {
              code: 10001,
              currency: "EUR",
              totalNet: "410.00",
              rooms: [
                {
                  rates: [
                    {
                      rateKey: "20270615|20270618|W|10001|DBL.ST|CHK|BB|tk_hb_chk_1",
                      rateType: "BOOKABLE",
                      net: "410.00",
                    },
                  ],
                },
              ],
            },
          },
          200,
        );
      }
      if (p === "/hotelbeds/hotel-api/1.0/bookings" && req.method === "POST") {
        if (parsedBody?.holder?.surname?.toUpperCase() === "DECLINE") {
          return json({ error: { code: "PAYMENT_ERROR", message: "Declined" } }, 402);
        }
        const booking = { reference: "123-4567890", status: "CONFIRMED", totalNet: "410.00", currency: "EUR" };
        sess.hbBookings.set(booking.reference, booking);
        return json({ booking }, 200);
      }
      if (p.startsWith("/hotelbeds/hotel-api/1.0/bookings/")) {
        const ref = decodeURIComponent(p.slice("/hotelbeds/hotel-api/1.0/bookings/".length));
        const booking = sess.hbBookings.get(ref);
        if (!booking) return json({ error: { code: "BOOKING_NOT_FOUND" } }, 404);
        if (req.method === "GET") return json({ booking }, 200);
        if (req.method === "DELETE") {
          if (url.searchParams.get("cancellationFlag") !== "CANCELLATION") {
            return json({ error: { code: "INVALID_DATA" } }, 400);
          }
          booking.status = "CANCELLED";
          return json({ booking }, 200);
        }
      }

      // 5. GETYOURGUIDE
      if (p === "/getyourguide/1/tours" && req.method === "GET") {
        return json(
          {
            data: {
              tours: [{ tour_id: 50001, title: "TK Demo Bosphorus Sunset Yacht Cruise", city: "Istanbul" }],
            },
          },
          200,
        );
      }
      if (p === "/getyourguide/1/tours/50001/availability" && req.method === "GET") {
        return json(
          {
            data: {
              tour_id: 50001,
              availabilities: [
                { start_time: "2027-06-15T10:00:00Z", vacancies: 12, retail_price: 48, currency: "EUR" },
              ],
            },
          },
          200,
        );
      }
      if (p === "/getyourguide/1/carts" && req.method === "POST") {
        const cart = { cart_id: "tk_gyg_cart_1", tour_id: parsedBody?.tour_id };
        sess.gygCarts.set(cart.cart_id, cart);
        return json({ data: cart }, 201);
      }
      if (p === "/getyourguide/1/bookings" && req.method === "POST") {
        if (!sess.gygCarts.has(parsedBody?.cart_id)) return json({ errors: [{ errorCode: "CART_EXPIRED" }] }, 410);
        const booking = { booking_id: "GYG123456789", status: "confirmed", voucher_code: "TK-VCH-112233" };
        sess.gygBookings.set(booking.booking_id, booking);
        return json({ data: { booking } }, 201);
      }
      if (p.startsWith("/getyourguide/1/bookings/")) {
        const id = decodeURIComponent(p.slice("/getyourguide/1/bookings/".length));
        const booking = sess.gygBookings.get(id);
        if (!booking) return json({ errors: [{ errorCode: "BOOKING_NOT_FOUND" }] }, 404);
        if (req.method === "GET") return json({ data: { booking } }, 200);
        if (req.method === "DELETE") {
          booking.status = "cancelled";
          return json({ data: { booking } }, 200);
        }
      }

      // 6. APALEO PMS
      if (p === "/apaleo/booking/v1/offers" && req.method === "GET") {
        return json(
          {
            property: { id: url.searchParams.get("propertyId") ?? "MUC" },
            offers: [
              {
                ratePlan: { id: "MUC-FLEX-BB", name: "Flexible Bed & Breakfast" },
                unitGroup: { code: "DBL" },
                availableUnits: 6,
                totalGrossAmount: { amount: 330, currency: "EUR" },
              },
            ],
          },
          200,
        );
      }
      if (p === "/apaleo/booking/v1/bookings" && req.method === "POST") {
        const resObj = {
          id: "TK111222-1",
          bookingId: "TK111222",
          status: "Confirmed",
          folioId: "TK111222-1-1",
          totalGrossAmount: { amount: 330, currency: "EUR" },
        };
        sess.pmsReservations.set(resObj.id, resObj);
        return json({ id: resObj.bookingId, reservationIds: [{ id: resObj.id }] }, 201);
      }
      if (p.startsWith("/apaleo/booking/v1/reservations/") && req.method === "GET") {
        const id = decodeURIComponent(p.slice("/apaleo/booking/v1/reservations/".length));
        const resObj = sess.pmsReservations.get(id);
        if (!resObj) return json({ title: "Not Found" }, 404);
        return json(resObj, 200);
      }
      if (p.startsWith("/apaleo/finance/v1/folios/") && req.method === "GET") {
        const folioId = decodeURIComponent(p.slice("/apaleo/finance/v1/folios/".length));
        const resId = folioId.replace(/-\d+$/, "");
        const resObj = sess.pmsReservations.get(resId);
        if (!resObj) return json({ title: "Not Found" }, 404);
        return json(
          {
            id: folioId,
            reservationId: resId,
            status: resObj.status === "Canceled" ? "Closed" : "Open",
            balance: { amount: resObj.status === "Canceled" ? 0 : -330, currency: "EUR" },
          },
          200,
        );
      }
      if (
        p.startsWith("/apaleo/booking/v1/reservation-actions/") &&
        p.endsWith("/cancel") &&
        req.method === "PUT"
      ) {
        const id = decodeURIComponent(
          p.slice("/apaleo/booking/v1/reservation-actions/".length, -"/cancel".length),
        );
        const resObj = sess.pmsReservations.get(id);
        if (!resObj) return json({ title: "Not Found" }, 404);
        resObj.status = "Canceled";
        return json(null, 204);
      }

      // 7. AIRWALLEX VCC
      if (p === "/airwallex/api/v1/issuing/cards/create" && req.method === "POST") {
        const cur = parsedBody?.authorization_controls?.transaction_limits?.currency ?? "EUR";
        const limit = parsedBody?.authorization_controls?.transaction_limits?.limits?.[0]?.amount ?? 500;
        const card = {
          card_id: "tk_vcc_abc12345",
          card_number: "4242424242424242",
          last4: "4242",
          expiry_month: 12,
          expiry_year: 2028,
          cvv: "000",
          card_status: "ACTIVE",
          usage: parsedBody?.usage ?? "SINGLE_USE",
          currency: cur,
          remaining_limit: limit,
        };
        sess.cards.set(card.card_id, card);
        return json(card, 201);
      }
      if (p === "/airwallex/api/v1/simulation/issuing/create" && req.method === "POST") {
        const card = sess.cards.get(parsedBody?.card_id);
        if (!card) return json({ code: "not_found" }, 404);
        if (parsedBody?.amount > card.remaining_limit) {
          return json({ status: "DECLINED", decline_reason: "LIMIT_EXCEEDED" }, 402);
        }
        card.remaining_limit -= parsedBody?.amount ?? 0;
        if (card.usage === "SINGLE_USE") card.card_status = "CLOSED";
        return json(
          {
            transaction_id: "tk_tx_1",
            card_id: card.card_id,
            status: "APPROVED",
            card_status: card.card_status,
            remaining_limit: card.remaining_limit,
          },
          200,
        );
      }
      if (p.startsWith("/airwallex/api/v1/issuing/cards/") && p.endsWith("/update") && req.method === "POST") {
        const cardId = decodeURIComponent(
          p.slice("/airwallex/api/v1/issuing/cards/".length, -"/update".length),
        );
        const card = sess.cards.get(cardId);
        if (!card) return json({ code: "not_found" }, 404);
        card.card_status = parsedBody?.card_status;
        return json(card, 200);
      }
      if (p.startsWith("/airwallex/api/v1/issuing/cards/") && req.method === "GET") {
        const cardId = decodeURIComponent(p.slice("/airwallex/api/v1/issuing/cards/".length));
        const card = sess.cards.get(cardId);
        if (!card) return json({ code: "not_found" }, 404);
        return json(card, 200);
      }

      // 8. RAIL EUROPE ERA
      if (p === "/rail-europe/offers/point-to-point/searches" && req.method === "POST") {
        return json(
          {
            id: "tk_era_srch_1",
            offers: [
              {
                id: "tk_era_off_1",
                location: "/offers/point-to-point/searches/tk_era_srch_1/offers/tk_era_off_1",
                carrier: "TK Demo High-Speed Rail",
                trainNumber: "ES9012",
                comfortCategory: { code: "STANDARD" },
                departure: "2027-06-15T09:00:00",
                arrival: "2027-06-15T11:15:00",
                prices: { total: { billing: { value: 89, currency: "EUR" } } },
              },
            ],
          },
          200,
        );
      }
      if (p === "/rail-europe/bookings" && req.method === "POST") {
        const bk = {
          id: "tk_era_bk_1",
          bookingReference: "ERA123456",
          bookingStatus: "PREBOOKED",
          tickets: [],
        };
        sess.railBookings.set(bk.id, bk);
        return json(bk, 201);
      }
      if (
        p.startsWith("/rail-europe/bookings/") &&
        p.endsWith("/checkout/confirm") &&
        req.method === "POST"
      ) {
        const id = decodeURIComponent(
          p.slice("/rail-europe/bookings/".length, -"/checkout/confirm".length),
        );
        const bk = sess.railBookings.get(id);
        if (!bk) return json({ code: "not_found" }, 404);
        bk.bookingStatus = "INVOICED";
        bk.tickets = [{ ticketNumber: "TK-RAIL-12345678", coach: "4", seat: "12A" }];
        return json(bk, 200);
      }
      if (p.startsWith("/rail-europe/bookings/") && p.endsWith("/refunds") && req.method === "POST") {
        const id = decodeURIComponent(p.slice("/rail-europe/bookings/".length, -"/refunds".length));
        const bk = sess.railBookings.get(id);
        if (!bk) return json({ code: "not_found" }, 404);
        bk.bookingStatus = "REFUNDED";
        return json({ id: "tk_era_ref_1", bookingId: id, status: "CONFIRMED" }, 201);
      }
      if (p.startsWith("/rail-europe/bookings/") && req.method === "GET") {
        const id = decodeURIComponent(p.slice("/rail-europe/bookings/".length));
        const bk = sess.railBookings.get(id);
        if (!bk) return json({ code: "not_found" }, 404);
        return json(bk, 200);
      }

      // 9. AVIS BUDGET
      if (p === "/avis-budget/cars/locations/v2/keyword" && req.method === "GET") {
        return json({ locations: [{ brand: "Avis", code: "LHR", name: "London Airport (LHR) — Avis" }] }, 200);
      }
      if (p === "/avis-budget/cars/catalog/v2/vehicles" && req.method === "GET") {
        return json(
          {
            vehicles: [
              {
                category: {
                  name: "Economy",
                  vehicle_class_code: "ECMR",
                  make_model: "VW Polo or similar",
                  vehicle_transmission: "Manual",
                },
                rate_totals: {
                  rate: { rate_code: "TKAVECMR1234", currency: "EUR", daily_rate: "42.00" },
                  pay_later: { reservation_total: "126.00" },
                  pay_now: { reservation_total: "117.18" },
                },
              },
            ],
          },
          200,
        );
      }
      if (p === "/avis-budget/cars/reservation/v2" && req.method === "POST") {
        const resObj = { confirmationNumber: "ABG12345678TR", status: "Confirmed", rateCode: parsedBody?.rate_code };
        sess.carReservations.set(resObj.confirmationNumber, resObj);
        return json({ reservation: resObj }, 201);
      }
      if (p.startsWith("/avis-budget/cars/reservation/v2/")) {
        const conf = decodeURIComponent(p.slice("/avis-budget/cars/reservation/v2/".length));
        const resObj = sess.carReservations.get(conf);
        if (!resObj) return json({ status: { errors: [{ code: "RESERVATION_NOT_FOUND" }] } }, 404);
        if (req.method === "GET") return json({ reservation: resObj }, 200);
        if (req.method === "DELETE") {
          resObj.status = "Cancelled";
          return json({ reservation: resObj }, 200);
        }
      }

      // Raw endpoint probe
      if (p.endsWith("/_endpoints") && req.method === "GET") {
        return json({ provider: p.split("/")[1], endpoints: [] }, 200);
      }

      return json({ error: `Unhandled mock route: ${req.method} ${p}` }, 404);
    },
  };

  return binding;
}

async function postSandbox(body, env = {}, headers = {}) {
  const autoHeaders = {};
  if (
    body &&
    typeof body === "object" &&
    !Array.isArray(body) &&
    body.params &&
    typeof body.params === "object" &&
    body.params._meta &&
    body.params._meta["io.modelcontextprotocol/protocolVersion"] === "2026-07-28"
  ) {
    autoHeaders["MCP-Protocol-Version"] = "2026-07-28";
    if (typeof body.method === "string") {
      autoHeaders["Mcp-Method"] = body.method;
      if (
        (body.method === "tools/call" || body.method === "prompts/get") &&
        typeof body.params.name === "string"
      ) {
        autoHeaders["Mcp-Name"] = body.params.name;
      } else if (body.method === "resources/read" && typeof body.params.uri === "string") {
        autoHeaders["Mcp-Name"] = body.params.uri;
      }
    }
  }
  const merged = {
    "Content-Type": "application/json",
    Accept: "application/json",
    ...autoHeaders,
    ...headers,
  };
  for (const [k, v] of Object.entries(merged)) {
    if (v === undefined) delete merged[k];
  }
  return handleRequest(
    new Request(`${BASE}/sandbox`, {
      method: "POST",
      headers: merged,
      body: JSON.stringify(body),
    }),
    env,
  );
}

async function callSandboxTool(name, args, env, headers = {}) {
  const res = await postSandbox(
    {
      jsonrpc: "2.0",
      id: `call-${name}`,
      method: "tools/call",
      params: { _meta: META, name, arguments: args },
    },
    env,
    headers,
  );
  assert.equal(res.status, 200);
  const json = await res.json();
  return { res, json, result: json.result, sc: json.result?.structuredContent };
}

test("Trust boundary, discovery metadata, CORS headers, and landing page expose /sandbox cleanly without altering read-only /mcp", async () => {
  // 1. /health remains backward-compatible and adds sandbox metadata
  const healthRes = await worker.fetch(new Request(`${BASE}/health`));
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.status, "ok");
  assert.equal(health.unifiedEndpoint, `${BASE}/mcp`);
  assert.equal(health.serverCount, 6);
  assert.equal(health.toolCount, 18);
  assert.equal(health.auth, "none");
  assert.equal(health.readOnly, true);
  assert.equal(health.sandboxEndpoint, `${BASE}/sandbox`);
  assert.equal(health.sandboxToolCount, 20);

  // 2. /index.json keeps 6 read-only modular endpoints + 18 unified tools, and exposes sandboxEndpoint
  const indexRes = await worker.fetch(new Request(`${BASE}/index.json`));
  const index = await indexRes.json();
  assert.equal(index.endpoints.length, 6);
  assert.equal(index.unifiedEndpoint.tools.length, 18);
  assert.equal(index.sandboxEndpoint.path, "/sandbox");
  assert.equal(index.sandboxEndpoint.url, `${BASE}/sandbox`);
  assert.equal(index.sandboxEndpoint.name, "travelkit-sandbox-mcp");
  assert.equal(index.sandboxEndpoint.readOnly, false);
  assert.equal(index.sandboxEndpoint.stateful, true);
  assert.equal(index.sandboxEndpoint.providers.length, 13);
  assert.equal(index.sandboxEndpoint.tools.length, 20);

  // 3. /.well-known/mcp/server-card.json exposes sandbox block alongside unified & 6 servers
  const cardRes = await worker.fetch(new Request(`${BASE}/.well-known/mcp/server-card.json`));
  const card = await cardRes.json();
  assert.equal(card.unified.tools.length, 18);
  assert.equal(card.servers.length, 6);
  assert.equal(card.sandbox.endpoint, `${BASE}/sandbox`);
  assert.equal(card.sandbox.readOnly, false);
  assert.equal(card.sandbox.tools.length, 20);
  assert.equal(card.sandbox.providers.length, 13);

  // 4. /llms.txt & HTML landing page showcase /sandbox and playground link
  const llmsText = await (await worker.fetch(new Request(`${BASE}/llms.txt`))).text();
  assert.ok(llmsText.includes(`${BASE}/sandbox`));
  assert.ok(llmsText.includes("https://travelkit.dev/tools/mcp-playground"));
  assert.ok(llmsText.includes("readOnly: false"));

  const htmlRes = await worker.fetch(
    new Request(`${BASE}/`, { headers: { Accept: "text/html" } }),
  );
  const html = await htmlRes.text();
  assert.ok(html.includes("POST /sandbox"));
  assert.ok(html.includes("https://travelkit.dev/tools/mcp-playground"));
  assert.ok(html.includes("readOnly: false"));

  // 5. OPTIONS CORS headers allow X-TravelKit-Client & X-TravelKit-Session and expose Mcp-Session-Id
  const corsRes = await worker.fetch(new Request(`${BASE}/sandbox`, { method: "OPTIONS" }));
  assert.equal(corsRes.status, 204);
  const allowHeaders = corsRes.headers.get("Access-Control-Allow-Headers") ?? "";
  const exposeHeaders = corsRes.headers.get("Access-Control-Expose-Headers") ?? "";
  assert.ok(allowHeaders.includes("X-TravelKit-Client"));
  assert.ok(allowHeaders.includes("X-TravelKit-Session"));
  assert.ok(exposeHeaders.includes("Mcp-Session-Id"));
  assert.ok(exposeHeaders.includes("MCP-Protocol-Version"));

  // 6. GET & HEAD /sandbox discovery + SSE 405
  const getRes = await worker.fetch(new Request(`${BASE}/sandbox`, { method: "GET" }));
  assert.equal(getRes.status, 200);
  const getJson = await getRes.json();
  assert.equal(getJson.name, "travelkit-sandbox-mcp");
  assert.equal(getJson.path, "/sandbox");
  assert.equal(getJson.stateful, true);
  assert.equal(getJson.readOnly, false);
  assert.equal(getJson.tools.length, 20);
  assert.deepEqual(getJson.providers, EXPECTED_PROVIDERS);

  const headRes = await worker.fetch(new Request(`${BASE}/sandbox`, { method: "HEAD" }));
  assert.equal(headRes.status, 200);
  assert.equal(await headRes.text(), "");

  const sseRes = await worker.fetch(
    new Request(`${BASE}/sandbox`, { method: "GET", headers: { Accept: "text/event-stream" } }),
  );
  assert.equal(sseRes.status, 405);
});

test("/sandbox MCP handshake (2026-07-28 + legacy initialize), 20 tools schema/annotations, and sandbox_list_providers", async () => {
  // 1. Modern server/discover
  const discRes = await postSandbox({
    jsonrpc: "2.0",
    id: "sbx-disc",
    method: "server/discover",
    params: { _meta: META },
  });
  assert.equal(discRes.status, 200);
  assert.equal(discRes.headers.get("MCP-Protocol-Version"), "2026-07-28");
  const disc = await discRes.json();
  assert.equal(disc.result.resultType, "complete");
  assert.deepEqual(disc.result._meta["io.modelcontextprotocol/serverInfo"], {
    name: "travelkit-sandbox-mcp",
    version: "0.2.2",
  });

  // 2. Legacy initialize (2025-11-25) + notification (202)
  const initRes = await postSandbox({
    jsonrpc: "2.0",
    id: "sbx-init",
    method: "initialize",
    params: {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "legacy-agent", version: "1.0" },
    },
  });
  assert.equal(initRes.status, 200);
  assert.equal(initRes.headers.get("MCP-Protocol-Version"), "2025-11-25");
  assert.match(initRes.headers.get("Mcp-Session-Id") ?? "", /^sbx_[0-9a-f]{16}$/);
  const init = await initRes.json();
  assert.equal(init.result.serverInfo.name, "travelkit-sandbox-mcp");

  const notifRes = await postSandbox({ jsonrpc: "2.0", method: "notifications/initialized" });
  assert.equal(notifRes.status, 202);

  // 3. tools/list returns exactly 20 tools with valid outputSchema & annotations
  const listRes = await postSandbox({
    jsonrpc: "2.0",
    id: "sbx-list",
    method: "tools/list",
    params: { _meta: META },
  });
  const list = await listRes.json();
  assert.equal(list.result.tools.length, 20);
  assert.deepEqual(
    list.result.tools.map((t) => t.name),
    EXPECTED_SANDBOX_TOOLS,
  );
  for (const t of list.result.tools) {
    assert.equal(typeof t.title, "string", `${t.name} missing title`);
    assert.equal(typeof t.description, "string", `${t.name} missing description`);
    assert.equal(t.inputSchema?.type, "object", `${t.name} missing inputSchema`);
    assert.equal(t.outputSchema?.type, "object", `${t.name} missing outputSchema.type === "object"`);
    assert.equal(typeof t.annotations?.readOnlyHint, "boolean", `${t.name} missing readOnlyHint`);
    assert.equal(typeof t.annotations?.destructiveHint, "boolean", `${t.name} missing destructiveHint`);
    assert.equal(typeof t.annotations?.idempotentHint, "boolean", `${t.name} missing idempotentHint`);
    assert.equal(typeof t.annotations?.openWorldHint, "boolean", `${t.name} missing openWorldHint`);
  }

  const readOnlyTools = new Set([
    "sandbox_list_providers",
    "sandbox_session_info",
    "sandbox_activity_search",
    "sandbox_car_search",
    "sandbox_pms_offers",
  ]);
  for (const t of list.result.tools) {
    assert.equal(
      t.annotations.readOnlyHint,
      readOnlyTools.has(t.name),
      `unexpected readOnlyHint on ${t.name}`,
    );
  }

  // 4. sandbox_list_providers & sandbox_session_info work offline without MOCK_API binding
  const { result: lpResult, sc: lpSc, res: lpRes } = await callSandboxTool(
    "sandbox_list_providers",
    {},
    {},
  );
  assert.equal(lpResult.isError, false);
  assert.equal(lpSc.synthetic, true);
  assert.equal(lpSc.ok, true);
  assert.equal(lpSc.provider_count, 13);
  assert.deepEqual(
    lpSc.providers.map((p) => p.id),
    EXPECTED_PROVIDERS,
  );
  assert.match(lpSc.session_id, /^sbx_[0-9a-f]{16}$/);
  assert.equal(lpRes.headers.get("Mcp-Session-Id"), lpSc.session_id);

  // Reuse session via header and reset via reset: true
  const { sc: siReuse } = await callSandboxTool(
    "sandbox_session_info",
    {},
    {},
    { "Mcp-Session-Id": "custom_sess.42" },
  );
  assert.equal(siReuse.session_id, "custom_sess.42");
  assert.equal(siReuse.is_new, false);

  const { sc: siReset } = await callSandboxTool(
    "sandbox_session_info",
    { session_id: "custom_sess.42", reset: true },
    {},
  );
  assert.notEqual(siReset.session_id, "custom_sess.42");
  assert.equal(siReset.is_new, true);
  assert.equal(siReset.reset, true);

  // Reject reserved "ip-" session_id prefix
  const { result: badSessRes, sc: badSessSc } = await callSandboxTool(
    "sandbox_session_info",
    { session_id: "ip-127.0.0.1" },
    {},
  );
  assert.equal(badSessRes.isError, true);
  assert.equal(badSessSc.http_status, 400);

  // Calling a provider tool when MOCK_API is not bound returns clean structured 503 MCP tool error
  const { result: noBindRes, sc: noBindSc } = await callSandboxTool(
    "sandbox_duffel_search",
    { origin: "IST", destination: "LHR", departure_date: "2027-06-15" },
    {},
  );
  assert.equal(noBindRes.isError, true);
  assert.equal(noBindSc.synthetic, true);
  assert.equal(noBindSc.http_status, 503);
  assert.equal(noBindSc.error.code, "sandbox_binding_unavailable");
});

test("End-to-end tool calls across providers verify exact paths, headers, session persistence, real OCTO/Airalo recipes, and case-insensitive enums", async () => {
  const mockApi = createMockApiBinding();
  const env = { MOCK_API: mockApi };
  const sessionId = "sbx_e2e_session_01";

  // 1. DUFFEL: search -> book (instant) -> get -> cancel (2-step)
  const dfSearch = await callSandboxTool(
    "sandbox_duffel_search",
    {
      origin: "ist",
      destination: "lhr",
      departure_date: "2027-06-15",
      adults: 2,
      cabin_class: "BUSINESS",
      session_id: sessionId,
      seed: 42,
    },
    env,
  );
  assert.equal(dfSearch.result.isError, false);
  assert.equal(dfSearch.sc.provider, "duffel");
  assert.equal(dfSearch.sc.offers.length, 1);
  const offerId = dfSearch.sc.offers[0].offer_id;
  const searchCall = mockApi.calls.at(-1);
  assert.equal(searchCall.pathname, "/duffel/air/offer_requests");
  assert.equal(searchCall.headers["x-travelkit-auth-mode"], "permissive");
  assert.equal(searchCall.headers["x-travelkit-source"], "mcp-sandbox");
  assert.equal(searchCall.headers["x-travelkit-session"], sessionId);
  assert.equal(searchCall.headers["duffel-version"], "v2");
  assert.equal(searchCall.headers["x-travelkit-seed"], "42");
  assert.equal(searchCall.headers["x-travelkit-latency"], undefined);

  const dfBook = await callSandboxTool(
    "sandbox_duffel_book",
    { offer_id: offerId, session_id: sessionId },
    env,
  );
  assert.equal(dfBook.result.isError, false);
  assert.equal(dfBook.sc.order_id, "ord_tk_5001");
  assert.equal(dfBook.sc.booking_reference, "TK7X9Q");

  const dfGet = await callSandboxTool(
    "sandbox_duffel_manage",
    { action: "GET", order_id: dfBook.sc.order_id, session_id: sessionId },
    env,
  );
  assert.equal(dfGet.result.isError, false);

  const dfCancel = await callSandboxTool(
    "sandbox_duffel_manage",
    { action: "cancel", order_id: dfBook.sc.order_id, session_id: sessionId },
    env,
  );
  assert.equal(dfCancel.result.isError, false);
  assert.equal(dfCancel.sc.cancellation_id, "ore_tk_7001");
  assert.equal(mockApi.calls.at(-2).pathname, "/duffel/air/order_cancellations");
  assert.equal(mockApi.calls.at(-1).pathname, "/duffel/air/order_cancellations/ore_tk_7001/actions/confirm");

  // 2. EXPEDIA RAPID: search -> price_check -> book -> get -> cancel
  const erSearch = await callSandboxTool(
    "sandbox_hotel_search",
    { provider: "EXPEDIA-RAPID", checkin: "2027-06-15", checkout: "2027-06-18", session_id: sessionId },
    env,
  );
  assert.equal(erSearch.result.isError, false);
  const pcHref = erSearch.sc.results[0].price_check_href;
  assert.ok(pcHref.startsWith("/v3/properties/"));
  assert.equal(mockApi.calls.at(-1).headers["customer-ip"], "203.0.113.10");

  const erPc = await callSandboxTool(
    "sandbox_hotel_price_check",
    { provider: "expedia-rapid", price_check_href: pcHref, session_id: sessionId },
    env,
  );
  assert.equal(erPc.result.isError, false);
  assert.equal(erPc.sc.book_href, "/v3/itineraries?token=tk_er_bk_xyz");

  const erBook = await callSandboxTool(
    "sandbox_hotel_book",
    { provider: "expedia-rapid", book_href: erPc.sc.book_href, session_id: sessionId },
    env,
  );
  assert.equal(erBook.result.isError, false);
  assert.equal(erBook.sc.booking_id, "9000111122223");
  assert.equal(erBook.sc.retrieve_token, "tk_er_it_ret1");

  const erGet = await callSandboxTool(
    "sandbox_hotel_manage",
    {
      provider: "expedia-rapid",
      action: "get",
      booking_id: erBook.sc.booking_id,
      retrieve_token: erBook.sc.retrieve_token,
      session_id: sessionId,
    },
    env,
  );
  assert.equal(erGet.result.isError, false);

  const erCancel = await callSandboxTool(
    "sandbox_hotel_manage",
    {
      provider: "expedia-rapid",
      action: "cancel",
      booking_id: erBook.sc.booking_id,
      retrieve_token: erBook.sc.retrieve_token,
      session_id: sessionId,
    },
    env,
  );
  assert.equal(erCancel.result.isError, false);
  assert.equal(erCancel.sc.http_status, 204);

  // 3. BOOKING.COM: search -> price_check -> book -> get -> cancel
  const bkSearch = await callSandboxTool(
    "sandbox_hotel_search",
    { provider: "booking-com", checkin: "2027-06-15", checkout: "2027-06-18", session_id: sessionId },
    env,
  );
  assert.equal(bkSearch.result.isError, false);
  assert.equal(mockApi.calls.at(-1).headers["x-affiliate-id"], "900001");
  assert.equal(mockApi.calls.at(-1).pathname, "/booking-com/3.3/accommodations/search");

  const bkPc = await callSandboxTool(
    "sandbox_hotel_price_check",
    { provider: "booking-com", product_id: bkSearch.sc.results[0].product_id, session_id: sessionId },
    env,
  );
  assert.equal(bkPc.result.isError, false);
  assert.equal(bkPc.sc.order_token, "tk_bk_ord_tok1");

  const bkBook = await callSandboxTool(
    "sandbox_hotel_book",
    { provider: "booking-com", order_token: bkPc.sc.order_token, session_id: sessionId },
    env,
  );
  assert.equal(bkBook.result.isError, false);
  assert.equal(bkBook.sc.booking_id, "bk_ord_1234567890");

  const bkCancel = await callSandboxTool(
    "sandbox_hotel_manage",
    { provider: "booking-com", action: "cancel", booking_id: bkBook.sc.booking_id, session_id: sessionId },
    env,
  );
  assert.equal(bkCancel.result.isError, false);
  assert.equal(bkCancel.sc.status, "cancelled");

  // 4. HOTELBEDS: search -> price_check -> book -> get -> cancel (cancellationFlag=CANCELLATION)
  const hbSearch = await callSandboxTool(
    "sandbox_hotel_search",
    { provider: "hotelbeds", checkin: "2027-06-15", checkout: "2027-06-18", destination: "IST", session_id: sessionId },
    env,
  );
  assert.equal(hbSearch.result.isError, false);
  const hbPc = await callSandboxTool(
    "sandbox_hotel_price_check",
    { provider: "hotelbeds", rate_key: hbSearch.sc.results[0].rate_key, session_id: sessionId },
    env,
  );
  assert.equal(hbPc.result.isError, false);
  const hbBook = await callSandboxTool(
    "sandbox_hotel_book",
    { provider: "hotelbeds", rate_key: hbPc.sc.confirmed_rate_key, session_id: sessionId },
    env,
  );
  assert.equal(hbBook.result.isError, false);
  assert.equal(hbBook.sc.booking_id, "123-4567890");
  const hbCancel = await callSandboxTool(
    "sandbox_hotel_manage",
    { provider: "hotelbeds", action: "cancel", booking_id: hbBook.sc.booking_id, session_id: sessionId },
    env,
  );
  assert.equal(hbCancel.result.isError, false);
  assert.equal(mockApi.calls.at(-1).search, "?cancellationFlag=CANCELLATION");

  // 5. GETYOURGUIDE: search tours -> availability -> book (carts + bookings) -> get -> cancel
  const gygTours = await callSandboxTool("sandbox_activity_search", { query: "Istanbul", session_id: sessionId }, env);
  assert.equal(gygTours.result.isError, false);
  const gygAvail = await callSandboxTool(
    "sandbox_activity_search",
    { tour_id: 50001, date: "2027-06-15", session_id: sessionId },
    env,
  );
  assert.equal(gygAvail.result.isError, false);
  const gygBook = await callSandboxTool(
    "sandbox_activity_book_or_manage",
    {
      action: "book",
      tour_id: 50001,
      start_time: gygAvail.sc.availabilities[0].start_time,
      session_id: sessionId,
    },
    env,
  );
  assert.equal(gygBook.result.isError, false);
  assert.equal(gygBook.sc.booking_id, "GYG123456789");
  assert.equal(mockApi.calls.at(-2).pathname, "/getyourguide/1/carts");
  assert.equal(mockApi.calls.at(-1).pathname, "/getyourguide/1/bookings");

  const gygCancel = await callSandboxTool(
    "sandbox_activity_book_or_manage",
    { action: "cancel", booking_id: gygBook.sc.booking_id, session_id: sessionId },
    env,
  );
  assert.equal(gygCancel.result.isError, false);

  // 6. APALEO PMS: offers -> book -> get_reservation -> get_folio -> cancel
  const apOffers = await callSandboxTool(
    "sandbox_pms_offers",
    { property_id: "MUC", arrival: "2027-06-15", departure: "2027-06-17", session_id: sessionId },
    env,
  );
  assert.equal(apOffers.result.isError, false);
  const apBook = await callSandboxTool(
    "sandbox_pms_booking_and_folio",
    {
      action: "book",
      arrival: "2027-06-15",
      departure: "2027-06-17",
      rate_plan_id: apOffers.sc.offers[0].rate_plan_id,
      session_id: sessionId,
    },
    env,
  );
  assert.equal(apBook.result.isError, false);
  assert.equal(apBook.sc.reservation_id, "TK111222-1");
  assert.equal(apBook.sc.folio_id, "TK111222-1-1");

  const apFolio = await callSandboxTool(
    "sandbox_pms_booking_and_folio",
    { action: "get_folio", folio_id: apBook.sc.folio_id, session_id: sessionId },
    env,
  );
  assert.equal(apFolio.result.isError, false);
  assert.equal(apFolio.sc.status, "Open");

  const apCancel = await callSandboxTool(
    "sandbox_pms_booking_and_folio",
    { action: "cancel", reservation_id: apBook.sc.reservation_id, session_id: sessionId },
    env,
  );
  assert.equal(apCancel.result.isError, false);
  assert.equal(apCancel.sc.http_status, 204);

  // 7. AIRWALLEX VCC: issue -> simulate_charge -> get -> activate -> close
  const vccIssue = await callSandboxTool(
    "sandbox_vcc_issue",
    { amount: 500, currency: "EUR", single_use: true, session_id: sessionId },
    env,
  );
  assert.equal(vccIssue.result.isError, false);
  assert.equal(vccIssue.sc.card_id, "tk_vcc_abc12345");

  const vccCharge = await callSandboxTool(
    "sandbox_vcc_charge_or_manage",
    { action: "simulate_charge", card_id: vccIssue.sc.card_id, amount: 250, currency: "EUR", session_id: sessionId },
    env,
  );
  assert.equal(vccCharge.result.isError, false);
  assert.equal(vccCharge.sc.transaction_status, "APPROVED");
  assert.equal(vccCharge.sc.card_status, "CLOSED");

  const vccActivate = await callSandboxTool(
    "sandbox_vcc_charge_or_manage",
    { action: "activate", card_id: vccIssue.sc.card_id, session_id: sessionId },
    env,
  );
  assert.equal(vccActivate.result.isError, false);
  assert.equal(vccActivate.sc.card_status, "ACTIVE");

  // 8. RAIL EUROPE ERA: search -> book (prebook + confirm) -> get -> refund
  const railSearch = await callSandboxTool(
    "sandbox_rail_search",
    { origin: "FR:paris", destination: "GB:london", departure_date: "2027-06-15", session_id: sessionId },
    env,
  );
  assert.equal(railSearch.result.isError, false);
  assert.equal(mockApi.calls.at(-1).headers["x-point-of-sale"], "FR-DEMO");

  const railBook = await callSandboxTool(
    "sandbox_rail_book_or_manage",
    { action: "book", offer_location: railSearch.sc.offers[0].offer_location, session_id: sessionId },
    env,
  );
  assert.equal(railBook.result.isError, false);
  assert.equal(railBook.sc.booking_id, "tk_era_bk_1");
  assert.equal(railBook.sc.booking_status, "INVOICED");
  assert.equal(mockApi.calls.at(-2).pathname, "/rail-europe/bookings");
  assert.equal(mockApi.calls.at(-1).pathname, "/rail-europe/bookings/tk_era_bk_1/checkout/confirm");

  const railRefund = await callSandboxTool(
    "sandbox_rail_book_or_manage",
    { action: "refund", booking_id: railBook.sc.booking_id, session_id: sessionId },
    env,
  );
  assert.equal(railRefund.result.isError, false);
  assert.equal(railRefund.sc.booking_status, "REFUNDED");

  // 9. AVIS BUDGET: keyword locations -> vehicle search -> book -> get -> cancel
  const carLoc = await callSandboxTool("sandbox_car_search", { keyword: "London", session_id: sessionId }, env);
  assert.equal(carLoc.result.isError, false);
  assert.equal(carLoc.sc.mode, "locations");
  assert.equal(mockApi.calls.at(-1).headers["client_id"], "tk_abg_demo_client");

  const carSearch = await callSandboxTool(
    "sandbox_car_search",
    { pickup_location: "LHR", pickup_date: "2027-06-15", dropoff_date: "2027-06-18", session_id: sessionId },
    env,
  );
  assert.equal(carSearch.result.isError, false);
  assert.equal(carSearch.sc.mode, "vehicles");

  const carBook = await callSandboxTool(
    "sandbox_car_book_or_manage",
    { action: "book", rate_code: carSearch.sc.vehicles[0].rate_code, session_id: sessionId },
    env,
  );
  assert.equal(carBook.result.isError, false);
  assert.equal(carBook.sc.confirmation_number, "ABG12345678TR");

  const carCancel = await callSandboxTool(
    "sandbox_car_book_or_manage",
    { action: "cancel", confirmation_number: carBook.sc.confirmation_number, session_id: sessionId },
    env,
  );
  assert.equal(carCancel.result.isError, false);
  assert.equal(carCancel.sc.status, "Cancelled");
});

test("Simulated failure contracts (402/409/429/500/504), scenario aliases, and SSRF protection in sandbox_raw_request", async () => {
  const mockApi = createMockApiBinding();
  const env = { MOCK_API: mockApi };
  const sessionId = "sbx_err_sess";

  // 429 rate-limit includes retry_after
  const rlRes = await callSandboxTool(
    "sandbox_duffel_search",
    {
      origin: "IST",
      destination: "LHR",
      departure_date: "2027-06-15",
      scenario: "RATE-LIMIT",
      latency_ms: 0,
      session_id: sessionId,
    },
    env,
  );
  assert.equal(rlRes.result.isError, true);
  assert.equal(rlRes.sc.http_status, 429);
  assert.equal(rlRes.sc.ok, false);
  assert.equal(rlRes.sc.synthetic, true);
  assert.equal(rlRes.sc.retry_after, "15");
  assert.equal(mockApi.calls.at(-1).headers["x-travelkit-scenario"], "rate-limit");
  assert.equal(mockApi.calls.at(-1).headers["x-travelkit-latency"], "0");

  // Scenario aliases map cleanly to mock-core canonical names
  const srvErrRes = await callSandboxTool(
    "sandbox_duffel_search",
    { origin: "IST", destination: "LHR", departure_date: "2027-06-15", scenario: "server-error", session_id: sessionId },
    env,
  );
  assert.equal(srvErrRes.result.isError, true);
  assert.equal(srvErrRes.sc.http_status, 500);
  assert.equal(mockApi.calls.at(-1).headers["x-travelkit-scenario"], "upstream-500");

  const emptyAliasRes = await callSandboxTool(
    "sandbox_duffel_search",
    { origin: "IST", destination: "LHR", departure_date: "2027-06-15", scenario: "empty-results", session_id: sessionId },
    env,
  );
  assert.equal(emptyAliasRes.result.isError, false);
  assert.deepEqual(emptyAliasRes.sc.offers, []);
  assert.equal(mockApi.calls.at(-1).headers["x-travelkit-scenario"], "empty-result");

  // 409 sold-out on Booking.com price check
  const soldOutRes = await callSandboxTool(
    "sandbox_hotel_price_check",
    { provider: "booking-com", product_id: "1000101_blk", scenario: "sold-out", session_id: sessionId },
    env,
  );
  assert.equal(soldOutRes.result.isError, true);
  assert.equal(soldOutRes.sc.http_status, 409);

  // 402 payment failure via magic surname DECLINE on Hotelbeds
  const payFailRes = await callSandboxTool(
    "sandbox_hotel_book",
    {
      provider: "hotelbeds",
      rate_key: "rk_bookable_1",
      guest_family_name: "DECLINE",
      session_id: sessionId,
    },
    env,
  );
  assert.equal(payFailRes.result.isError, true);
  assert.equal(payFailRes.sc.http_status, 402);

  // sandbox_raw_request valid call succeeds
  const rawOk = await callSandboxTool(
    "sandbox_raw_request",
    { provider: "duffel", method: "GET", path: "/_endpoints", session_id: sessionId },
    env,
  );
  assert.equal(rawOk.result.isError, false);
  assert.equal(rawOk.sc.request_path, "/duffel/_endpoints");

  // SSRF and path traversal attempts are strictly rejected BEFORE calling MOCK_API
  const callsBeforeSsrf = mockApi.calls.length;
  const maliciousPaths = [
    "https://evil.example/steal",
    "//evil.example/steal",
    "/../hotelbeds/hotel-api/1.0/hotels",
    "/%2e%2e/hotelbeds/hotel-api/1.0/hotels",
    "/air/offers/..%2f..%2fadmin",
    "/air/offers@evil.example",
    "/air/offers\r\nX-Injected: 1",
    "relative/without/slash",
  ];
  for (const badPath of maliciousPaths) {
    const res = await callSandboxTool(
      "sandbox_raw_request",
      { provider: "duffel", method: "GET", path: badPath, session_id: sessionId },
      env,
    );
    assert.equal(res.result.isError, true, `Expected SSRF path to fail: ${badPath}`);
    assert.equal(res.sc.http_status, 400);
  }
  assert.equal(mockApi.calls.length, callsBeforeSsrf, "No outbound fetch may occur on SSRF rejection");
});

test("Privacy-first MCP_ANALYTICS writes 1 anonymous datapoint per non-OPTIONS request and leaks zero IP, session ID, or arguments", async () => {
  const mockApi = createMockApiBinding();
  const dataPoints = [];
  const env = {
    MOCK_API: mockApi,
    MCP_ANALYTICS: {
      writeDataPoint(point) {
        dataPoints.push(point);
      },
    },
  };

  // 1. OPTIONS must emit 0 data points
  const optRes = await handleRequest(new Request(`${BASE}/sandbox`, { method: "OPTIONS" }), env);
  assert.equal(optRes.status, 204);
  assert.equal(dataPoints.length, 0);

  // 2. POST /sandbox tools/call with sensitive IP, session ID, email, and client header
  const sensitiveIp = "198.51.100.77";
  const sensitiveSession = "sbx_private_session_xyz987";
  const sensitiveEmail = "alice.private@secret-corp.example";

  const sbxRes = await callSandboxTool(
    "sandbox_hotel_book",
    {
      provider: "hotelbeds",
      rate_key: "rk_secret_token_999",
      guest_given_name: "AliceSecret",
      guest_family_name: "DECLINE",
      guest_email: sensitiveEmail,
      session_id: sensitiveSession,
    },
    env,
    {
      "CF-Connecting-IP": sensitiveIp,
      "X-TravelKit-Client": "mcp-playground",
      "X-TravelKit-Session": sensitiveSession,
    },
  );
  assert.equal(sbxRes.result.isError, true);
  assert.equal(dataPoints.length, 1);
  assert.deepEqual(dataPoints[0].blobs, [
    "/sandbox",
    "tools/call",
    "sandbox_hotel_book",
    "tool_error",
    "mcp-playground",
    "hotelbeds",
  ]);
  assert.equal(dataPoints[0].doubles.length, 2);
  assert.equal(dataPoints[0].doubles[1], 200);
  assert.deepEqual(dataPoints[0].indexes, ["/sandbox"]);

  // 3. POST /mcp tools/call records unified endpoint without leaking arguments
  const mcpRes = await handleRequest(
    new Request(`${BASE}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "MCP-Protocol-Version": "2026-07-28",
        "Mcp-Method": "tools/call",
        "Mcp-Name": "airport_lookup",
        "CF-Connecting-IP": sensitiveIp,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          _meta: META,
          name: "airport_lookup",
          arguments: { query: "top-secret-search-query-42" },
        },
      }),
    }),
    env,
  );
  assert.equal(mcpRes.status, 200);
  assert.equal(dataPoints.length, 2);
  assert.deepEqual(dataPoints[1].blobs, [
    "/mcp",
    "tools/call",
    "airport_lookup",
    "ok",
    "sandbox-test-client",
    "",
  ]);
  assert.deepEqual(dataPoints[1].indexes, ["/mcp"]);

  // 4. Unknown 404 path with secret query/segments normalizes to "/other"
  const notFoundRes = await handleRequest(
    new Request(`${BASE}/secret-user-path-999?token=supersecret`, {
      method: "GET",
      headers: { "CF-Connecting-IP": sensitiveIp },
    }),
    env,
  );
  assert.equal(notFoundRes.status, 404);
  assert.equal(dataPoints.length, 3);
  assert.deepEqual(dataPoints[2].blobs, ["/other", "", "", "client_error", "unknown", ""]);
  assert.equal(dataPoints[2].doubles[1], 404);
  assert.deepEqual(dataPoints[2].indexes, ["/other"]);

  // 5. Rate-limited request records outcome="rate_limited" and httpStatus=429
  const rlRes = await handleRequest(
    new Request(`${BASE}/health`, { method: "GET", headers: { "CF-Connecting-IP": sensitiveIp } }),
    {
      ...env,
      MCP_IP_LIMITER: {
        async limit() {
          return { success: false };
        },
      },
    },
  );
  assert.equal(rlRes.status, 429);
  assert.equal(dataPoints.length, 4);
  assert.equal(dataPoints[3].blobs[3], "rate_limited");
  assert.equal(dataPoints[3].doubles[1], 429);

  // 6. Strict privacy audit across ALL emitted analytics points
  const serialized = JSON.stringify(dataPoints);
  for (const forbidden of [
    sensitiveIp,
    sensitiveSession,
    sensitiveEmail,
    "AliceSecret",
    "rk_secret_token_999",
    "top-secret-search-query-42",
    "secret-user-path-999",
    "supersecret",
  ]) {
    assert.ok(!serialized.includes(forbidden), `Analytics leaked sensitive string: ${forbidden}`);
  }

  // 7. Throwing analytics binding never fails the request
  const resilientRes = await handleRequest(new Request(`${BASE}/health`, { method: "GET" }), {
    MCP_ANALYTICS: {
      writeDataPoint() {
        throw new Error("simulated analytics outage");
      },
    },
  });
  assert.equal(resilientRes.status, 200);
});

test("/sandbox enforces MCP 2026-07-28 required headers and accepts valid Base64 Mcp-Name", async () => {
  // Missing Mcp-Method on modern 2026-07-28 /sandbox request -> 400 -32020
  const missingMethod = await postSandbox(
    {
      jsonrpc: "2.0",
      id: "sbx-h-1",
      method: "tools/list",
      params: { _meta: META },
    },
    {},
    { "Mcp-Method": undefined },
  );
  assert.equal(missingMethod.status, 400);
  assert.equal((await missingMethod.json()).error.code, -32020);

  // Missing Mcp-Name on modern tools/call -> 400 -32020
  const missingName = await postSandbox(
    {
      jsonrpc: "2.0",
      id: "sbx-h-2",
      method: "tools/call",
      params: { _meta: META, name: "sandbox_list_providers", arguments: {} },
    },
    {},
    { "Mcp-Name": undefined },
  );
  assert.equal(missingName.status, 400);
  assert.equal((await missingName.json()).error.code, -32020);

  // Valid Base64 Mcp-Name (sentinel =?base64?...?= and bare Base64) succeeds on /sandbox
  const encodedTool = Buffer.from("sandbox_list_providers", "utf8").toString("base64");
  for (const mcpName of [`=?base64?${encodedTool}?=`, encodedTool]) {
    const res = await postSandbox(
      {
        jsonrpc: "2.0",
        id: `sbx-b64-${mcpName}`,
        method: "tools/call",
        params: { _meta: META, name: "sandbox_list_providers", arguments: {} },
      },
      {},
      { "Mcp-Name": mcpName },
    );
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.result.isError, false);
    assert.equal(json.result.structuredContent.provider_count, 13);
  }
});
