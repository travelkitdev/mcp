# Security Policy

This repository follows the organization-wide [TravelKit Security Policy](https://github.com/travelkitdev/.github/blob/main/SECURITY.md).

## Reporting a Vulnerability

Please do **not** open a public GitHub issue for suspected security vulnerabilities (such as JSON-RPC parsing bugs, DoS vectors, CRLF/injection issues in `.ics` export, or header/CORS handling bugs on `mcp.travelkit.dev`). Report them privately to **hello@travelkit.dev** or via GitHub Security Advisories on this repository.

## Security Guarantees

All 6 first-party MCP servers in this repository are strictly **read-only**, deterministic, zero-dependency packages that make no outbound network calls and perform no booking mutations.

### Hosted Worker (`mcp.travelkit.dev`) Transport Notes

- **Origin / CORS Policy (Intentionally Open):** Because all 6 endpoints on `mcp.travelkit.dev` are public, stateless, read-only, and unauthenticated (no cookies, sessions, or user credentials), the Worker intentionally permits any valid `http:` or `https:` `Origin` header (`Access-Control-Allow-Origin: *`) while rejecting malformed or non-HTTP schemes with `403`.
- **Single-Request JSON-RPC & Payload Cap:** Hosted HTTP endpoints accept single JSON-RPC objects only (JSON-RPC batch arrays are rejected with `400`, including on legacy `2025-03-26` clients) and enforce a **256 KiB** maximum HTTP request body size (`413`) to prevent DoS/memory abuse. For larger itinerary payloads, run `@travelkit/itinerary-mcp` locally over stdio.
