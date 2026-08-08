import type { Page } from "playwright";
import { HumanBehavior } from "../browser/human-behavior.js";
import { S } from "../browser/selectors.js";
import { CheckpointError, findFirst, requireFirst } from "../browser/dom.js";
import { config } from "../config.js";
import { log } from "../logger.js";

const FEED_URL = "https://www.linkedin.com/feed/";

export class NotLoggedInError extends Error {
  constructor() {
    super(
      "Not logged in to LinkedIn. Run `npm run setup` once to sign in by hand " +
        "(including 2FA); the session then persists in the browser profile.",
    );
    this.name = "NotLoggedInError";
  }
}

export class LinkedInAuth {
  /**
   * Cheap logged-in probe. Deliberately does NOT navigate if we're already on
   * a LinkedIn page — the draft hit /feed/ before every single tool call,
   * which doubled page loads and detection surface for no benefit.
   */
  static async isLoggedIn(page: Page): Promise<boolean> {
    try {
      if (!page.url().includes("linkedin.com")) {
        await page.goto(FEED_URL, { waitUntil: "domcontentloaded", timeout: 30_000 });
        await page.waitForTimeout(1_000);
      }

      const url = page.url();
      if (url.includes("/checkpoint/") || url.includes("/challenge")) {
        throw new CheckpointError(url);
      }
      if (url.includes("/login") || url.includes("/authwall") || url.includes("/uas/login")) {
        return false;
      }

      return (await findFirst(page, S.nav.globalNav, { timeoutMs: 6_000})) !== null;
    } catch (err) {
      if (err instanceof CheckpointError) throw err;
      return false;
    }
  }

  /** Throws unless the session is live. Every tool calls this first. */
  static async ensureLoggedIn(page: Page): Promise<void> {
    if (await LinkedInAuth.isLoggedIn(page)) return;

    if (config.password && config.email) {
      log.warn("Session expired — attempting password login (checkpoint risk)");
      await LinkedInAuth.passwordLogin(page, config.email, config.password);
      if (await LinkedInAuth.isLoggedIn(page)) return;
    }

    throw new NotLoggedInError();
  }

  /**
   * Fallback only. Interactive `npm run setup` is the supported path — a
   * scripted password login on a cold profile is the single most reliable way
   * to trigger a checkpoint.
   */
  static async passwordLogin(page: Page, email: string, password: string): Promise<void> {
    const human = new HumanBehavior(page, 800, 2_200);

    await page.goto("https://www.linkedin.com/login", {
      waitUntil: "domcontentloaded",
      timeout: 45_000,
    });
    await human.wait(1_500, 3_500);

    const userField = await requireFirst(page, "username input", S.auth.usernameInput);
    await human.type(userField, email, { clear: true });
    await human.wait(600, 1_600);

    const passField = await requireFirst(page, "password input", S.auth.passwordInput);
    await human.type(passField, password, { clear: true });
    await human.wait(700, 1_800);

    const submit = await requireFirst(page, "sign-in button", S.auth.submitButton);
    await human.click(submit);

    await page
      .waitForURL((url) => !url.pathname.includes("/login"), { timeout: 45_000 })
      .catch(() => {});
    await human.wait(2_000, 4_000);

    const url = page.url();
    if (url.includes("/checkpoint/") || url.includes("/challenge")) {
      throw new CheckpointError(url);
    }

    const error = await findFirst(page, S.auth.errorMessage, { timeoutMs: 2_000 });
    if (error) {
      const text = ((await error.textContent()) ?? "").trim();
      throw new Error(`LinkedIn rejected the login: ${text || "unknown error"}`);
    }
  }
}
