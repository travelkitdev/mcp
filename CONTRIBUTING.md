# Contributing to TravelKit MCP Servers

Thank you for contributing! This repository follows the organization-wide [TravelKit Contributing Guide](https://github.com/travelkitdev/.github/blob/main/CONTRIBUTING.md) and [Code of Conduct](https://github.com/travelkitdev/.github/blob/main/CODE_OF_CONDUCT.md).

## Development Workflow

```bash
pnpm install
pnpm check
```

- All first-party servers must remain zero-dependency, read-only, deterministic, and compatible with both local `stdio` and stateless Cloudflare Workers Streamable HTTP (`2026-07-28` and legacy `2025-*` protocol versions).
- Any embedded reference data additions must cite public/open or primary statutory sources (never copy commercial or ODbL-incompatible databases).
- Include unit and protocol conformance tests for every tool or transport change.
