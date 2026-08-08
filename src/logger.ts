import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

/**
 * An MCP server on stdio MUST NOT write to stdout — stdout is the JSON-RPC
 * channel and any stray byte corrupts the protocol. Everything goes to stderr.
 */
type Level = "debug" | "info" | "warn" | "error";

function emit(level: Level, msg: string, extra?: unknown): void {
  const line = `[${new Date().toISOString()}] ${level.toUpperCase()} ${msg}`;
  if (extra !== undefined) {
    process.stderr.write(`${line} ${safeJson(extra)}\n`);
  } else {
    process.stderr.write(`${line}\n`);
  }
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export const log = {
  debug: (msg: string, extra?: unknown) => emit("debug", msg, extra),
  info: (msg: string, extra?: unknown) => emit("info", msg, extra),
  warn: (msg: string, extra?: unknown) => emit("warn", msg, extra),
  error: (msg: string, extra?: unknown) => emit("error", msg, extra),
};

/**
 * Append-only audit trail of every write action attempted against the account.
 * Useful when LinkedIn flags something and you need to reconstruct what ran.
 */
export function auditAction(entry: {
  action: string;
  target?: string;
  success: boolean;
  detail?: string;
}): void {
  try {
    fs.mkdirSync(path.dirname(config.actionLogFile), { recursive: true });
    fs.appendFileSync(
      config.actionLogFile,
      `${JSON.stringify({ ts: new Date().toISOString(), ...entry })}\n`,
      "utf-8",
    );
  } catch (err) {
    log.warn("Failed to write audit log", String(err));
  }
}
