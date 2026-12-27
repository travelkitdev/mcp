#!/usr/bin/env node
/**
 * Cross-platform helper for `pnpm run deploy:worker`.
 * Automatically passes `BUILD_SHA` (when inside a git checkout) and `BUILD_TIMESTAMP`
 * to `wrangler deploy`, while `workers/remote-mcp/wrangler.jsonc` also binds
 * `CF_VERSION_METADATA` so production deploys never fall back to `buildSha: "dev"`.
 */
import { execFileSync, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MCP_ROOT = path.resolve(__dirname, "..");

let gitSha = process.env.BUILD_SHA?.trim() || process.env.GITHUB_SHA?.trim() || "";
if (!gitSha) {
  try {
    gitSha = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: MCP_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    gitSha = "";
  }
}

const buildTimestamp =
  process.env.BUILD_TIMESTAMP?.trim() || new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

const wranglerArgs = [
  "exec",
  "wrangler",
  "deploy",
  "--config",
  "workers/remote-mcp/wrangler.jsonc",
];
if (gitSha) {
  wranglerArgs.push("--var", `BUILD_SHA:${gitSha}`);
}
wranglerArgs.push("--var", `BUILD_TIMESTAMP:${buildTimestamp}`, ...process.argv.slice(2));

const pnpmCmd = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const result = spawnSync(pnpmCmd, wranglerArgs, {
  cwd: MCP_ROOT,
  stdio: "inherit",
});

if (result.error) {
  console.error(result.error);
  process.exit(1);
}
process.exit(result.status ?? 0);
