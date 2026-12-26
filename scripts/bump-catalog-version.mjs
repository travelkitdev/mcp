#!/usr/bin/env node
/**
 * Helpers for daily catalog snapshot sync:
 *  - `--check-content-diff`: compares HEAD vs working-tree `servers/catalog/data/catalog.json`
 *    semantically (ignoring `snapshotDate`-only churn) so empty syncs never trigger version bumps.
 *  - `--if-published`: bumps the patch version of `@travelkit/catalog` in both
 *    `servers/catalog/package.json` and `servers/catalog/server.json` (`version` & `packages[0].version`)
 *    ONLY if the current version is already published on npm (preventing duplicate bumps across
 *    consecutive sync runs before npm publish runs).
 *  - default (no flags): bumps patch version unconditionally.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MCP_ROOT = path.resolve(__dirname, "..");
const DEFAULT_CATALOG_DIR = path.join(MCP_ROOT, "servers/catalog");

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;

/** Increment the patch component of a strict `major.minor.patch` semver string. */
export function bumpPatchVersion(version) {
  const m = SEMVER_RE.exec(String(version).trim());
  if (!m) {
    throw new Error(`Invalid semver version "${version}": expected major.minor.patch`);
  }
  return `${m[1]}.${m[2]}.${Number(m[3]) + 1}`;
}

/**
 * Returns true if the semantic catalog snapshot content changed between two JSON strings.
 * Ignores timestamp-only `snapshotDate` updates when records, counts, links, and metadata are identical.
 */
export function hasCatalogContentChanged(prevRaw, nextRaw) {
  if (!prevRaw || !prevRaw.trim()) return true;
  if (prevRaw === nextRaw) return false;
  const prev = JSON.parse(prevRaw);
  const next = JSON.parse(nextRaw);
  const stripDate = (obj) => {
    const { snapshotDate: _ignored, ...rest } = obj ?? {};
    return rest;
  };
  return JSON.stringify(stripDate(prev)) !== JSON.stringify(stripDate(next));
}

/**
 * Bump `@travelkit/catalog` patch version across `package.json` and `server.json` in lockstep.
 * When `ifPublished` is true and `publishedVersion !== pkg.version`, skips bumping so an already
 * unpublished bump is not incremented repeatedly.
 */
export function bumpCatalogPackageFiles({
  catalogDir = DEFAULT_CATALOG_DIR,
  ifPublished = false,
  publishedVersion = null,
} = {}) {
  const pkgPath = path.join(catalogDir, "package.json");
  const serverPath = path.join(catalogDir, "server.json");

  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const server = JSON.parse(fs.readFileSync(serverPath, "utf8"));

  const currentVersion = pkg.version;
  if (!SEMVER_RE.test(String(currentVersion))) {
    throw new Error(`Invalid package.json version "${currentVersion}"`);
  }
  if (
    server.version !== currentVersion ||
    !Array.isArray(server.packages) ||
    server.packages.length === 0 ||
    server.packages[0].version !== currentVersion
  ) {
    throw new Error(
      `server.json version parity mismatch before bump (package.json=${currentVersion}, server.json=${server.version}, packages[0]=${server.packages?.[0]?.version})`,
    );
  }

  if (ifPublished && publishedVersion !== currentVersion) {
    return {
      bumped: false,
      previousVersion: currentVersion,
      nextVersion: currentVersion,
      reason: "current_version_not_yet_published",
    };
  }

  const nextVersion = bumpPatchVersion(currentVersion);
  pkg.version = nextVersion;
  server.version = nextVersion;
  server.packages[0].version = nextVersion;

  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");
  fs.writeFileSync(serverPath, `${JSON.stringify(server, null, 2)}\n`, "utf8");

  return {
    bumped: true,
    previousVersion: currentVersion,
    nextVersion,
    reason: ifPublished ? "bumped_published_version" : "bumped_unconditionally",
  };
}

function queryNpmPublishedVersion(pkgName, version) {
  try {
    const out = execFileSync("npm", ["view", `${pkgName}@${version}`, "version"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return out || null;
  } catch {
    return null;
  }
}

function writeGithubOutput(pairs) {
  const outFile = process.env.GITHUB_OUTPUT;
  if (!outFile) return;
  const lines = Object.entries(pairs).map(([k, v]) => `${k}=${v}`);
  fs.appendFileSync(outFile, `${lines.join("\n")}\n`, "utf8");
}

function main() {
  const args = new Set(process.argv.slice(2));

  if (args.has("--check-content-diff")) {
    const relPath = "servers/catalog/data/catalog.json";
    const absPath = path.join(MCP_ROOT, relPath);
    const nextRaw = fs.readFileSync(absPath, "utf8");
    let prevRaw = "";
    try {
      prevRaw = execFileSync("git", ["show", `HEAD:${relPath}`], {
        cwd: MCP_ROOT,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch {
      prevRaw = "";
    }
    const changed = hasCatalogContentChanged(prevRaw, nextRaw);
    if (!changed && prevRaw && prevRaw !== nextRaw) {
      // Restore HEAD copy when only snapshotDate changed with zero record/count/link changes.
      fs.writeFileSync(absPath, prevRaw, "utf8");
      console.log("Only snapshotDate changed with identical catalog content; restored HEAD snapshot.");
    }
    writeGithubOutput({ changed: String(changed) });
    console.log(changed ? "Catalog content changed." : "Catalog content is already up to date.");
    return;
  }

  const ifPublished = args.has("--if-published");
  const pkg = JSON.parse(fs.readFileSync(path.join(DEFAULT_CATALOG_DIR, "package.json"), "utf8"));
  const publishedVersion = ifPublished ? queryNpmPublishedVersion(pkg.name, pkg.version) : null;
  const result = bumpCatalogPackageFiles({
    catalogDir: DEFAULT_CATALOG_DIR,
    ifPublished,
    publishedVersion,
  });

  writeGithubOutput({
    bumped: String(result.bumped),
    version: result.nextVersion,
  });

  if (result.bumped) {
    console.log(
      `✓ bumped ${pkg.name} ${result.previousVersion} -> ${result.nextVersion} (package.json + server.json)`,
    );
  } else {
    console.log(
      `✓ kept ${pkg.name}@${result.nextVersion} (${result.reason}; ready for npm publish)`,
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
