#!/usr/bin/env node
/**
 * Synchronizes the packaged TravelKit catalog snapshot (`servers/catalog/data/catalog.json`)
 * either from a sibling `../travelkit.dev/packages/catalog` checkout (default) or live from
 * `https://travelkit.dev/catalog/v1/` (`--remote`, used by scheduled GitHub Actions).
 *
 * Usage:
 *   node scripts/sync-catalog-data.mjs          # copy snapshot from ../travelkit.dev
 *   node scripts/sync-catalog-data.mjs --remote # fetch live catalog from https://travelkit.dev
 *   node scripts/sync-catalog-data.mjs --check  # exit 1 if local snapshot differs from ../travelkit.dev
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mcpRoot = path.resolve(__dirname, "..");
const checkOnly = process.argv.includes("--check");
const remoteMode = process.argv.includes("--remote");
const dstCatalog = path.join(mcpRoot, "servers/catalog/data/catalog.json");

const TYPE_ORDER = { mcp: 0, skill: 1, api: 2, provider: 3, agent: 4 };

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "travelkit-mcp-catalog-sync/1.0" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function syncFromRemote() {
  const siteOrigin = (process.env.TRAVELKIT_SITE_URL || "https://travelkit.dev").replace(/\/+$/, "");
  const indexUrl = `${siteOrigin}/catalog/v1/index.json`;
  const existing = fs.existsSync(dstCatalog) ? JSON.parse(fs.readFileSync(dstCatalog, "utf8")) : null;
  const index = await fetchJson(indexUrl);
  const items = Array.isArray(index.items) ? index.items : [];
  if (items.length === 0) throw new Error(`Empty catalog index at ${indexUrl}`);

  const records = [];
  const links = {};
  const BATCH = 20;
  for (let i = 0; i < items.length; i += BATCH) {
    const chunk = items.slice(i, i + BATCH);
    const fetched = await Promise.all(
      chunk.map(async (item) => {
        const rec = await fetchJson(item.json);
        return { item, rec };
      }),
    );
    for (const { item, rec } of fetched) {
      records.push(rec);
      links[rec.id] = { page: item.url, json: item.json };
    }
  }

  records.sort(
    (a, b) =>
      (TYPE_ORDER[a.type] ?? 99) - (TYPE_ORDER[b.type] ?? 99) ||
      String(a.slug).localeCompare(String(b.slug)),
  );
  const sortedLinks = Object.fromEntries(records.map((r) => [r.id, links[r.id]]));

  const snapshot = {
    format: 1,
    catalogVersion: "v1",
    snapshotDate: index.generatedAt,
    source: indexUrl,
    siteUrl: siteOrigin,
    license: index.license ?? "CC-BY-4.0",
    licenseUrl: index.licenseUrl ?? "https://creativecommons.org/licenses/by/4.0/",
    attribution: `TravelKit (${siteOrigin}), CC BY 4.0`,
    counts: index.counts,
    categories: existing?.categories ?? [],
    records,
    links: sortedLinks,
  };

  const out = `${JSON.stringify(snapshot, null, 2)}\n`;
  fs.mkdirSync(path.dirname(dstCatalog), { recursive: true });
  fs.writeFileSync(dstCatalog, out, "utf8");
  console.log(
    `✓ synced ${dstCatalog} from ${siteOrigin} (${records.length} records, snapshot ${snapshot.snapshotDate})`,
  );
}

function syncFromLocal() {
  const sourceRoot = process.env.TRAVELKIT_WEB_ROOT
    ? path.resolve(process.env.TRAVELKIT_WEB_ROOT)
    : path.resolve(mcpRoot, "../travelkit.dev");
  const srcCatalog = path.join(sourceRoot, "packages/catalog/data/catalog.json");

  if (!fs.existsSync(srcCatalog)) {
    console.error(
      `Source catalog snapshot not found at ${srcCatalog}. Run 'pnpm catalog:package' in travelkit.dev first.`,
    );
    process.exit(1);
  }

  const srcRaw = fs.readFileSync(srcCatalog, "utf8");
  const srcParsed = JSON.parse(srcRaw);
  if (srcParsed.format !== 1 || !Array.isArray(srcParsed.records) || srcParsed.records.length === 0) {
    console.error("Invalid source catalog.json format.");
    process.exit(1);
  }

  if (checkOnly) {
    const dstRaw = fs.existsSync(dstCatalog) ? fs.readFileSync(dstCatalog, "utf8") : "";
    if (srcRaw !== dstRaw) {
      const dstParsed = dstRaw ? JSON.parse(dstRaw) : null;
      console.error(
        `Catalog snapshot drift detected: travelkit.dev has ${srcParsed.counts?.total ?? srcParsed.records.length} records (${srcParsed.snapshotDate}), mcp has ${dstParsed?.counts?.total ?? 0} (${dstParsed?.snapshotDate ?? "missing"}). Run 'pnpm run sync:catalog'.`,
      );
      process.exit(1);
    }
    console.log(
      `✓ mcp catalog snapshot in sync: ${srcParsed.counts?.total ?? srcParsed.records.length} records (${srcParsed.snapshotDate})`,
    );
    process.exit(0);
  }

  fs.mkdirSync(path.dirname(dstCatalog), { recursive: true });
  fs.writeFileSync(dstCatalog, srcRaw, "utf8");
  console.log(
    `✓ synced ${dstCatalog} (${srcParsed.counts?.total ?? srcParsed.records.length} records, snapshot ${srcParsed.snapshotDate})`,
  );
}

if (remoteMode) {
  syncFromRemote().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
} else {
  syncFromLocal();
}
