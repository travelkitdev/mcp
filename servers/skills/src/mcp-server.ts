/**
 * Offline, read-only MCP server serving all 50 first-party TravelKit travel agent skills
 * (SKILL.md instructions) and 8 curated skill packs via MCP tools, resources, and prompts.
 *
 * Transport-agnostic dual-era JSON-RPC handler (MCP 2026-07-28 + legacy 2025-11-25..2025-03-26).
 */
import {
  RESOURCE_URI_PREFIX,
  SKILLS,
  SKILL_CATEGORIES,
  SKILL_PACKS,
  getSkill,
  getSkillReference,
  listSkillPacks,
  searchSkills,
  skillResourceUri,
  type SkillAudience,
} from "./skills.js";

export const MODERN_VERSION = "2026-07-28";
export const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;
export const SUPPORTED_VERSIONS = [MODERN_VERSION, ...LEGACY_VERSIONS] as const;

const META_VERSION = "io.modelcontextprotocol/protocolVersion";
const META_SERVER_INFO = "io.modelcontextprotocol/serverInfo";

export const ERROR = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  resourceNotFound: -32002,
  unsupportedVersion: -32022,
} as const;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };
type Id = string | number | null;

export type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: Id; result: JsonObject }
  | { jsonrpc: "2.0"; id: Id; error: { code: number; message: string; data?: Json } };

export type ServerInfo = { name: string; version: string };

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;

const SKILL_METADATA_OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    license: { type: "string" },
    version: { type: "string" },
    homepage: { type: "string" },
    audience: { type: "string", enum: ["agent", "developer"] },
    category: { type: "string" },
    categories: { type: "array", items: { type: "string" } },
    tags: { type: "array", items: { type: "string" } },
    compatibility: { type: "array", items: { type: "string" } },
  },
  required: [
    "license",
    "version",
    "homepage",
    "audience",
    "category",
    "categories",
    "tags",
    "compatibility",
  ],
} as const;

const SKILL_SUMMARY_OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    slug: { type: "string" },
    name: { type: "string" },
    summary: { type: "string" },
    description: { type: "string" },
    metadata: SKILL_METADATA_OUTPUT_SCHEMA,
    packs: { type: "array", items: { type: "string" } },
    resourceUri: { type: "string" },
    pageUrl: { type: "string" },
    installCommand: { type: "string" },
  },
  required: [
    "slug",
    "name",
    "summary",
    "description",
    "metadata",
    "packs",
    "resourceUri",
    "pageUrl",
    "installCommand",
  ],
} as const;

const SKILL_PACK_OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    slug: { type: "string" },
    name: { type: "string" },
    description: { type: "string" },
    intro: { type: "string" },
    skills: { type: "array", items: { type: "string" } },
    members: {
      type: "array",
      items: {
        type: "object",
        properties: {
          slug: { type: "string" },
          name: { type: "string" },
          summary: { type: "string" },
          audience: { type: "string", enum: ["agent", "developer"] },
          categories: { type: "array", items: { type: "string" } },
          role: { type: "string" },
          resourceUri: { type: "string" },
          pageUrl: { type: "string" },
          installCommand: { type: "string" },
        },
        required: ["slug", "name", "role", "resourceUri", "pageUrl", "installCommand"],
      },
    },
    pageUrl: { type: "string" },
    createdAt: { type: "string" },
    updatedAt: { type: "string" },
  },
  required: [
    "slug",
    "name",
    "description",
    "intro",
    "skills",
    "members",
    "pageUrl",
    "createdAt",
    "updatedAt",
  ],
} as const;

