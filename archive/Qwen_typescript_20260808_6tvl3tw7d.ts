import { Page } from "playwright";
import { HumanBehavior } from "../browser/human-behavior.js";

export class LinkedInAuth {
  static async isLoggedIn(page: Page): Promise<boolean> {
    try {
      await page.goto("https://www.linkedin.com/feed/", { waitUntil: "domcontentloaded", timeout: 15000 });
      const url = page.url();

      // If redirected to login, not logged in
      if (url.includes("/login") || url.includes("/checkpoint") || url.includes("/authwall")) {
        return false;
      }

      // Check for feed elements
      const feedExists = await page.$('[data-test-id="feed-identity-module"]').catch(() => null);
      const navExists = await page.$('nav.global-nav').catch(() => null);

      return !!(feedExists || navExists);
    } catch {
      return false;
    }
  }

  static async login(page: Page, email: string, password: string): Promise<boolean> {
    const human = new HumanBehavior(page, 1000, 3000);

    try {
      await page.goto("https://www.linkedin.com/login", {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });

      await human.wait(2000, 4000);

      // Type email
      await human.type("#username", email);
      await human.wait(1000, 2000);

      // Type password
      await human.type("#password", password);
      await human.wait(1000, 2000);

      // Click sign in
      await human.humanClick('button[type="submit"]');

      // Wait for navigation
      await page.waitForURL("**/feed/**", { timeout: 30000 }).catch(async () => {
        // Check for 2FA / checkpoint
        const url = page.url();
        if (url.includes("checkpoint") || url.includes("verify")) {
          throw new Error("LinkedIn checkpoint/2FA detected. Manual intervention required.");
        }
      });

      await human.wait(3000, 5000);
      return true;
    } catch (error: any) {
      throw new Error(`Login failed: ${error.message}`);
    }
  }

  static async handleCheckpoint(page: Page): Promise<void> {
    // If LinkedIn shows a security checkpoint
    const url = page.url();
    if (url.includes("checkpoint")) {
      // Try clicking "Verify" or "Continue"
      const verifyBtn = await page.$('button:has-text("Verify")');
      if (verifyBtn) {
        await verifyBtn.click();
        await page.waitForTimeout(5000);
      }
    }
  }
}