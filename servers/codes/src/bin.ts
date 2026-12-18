#!/usr/bin/env node
/**
 * `travelkit-codes-mcp`: local stdio MCP server for ACRISS/SIPP and travel industry codes.
 * stdio framing: one JSON-RPC message per line on stdin/stdout; diagnostics go to stderr only.
 */
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

import { listCodeSystems } from "./index.js";
import { ERROR, createMcpHandler } from "./mcp-server.js";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  name: string;
  version: string;
};

const handle = createMcpHandler({ name: pkg.name, version: pkg.version });
const summary = listCodeSystems();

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
      `travelkit-codes-mcp: ${error instanceof Error ? error.message : String(error)}\n`,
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
  `travelkit-codes-mcp ${pkg.version}: ${summary.totalSystems} code systems, ${summary.totalLookupEntries} lookup entries\n`,
);