export const TOOLS = [
  {
    name: "skills_search",
    title: "Search TravelKit agent skills",
    description:
      `Search all ${SKILLS.length} first-party TravelKit travel agent skills by keywords across slug, name, description, category, tags, and curated pack names. Optionally filter by category (${SKILL_CATEGORIES.join(", ")}), audience ('agent' or 'developer'), or pack slug. Returns summaries, metadata, packs, travelkit://skills/{slug} resource URIs, and install commands.`,
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          minLength: 0,
          maxLength: 200,
          default: "",
          description:
            "Search keywords (e.g. 'gtfs', 'hotel mapping', 'eu261', 'ndc'). Omit or pass '' to list skills matching filters.",
        },
        category: {
          type: "string",
          minLength: 1,
          maxLength: 60,
          description: `Optional category filter (e.g. ${SKILL_CATEGORIES.slice(0, 6).map((c) => `'${c}'`).join(", ")})`,
        },
        audience: {
          type: "string",
          enum: ["agent", "developer"],
          description:
            "Optional audience filter: 'agent' (traveller/domain skills) or 'developer' (travel engineering skills)",
        },
        pack: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          description: "Optional curated pack slug filter (e.g. 'hotel-content-pipeline', 'trip-planning-agent')",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 50,
          default: 10,
          description: "Maximum number of matching skills to return (1..50, default 10)",
        },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        filters: {
          type: "object",
          properties: {
            category: { type: ["string", "null"] },
            audience: { oneOf: [{ type: "string", enum: ["agent", "developer"] }, { type: "null" }] },
            pack: { type: ["string", "null"] },
          },
          required: ["category", "audience", "pack"],
        },
        total: { type: "integer" },
        skills: { type: "array", items: SKILL_SUMMARY_OUTPUT_SCHEMA },
      },
      required: ["query", "filters", "total", "skills"],
    },
    annotations: READ_ONLY,
  },
  {
    name: "skills_get",
    title: "Get full TravelKit skill (SKILL.md)",
    description:
      "Return the complete SKILL.md markdown instructions, any bundled supporting reference documents (`references/*.md`), metadata, curated pack memberships, travelkit://skills/{slug} resource URI, travelkit.dev page URL, and `npx skills add` install command for a TravelKit skill slug.",
    inputSchema: {
      type: "object",
      properties: {
        slug: {
          type: "string",
          minLength: 1,
          maxLength: 100,
          description: "Skill slug, e.g. 'gtfs-realtime-reconciler', 'fare-rules-parser', or 'trip-planner'",
        },
      },
      required: ["slug"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        ...SKILL_SUMMARY_OUTPUT_SCHEMA.properties,
        markdown: { type: "string" },
        references: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              path: { type: "string" },
              uri: { type: "string" },
              content: { type: "string" },
            },
            required: ["name", "path", "uri", "content"],
          },
        },
      },
      required: [...SKILL_SUMMARY_OUTPUT_SCHEMA.required, "markdown", "references"],
    },
    annotations: READ_ONLY,
  },
  {
    name: "skills_list_packs",
    title: "List curated TravelKit skill packs",
    description:
      `List all ${SKILL_PACKS.length} curated TravelKit skill packs with member slugs, roles, and descriptions, or pass a pack slug to inspect detailed member skill metadata.`,
    inputSchema: {
      type: "object",
      properties: {
        slug: {
          type: "string",
          minLength: 1,
          maxLength: 100,
          description: "Optional pack slug (e.g. 'hotel-content-pipeline', 'safe-booking-agent-kit') for detailed member info",
        },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        total: { type: "integer" },
        packs: { type: "array", items: SKILL_PACK_OUTPUT_SCHEMA },
        pack: SKILL_PACK_OUTPUT_SCHEMA,
      },
    },
    annotations: READ_ONLY,
  },
] as const;

