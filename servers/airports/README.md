# @travelkit/airports-mcp

Offline, read-only, zero-dependency MCP server and TypeScript library for global airport lookup, great-circle distance calculation, EU261 distance bands, and nearby airport search.

## Tools

| Tool | Read-Only | Description |
| --- | --- | --- |
| `airport_lookup` | Yes | Lookup by IATA (3-letter), ICAO (4-letter), metro area code (`LON`, `NYC`, `IST`, `TYO`, `PAR`, …), or search by city/country name. |
| `airport_distance` | Yes | Calculate Haversine great-circle distance (km, nm, miles), rough flight duration estimate, and EU261 distance band (`<=1500km`, `1500-3500km`, `intra-eu>1500km` for >3500 km intra-EU/EEA/CH flights under EC 261/2004 Art. 7(1)(b), or `>3500km`). |
| `airports_nearby` | Yes | Find nearest bundled major airports to a WGS84 `lat`/`lon` within `radiusKm` (default `250`). |

## Usage

### Local stdio (`npx`)

```json
{
  "mcpServers": {
    "travelkit-airports": {
      "command": "npx",
      "args": ["-y", "@travelkit/airports-mcp"]
    }
  }
}
```

### Remote Streamable HTTP

Endpoint: `https://mcp.travelkit.dev/airports`

## Documentation & Links

- Listing & docs: [travelkit.dev/mcp/travelkit-airports-mcp](https://travelkit.dev/mcp/travelkit-airports-mcp)
- Hosted MCP host: [mcp.travelkit.dev](https://mcp.travelkit.dev)
- Multi-MCP Config Generator: [travelkit.dev/tools/mcp-config](https://travelkit.dev/tools/mcp-config)
- Source repository: [github.com/travelkitdev/mcp](https://github.com/travelkitdev/mcp)

## Data Provenance & License

Airport identifiers and WGS84 coordinates (206 major global & regional airports, 27 metro areas) are curated factual reference data derived from public-domain aeronautical / OurAirports-compatible sources and IANA TZDB (not ODbL OpenFlights). Code is MIT-licensed — see [`LICENSE`](LICENSE) and repository `LICENSE-DATA.md`.
