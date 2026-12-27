# Data Licence & Provenance

## Catalog Snapshot (`@travelkit/catalog`)
The embedded catalog snapshot in `servers/catalog/data/catalog.json` is TravelKit catalog data, licensed under the **Creative Commons Attribution 4.0 International** license (CC BY 4.0).

- Summary: https://creativecommons.org/licenses/by/4.0/
- Legal code: https://creativecommons.org/licenses/by/4.0/legalcode

Attribution: `"TravelKit (https://travelkit.dev), CC BY 4.0"`.

## Embedded Reference Tables (`(MIT AND CC-BY-4.0)` Packages)
The compact reference tables embedded in the following dual-licensed MCP servers are independently curated factual subsets maintained by TravelKit. Where creative compilation, schema, or written descriptions exist, TravelKit licenses its compilation and descriptions under **CC BY 4.0** (matching each package's `package.json` SPDX expression `(MIT AND CC-BY-4.0)`):

- **`@travelkit/airports-mcp`**: 206 major global and regional commercial airports and 27 IATA metropolitan area groups with IATA/ICAO codes, approximate WGS84 decimal coordinates (rounded to 4 decimals from public-domain aeronautical / OurAirports-compatible sources), canonical IANA TZDB timezone identifiers, and EU261 country-code coverage.
- **`@travelkit/codes-mcp`**: Compact factual identifier subsets covering the ACRISS/SIPP 4-position car rental matrix, well-known IATA/AIRIMP special meal and SSR codes, hotel board/meal plan codes, airline cabin class codes, GDS 2-letter hotel chain codes, and major IATA 2-letter airline identifiers.
- **`@travelkit/passenger-rights-mcp`**: Statutory threshold summaries and jurisdiction country-code sets derived from official public regulatory publications: EU Regulation (EC) No 261/2004 (including TFEU Art. 355(1) outermost regions), UK SI 2019/278 (UK261), Turkish SHGM SHY-YOLCU (Official Gazette No. 28131 & No. 32748, 10 Dec 2024), and US DOT 14 CFR Parts 250, 259 & 260.

## Pure MIT-Licensed Packages (`MIT`)
The following packages contain no CC BY 4.0 catalog snapshot or third-party-derived reference tables and are licensed solely under the **MIT License** (matching their `package.json` `"license": "MIT"`):

- **`@travelkit/itinerary-mcp`**: Pure TypeScript date/timezone validation, RFC 5545 `.ics` generation, and lightweight built-in connection-time helper constants.
- **`@travelkit/skills-mcp`**: Bundles all 50 first-party TravelKit `SKILL.md` instruction files, their supporting `references/*.md` files, and 8 curated pack definitions generated from [`travelkitdev/skills`](https://github.com/travelkitdev/skills) — all original first-party MIT-licensed works (see [`servers/skills/LICENSE-DATA.md`](./servers/skills/LICENSE-DATA.md)).

## Standard Identifiers & Factual Data
CC BY 4.0 applies to TravelKit's compilation, schema, structure, and written descriptions. Underlying standardized industry codes and factual identifiers — including IATA/ICAO airport and airline codes, ISO 3166-1 country codes, IANA TZDB timezone identifiers, IATA/AIRIMP meal and SSR codes, ACRISS/SIPP car rental codes, and GDS hotel chain, board, and cabin codes — remain public facts and standard identifiers governed by their respective standards bodies. TravelKit claims no ownership over those standards and does not redistribute proprietary, member-gated, or ODbL databases (such as OpenFlights or commercial IATA/GDS feeds). Underlying statutory texts remain public legislation.

## Code Licence & Trademarks
Source code for all MCP servers and the remote Cloudflare Worker in this repository is licensed under the **MIT License** — see [`LICENSE`](./LICENSE). Provider names, airlines, hotel brands, and standards organizations remain trademarks of their respective owners and are used solely for factual identification; TravelKit is not affiliated with or endorsed by any listed organization.
