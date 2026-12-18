/**
 * Pure offline query helpers for `@travelkit/skills-mcp`.
 */
import {
  SKILLS,
  SKILL_CATEGORIES,
  SKILL_PACKS,
  type SkillAudience,
  type SkillPack,
  type SkillPackMember,
  type SkillRecord,
  type SkillReference,
} from "./data.generated.js";

export {
  SKILLS,
  SKILL_CATEGORIES,
  SKILL_PACKS,
  type SkillAudience,
  type SkillPack,
  type SkillPackMember,
  type SkillRecord,
  type SkillReference,
} from "./data.generated.js";

const BY_SLUG = new Map<string, SkillRecord>(SKILLS.map((s) => [s.slug, s]));
const PACK_BY_SLUG = new Map<string, SkillPack>(SKILL_PACKS.map((p) => [p.slug, p]));

export const RESOURCE_URI_PREFIX = "travelkit://skills/";
export const SKILL_PAGE_BASE = "https://travelkit.dev/skills/";
export const PACK_PAGE_BASE = "https://travelkit.dev/skills/packs/";

export function skillResourceUri(slug: string): string {
  return `${RESOURCE_URI_PREFIX}${slug}`;
}

export function skillReferenceResourceUri(slug: string, fileName: string): string {
  return `${RESOURCE_URI_PREFIX}${slug}/references/${fileName}`;
}

export function skillPageUrl(slug: string): string {
  return `${SKILL_PAGE_BASE}${slug}`;
}

export function skillInstallCommand(slug: string): string {
  return `npx skills add travelkitdev/skills --skill=${slug}`;
}

export function packPageUrl(slug: string): string {
  return `${PACK_PAGE_BASE}${slug}`;
}

export interface SkillMetadata {
  readonly license: string;
  readonly version: string;
  readonly homepage: string;
  readonly audience: SkillAudience;
  readonly category: string;
  readonly categories: readonly string[];
  readonly tags: readonly string[];
  readonly compatibility: readonly string[];
}

export interface SkillSummary {
  readonly slug: string;
  readonly name: string;
  readonly summary: string;
  readonly description: string;
  readonly metadata: SkillMetadata;
  readonly packs: readonly string[];
  readonly resourceUri: string;
  readonly pageUrl: string;
  readonly installCommand: string;
}

export interface SkillReferenceDetail {
  readonly name: string;
  readonly path: string;
  readonly uri: string;
  readonly content: string;
}

export interface SkillDetail extends SkillSummary {
  readonly markdown: string;
  readonly references: readonly SkillReferenceDetail[];
}

export interface SearchSkillsOptions {
  readonly query?: string;
  readonly category?: string;
  readonly audience?: SkillAudience;
  readonly pack?: string;
  readonly limit?: number;
}

export interface SearchSkillsResult {
  readonly query: string;
  readonly filters: {
    readonly category: string | null;
    readonly audience: SkillAudience | null;
    readonly pack: string | null;
  };
  readonly total: number;
  readonly skills: readonly SkillSummary[];
}

export interface SkillPackMemberView {
  readonly slug: string;
  readonly name: string;
  readonly summary?: string;
  readonly audience?: SkillAudience;
  readonly categories?: readonly string[];
  readonly role: string;
  readonly resourceUri: string;
  readonly pageUrl: string;
  readonly installCommand: string;
}

