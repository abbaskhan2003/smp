import "dotenv/config";
import path from "node:path";

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

function bool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  return /^(1|true|yes|on)$/i.test(raw);
}

const sessionDir = path.resolve(process.env.SESSION_DIR || "./sessions");
const dataDir = path.resolve(process.env.DATA_DIR || "./data");

export const config = {
  email: process.env.LINKEDIN_EMAIL || "",
  password: process.env.LINKEDIN_PASSWORD || "",

  sessionDir,
  dataDir,
  /** Persistent Chrome profile. Keeping one stable profile is the single
   *  biggest factor in not tripping LinkedIn's security checkpoints. */
  profileDir: path.join(sessionDir, "chrome-profile"),
  rateLimitFile: path.join(dataDir, "rate-limit.json"),
  actionLogFile: path.join(dataDir, "actions.log"),

  // Write-action budget. Reads are tracked separately (see rate-limiter.ts).
  maxActionsPerHour: int("MAX_ACTIONS_PER_HOUR", 15),
  maxActionsPerDay: int("MAX_ACTIONS_PER_DAY", 80),
  minActionIntervalMs: int("MIN_ACTION_INTERVAL_MS", 90_000),

  // In-action human pacing, unrelated to the rate limit above.
  minDelayMs: int("MIN_DELAY_MS", 1_500),
  maxDelayMs: int("MAX_DELAY_MS", 5_000),

  browserChannel: process.env.BROWSER_CHANNEL || "chrome",
  headless: bool("HEADLESS", false),
  locale: process.env.LOCALE || "en-US",
  timezone: process.env.TIMEZONE || "America/New_York",

  dryRun: bool("DRY_RUN", false),
} as const;

export type Config = typeof config;
