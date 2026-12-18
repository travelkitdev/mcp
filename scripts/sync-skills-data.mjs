#!/usr/bin/env node
/**
 * Reproducible sync script that ingests all first-party TravelKit SKILL.md files
 * and curated packs from the sibling `travelkitdev/skills` repository and emits
 * `servers/skills/src/data.generated.ts`.
 *
 * Usage:
 *   node scripts/sync-skills-data.mjs [--skills-dir /path/to/skills]
 *   TRAVELKIT_SKILLS_REPO=/path/to/skills node scripts/sync-skills-data.mjs
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MCP_ROOT = path.resolve(__dirname, "..");

function resolveSkillsRepo() {
  const idx = process.argv.indexOf("--skills-dir");
  if (idx !== -1 && process.argv[idx + 1]) {
    return path.resolve(process.argv[idx + 1]);
  }
  if (process.env.TRAVELKIT_SKILLS_REPO) {
    return path.resolve(process.env.TRAVELKIT_SKILLS_REPO);
  }
  return path.resolve(MCP_ROOT, "../skills");
}

function unquoteYamlScalar(raw) {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    }
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

function parseInlineYamlArray(raw) {
  const inner = raw.trim().slice(1, -1).trim();
  if (!inner) return [];
  const items = [];
  let current = "";
  let quote = null;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (quote) {
      if (ch === "\\" && quote === '"' && i + 1 < inner.length) {
        current += ch + inner[i + 1];
        i += 1;
      } else if (ch === quote) {
        current += ch;
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === ",") {
      const val = unquoteYamlScalar(current);
      if (val) items.push(val);
      current = "";
    } else {
      current += ch;
    }
  }
  const last = unquoteYamlScalar(current);
  if (last) items.push(last);
  return items;
}

/**
 * Lightweight, dependency-free YAML frontmatter parser tailored to Agent Skills SKILL.md files.
 * Supports top-level scalar/array fields, folded/literal block scalars (`>`/`|`), and nested
 * `metadata:` maps (with scalar or inline/block list values).
 */
function parseFrontmatter(markdown, slug) {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    throw new Error(`SKILL.md for "${slug}" is missing YAML frontmatter (--- ... ---)`);
  }
  const lines = match[1].split(/\r?\n/);
  const data = {};
  const metadata = {};

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith("#")) {
      i += 1;
      continue;
    }

    const topMatch = line.match(/^([A-Za-z0-9_-]+):(.*)$/);
    if (!topMatch) {
      i += 1;
      continue;
    }

    const key = topMatch[1];
    const rest = topMatch[2].trim();

    if (key === "metadata" && rest === "") {
      i += 1;
      while (i < lines.length && (/^\s+/.test(lines[i]) || !lines[i].trim())) {
        const subLine = lines[i];
        if (!subLine.trim() || subLine.trim().startsWith("#")) {
          i += 1;
          continue;
        }
        const subMatch = subLine.match(/^\s+([A-Za-z0-9_-]+):(.*)$/);
        if (!subMatch) {
          i += 1;
          continue;
        }
        const subKey = subMatch[1];
        const subRest = subMatch[2].trim();
        if (subRest === "") {
          const listItems = [];
          i += 1;
          while (i < lines.length && /^\s+-\s+/.test(lines[i])) {
            listItems.push(unquoteYamlScalar(lines[i].replace(/^\s+-\s+/, "")));
            i += 1;
          }
          metadata[subKey] = listItems;
          continue;
        }
        if (subRest.startsWith("[") && subRest.endsWith("]")) {
          metadata[subKey] = parseInlineYamlArray(subRest);
        } else {
          metadata[subKey] = unquoteYamlScalar(subRest);
        }
        i += 1;
      }
      data.metadata = metadata;
      continue;
    }

    if (rest === ">" || rest === "|") {
      const isFolded = rest === ">";
      const blockLines = [];
      i += 1;
      while (i < lines.length && (/^\s+/.test(lines[i]) || !lines[i].trim())) {
        blockLines.push(lines[i].trim());
        i += 1;
      }
      data[key] = (isFolded ? blockLines.join(" ") : blockLines.join("\n")).trim();
      continue;
    }

    if (rest === "") {
      const listItems = [];
      i += 1;
      while (i < lines.length && /^\s*-\s+/.test(lines[i])) {
        listItems.push(unquoteYamlScalar(lines[i].replace(/^\s*-\s+/, "")));
        i += 1;
      }
      data[key] = listItems;
      continue;
    }

    if (rest.startsWith("[") && rest.endsWith("]")) {
      data[key] = parseInlineYamlArray(rest);
    } else {
      data[key] = unquoteYamlScalar(rest);
    }
    i += 1;
  }

  return {
    frontmatter: data,
    metadata,
    body: markdown.slice(match[0].length),
  };
}

