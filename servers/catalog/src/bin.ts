#!/usr/bin/env node
/**
 * `travelkit-catalog-mcp`: local stdio MCP server over the bundled TravelKit catalog snapshot.
 * stdio framing: one JSON-RPC message per line on stdin/stdout; diagnostics go to stderr only.
 * Makes no network requests.
 */
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

import { loadCatalog } from "./index.js";
import { ERROR, createMcpHandler } from "./mcp-server.js";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  name: string;
  version: string;
};

const catalog = loadCatalog();
const handle = createMcpHandler(catalog, { name: pkg.name, version: pkg.version });

function send(message: unknown) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
lines.on("line", (line) => {
  if (!line.trim()) return;
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    send({ jsonrpc: "2.0", id: null, error: { code: ERROR.parse, message: "Parse error" } });
    return;
  }
  try {
    const response = handle(message);
    if (response) send(response);
  } catch (error) {
    process.stderr.write(
      `travelkit-catalog-mcp: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    const id =
      typeof message === "object" && message && "id" in message
        ? (message as { id: unknown }).id
        : null;
    send({ jsonrpc: "2.0", id: id ?? null, error: { code: -32603, message: "Internal error" } });
  }
});
lines.on("close", () => {
  process.exitCode = 0;
  process.stdout.write("", () => process.exit(0));
});
process.stderr.write(
  `travelkit-catalog-mcp ${pkg.version}: ${catalog.records.length} records, snapshot ${catalog.snapshot.snapshotDate ?? "empty"}\n`,
);
