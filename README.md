# TravelKit.dev MCP Servers

[![Listed on TravelKit.dev](https://travelkit.dev/badges/mcp/travelkit-mcp.svg)](https://travelkit.dev/mcp/travelkit-mcp)
[![Glama MCP Server](https://glama.ai/mcp/servers/travelkitdev/mcp/badges/score.svg)](https://glama.ai/mcp/servers/travelkitdev/mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-0f766e.svg)](./LICENSE)
[![Node.js >= 22](https://img.shields.io/badge/Node.js-%3E%3D22-339933.svg)](https://nodejs.org/)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-travelkitdev-mcp-8aa9e1f1/badge.svg)](https://www.tensorblock.co/mcp/servers/github-travelkitdev-mcp-8aa9e1f1)


Open-source travel integration hub & deterministic **Model Context Protocol (MCP)** servers maintained by **[TravelKit.dev](https://travelkit.dev)** — **not a booking broker or OTA**.

All **6 read-only first-party servers** require **zero API keys**, make **zero outbound network requests**, and support dual-era MCP JSON-RPC (**`2026-07-28`** stateless + legacy **`2025-11-25`..`2024-11-05`** `initialize` handshake). The Cloudflare Worker also hosts a clearly separated **7th endpoint**, **`POST /sandbox`** (20 stateful synthetic booking & failure-simulation tools across all 13 `mock.travelkit.dev` travel APIs, `readOnly: false`, synthetic data only).

### 10-Second Quick Start (Zero API Key)

```bash
# Connect all 18 read-only travel tools + 50 MIT skills in Claude Code:
claude mcp add --transport http travelkit https://mcp.travelkit.dev/mcp

# Or test directly in your browser (zero install):
# https://travelkit.dev/tools/mcp-playground
```

Example call (`airport_distance` between `IST` and `LHR` — `structuredContent` output):
```json
{
  "from": { "iata": "IST", "icao": "LTFM", "name": "Istanbul Airport", "city": "Istanbul", "country": "TR", "countryName": "Türkiye", "lat": 41.2753, "lon": 28.7519, "tz": "Europe/Istanbul", "metro": "IST" },
  "to": { "iata": "LHR", "icao": "EGLL", "name": "London Heathrow Airport", "city": "London", "country": "GB", "countryName": "United Kingdom", "lat": 51.47, "lon": -0.4543, "tz": "Europe/London", "metro": "LON" },
  "distanceKm": 2488.3,
  "distanceNm": 1343.6,
  "distanceMiles": 1546.1,
  "estimatedFlightMinutes": 208,
  "estimatedFlightDuration": "3h 28m",
  "eu261Band": "1500-3500km"
}
```

> **Runtime requirement for local stdio / development:** **Node.js `>= 22.0.0`** (zero local runtime needed when connecting to the hosted Streamable HTTP endpoints at `https://mcp.travelkit.dev`).

### Official Directory & Glama Listings (`dev.travelkit/*`)

- **Glama MCP Server (Source):** https://glama.ai/mcp/servers/travelkitdev/mcp
- **Glama Remote Connectors:** [Unified `/mcp`](https://glama.ai/mcp/connectors/dev.travelkit/travelkit-mcp) · [Sandbox `/sandbox`](https://glama.ai/mcp/connectors/dev.travelkit/sandbox-mcp) · [`/catalog`](https://glama.ai/mcp/connectors/dev.travelkit/catalog) · [`/airports`](https://glama.ai/mcp/connectors/dev.travelkit/airports-mcp) · [`/codes`](https://glama.ai/mcp/connectors/dev.travelkit/codes-mcp) · [`/passenger-rights`](https://glama.ai/mcp/connectors/dev.travelkit/passenger-rights-mcp) · [`/itinerary`](https://glama.ai/mcp/connectors/dev.travelkit/itinerary-mcp) · [`/skills`](https://glama.ai/mcp/connectors/dev.travelkit/skills-mcp)

---

## First-Party Servers (6)

| Server | Package | CLI Binary | Remote Endpoint | Tools & Capabilities | Description |
| --- | --- | --- | --- | --- | --- |
| [`servers/catalog`](./servers/catalog/) | `@travelkit/catalog` | `travelkit-catalog-mcp` | `https://mcp.travelkit.dev/catalog` | `catalog_search`, `catalog_list`, `catalog_get`, `catalog_info` | Offline, read-only MCP server & TypeScript SDK over a dated snapshot of the TravelKit catalog (MCP servers, travel APIs, agent skills, providers). |
| [`servers/airports`](./servers/airports/) | `@travelkit/airports-mcp` | `travelkit-airports-mcp` | `https://mcp.travelkit.dev/airports` | `airport_lookup`, `airport_distance`, `airports_nearby` | Global airport lookup (IATA/ICAO/metro/city), Haversine great-circle distance, EU261 bands, and nearby airport search. |
| [`servers/codes`](./servers/codes/) | `@travelkit/codes-mcp` | `travelkit-codes-mcp` | `https://mcp.travelkit.dev/codes` | `decode_acriss`, `lookup_travel_code`, `list_code_systems` | 4-letter ACRISS/SIPP car rental decoder plus IATA special meals, IATA SSR codes, hotel board types, cabin classes, GDS hotel chains, and major airlines. |
| [`servers/passenger-rights`](./servers/passenger-rights/) | `@travelkit/passenger-rights-mcp` | `travelkit-passenger-rights-mcp` | `https://mcp.travelkit.dev/passenger-rights` | `evaluate_eu261`, `evaluate_shy_yolcu`, `passenger_rights_summary` | Deterministic EU261, UK261, and Turkey SHY-YOLCU eligibility/compensation calculators plus 4-regime comparison (incl. US DOT). |
| [`servers/itinerary`](./servers/itinerary/) | `@travelkit/itinerary-mcp` | `travelkit-itinerary-mcp` | `https://mcp.travelkit.dev/itinerary` | `validate_itinerary`, `itinerary_to_ics` | Multi-segment itinerary validator (chronology, overlaps, MCT, same-metro transfers, hotel alignment) and RFC 5545 `.ics` calendar exporter. |
| [`servers/skills`](./servers/skills/) | `@travelkit/skills-mcp` | `travelkit-skills-mcp` | `https://mcp.travelkit.dev/skills` | `skills_search`, `skills_get`, `skills_list_packs`, `resources/*` (`travelkit://skills/<slug>`), `prompts/*` | All 50 first-party TravelKit travel agent skills (`SKILL.md`) and 8 curated skill packs exposed as MCP tools, Markdown resources, and prompts. |

## Remote Streamable HTTP Worker

[`workers/remote-mcp`](./workers/remote-mcp/) (`@travelkit/remote-mcp-worker`) hosts all 6 read-only servers on Cloudflare Workers at `https://mcp.travelkit.dev`, both as a **single unified endpoint** (`POST /mcp`) and as **6 modular per-server endpoints**, plus the dedicated **stateful synthetic booking sandbox** (`POST /sandbox`):

- `POST https://mcp.travelkit.dev/mcp` — **Unified read-only endpoint (Recommended for IDEs, Claude/ChatGPT Connectors & exploration):** all 18 read-only tools + 50 skill `resources/*` & `prompts/*` behind one keyless URL
- `POST https://mcp.travelkit.dev/sandbox` — **Stateful Synthetic Booking Sandbox (`readOnly: false`, synthetic only):** 20 booking, retrieval, cancellation & failure-simulation tools across all 13 `mock.travelkit.dev` travel APIs
- `GET https://mcp.travelkit.dev/` — HTML landing page (browser) or JSON discovery index
- `GET https://mcp.travelkit.dev/health` — Slim operational health JSON (`status`, `version`, `unifiedEndpoint`, `serverCount`, `toolCount`, `sandboxEndpoint`, `sandboxToolCount`)
- `GET https://mcp.travelkit.dev/index.json` — Full JSON discovery index (`unifiedEndpoint`, `sandboxEndpoint`, 6 modular `endpoints`, `rateLimit`, `usageGuidance`, `selfHost`)
- `GET https://mcp.travelkit.dev/.well-known/mcp/server-card.json` — Well-known MCP Server Card
- `GET https://mcp.travelkit.dev/.well-known/openai-apps-challenge` — Optional OpenAI ChatGPT Apps domain verification token (served when `OPENAI_APPS_CHALLENGE` Worker secret is configured; `404` otherwise)
- `GET https://mcp.travelkit.dev/llms.txt` — LLM discovery guide
- `GET https://mcp.travelkit.dev/favicon.ico` & `/favicon.svg` — TravelKit brand favicons
- **Modular per-server endpoints (2–4 tools each — lower context-window overhead for production agents):**
  - `POST https://mcp.travelkit.dev/catalog`
  - `POST https://mcp.travelkit.dev/airports`
  - `POST https://mcp.travelkit.dev/codes`
  - `POST https://mcp.travelkit.dev/passenger-rights`
  - `POST https://mcp.travelkit.dev/itinerary`
  - `POST https://mcp.travelkit.dev/skills`

### Unified vs. Modular Context-Window Guidance

- **Use Unified `/mcp` (18 tools + 50 skills)** for IDE workflows (Cursor, VS Code, Claude Code, Codex), Claude/ChatGPT Connectors, and general travel prototyping where connecting a single URL is most convenient.
- **Use Modular endpoints (2–4 tools each)** for production AI agents and latency/token-sensitive pipelines so the model only loads the tool schemas it actually needs.

### Rate Limits & Self-Hosting

- **Hosted fair-use limits (`mcp.travelkit.dev`):** `180 requests/minute per IP` (IPv6 normalized to `/64`), `256 KiB` maximum JSON-RPC request body size, and strict `Content-Type: application/json`.
- **Self-hosting (zero rate limits, Node.js `>= 22.0.0`):** Run any server locally over stdio via `npx -y @travelkit/<package>` (e.g. `npx -y @travelkit/airports-mcp`) or deploy [`workers/remote-mcp`](./workers/remote-mcp/) directly to your own Cloudflare Workers account with `pnpm run deploy:worker`.

---

## Connecting from AI Clients

### Claude Code

**Option A — Install as a single unified Claude Code plugin (`.claude-plugin/` + `.mcp.json` → `https://mcp.travelkit.dev/mcp`):**

```text
/plugin marketplace add travelkitdev/mcp
/plugin install travelkit-mcp@travelkitdev-mcp
```

**Option B — Add the unified endpoint (or individual modular servers) via the Claude Code CLI:**

```bash
# Single unified server (all 18 tools + 50 skills):
claude mcp add --transport http travelkit https://mcp.travelkit.dev/mcp

# Or pick individual modular endpoints for minimal tool context:
claude mcp add --transport http travelkit-catalog https://mcp.travelkit.dev/catalog
claude mcp add --transport http travelkit-airports https://mcp.travelkit.dev/airports
claude mcp add --transport http travelkit-codes https://mcp.travelkit.dev/codes
claude mcp add --transport http travelkit-passenger-rights https://mcp.travelkit.dev/passenger-rights
claude mcp add --transport http travelkit-itinerary https://mcp.travelkit.dev/itinerary
claude mcp add --transport http travelkit-skills https://mcp.travelkit.dev/skills
```

### Claude Desktop & Claude Connectors

**Remote Streamable HTTP (Claude Connectors — zero install, no auth required):**

Open **Settings → Connectors → Add custom connector** with authentication set to **None**:

- **All-in-one (recommended):** `https://mcp.travelkit.dev/mcp` (18 tools + 50 skill resources & prompts)
- **Or individual modular endpoints:** `/catalog`, `/airports`, `/codes`, `/passenger-rights`, `/itinerary`, `/skills`

**Local stdio via `npx` (`claude_desktop_config.json`, Cursor, VS Code):**

```json
{
  "mcpServers": {
    "travelkit-catalog": {
      "command": "npx",
      "args": ["-y", "@travelkit/catalog"]
    },
    "travelkit-airports": {
      "command": "npx",
      "args": ["-y", "@travelkit/airports-mcp"]
    },
    "travelkit-codes": {
      "command": "npx",
      "args": ["-y", "@travelkit/codes-mcp"]
    },
    "travelkit-passenger-rights": {
      "command": "npx",
      "args": ["-y", "@travelkit/passenger-rights-mcp"]
    },
    "travelkit-itinerary": {
      "command": "npx",
      "args": ["-y", "@travelkit/itinerary-mcp"]
    },
    "travelkit-skills": {
      "command": "npx",
      "args": ["-y", "@travelkit/skills-mcp"]
    }
  }
}
```

To run a local checkout instead of `npx`, replace `"command": "npx"` with `"command": "node"` and pass the **absolute path** to `servers/<name>/dist/bin.js` (for example `/path/to/mcp/servers/airports/dist/bin.js`).

### ChatGPT Connectors & OpenAI Codex

OpenAI retired legacy `ai-plugin.json` ChatGPT plugins in favor of standard MCP over Streamable HTTP.

**ChatGPT Connectors (Web & Desktop):**

1. Open **Settings → Connectors** (enable Developer Mode / Custom Connectors if required by your workspace).
2. Add a custom MCP connector pointing to the unified endpoint (or any modular endpoint):
   - **Unified (recommended):** `https://mcp.travelkit.dev/mcp`
   - **Modular:** `https://mcp.travelkit.dev/{catalog,airports,codes,passenger-rights,itinerary,skills}`
3. Set authentication to **No authentication** (all TravelKit endpoints are read-only and keyless).

**OpenAI Codex / Portable Agent Plugins:**

This repository ships [`.codex-plugin/plugin.json`](./.codex-plugin/plugin.json) and [`mcp.json`](./mcp.json) pointing to the unified `https://mcp.travelkit.dev/mcp` endpoint (`streamable-http`), alongside [`.mcp.json`](./.mcp.json) for Claude Code (copy or symlink its `mcpServers` block into `.cursor/mcp.json` for Cursor).

### Glama.ai & Official MCP Registry Discovery

- **Glama.ai ownership manifest:** [`glama.json`](./glama.json)
- **Official MCP Registry manifests:** All **8** first-party manifests target `https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json` — the unified `dev.travelkit/travelkit-mcp` manifest ([`workers/remote-mcp/server.json`](./workers/remote-mcp/server.json)), the stateful sandbox `dev.travelkit/sandbox-mcp` manifest ([`workers/remote-mcp/sandbox.server.json`](./workers/remote-mcp/sandbox.server.json)), plus the 6 modular package manifests (`servers/*/server.json`), with description length, npm `mcpName`, package/remote targets, and version parity checked in CI.
- **Well-known Server Card:** [`https://mcp.travelkit.dev/.well-known/mcp/server-card.json`](https://mcp.travelkit.dev/.well-known/mcp/server-card.json)

---

## Development Quick Start

```bash
pnpm install
pnpm build
pnpm typecheck
pnpm test
pnpm test:workerd
```

To regenerate `servers/skills/src/data.generated.ts` from a sibling checkout of `travelkitdev/skills`:

```bash
pnpm sync:skills
```

---

## Ecosystem

- **Directory & API Reference:** https://travelkit.dev/mcp
- **Contract-Shaped Mock API Sandboxes (MIT):** [`travelkitdev/mock`](https://github.com/travelkitdev/mock) (`https://travelkit.dev/mock`)
- **Agent Skills (MIT):** [`travelkitdev/skills`](https://github.com/travelkitdev/skills)
- **Examples, Schemas & Datasets (MIT / CC BY 4.0):** [`travelkitdev/examples`](https://github.com/travelkitdev/examples)
- **Catalog Docs & Methodology:** https://travelkit.dev/docs
- **Submissions & Corrections:** [`travelkitdev/community`](https://github.com/travelkitdev/community)

## License

- Server & worker source code (plus all 50 bundled first-party skills and 8 packs in `@travelkit/skills-mcp`): **MIT** ([`LICENSE`](./LICENSE))
- Embedded `@travelkit/catalog` data snapshot & reference compilations: **CC BY 4.0** ([`LICENSE-DATA.md`](./LICENSE-DATA.md))
