import { chromium, type BrowserContext, type Page } from "playwright";
import fs from "node:fs";
import { config } from "../config.js";
import { log } from "../logger.js";

/**
 * Owns exactly one persistent browser context for the account.
 *
 * Design notes (these differ deliberately from the original draft):
 *
 *  - `launchPersistentContext` against a real on-disk Chrome profile, not
 *    `storageState`. Cookies, localStorage, IndexedDB and device fingerprint
 *    all persist naturally, which is what makes LinkedIn treat the browser as
 *    a returning device instead of challenging it on every run.
 *  - The user agent is NOT randomized. A profile whose UA changes between
 *    sessions is a detection signal, not a defense. We let real Chrome report
 *    its own UA.
 *  - Images are NOT blocked. The draft aborted image requests for speed, but a
 *    "browser" that never fetches an image is trivially identifiable, and it
 *    also broke the profile-photo check in analyze_profile.
 */
export class SessionManager {
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private closing = false;

  isOpen(): boolean {
    return this.context !== null;
  }

  /** `forceHeaded` overrides the HEADLESS config — used by the login script,
   *  which is useless without a window the user can type into. */
  async launch(opts: { forceHeaded?: boolean } = {}): Promise<{
    context: BrowserContext;
    page: Page;
  }> {
    if (this.context && this.page && !this.page.isClosed()) {
      return { context: this.context, page: this.page };
    }

    fs.mkdirSync(config.profileDir, { recursive: true });

    const launchArgs = [
      "--disable-blink-features=AutomationControlled",
      "--disable-dev-shm-usage",
      "--no-first-run",
      "--no-default-browser-check",
      "--password-store=basic",
    ];

    const options = {
      headless: opts.forceHeaded ? false : config.headless,
      args: launchArgs,
      viewport: { width: 1440, height: 900 },
      locale: config.locale,
      timezoneId: config.timezone,
      // Chrome's own automation banner is a visual annoyance only, but the
      // `--enable-automation` switch it implies is a real fingerprint bit.
      ignoreDefaultArgs: ["--enable-automation"],
    };

    try {
      this.context = await chromium.launchPersistentContext(config.profileDir, {
        ...options,
        channel: config.browserChannel,
      });
      log.info(`Browser launched (channel: ${config.browserChannel})`);
    } catch (err) {
      log.warn(
        `Channel "${config.browserChannel}" unavailable, falling back to bundled Chromium`,
        String(err),
      );
      this.context = await chromium.launchPersistentContext(config.profileDir, options);
    }

    await this.applyStealth(this.context);

    this.context.setDefaultTimeout(30_000);
    this.context.setDefaultNavigationTimeout(45_000);

    const existing = this.context.pages();
    this.page = existing.length > 0 ? existing[0]! : await this.context.newPage();

    this.context.on("close", () => {
      if (!this.closing) log.warn("Browser context closed unexpectedly");
      this.context = null;
      this.page = null;
    });

    return { context: this.context, page: this.page };
  }

  /** The page every LinkedIn module works against. Relaunches if it died. */
  async getPage(): Promise<Page> {
    if (!this.context || !this.page || this.page.isClosed()) {
      const { page } = await this.launch();
      return page;
    }
    return this.page;
  }

  /**
   * Patches the handful of properties that headless/automated Chrome gets
   * wrong. With a real Chrome channel most of these are already correct;
   * these run as a belt-and-braces measure and are cheap.
   */
  private async applyStealth(context: BrowserContext): Promise<void> {
    await context.addInitScript(() => {
      // navigator.webdriver — the single most-checked flag.
      Object.defineProperty(navigator, "webdriver", { get: () => undefined });

      // Headless Chrome historically reports zero plugins.
      if (navigator.plugins.length === 0) {
        Object.defineProperty(navigator, "plugins", {
          get: () => [1, 2, 3, 4, 5].map(() => ({ name: "Chrome PDF Plugin" })),
        });
      }

      // Permissions.query for "notifications" returns a mismatched state
      // under automation.
      const originalQuery = window.navigator.permissions.query.bind(
        window.navigator.permissions,
      );
      window.navigator.permissions.query = (parameters: PermissionDescriptor) =>
        parameters.name === "notifications"
          ? Promise.resolve({ state: Notification.permission } as PermissionStatus)
          : originalQuery(parameters);
    });
  }

  async close(): Promise<void> {
    this.closing = true;
    try {
      await this.context?.close();
      log.info("Browser closed, profile persisted");
    } catch (err) {
      log.warn("Error during browser close", String(err));
    } finally {
      this.context = null;
      this.page = null;
      this.closing = false;
    }
  }
}

export const sessionManager = new SessionManager();
