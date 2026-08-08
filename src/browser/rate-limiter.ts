import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { log } from "../logger.js";

/**
 * Actions that change state on LinkedIn or on someone else's screen.
 * These are the ones that get accounts restricted, so they share one budget.
 */
export const WRITE_ACTIONS = [
  "connection_request",
  "comment",
  "create_post",
  "profile_update",
] as const;

export type WriteAction = (typeof WRITE_ACTIONS)[number];
export type ReadAction = "search" | "profile_view" | "feed_read";
export type ActionType = WriteAction | ReadAction;

function isWrite(type: ActionType): type is WriteAction {
  return (WRITE_ACTIONS as readonly string[]).includes(type);
}

/**
 * Per-action daily sub-caps, layered under the global daily cap.
 * Connection requests are the most heavily policed action on the platform;
 * LinkedIn's own weekly ceiling sits around 100 for most accounts, so 20/day
 * keeps a normal account comfortably inside it.
 */
const DAILY_SUB_CAPS: Record<WriteAction, number> = {
  connection_request: 20,
  comment: 25,
  create_post: 3,
  profile_update: 10,
};

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

interface ActionRecord {
  type: ActionType;
  timestamp: number;
}

export interface RateCheck {
  allowed: boolean;
  reason?: string;
  waitMs: number;
}

/**
 * Disk-backed so limits survive a server restart. The in-memory version in the
 * draft reset every time the MCP client relaunched the process, which meant the
 * daily cap was never actually enforced.
 */
export class RateLimiter {
  private actions: ActionRecord[] = [];

  constructor() {
    this.load();
  }

  private load(): void {
    try {
      if (fs.existsSync(config.rateLimitFile)) {
        const raw = JSON.parse(fs.readFileSync(config.rateLimitFile, "utf-8"));
        if (Array.isArray(raw?.actions)) {
          this.actions = raw.actions.filter(
            (a: ActionRecord) => typeof a?.timestamp === "number",
          );
        }
      }
    } catch (err) {
      log.warn("Could not read rate-limit state, starting fresh", String(err));
      this.actions = [];
    }
    this.prune();
  }

  private persist(): void {
    try {
      fs.mkdirSync(path.dirname(config.rateLimitFile), { recursive: true });
      fs.writeFileSync(
        config.rateLimitFile,
        JSON.stringify({ actions: this.actions }, null, 2),
        "utf-8",
      );
    } catch (err) {
      log.warn("Could not persist rate-limit state", String(err));
    }
  }

  /** Drops records older than 24h; nothing we track has a longer window. */
  private prune(): void {
    const cutoff = Date.now() - DAY_MS;
    this.actions = this.actions.filter((a) => a.timestamp > cutoff);
  }

  private within(ms: number, filter?: (a: ActionRecord) => boolean): ActionRecord[] {
    const cutoff = Date.now() - ms;
    return this.actions.filter((a) => a.timestamp > cutoff && (!filter || filter(a)));
  }

  check(type: ActionType): RateCheck {
    this.prune();
    const now = Date.now();

    // Reads are cheap but not free — a burst of 500 profile views is its own
    // red flag. They get a loose independent ceiling and nothing else.
    if (!isWrite(type)) {
      const readsLastHour = this.within(HOUR_MS, (a) => !isWrite(a.type)).length;
      const readCap = Math.max(60, config.maxActionsPerHour * 4);
      if (readsLastHour >= readCap) {
        return {
          allowed: false,
          waitMs: HOUR_MS,
          reason: `Read limit reached (${readCap}/hour). Pause before searching again.`,
        };
      }
      return { allowed: true, waitMs: 0 };
    }

    const writesLastDay = this.within(DAY_MS, (a) => isWrite(a.type));
    const writesLastHour = this.within(HOUR_MS, (a) => isWrite(a.type));

    if (writesLastDay.length >= config.maxActionsPerDay) {
      const oldest = writesLastDay[0]!;
      const waitMs = oldest.timestamp + DAY_MS - now;
      return {
        allowed: false,
        waitMs,
        reason:
          `Daily write limit reached (${config.maxActionsPerDay}). ` +
          `Resets in ${Math.ceil(waitMs / 3_600_000)}h.`,
      };
    }

    if (writesLastHour.length >= config.maxActionsPerHour) {
      const oldest = writesLastHour[0]!;
      const waitMs = oldest.timestamp + HOUR_MS - now;
      return {
        allowed: false,
        waitMs,
        reason:
          `Hourly write limit reached (${config.maxActionsPerHour}). ` +
          `Resets in ${Math.ceil(waitMs / 60_000)} min.`,
      };
    }

    const subCap = DAILY_SUB_CAPS[type];
    const sameTypeToday = this.within(DAY_MS, (a) => a.type === type).length;
    if (sameTypeToday >= subCap) {
      return {
        allowed: false,
        waitMs: DAY_MS,
        reason: `Daily limit for "${type}" reached (${subCap}/day).`,
      };
    }

    const lastWrite = writesLastHour[writesLastHour.length - 1];
    if (lastWrite) {
      const since = now - lastWrite.timestamp;
      if (since < config.minActionIntervalMs) {
        const waitMs = config.minActionIntervalMs - since;
        return {
          allowed: false,
          waitMs,
          reason:
            `Too soon after the last write action. ` +
            `Wait ${Math.ceil(waitMs / 1000)}s.`,
        };
      }
    }

    return { allowed: true, waitMs: 0 };
  }

  /**
   * Call only after an action actually executed. The draft recorded on
   * intent, so failed attempts silently ate the budget.
   */
  record(type: ActionType): void {
    this.actions.push({ type, timestamp: Date.now() });
    this.persist();
  }

  stats() {
    this.prune();
    const now = Date.now();
    const writesHour = this.within(HOUR_MS, (a) => isWrite(a.type));
    const writesDay = this.within(DAY_MS, (a) => isWrite(a.type));

    const perType = Object.fromEntries(
      WRITE_ACTIONS.map((t) => {
        const used = this.within(DAY_MS, (a) => a.type === t).length;
        return [t, { usedToday: used, dailyCap: DAILY_SUB_CAPS[t], remaining: Math.max(0, DAILY_SUB_CAPS[t] - used) }];
      }),
    );

    const lastWrite = writesDay[writesDay.length - 1];

    return {
      hourly: {
        used: writesHour.length,
        cap: config.maxActionsPerHour,
        remaining: Math.max(0, config.maxActionsPerHour - writesHour.length),
      },
      daily: {
        used: writesDay.length,
        cap: config.maxActionsPerDay,
        remaining: Math.max(0, config.maxActionsPerDay - writesDay.length),
      },
      perAction: perType,
      readsLastHour: this.within(HOUR_MS, (a) => !isWrite(a.type)).length,
      secondsUntilNextWriteAllowed: lastWrite
        ? Math.max(0, Math.ceil((lastWrite.timestamp + config.minActionIntervalMs - now) / 1000))
        : 0,
    };
  }
}

export const rateLimiter = new RateLimiter();