function toStringArray(value) {
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof value === "string" && value.trim()) {
    return value
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function firstSentence(text) {
  const cleaned = text.replace(/\s+/g, " ").trim();
  const idx = cleaned.indexOf(". ");
  return idx !== -1 ? cleaned.slice(0, idx + 1) : cleaned;
}

function extractH1(body) {
  const match = body.match(/^#\s+(.+)$/m);
  return match ? match[1].trim() : null;
}

function main() {
  const skillsRepo = resolveSkillsRepo();
  const skillsDir = path.join(skillsRepo, "skills");
  const packsPath = path.join(skillsRepo, "packs", "packs.json");
  const catalogPath = path.join(MCP_ROOT, "servers", "catalog", "data", "catalog.json");

  // Optional catalog enrichment for audience/categories/tags/summary/compatibility
  const catalogBySlug = new Map();
  try {
    const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
    for (const rec of catalog.records ?? []) {
      if (rec.type === "skill" && typeof rec.slug === "string") {
        catalogBySlug.set(rec.slug, rec);
      }
    }
  } catch {
    // Enrichment is optional; SKILL.md remains the primary source of truth.
  }

  const rawPacks = JSON.parse(readFileSync(packsPath, "utf8"));
  const packList = Array.isArray(rawPacks.packs) ? rawPacks.packs : [];

  const packsBySkillSlug = new Map();
  const normalizedPacks = packList.map((pack) => {
    const rawMembers = Array.isArray(pack.members) ? pack.members : [];
    const members = rawMembers.map((m) => {
      const skillId = String(m.skillId ?? "");
      const slug = skillId.startsWith("skill:") ? skillId.slice("skill:".length) : skillId;
      if (!slug) {
        throw new Error(`Invalid member skillId "${skillId}" in pack "${pack.slug}"`);
      }
      const existing = packsBySkillSlug.get(slug) ?? [];
      if (!existing.includes(pack.slug)) existing.push(pack.slug);
      packsBySkillSlug.set(slug, existing);
      return {
        slug,
        skillId: `skill:${slug}`,
        role: String(m.role ?? "").trim(),
      };
    });

    return {
      slug: String(pack.slug),
      name: String(pack.title ?? pack.name ?? pack.slug),
      description: String(pack.summary ?? pack.description ?? ""),
      intro: String(pack.intro ?? ""),
      skills: members.map((m) => m.slug),
      members,
      createdAt: String(pack.createdAt ?? ""),
      updatedAt: String(pack.updatedAt ?? ""),
    };
  });

  const skillSlugs = readdirSync(skillsDir)
    .filter((entry) => statSync(path.join(skillsDir, entry)).isDirectory())
    .sort((a, b) => a.localeCompare(b));

  const slugSet = new Set(skillSlugs);
  for (const pack of normalizedPacks) {
    for (const memberSlug of pack.skills) {
      if (!slugSet.has(memberSlug)) {
        throw new Error(`Pack "${pack.slug}" references missing skill "${memberSlug}"`);
      }
    }
  }

  const skills = skillSlugs.map((slug) => {
    const filePath = path.join(skillsDir, slug, "SKILL.md");
    const markdown = readFileSync(filePath, "utf8");
    const { frontmatter, metadata, body } = parseFrontmatter(markdown, slug);
    const catalogRec = catalogBySlug.get(slug);

    const fmName = typeof frontmatter.name === "string" ? frontmatter.name : slug;
    if (fmName !== slug) {
      throw new Error(`Frontmatter name "${fmName}" does not match directory slug "${slug}"`);
    }
    const description =
      typeof frontmatter.description === "string" ? frontmatter.description.trim() : "";
    if (!description) {
      throw new Error(`SKILL.md for "${slug}" is missing a description`);
    }

    const title = extractH1(body) ?? catalogRec?.name ?? slug;
    const summary =
      (typeof catalogRec?.summary === "string" && catalogRec.summary.trim()) ||
      firstSentence(description);
    const license =
      (typeof frontmatter.license === "string" && frontmatter.license.trim()) || "MIT";
    const version =
      (typeof metadata.version === "string" && metadata.version.trim()) ||
      (typeof catalogRec?.version === "string" && catalogRec.version.trim()) ||
      "0.1.0";
    const homepage =
      (typeof metadata.homepage === "string" && metadata.homepage.trim()) ||
      `https://travelkit.dev/skills/${slug}`;

    const fmCategories = [
      ...toStringArray(metadata.categories),
      ...toStringArray(metadata.category),
    ];
    const categories =
      fmCategories.length > 0
        ? [...new Set(fmCategories)]
        : toStringArray(catalogRec?.categories);

    const rawAudience =
      (typeof metadata.audience === "string" && metadata.audience.trim().toLowerCase()) ||
      (typeof catalogRec?.audience === "string" && catalogRec.audience.trim().toLowerCase()) ||
      (categories.includes("engineering") ? "developer" : "agent");
    const audience = rawAudience === "developer" ? "developer" : "agent";

    const fmTags = toStringArray(metadata.tags);
    const tags = fmTags.length > 0 ? fmTags : toStringArray(catalogRec?.tags);

    const fmCompat = toStringArray(frontmatter.compatibility ?? metadata.compatibility);
    const catalogCompat = Array.isArray(catalogRec?.compatibility)
      ? catalogRec.compatibility.map((c) => String(c.client ?? "")).filter(Boolean)
      : [];
    const compatibility = fmCompat.length > 0 ? fmCompat : catalogCompat;

    const packs = packsBySkillSlug.get(slug) ?? [];

    const refsDir = path.join(skillsDir, slug, "references");
    const references = existsSync(refsDir)
      ? readdirSync(refsDir)
          .filter((name) => name.endsWith(".md") && statSync(path.join(refsDir, name)).isFile())
          .sort((a, b) => a.localeCompare(b))
          .map((name) => ({
            name,
            path: `references/${name}`,
            content: readFileSync(path.join(refsDir, name), "utf8"),
          }))
      : [];

    return {
      slug,
      name: title,
      description,
      summary,
      license,
      version,
      homepage,
      compatibility,
      category: categories[0] ?? (audience === "developer" ? "engineering" : "travel"),
      categories,
      audience,
      tags,
      packs,
      markdown,
      references,
    };
  });

  const allCategories = [...new Set(skills.flatMap((s) => s.categories))].sort((a, b) =>
    a.localeCompare(b),
  );

  const outPath = path.join(MCP_ROOT, "servers", "skills", "src", "data.generated.ts");
  mkdirSync(path.dirname(outPath), { recursive: true });

  const safeJson = (val) =>
    JSON.stringify(val, null, 2)
      .replaceAll("\u2028", "\\u2028")
      .replaceAll("\u2029", "\\u2029");

  const output = `/* eslint-disable */
// AUTO-GENERATED by scripts/sync-skills-data.mjs — DO NOT EDIT BY HAND.
// Source: travelkitdev/skills (50 first-party SKILL.md files + 8 curated packs).

export type SkillAudience = "agent" | "developer";

export interface SkillReference {
  readonly name: string;
  readonly path: string;
  readonly content: string;
}

export interface SkillRecord {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly summary: string;
  readonly license: string;
  readonly version: string;
  readonly homepage: string;
  readonly compatibility: readonly string[];
  readonly category: string;
  readonly categories: readonly string[];
  readonly audience: SkillAudience;
  readonly tags: readonly string[];
  readonly packs: readonly string[];
  readonly markdown: string;
  readonly references: readonly SkillReference[];
}

export interface SkillPackMember {
  readonly slug: string;
  readonly skillId: string;
  readonly role: string;
}

export interface SkillPack {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly intro: string;
  readonly skills: readonly string[];
  readonly members: readonly SkillPackMember[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export const SKILL_CATEGORIES: readonly string[] = ${safeJson(allCategories)};

export const SKILL_PACKS: readonly SkillPack[] = ${safeJson(normalizedPacks)};

export const SKILLS: readonly SkillRecord[] = ${safeJson(skills)};
`;

  writeFileSync(outPath, output, "utf8");
  const bytes = Buffer.byteLength(output, "utf8");
  console.log(
    `Generated ${path.relative(MCP_ROOT, outPath)}: ${skills.length} skills, ${normalizedPacks.length} packs, ${allCategories.length} categories (${(bytes / 1024).toFixed(1)} KB)`,
  );
}

main();