class ToolInputError extends Error {}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidJsonRpcId(value: unknown): value is Id {
  return (
    value === null ||
    typeof value === "string" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

function matchEnum(enumValues: readonly string[], raw: string): string | undefined {
  const lower = raw.trim().toLowerCase();
  return enumValues.find((v) => v.toLowerCase() === lower);
}

function readArgs(
  tool: (typeof TOOLS)[number],
  raw: unknown,
): Record<string, string | number | undefined> {
  const args = raw === undefined ? {} : raw;
  if (!isObject(args)) throw new ToolInputError("arguments must be an object");
  const schema = tool.inputSchema as {
    properties?: Record<string, Record<string, unknown>>;
    required?: readonly string[];
  };
  const props = schema.properties ?? {};
  const out: Record<string, string | number | undefined> = {};
  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(props, key)) throw new ToolInputError(`unknown argument "${key}"`);
  }
  for (const [key, spec] of Object.entries(props)) {
    const value = args[key];
    if (value === undefined || value === null) {
      if (schema.required?.includes(key)) throw new ToolInputError(`"${key}" is required`);
      out[key] = spec.default as string | number | undefined;
      continue;
    }
    if (spec.type === "string") {
      if (typeof value !== "string") throw new ToolInputError(`"${key}" must be a string`);
      const trimmed = value.trim();
      const minLen = (spec.minLength as number) ?? 0;
      const maxLen = spec.maxLength as number | undefined;
      if (trimmed.length < minLen || (maxLen !== undefined && trimmed.length > maxLen)) {
        throw new ToolInputError(`"${key}" has an invalid length`);
      }
      const allowed = spec.enum as readonly string[] | undefined;
      if (allowed) {
        const matched = matchEnum(allowed, trimmed);
        if (!matched) {
          throw new ToolInputError(`"${key}" must be one of: ${allowed.join(", ")}`);
        }
        out[key] = matched;
      } else {
        out[key] = trimmed;
      }
    } else if (spec.type === "integer") {
      if (typeof value !== "number" || !Number.isInteger(value)) {
        throw new ToolInputError(`"${key}" must be an integer`);
      }
      if (
        value < (spec.minimum as number) ||
        (spec.maximum !== undefined && value > (spec.maximum as number))
      ) {
        throw new ToolInputError(`"${key}" is out of range`);
      }
      out[key] = value;
    }
  }
  return out;
}

function runTool(name: string, rawArgs: unknown): JsonObject {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error("unreachable");
  const args = readArgs(tool, rawArgs);

  switch (tool.name) {
    case "skills_search":
      return searchSkills({
        query: args.query as string | undefined,
        category: args.category as string | undefined,
        audience: args.audience as SkillAudience | undefined,
        pack: args.pack as string | undefined,
        limit: args.limit as number | undefined,
      }) as unknown as JsonObject;
    case "skills_get": {
      const slug = args.slug as string;
      const skill = getSkill(slug);
      if (!skill) {
        throw new ToolInputError(
          `Unknown skill slug "${slug}". Call skills_search to find valid slugs.`,
        );
      }
      return skill as unknown as JsonObject;
    }
    case "skills_list_packs": {
      try {
        return listSkillPacks(args.slug as string | undefined) as unknown as JsonObject;
      } catch (err) {
        throw new ToolInputError(err instanceof Error ? err.message : String(err));
      }
    }
  }
}

const RESOURCES = SKILLS.map((skill) => ({
  uri: skillResourceUri(skill.slug),
  name: skill.slug,
  title: skill.name,
  description: skill.summary,
  mimeType: "text/markdown",
}));

const RESOURCE_TEMPLATES = [
  {
    uriTemplate: `${RESOURCE_URI_PREFIX}{slug}`,
    name: "travelkit-skill",
    title: "TravelKit Agent Skill (SKILL.md)",
    description: "Read the complete SKILL.md markdown instructions for any TravelKit travel agent skill by slug.",
    mimeType: "text/markdown",
  },
  {
    uriTemplate: `${RESOURCE_URI_PREFIX}{slug}/references/{file}`,
    name: "travelkit-skill-reference",
    title: "TravelKit Agent Skill Reference Document",
    description:
      "Read a supporting references/*.md document linked from a TravelKit skill (for example travelkit://skills/ndc-offer-order-designer/references/ndc-integration-architecture.md).",
    mimeType: "text/markdown",
  },
];

const PROMPTS = SKILLS.map((skill) => ({
  name: skill.slug,
  title: skill.name,
  description: skill.summary,
  arguments: [
    {
      name: "task",
      description: "Optional travel task or user request to apply this skill to",
      required: false,
    },
  ],
}));

