# @travelkit/skills-mcp

Offline, read-only, zero-dependency MCP server and TypeScript library serving all **50 first-party TravelKit agent skills (`SKILL.md`)** and **8 curated skill packs** as MCP tools, resources (`travelkit://skills/<slug>`), and prompts.

## Capabilities

### Tools

| Tool | Read-Only | Description |
| --- | --- | --- |
| `skills_search` | Yes | Keyword search over skill slug, name, description, category, tags, and curated pack names, with optional `category`, `audience` (`agent` \| `developer`), `pack`, and `limit` filters. |
| `skills_get` | Yes | Return full `SKILL.md` markdown instructions, metadata, pack memberships, `travelkit://skills/<slug>` resource URI, `travelkit.dev` page URL, and `npx skills add` install command. |
| `skills_list_packs` | Yes | List all 8 curated skill packs with member slugs and roles, or pass `slug` for detailed member metadata. |

### Resources

- `resources/list` exposes all 50 skills as `travelkit://skills/<slug>` (`mimeType: "text/markdown"`).
- `resources/read` returns the complete `SKILL.md` markdown content for any bundled skill URI.
- `resources/templates/list` exposes the `travelkit://skills/{slug}` URI template.

### Prompts

- `prompts/list` exposes all 50 skills by slug with an optional `task` argument.
- `prompts/get` returns a ready-to-use `user` message embedding the skill's `SKILL.md` instructions (and appends `task` when supplied).

## Usage

### Local stdio (`npx`)

```json
{
  "mcpServers": {
    "travelkit-skills": {
      "command": "npx",
      "args": ["-y", "@travelkit/skills-mcp"]
    }
  }
}
```

### Remote Streamable HTTP

Endpoint: `https://mcp.travelkit.dev/skills`

## Documentation & Links

- Skills directory: [travelkit.dev/skills](https://travelkit.dev/skills)
- Skills source repository: [github.com/travelkitdev/skills](https://github.com/travelkitdev/skills)
- Hosted MCP host: [mcp.travelkit.dev](https://mcp.travelkit.dev)
- MCP source repository: [github.com/travelkitdev/mcp](https://github.com/travelkitdev/mcp)

## License

Code, all 50 bundled first-party `SKILL.md` instructions, and all 8 pack definitions are **MIT-licensed** — see [`LICENSE`](LICENSE) and [`LICENSE-DATA.md`](LICENSE-DATA.md).
