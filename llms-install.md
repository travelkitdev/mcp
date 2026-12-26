# Installing TravelKit.dev MCP Servers (Agent Setup Guide)

This file provides concise, deterministic installation instructions for autonomous AI coding agents (Cline, Cursor, Claude Code, Codex, Gemini CLI, VS Code, Windsurf).

## Key Facts

- **Authentication:** None required (`zero API keys`, `zero OAuth`).
- **Transport:** Streamable HTTP (`MCP 2026-07-28` stateless + legacy `2025-11-25`..`2024-11-05`) or offline local `stdio` via Node.js `>= 22`.
- **Official Website:** https://travelkit.dev (independent open-source developer hub — not a booking broker or OTA).

## Recommended: Unified Read-Only Remote Endpoint

Connect a single Streamable HTTP URL exposing all **18 read-only tools** and **50 MIT travel agent skills** (`resources/*` & `prompts/*`):

- Endpoint URL: `https://mcp.travelkit.dev/mcp`

### Generic MCP JSON (`mcp.json` / `.cursor/mcp.json` / Cline)

```json
{
  "mcpServers": {
    "travelkit": {
      "url": "https://mcp.travelkit.dev/mcp"
    }
  }
}
```

### Claude Code CLI

```bash
claude mcp add --transport http travelkit https://mcp.travelkit.dev/mcp
```

### VS Code (`.vscode/mcp.json`)

```json
{
  "servers": {
    "travelkit": {
      "type": "http",
      "url": "https://mcp.travelkit.dev/mcp"
    }
  }
}
```

### OpenAI Codex (`~/.codex/config.toml`)

```toml
[mcp_servers.travelkit]
url = "https://mcp.travelkit.dev/mcp"
```

## Optional: Modular Read-Only Endpoints (Lower Context Window)

Use individual modules (2–4 tools each) in production pipelines:

- `https://mcp.travelkit.dev/catalog` (4 tools — `@travelkit/catalog`)
- `https://mcp.travelkit.dev/airports` (3 tools — `@travelkit/airports-mcp`)
- `https://mcp.travelkit.dev/codes` (3 tools — `@travelkit/codes-mcp`)
- `https://mcp.travelkit.dev/passenger-rights` (3 tools — `@travelkit/passenger-rights-mcp`)
- `https://mcp.travelkit.dev/itinerary` (2 tools — `@travelkit/itinerary-mcp`)
- `https://mcp.travelkit.dev/skills` (3 tools + 50 skill resources & prompts — `@travelkit/skills-mcp`)

## Optional: Stateful Synthetic Booking Sandbox (`readOnly: false`)

Connect only when testing synthetic booking lifecycles against `mock.travelkit.dev` (20 stateful tools across all 13 mock providers; **100% synthetic data, no real bookings or payments**):

- Endpoint URL: `https://mcp.travelkit.dev/sandbox`

## Offline Local `stdio` Execution (Node.js >= 22)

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

## Verify Connection

Send a JSON-RPC `tools/list` or call `airport_distance` with `{"from": "IST", "to": "LHR"}` — expected distance is `2488.3 km`.
