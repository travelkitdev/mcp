# @travelkit/itinerary-mcp

Offline, read-only, zero-dependency MCP server and TypeScript library for validating multi-segment travel itineraries and exporting valid RFC 5545 `.ics` calendar files.

## Tools

| Tool | Read-Only | Description |
| --- | --- | --- |
| `validate_itinerary` | Yes | Validate flights, trains, hotels, transfers, and activities for chronological order, impossible overlaps, MCT warnings (`<45min` domestic, `<90min` international, `<180min` same-metro airport changes such as `LHR -> LGW` or `IST -> SAW`), and hotel check-in/check-out alignment. |
| `itinerary_to_ics` | Yes | Convert structured travel events into a valid RFC 5545 `.ics` string with CRLF endings, 75-octet folding, text escaping, deterministic UIDs, and UTC or IANA `TZID` timestamps backed by minimal `VTIMEZONE` components (computed from exact UTC offsets at the referenced event instants via `Intl.DateTimeFormat`, rather than full historical IANA `RRULE` transition tables). |

## Usage

### Local stdio (`npx`)

```json
{
  "mcpServers": {
    "travelkit-itinerary": {
      "command": "npx",
      "args": ["-y", "@travelkit/itinerary-mcp"]
    }
  }
}
```

### Remote Streamable HTTP

Endpoint: `https://mcp.travelkit.dev/itinerary`

## Documentation & Links

- Listing & docs: [travelkit.dev/mcp/travelkit-itinerary-mcp](https://travelkit.dev/mcp/travelkit-itinerary-mcp)
- Hosted MCP host: [mcp.travelkit.dev](https://mcp.travelkit.dev)
- Multi-MCP Config Generator: [travelkit.dev/tools/mcp-config](https://travelkit.dev/tools/mcp-config)
- Source repository: [github.com/travelkitdev/mcp](https://github.com/travelkitdev/mcp)

## License

MIT — see [`LICENSE`](LICENSE).
