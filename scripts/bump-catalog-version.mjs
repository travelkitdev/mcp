#!/usr/bin/env node
/**
 * Helpers for daily catalog snapshot sync:
 *  - `--check-content-diff`: compares HEAD vs working-tree `servers/catalog/data/catalog.json`
 *    semantically (ignoring `snapshotDate`-only churn) so empty syncs never trigger version bumps.
 *  - `--if-published`: bumps the patch version of `@travelkit/catalog` in both
 *    `servers/catalog/package.json` and `servers/catalog/server.json` (`version` & `packages[0].version`)
 *    ONLY if the current version is already published on npm (preventing duplicate bumps across
 *    consecutive sync runs before npm publish runs).
 *  - `--check-npm-status`: checks whether the local `@travelkit/catalog` version is already
 *    published on npm and emits `needs_publish=true|false` to `GITHUB_OUTPUT` so previously failed
 *    npm publish runs are automatically retried even when `catalog.json` has zero diff.
 *  - `--verify-health <url>`: post-deploy HTTP smoke check verifying `status: "ok"`,
 *    `catalogRecordCount`, `catalogSnapshotDate`, and optional `EXPECTED_BUILD_SHA`.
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

/**
 * Inspect local `@travelkit/catalog` version parity and determine whether it still needs
 * to be published to npm (e.g., after a bump or after a prior npm publish failure).
 */
export function checkCatalogPublishStatus({
  catalogDir = DEFAULT_CATALOG_DIR,
  publishedVersion = null,
} = {}) {
  const pkg = JSON.parse(fs.readFileSync(path.join(catalogDir, "package.json"), "utf8"));
  const server = JSON.parse(fs.readFileSync(path.join(catalogDir, "server.json"), "utf8"));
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
      `server.json version parity mismatch (package.json=${currentVersion}, server.json=${server.version}, packages[0]=${server.packages?.[0]?.version})`,
    );
  }
  const published = publishedVersion === currentVersion;
  return {
    name: pkg.name,
    version: currentVersion,
    published,
    needsPublish: !published,
  };
}

/**
 * Validate a live `GET /health` JSON payload returned by `mcp.travelkit.dev` after deploy.
 */
export function validateDeployedHealth(payload, expected = {}) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Deployed /health response is not a JSON object");
  }
  if (payload.status !== "ok") {
    throw new Error(`Deployed /health status expected "ok", got ${JSON.stringify(payload.status)}`);
  }
  if (
    expected.catalogRecordCount !== undefined &&
    payload.catalogRecordCount !== expected.catalogRecordCount
  ) {
    throw new Error(
      `Deployed /health catalogRecordCount (${payload.catalogRecordCount}) does not match expected (${expected.catalogRecordCount})`,
    );
  }
  if (
    expected.catalogSnapshotDate &&
    payload.catalogSnapshotDate !== expected.catalogSnapshotDate
  ) {
    throw new Error(
      `Deployed /health catalogSnapshotDate (${payload.catalogSnapshotDate}) does not match expected (${expected.catalogSnapshotDate})`,
    );
  }
  if (expected.buildSha && payload.buildSha !== expected.buildSha) {
    throw new Error(
      `Deployed /health buildSha (${payload.buildSha}) does not match expected (${expected.buildSha})`,
    );
  }
  return {
    ok: true,
    version: payload.version ?? null,
    buildSha: payload.buildSha ?? null,
    catalogRecordCount: payload.catalogRecordCount ?? null,
    catalogSnapshotDate: payload.catalogSnapshotDate ?? null,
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

async function verifyHealthEndpoint(url, expected, { attempts = 6, delayMs = 5_000 } = {}) {
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} from ${url}`);
      }
      const payload = await res.json();
      const verified = validateDeployedHealth(payload, expected);
      console.log(
        `✓ Post-deploy smoke check passed on attempt ${attempt}/${attempts}: ${url} (records=${verified.catalogRecordCount}, snapshot=${verified.catalogSnapshotDate}, buildSha=${verified.buildSha})`,
      );
      return verified;
    } catch (err) {
      lastError = err;
      if (attempt < attempts) {
        console.warn(
          `Post-deploy smoke check attempt ${attempt}/${attempts} failed (${err instanceof Error ? err.message : String(err)}); retrying in ${delayMs}ms...`,
        );
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  throw lastError ?? new Error(`Post-deploy smoke check failed for ${url}`);
}

async function main() {
  const argv = process.argv.slice(2);
  const args = new Set(argv);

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

  if (args.has("--check-npm-status")) {
    const pkg = JSON.parse(fs.readFileSync(path.join(DEFAULT_CATALOG_DIR, "package.json"), "utf8"));
    const publishedVersion = queryNpmPublishedVersion(pkg.name, pkg.version);
    const status = checkCatalogPublishStatus({
      catalogDir: DEFAULT_CATALOG_DIR,
      publishedVersion,
    });
    writeGithubOutput({
      version: status.version,
      published: String(status.published),
      needs_publish: String(status.needsPublish),
    });
    console.log(
      status.needsPublish
        ? `✓ ${status.name}@${status.version} is not yet on npm (needs_publish=true).`
        : `✓ ${status.name}@${status.version} is already published on npm (needs_publish=false).`,
    );
    return;
  }

  const verifyIdx = argv.indexOf("--verify-health");
  if (verifyIdx !== -1) {
    const healthUrl = argv[verifyIdx + 1] || "https://mcp.travelkit.dev/health";
    const snap = JSON.parse(
      fs.readFileSync(path.join(DEFAULT_CATALOG_DIR, "data/catalog.json"), "utf8"),
    );
    const expected = {
      catalogRecordCount: Array.isArray(snap.records) ? snap.records.length : snap.counts?.total,
      catalogSnapshotDate: snap.snapshotDate ?? undefined,
      buildSha: process.env.EXPECTED_BUILD_SHA?.trim() || undefined,
    };
    await verifyHealthEndpoint(healthUrl, expected);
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
  await main();
}
