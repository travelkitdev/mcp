# Data & Licence Note — `@travelkit/itinerary-mcp`

`@travelkit/itinerary-mcp` does **not** bundle the TravelKit catalog snapshot, airport coordinate
databases, or commercial IATA datasets.

It embeds only lightweight helper constants alongside its date/timezone validation and RFC 5545
`.ics` serialization logic (`src/data.ts` / `dist/data.js`):

- Default minimum connection time thresholds (`MCT_MINUTES`: 45m domestic, 90m international,
  180m same-metro airport transfer).
- A minimal helper map (`AIRPORT_REFS`) pairing major IATA airport codes with ISO 3166-1 alpha-2
  country codes and IATA metropolitan group codes solely to infer domestic vs. international
  connections and same-metro airport changes offline.

Underlying IATA airport/metro codes, ISO 3166-1 country codes, and IANA TZDB identifiers are
standardized public identifiers governed by their respective standards bodies and are not
proprietary or ODbL database redistributions.

## Licence
The entire `@travelkit/itinerary-mcp` package is licensed under the **MIT License** — see
[`LICENSE`](./LICENSE).
