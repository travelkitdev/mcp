/**
 * `@travelkit/skills-mcp`: Offline, read-only MCP server and TypeScript library serving
 * all 50 first-party TravelKit agent skills (SKILL.md) and 8 curated skill packs.
 */
export {
  PACK_PAGE_BASE,
  RESOURCE_URI_PREFIX,
  SKILLS,
  SKILL_CATEGORIES,
  SKILL_PACKS,
  SKILL_PAGE_BASE,
  getSkill,
  listSkillPacks,
  packPageUrl,
  searchSkills,
  skillInstallCommand,
  skillPageUrl,
  skillResourceUri,
  type ListSkillPacksResult,
  type SearchSkillsOptions,
  type SearchSkillsResult,
  type SingleSkillPackResult,
  type SkillAudience,
  type SkillDetail,
  type SkillMetadata,
  type SkillPack,
  type SkillPackMember,
  type SkillPackMemberView,
  type SkillPackView,
  type SkillRecord,
  type SkillSummary,
} from "./skills.js";

export {
  createMcpHandler,
  TOOLS,
  MODERN_VERSION,
  LEGACY_VERSIONS,
  SUPPORTED_VERSIONS,
  ERROR,
  type JsonRpcResponse,
  type ServerInfo,
} from "./mcp-server.js";