export function createMcpHandler(
  info: ServerInfo = { name: "@travelkit/skills-mcp", version: "0.2.0" },
) {
  const state = { legacy: null as string | null };
  const instructions = `Read-only, offline MCP server bundling all ${SKILLS.length} first-party TravelKit travel agent skills (SKILL.md), their supporting references/*.md files, and ${SKILL_PACKS.length} curated packs. Browse via tools (skills_search, skills_get, skills_list_packs), read directly via resources (travelkit://skills/{slug} and travelkit://skills/{slug}/references/{file}), or invoke any skill as an MCP prompt.`;
  const capabilities = {
    tools: { listChanged: false },
    resources: { subscribe: false, listChanged: false },
    prompts: { listChanged: false },
  };

  const ok = (id: Id, result: JsonObject): JsonRpcResponse => ({ jsonrpc: "2.0", id, result });
  const fail = (id: Id, code: number, message: string, data?: Json): JsonRpcResponse => ({
    jsonrpc: "2.0",
    id,
    error: data === undefined ? { code, message } : { code, message, data },
  });

  return function handle(message: unknown): JsonRpcResponse | null {
    if (!isObject(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
      const id =
        isObject(message) && "id" in message && isValidJsonRpcId(message.id) ? message.id : null;
      return fail(id, ERROR.invalidRequest, "Invalid Request");
    }
    const isNotification = !("id" in message);
    if (isNotification) return null;
    if (!isValidJsonRpcId(message.id)) {
      return fail(null, ERROR.invalidRequest, 'Invalid Request: "id" must be a string, number, or null');
    }
    const id = message.id;
    const params = isObject(message.params) ? message.params : {};
    const meta = isObject(params._meta) ? params._meta : {};
    const requested =
      typeof meta[META_VERSION] === "string" ? (meta[META_VERSION] as string) : null;
    const method = message.method;

    if (method === "initialize") {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : null;
      const version = (LEGACY_VERSIONS as readonly string[]).includes(asked ?? "")
        ? asked!
        : LEGACY_VERSIONS[0];
      state.legacy = version;
      return ok(id, { protocolVersion: version, capabilities, serverInfo: info, instructions });
    }
    if (method === "ping") return ok(id, {});

    let modern: boolean;
    if (requested !== null) {
      if (requested !== MODERN_VERSION) {
        return fail(id, ERROR.unsupportedVersion, "Unsupported protocol version", {
          supported: [...SUPPORTED_VERSIONS],
          requested,
        });
      }
      modern = true;
    } else if (state.legacy) {
      modern = false;
    } else {
      return fail(
        id,
        ERROR.invalidParams,
        `Missing _meta["${META_VERSION}"]; send it or call initialize first`,
        { supported: [...SUPPORTED_VERSIONS] },
      );
    }

    const complete = (result: JsonObject): JsonObject =>
      modern ? { resultType: "complete", ...result, _meta: { [META_SERVER_INFO]: info } } : result;

    switch (method) {
      case "server/discover":
        return ok(
          id,
          complete({
            supportedVersions: [...SUPPORTED_VERSIONS],
            capabilities,
            instructions,
            ttlMs: 3_600_000,
            cacheScope: "public",
          }),
        );
      case "tools/list":
        return ok(
          id,
          complete({
            tools: TOOLS as unknown as Json[],
            ...(modern ? { ttlMs: 3_600_000, cacheScope: "public" } : {}),
          }),
        );
      case "tools/call": {
        const name = params.name;
        if (typeof name !== "string" || !TOOLS.some((t) => t.name === name)) {
          return fail(id, ERROR.invalidParams, `Unknown tool: ${String(name)}`);
        }
        try {
          const structured = runTool(name, params.arguments);
          return ok(
            id,
            complete({
              content: [{ type: "text", text: JSON.stringify(structured) }],
              structuredContent: structured,
              isError: false,
            }),
          );
        } catch (error) {
          if (!(error instanceof ToolInputError)) throw error;
          return ok(
            id,
            complete({
              content: [{ type: "text", text: `Invalid input: ${error.message}` }],
              isError: true,
            }),
          );
        }
      }
      case "resources/list":
        return ok(
          id,
          complete({
            resources: RESOURCES as unknown as Json[],
            ...(modern ? { ttlMs: 3_600_000, cacheScope: "public" } : {}),
          }),
        );
      case "resources/templates/list":
        return ok(
          id,
          complete({
            resourceTemplates: RESOURCE_TEMPLATES as unknown as Json[],
            ...(modern ? { ttlMs: 3_600_000, cacheScope: "public" } : {}),
          }),
        );
      case "resources/read": {
        const uri = params.uri;
        if (typeof uri !== "string" || !uri.trim()) {
          return fail(id, ERROR.invalidParams, 'Missing or invalid "uri" parameter');
        }
        if (!uri.startsWith(RESOURCE_URI_PREFIX)) {
          return fail(id, ERROR.resourceNotFound, `Resource not found: ${uri}`, { uri });
        }
        const rest = uri.slice(RESOURCE_URI_PREFIX.length);
        if (!rest || rest.includes("..")) {
          return fail(id, ERROR.resourceNotFound, `Resource not found: ${uri}`, { uri });
        }
        const refMatch = /^([a-z0-9-]+)\/references\/([A-Za-z0-9._-]+\.md)$/.exec(rest);
        if (refMatch) {
          const [, refSlug, refFile] = refMatch;
          const refDoc = getSkillReference(refSlug!, refFile!);
          if (!refDoc) {
            return fail(id, ERROR.resourceNotFound, `Resource not found: ${uri}`, { uri });
          }
          return ok(
            id,
            complete({
              contents: [
                {
                  uri,
                  mimeType: "text/markdown",
                  text: refDoc.content,
                },
              ],
            }),
          );
        }
        if (rest.includes("/")) {
          return fail(id, ERROR.resourceNotFound, `Resource not found: ${uri}`, { uri });
        }
        const skill = getSkill(rest);
        if (!skill || skill.slug !== rest) {
          return fail(id, ERROR.resourceNotFound, `Resource not found: ${uri}`, { uri });
        }
        return ok(
          id,
          complete({
            contents: [
              {
                uri,
                mimeType: "text/markdown",
                text: skill.markdown,
              },
            ],
          }),
        );
      }
      case "prompts/list":
        return ok(
          id,
          complete({
            prompts: PROMPTS as unknown as Json[],
            ...(modern ? { ttlMs: 3_600_000, cacheScope: "public" } : {}),
          }),
        );
      case "prompts/get": {
        const name = params.name;
        if (typeof name !== "string" || !name.trim()) {
          return fail(id, ERROR.invalidParams, 'Missing or invalid "name" parameter');
        }
        const skill = getSkill(name);
        if (!skill || skill.slug !== name) {
          return fail(id, ERROR.invalidParams, `Unknown prompt: ${name}`);
        }
        const rawArgs = params.arguments;
        let task = "";
        if (rawArgs !== undefined && rawArgs !== null) {
          if (!isObject(rawArgs)) {
            return fail(id, ERROR.invalidParams, '"arguments" must be an object');
          }
          for (const key of Object.keys(rawArgs)) {
            if (key !== "task") {
              return fail(id, ERROR.invalidParams, `Unknown prompt argument: "${key}"`);
            }
          }
          if (rawArgs.task !== undefined && rawArgs.task !== null) {
            if (typeof rawArgs.task !== "string") {
              return fail(id, ERROR.invalidParams, '"task" argument must be a string');
            }
            if (rawArgs.task.length > 20_000) {
              return fail(id, ERROR.invalidParams, '"task" argument exceeds 20000 characters');
            }
            task = rawArgs.task.trim();
          }
        }
        const text = task
          ? `${skill.markdown.trimEnd()}\n\n---\n\nApply the \`${skill.slug}\` skill instructions above to the following task:\n\n${task}`
          : skill.markdown;

        return ok(
          id,
          complete({
            description: skill.description,
            messages: [
              {
                role: "user",
                content: {
                  type: "text",
                  text,
                },
              },
            ],
          }),
        );
      }
      default:
        return fail(id, ERROR.methodNotFound, `Method not found: ${method}`);
    }
  };
}
