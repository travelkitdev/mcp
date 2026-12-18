# @travelkit/catalog

A dated snapshot of the [TravelKit](https://travelkit.dev) catalog (travel MCP servers, travel
APIs, agent skills, agent templates and providers) with TypeScript types, small query helpers
and an offline, read-only MCP server.

The snapshot is the same data as the static JSON at
[`/catalog/v1/`](https://travelkit.dev/docs/catalog-api), described by the
[OpenAPI document](https://travelkit.dev/catalog/v1/openapi.json). It is frozen at the snapshot
date: for current data, fetch the live index instead.

## Install

```sh
npm install @travelkit/catalog
```

Node.js 22 or later. No runtime dependencies, no network access.

## Use

```ts
import { loadCatalog } from "@travelkit/catalog";

const catalog = loadCatalog();
console.log(catalog.snapshot.snapshotDate, catalog.snapshot.counts);

catalog.byType("mcp"); // every MCP server record
catalog.byCategory("flights", { type: "api" }); // travel APIs in a category
catalog.byProvider("kiwi-com"); // records of one provider (slug or "provider:<slug>")
catalog.search("hotel booking", { types: ["mcp"], limit: 5 }); // [{ record, score }]

const record = catalog.get("mcp:kiwi-com-mcp");
if (record) console.log(catalog.attribution(record)); // "<name>: TravelKit (<page url>), CC BY 4.0"
```

Records are typed per type (`McpRecord`, `ApiRecord`, `SkillRecord`, `ProviderRecord`,
`AgentRecord`), discriminated by `type`. Unknown facts are `null`, never guessed; every record
carries its primary `sources` and its `verification` status.

In a browser or another runtime without `node:fs`, use the runtime-neutral entry and load the
JSON yourself:

```ts
import { createCatalog, type CatalogSnapshot } from "@travelkit/catalog/core";
import snapshot from "@travelkit/catalog/data/catalog.json" with { type: "json" };

// TypeScript infers plain strings from JSON, so assert the snapshot type.
const catalog = createCatalog(snapshot as CatalogSnapshot);
```

## Offline MCP server

The package ships `travelkit-catalog-mcp`, a local stdio MCP server with four read-only tools
over the bundled snapshot: `catalog_search`, `catalog_list`, `catalog_get` and `catalog_info`.
It makes no network requests. It speaks MCP 2026-07-28 (stateless, `server/discover`) and, for
older clients, the `initialize` handshake of 2025-11-25, 2025-06-18 and 2025-03-26.

```json
{
  "mcpServers": {
    "travelkit-catalog": { "command": "npx", "args": ["-y", "@travelkit/catalog"] }
  }
}
```

`npx -y @travelkit/catalog` runs the package's only binary. With a global install, use
`"command": "travelkit-catalog-mcp"`.

## Licence

- Code (`dist/`): MIT, see [`LICENSE`](LICENSE).
- Data (`data/catalog.json`): CC BY 4.0, see [`LICENSE-DATA.md`](LICENSE-DATA.md). Attribute
  "TravelKit" with a link to the record page (`catalog.links(record).page`).

Provider names and trademarks belong to their owners. The resources a record describes keep
their own licences and terms.

## Documentation & Ecosystem

- Live Catalog API docs: [travelkit.dev/docs/catalog-api](https://travelkit.dev/docs/catalog-api)
- Hosted Remote MCP endpoint: [mcp.travelkit.dev/catalog](https://mcp.travelkit.dev/catalog)
- Multi-MCP Config Generator: [travelkit.dev/tools/mcp-config](https://travelkit.dev/tools/mcp-config)
- Source repository: [github.com/travelkitdev/mcp](https://github.com/travelkitdev/mcp)
