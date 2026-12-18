# @travelkit/remote-mcp-worker

Cloudflare Worker hosting TravelKit's 6 read-only, deterministic MCP servers over **Streamable HTTP** (`mcp.travelkit.dev`), with zero API keys and zero external network calls.

## Endpoints

| Path | Server Package | Tools & Capabilities |
| --- | --- | --- |
| `GET /` | Landing Page / Discovery | HTML landing page for browsers (`Accept: text/html`) or JSON discovery manifest |
| `GET /health` · `GET /index.json` | Health & Manifest | Always JSON discovery & health index (`unifiedEndpoint` + 6 modular `endpoints`) |
| `GET /.well-known/mcp/server-card.json` | MCP Server Card | Well-known discovery document listing the unified `/mcp` endpoint and all 6 modular endpoints |
| `GET /.well-known/openai-apps-challenge` | OpenAI Domain Verification | Serves `env.OPENAI_APPS_CHALLENGE` as `text/plain` when set (`404` otherwise) |
| `GET /llms.txt` | LLM Discovery | Plain-text guide for AI agents and crawlers |
| `POST /mcp` | `travelkit-mcp` (Unified) | All 18 tools across the 6 servers + 50 skill `resources/*` and `prompts/*` behind a single URL |
| `POST /catalog` | `@travelkit/catalog` | `catalog_search`, `catalog_list`, `catalog_get`, `catalog_info` |
| `POST /airports` | `@travelkit/airports-mcp` | `airport_lookup`, `airport_distance`, `airports_nearby` |
| `POST /codes` | `@travelkit/codes-mcp` | `decode_acriss`, `lookup_travel_code`, `list_code_systems` |
| `POST /passenger-rights` | `@travelkit/passenger-rights-mcp` | `evaluate_eu261`, `evaluate_shy_yolcu`, `passenger_rights_summary` |
| `POST /itinerary` | `@travelkit/itinerary-mcp` | `validate_itinerary`, `itinerary_to_ics` |
| `POST /skills` | `@travelkit/skills-mcp` | `skills_search`, `skills_get`, `skills_list_packs`, `resources/*` (`travelkit://skills/{slug}` & `references/{file}`), `prompts/*` |

## Build, Test & Deploy

```bash
pnpm --filter @travelkit/remote-mcp-worker build
pnpm --filter @travelkit/remote-mcp-worker test
pnpm exec wrangler deploy --config workers/remote-mcp/wrangler.jsonc
```
