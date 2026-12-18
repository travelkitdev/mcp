# Changelog

All notable changes to `travelkitdev/mcp` (the 6 first-party `@travelkit/*` MCP server packages and `travelkit-remote-mcp` Worker) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.1.0] - 2026-12-15

### Added
- 6 zero-dependency, read-only travel MCP servers supporting MCP `2026-07-28` (`server/discover`, per-request `_meta`) and legacy `2025-11-25` / `2025-06-18` / `2025-03-26` / `2024-11-05`:
  - `@travelkit/catalog` (`dev.travelkit/catalog`)
  - `@travelkit/airports-mcp` (`dev.travelkit/airports-mcp`)
  - `@travelkit/codes-mcp` (`dev.travelkit/codes-mcp`)
  - `@travelkit/passenger-rights-mcp` (`dev.travelkit/passenger-rights-mcp`)
  - `@travelkit/itinerary-mcp` (`dev.travelkit/itinerary-mcp`)
  - `@travelkit/skills-mcp` (`dev.travelkit/skills-mcp`) — tools (`skills_search`, `skills_get`, `skills_list_packs`), resources (`travelkit://skills/<slug>`), and prompts
- Remote Streamable HTTP Cloudflare Worker (`workers/remote-mcp`) hosting both a unified `POST /mcp` endpoint (all 18 tools + 50 skill resources & prompts behind one URL) and all 6 modular server endpoints (`/catalog`, `/airports`, `/codes`, `/passenger-rights`, `/itinerary`, `/skills`), with Cloudflare Rate Limiting bindings, `MCP-Protocol-Version` response headers, `/.well-known/mcp/server-card.json`, and optional `OPENAI_APPS_CHALLENGE` support at `/.well-known/openai-apps-challenge`.
