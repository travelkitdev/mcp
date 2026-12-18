# @travelkit/codes-mcp

Offline, read-only, zero-dependency MCP server and TypeScript library for decoding 4-letter ACRISS / SIPP car rental codes and looking up standard travel industry codes.

## Tools

| Tool | Read-Only | Description |
| --- | --- | --- |
| `decode_acriss` | Yes | Decode any 4-letter ACRISS / SIPP car rental code (`ECMR`, `CDAR`, `SFAR`, `IFAE`, …) with per-position validation. |
| `lookup_travel_code` | Yes | Lookup IATA special meal codes (`VGML`, `KSML`, `MOML`, `GFML`), IATA SSR codes (`WCHR`, `PETC`, `UMNR`, `BSCT`), hotel board types (`RO`, `BB`, `HB`, `FB`, `AI`, `UAI`), cabin classes (`Y`, `W`, `J`, `F`), GDS hotel chains (`MC`, `HH`, `HI`, `HY`, `RT`, `IC`, `AR`), and major airlines (`TK`, `LH`, `BA`, `AF`, `EK`, `QR`, `SQ`, `DL`, `UA`, `AA`, `NH`, `JL`, …). |
| `list_code_systems` | Yes | List all supported code tables and entry counts. |

## Usage

### Local stdio (`npx`)

```json
{
  "mcpServers": {
    "travelkit-codes": {
      "command": "npx",
      "args": ["-y", "@travelkit/codes-mcp"]
    }
  }
}
```

### Remote Streamable HTTP

Endpoint: `https://mcp.travelkit.dev/codes`

## Documentation & Links

- Listing & docs: [travelkit.dev/mcp/travelkit-codes-mcp](https://travelkit.dev/mcp/travelkit-codes-mcp)
- Browser ACRISS & IATA Decoder: [travelkit.dev/tools/acriss-decoder](https://travelkit.dev/tools/acriss-decoder)
- Hosted MCP host: [mcp.travelkit.dev](https://mcp.travelkit.dev)
- Source repository: [github.com/travelkitdev/mcp](https://github.com/travelkitdev/mcp)

## Data Provenance & License

Embedded tables are compact, independently curated factual identifier subsets (ACRISS/SIPP matrix, well-known IATA/AIRIMP codes, hospitality board/cabin codes, and major GDS hotel chain & airline identifiers) with no commercial database redistribution. All brand names and standards marks belong to their respective owners. Code is MIT-licensed — see [`LICENSE`](LICENSE) and repository `LICENSE-DATA.md`.