export interface SkillPackView {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly intro: string;
  readonly skills: readonly string[];
  readonly members: readonly SkillPackMemberView[];
  readonly pageUrl: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ListSkillPacksResult {
  readonly total: number;
  readonly packs: readonly SkillPackView[];
}

export interface SingleSkillPackResult {
  readonly pack: SkillPackView;
}

function toMetadata(skill: SkillRecord): SkillMetadata {
  return {
    license: skill.license,
    version: skill.version,
    homepage: skill.homepage,
    audience: skill.audience,
    category: skill.category,
    categories: skill.categories,
    tags: skill.tags,
    compatibility: skill.compatibility,
  };
}

function toSummary(skill: SkillRecord): SkillSummary {
  return {
    slug: skill.slug,
    name: skill.name,
    summary: skill.summary,
    description: skill.description,
    metadata: toMetadata(skill),
    packs: skill.packs,
    resourceUri: skillResourceUri(skill.slug),
    pageUrl: skillPageUrl(skill.slug),
    installCommand: skillInstallCommand(skill.slug),
  };
}

function tokenize(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[\s,/|]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * Search bundled TravelKit skills by keywords and optional category, audience, or pack filters.
 */
export function searchSkills(options: SearchSkillsOptions = {}): SearchSkillsResult {
  const query = (options.query ?? "").trim();
  const category = options.category?.trim().toLowerCase() || null;
  const audience = options.audience ?? null;
  const pack = options.pack?.trim().toLowerCase() || null;
  const limit = Math.max(1, Math.min(50, options.limit ?? 10));

  const filtered = SKILLS.filter((skill) => {
    if (
      category &&
      !skill.categories.some((c) => c.toLowerCase() === category) &&
      skill.category.toLowerCase() !== category
    ) {
      return false;
    }
    if (audience && skill.audience !== audience) {
      return false;
    }
    if (pack && !skill.packs.some((p) => p.toLowerCase() === pack)) {
      return false;
    }
    return true;
  });

  if (!query) {
    return {
      query: "",
      filters: { category, audience, pack },
      total: filtered.length,
      skills: filtered.slice(0, limit).map(toSummary),
    };
  }

  const lower = query.toLowerCase();
  const tokens = tokenize(query);
  const scored: Array<{ skill: SkillRecord; score: number }> = [];

  for (const skill of filtered) {
    const slugL = skill.slug.toLowerCase();
    const nameL = skill.name.toLowerCase();
    const summaryL = skill.summary.toLowerCase();
    const descL = skill.description.toLowerCase();
    const catsL = skill.categories.map((c) => c.toLowerCase());
    const tagsL = skill.tags.map((t) => t.toLowerCase());
    const packStringsL = skill.packs.flatMap((pSlug) => {
      const p = PACK_BY_SLUG.get(pSlug);
      return p ? [p.slug.toLowerCase(), p.name.toLowerCase()] : [pSlug.toLowerCase()];
    });

    let score = 0;

    if (slugL === lower) score += 200;
    else if (slugL.startsWith(lower)) score += 120;
    else if (slugL.includes(lower)) score += 90;

    if (nameL === lower) score += 180;
    else if (nameL.includes(lower)) score += 85;

    if (tagsL.some((t) => t === lower)) score += 80;
    else if (tagsL.some((t) => t.includes(lower))) score += 50;

    if (catsL.some((c) => c === lower)) score += 70;
    if (packStringsL.some((p) => p.includes(lower))) score += 60;
    if (summaryL.includes(lower)) score += 55;
    if (descL.includes(lower)) score += 45;

    let matchedTokens = 0;
    for (const token of tokens) {
      let tokenScore = 0;
      if (slugL === token || slugL.split("-").includes(token)) tokenScore += 40;
      else if (slugL.includes(token)) tokenScore += 25;

      if (nameL.includes(token)) tokenScore += 30;
      if (tagsL.some((t) => t === token || t.includes(token))) tokenScore += 25;
      if (catsL.some((c) => c === token || c.includes(token))) tokenScore += 20;
      if (packStringsL.some((p) => p.includes(token))) tokenScore += 18;
      if (summaryL.includes(token)) tokenScore += 15;
      if (descL.includes(token)) tokenScore += 12;

      if (tokenScore > 0) {
        matchedTokens += 1;
        score += tokenScore;
      }
    }

    if (tokens.length > 1 && matchedTokens === tokens.length) {
      score += 50;
    }

    if (score > 0) {
      scored.push({ skill, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.skill.slug.localeCompare(b.skill.slug));

  return {
    query,
    filters: { category, audience, pack },
    total: scored.length,
    skills: scored.slice(0, limit).map((s) => toSummary(s.skill)),
  };
}

/**
 * Retrieve a single TravelKit skill by slug, including full SKILL.md markdown instructions.
 */
export function getSkill(slug: string): SkillDetail | undefined {
  const normalized = slug.trim().toLowerCase().replace(/^skill:/, "");
  const skill = BY_SLUG.get(normalized);
  if (!skill) return undefined;
  return {
    ...toSummary(skill),
    markdown: skill.markdown,
    references: skill.references.map((ref) => ({
      name: ref.name,
      path: ref.path,
      uri: skillReferenceResourceUri(skill.slug, ref.name),
      content: ref.content,
    })),
  };
}

/**
 * Retrieve one bundled reference markdown document for a TravelKit skill.
 */
export function getSkillReference(
  slug: string,
  fileName: string,
): SkillReferenceDetail | undefined {
  const normalizedSlug = slug.trim().toLowerCase().replace(/^skill:/, "");
  const skill = BY_SLUG.get(normalizedSlug);
  if (!skill) return undefined;
  const ref = skill.references.find((r) => r.name === fileName);
  if (!ref) return undefined;
  return {
    name: ref.name,
    path: ref.path,
    uri: skillReferenceResourceUri(skill.slug, ref.name),
    content: ref.content,
  };
}

function buildPackView(pack: SkillPack, detailed: boolean): SkillPackView {
  return {
    slug: pack.slug,
    name: pack.name,
    description: pack.description,
    intro: pack.intro,
    skills: pack.skills,
    members: pack.members.map((m) => {
      const skill = BY_SLUG.get(m.slug);
      return {
        slug: m.slug,
        name: skill?.name ?? m.slug,
        ...(detailed && skill
          ? {
              summary: skill.summary,
              audience: skill.audience,
              categories: skill.categories,
            }
          : {}),
        role: m.role,
        resourceUri: skillResourceUri(m.slug),
        pageUrl: skillPageUrl(m.slug),
        installCommand: skillInstallCommand(m.slug),
      };
    }),
    pageUrl: packPageUrl(pack.slug),
    createdAt: pack.createdAt,
    updatedAt: pack.updatedAt,
  };
}

/**
 * List all curated skill packs, or return detailed member information for one pack slug.
 */
export function listSkillPacks(): ListSkillPacksResult;
export function listSkillPacks(slug: string): SingleSkillPackResult;
export function listSkillPacks(slug?: string): ListSkillPacksResult | SingleSkillPackResult;
export function listSkillPacks(slug?: string): ListSkillPacksResult | SingleSkillPackResult {
  if (slug !== undefined && slug.trim() !== "") {
    const normalized = slug.trim().toLowerCase();
    const pack = PACK_BY_SLUG.get(normalized);
    if (!pack) {
      throw new Error(
        `Unknown skill pack "${slug}". Available packs: ${SKILL_PACKS.map((p) => p.slug).join(", ")}.`,
      );
    }
    return { pack: buildPackView(pack, true) };
  }
  return {
    total: SKILL_PACKS.length,
    packs: SKILL_PACKS.map((p) => buildPackView(p, false)),
  };
}
