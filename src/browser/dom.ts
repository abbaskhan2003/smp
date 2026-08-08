import type { Locator, Page } from "playwright";
import { INTERRUPT_URLS } from "./selectors.js";
import { log } from "../logger.js";

/**
 * Raised when LinkedIn interrupts automation with a login wall, security
 * checkpoint or CAPTCHA. Always surfaced to the caller rather than retried —
 * hammering a checkpoint is what turns a soft flag into a hard restriction.
 */
export class CheckpointError extends Error {
  constructor(public readonly url: string) {
    super(
      `LinkedIn security checkpoint hit (${url}). ` +
        `Automation stopped. Run \`npm run setup\` and clear it manually in the browser window.`,
    );
    this.name = "CheckpointError";
  }
}

/** Raised when no selector in a fallback chain matched. */
export class SelectorError extends Error {
  constructor(name: string, candidates: readonly string[]) {
    super(
      `Could not find "${name}" on the page. Tried ${candidates.length} selector(s): ` +
        `${candidates.join(" | ")}. LinkedIn likely changed its markup — update src/browser/selectors.ts.`,
    );
    this.name = "SelectorError";
  }
}

export function assertNoCheckpoint(page: Page): void {
  const url = page.url();
  if (INTERRUPT_URLS.some((frag) => url.includes(frag))) {
    throw new CheckpointError(url);
  }
}

/**
 * Tries each selector in order, returning a locator for the first that is
 * actually attached and visible. Returns null rather than throwing so callers
 * can branch on absence (e.g. "is there a Pending badge?").
 */
export async function findFirst(
  page: Page,
  candidates: readonly string[],
  opts: { timeoutMs?: number; scope?: Locator } = {},
): Promise<Locator | null> {
  const timeout = opts.timeoutMs ?? 4_000;
  // Split the budget across candidates so a long chain can't stall for minutes.
  const per = Math.max(600, Math.floor(timeout / candidates.length));

  for (const selector of candidates) {
    const locator = (opts.scope ?? page).locator(selector).first();
    try {
      await locator.waitFor({ state: "visible", timeout: per });
      return locator;
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

/** Same as findFirst but throws a descriptive SelectorError on miss. */
export async function requireFirst(
  page: Page,
  name: string,
  candidates: readonly string[],
  opts: { timeoutMs?: number; scope?: Locator } = {},
): Promise<Locator> {
  const found = await findFirst(page, candidates, opts);
  if (!found) {
    assertNoCheckpoint(page);
    throw new SelectorError(name, candidates);
  }
  return found;
}

/** First text content matching any candidate, or "" if none match. */
export async function textOf(
  page: Page,
  candidates: readonly string[],
  opts: { scope?: Locator; timeoutMs?: number } = {},
): Promise<string> {
  const locator = await findFirst(page, candidates, {
    timeoutMs: opts.timeoutMs ?? 2_000,
    scope: opts.scope,
  });
  if (!locator) return "";
  try {
    return ((await locator.textContent()) ?? "").trim().replace(/\s+/g, " ");
  } catch {
    return "";
  }
}

export async function exists(
  page: Page,
  candidates: readonly string[],
  opts: { scope?: Locator; timeoutMs?: number } = {},
): Promise<boolean> {
  return (await findFirst(page, candidates, {
    timeoutMs: opts.timeoutMs ?? 2_000,
    scope: opts.scope,
  })) !== null;
}

/**
 * Navigates and verifies we actually arrived somewhere usable.
 * `domcontentloaded` rather than `networkidle`: LinkedIn holds long-poll
 * connections open, so networkidle reliably times out.
 */
export async function goto(page: Page, url: string, timeoutMs = 45_000): Promise<void> {
  log.debug(`Navigating to ${url}`);
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
  await page.waitForTimeout(800 + Math.random() * 1200);
  assertNoCheckpoint(page);
}

/** Normalizes a profile URL to its canonical https://www.linkedin.com/in/<slug>/ form. */
export function normalizeProfileUrl(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/linkedin\.com\/in\/([^/?#]+)/i);
  if (!match) {
    throw new Error(
      `"${input}" is not a LinkedIn profile URL. Expected something like https://www.linkedin.com/in/some-person`,
    );
  }
  return `https://www.linkedin.com/in/${match[1]}/`;
}
