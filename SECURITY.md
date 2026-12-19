# Security Policy

This repository follows the organization-wide [TravelKit Security Policy](https://github.com/travelkitdev/.github/blob/main/SECURITY.md).

## Reporting a Vulnerability

Please do **not** open a public GitHub issue for suspected security vulnerabilities (such as JSON-RPC parsing bugs, DoS vectors, CRLF/injection issues in `.ics` export, or header/CORS handling bugs on `mcp.travelkit.dev`). Report them privately to **security@travelkit.dev** or via GitHub Security Advisories on this repository.

## Security Guarantees

All 6 first-party MCP servers in this repository — and all **7** hosted Streamable HTTP endpoints on `mcp.travelkit.dev` (unified `/mcp` plus the 6 modular endpoints `/catalog`, `/airports`, `/codes`, `/passenger-rights`, `/itinerary`, and `/skills`) — are strictly **read-only**, deterministic, zero-dependency packages that make no outbound network calls and perform no booking mutations.

### Hosted Worker (`mcp.travelkit.dev`) Transport Notes

- **Origin / CORS Policy (Intentionally Open):** Because all 7 endpoints on `mcp.travelkit.dev` (`/mcp`, `/catalog`, `/airports`, `/codes`, `/passenger-rights`, `/itinerary`, `/skills`) are public, stateless, read-only, and unauthenticated (no cookies, sessions, or user credentials), the Worker intentionally permits any valid `http:` or `https:` `Origin` header (`Access-Control-Allow-Origin: *`) while rejecting malformed or non-HTTP schemes with `403`.
- **Single-Request JSON-RPC, Content-Type & Payload Cap:** Hosted HTTP endpoints require `Content-Type: application/json` (`415` otherwise), validate strict JSON-RPC `id` types (string, finite number, or `null`), accept single JSON-RPC objects only (JSON-RPC batch arrays are rejected with `400`, including on legacy `2025-03-26` clients), and enforce a **256 KiB** maximum HTTP request body size (`413`) plus **180 req/min per IP** rate limiting (`429`) to prevent DoS/memory abuse. For larger itinerary payloads or higher throughput, run `@travelkit/*` locally over stdio or self-host `workers/remote-mcp`.
