# @travelkit/passenger-rights-mcp

Offline, read-only, zero-dependency MCP server and TypeScript library for deterministic air passenger rights eligibility and compensation calculations.

## Tools

| Tool | Read-Only | Description |
| --- | --- | --- |
| `evaluate_eu261` | Yes | Deterministic EU261 (EC 261/2004) and UK261 (SI 2019/278) calculator with statutory tiers (`€250`/`€400`/`€600` or `£220`/`£350`/`£520`), 50% rerouting reductions, duty-of-care triggers, legal citation, and disclaimer. |
| `evaluate_shy_yolcu` | Yes | Deterministic Turkey SHY-YOLCU calculator (`€100` domestic; `€250`/`€400`/`€600` international in TRY equivalent at TCMB rate). |
| `passenger_rights_summary` | Yes | Side-by-side comparison of `EU261`, `UK261`, `TR-SHY-YOLCU`, and `US-DOT`. |

> **Scope note (`evaluate_eu261`):** Pass `operatingCarrierRegion: "eu"` for carriers licensed in the **EU-27, EEA (`IS`, `LI`, `NO`), or Switzerland (`CH`)** — all are treated as Community/EU261-covered carriers under Regulation (EC) No 261/2004. EU261 territorial coverage also includes the French outermost regions (`RE`, `GP`, `MQ`, `GF`, `YT`, `MF`) under TFEU Art. 355(1).
>
> All outputs are informational estimates and not legal advice.

## Usage

### Local stdio (`npx`)

```json
{
  "mcpServers": {
    "travelkit-passenger-rights": {
      "command": "npx",
      "args": ["-y", "@travelkit/passenger-rights-mcp"]
    }
  }
}
```

### Remote Streamable HTTP

Endpoint: `https://mcp.travelkit.dev/passenger-rights`

## Documentation & Links

- Listing & docs: [travelkit.dev/mcp/travelkit-passenger-rights-mcp](https://travelkit.dev/mcp/travelkit-passenger-rights-mcp)
- Browser EU261 / SHY-YOLCU Calculator: [travelkit.dev/tools/passenger-rights](https://travelkit.dev/tools/passenger-rights)
- Hosted MCP host: [mcp.travelkit.dev](https://mcp.travelkit.dev)
- Source repository: [github.com/travelkitdev/mcp](https://github.com/travelkitdev/mcp)

## Data Provenance & License

Code is MIT-licensed (see [`LICENSE`](LICENSE)); embedded regulatory tables and curated reference data are licensed under **CC BY 4.0** (see [`LICENSE-DATA.md`](LICENSE-DATA.md)). Package SPDX expression: `(MIT AND CC-BY-4.0)`.
