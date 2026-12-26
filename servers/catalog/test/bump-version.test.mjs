import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  bumpCatalogPackageFiles,
  bumpPatchVersion,
  hasCatalogContentChanged,
} from "../../../scripts/bump-catalog-version.mjs";

test("bumpPatchVersion increments patch component and rejects invalid semver", () => {
  assert.equal(bumpPatchVersion("0.2.0"), "0.2.1");
  assert.equal(bumpPatchVersion("0.2.9"), "0.2.10");
  assert.equal(bumpPatchVersion("1.12.34"), "1.12.35");
  assert.throws(() => bumpPatchVersion("0.2"), /Invalid semver/);
  assert.throws(() => bumpPatchVersion("v0.2.0"), /Invalid semver/);
});

test("hasCatalogContentChanged detects record/count/link changes while ignoring snapshotDate-only churn", () => {
  const base = JSON.stringify({
    format: 1,
    catalogVersion: "v1",
    snapshotDate: "2026-12-25",
    counts: { total: 1 },
    categories: ["flights"],
    records: [{ id: "mcp:metasearch", url: "https://metasearch.com.tr" }],
    links: { "mcp:metasearch": { page: "https://travelkit.dev/mcp/metasearch" } },
  });
  const dateOnly = JSON.stringify({
    format: 1,
    catalogVersion: "v1",
    snapshotDate: "2026-12-26",
    counts: { total: 1 },
    categories: ["flights"],
    records: [{ id: "mcp:metasearch", url: "https://metasearch.com.tr" }],
    links: { "mcp:metasearch": { page: "https://travelkit.dev/mcp/metasearch" } },
  });
  const contentUpdated = JSON.stringify({
    format: 1,
    catalogVersion: "v1",
    snapshotDate: "2026-12-26",
    counts: { total: 1 },
    categories: ["flights"],
    records: [{ id: "mcp:metasearch", url: "https://metasearch.dev" }],
    links: { "mcp:metasearch": { page: "https://travelkit.dev/mcp/metasearch" } },
  });

  assert.equal(hasCatalogContentChanged(base, base), false);
  assert.equal(hasCatalogContentChanged(base, dateOnly), false);
  assert.equal(hasCatalogContentChanged(base, contentUpdated), true);
});

test("bumpCatalogPackageFiles bumps package.json + server.json in lockstep and skips duplicate bumps when unpublished", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tk-catalog-bump-"));
  try {
    fs.writeFileSync(
      path.join(tmpDir, "package.json"),
      JSON.stringify({ name: "@travelkit/catalog", mcpName: "dev.travelkit/catalog", version: "0.2.0" }, null, 2),
    );
    fs.writeFileSync(
      path.join(tmpDir, "server.json"),
      JSON.stringify(
        {
          name: "dev.travelkit/catalog",
          version: "0.2.0",
          packages: [{ registryType: "npm", identifier: "@travelkit/catalog", version: "0.2.0" }],
        },
        null,
        2,
      ),
    );

    // When 0.2.0 is already published on npm -> bumps to 0.2.1 across package.json & server.json
    const r1 = bumpCatalogPackageFiles({
      catalogDir: tmpDir,
      ifPublished: true,
      publishedVersion: "0.2.0",
    });
    assert.equal(r1.bumped, true);
    assert.equal(r1.previousVersion, "0.2.0");
    assert.equal(r1.nextVersion, "0.2.1");

    const pkg1 = JSON.parse(fs.readFileSync(path.join(tmpDir, "package.json"), "utf8"));
    const srv1 = JSON.parse(fs.readFileSync(path.join(tmpDir, "server.json"), "utf8"));
    assert.equal(pkg1.version, "0.2.1");
    assert.equal(srv1.version, "0.2.1");
    assert.equal(srv1.packages[0].version, "0.2.1");

    // On next daily sync before 0.2.1 is published (npm still shows 0.2.0 / null) -> does NOT double-bump!
    const r2 = bumpCatalogPackageFiles({
      catalogDir: tmpDir,
      ifPublished: true,
      publishedVersion: null,
    });
    assert.equal(r2.bumped, false);
    assert.equal(r2.nextVersion, "0.2.1");
    assert.equal(r2.reason, "current_version_not_yet_published");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
