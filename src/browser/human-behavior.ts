import type { Locator, Page } from "playwright";
import { config } from "../config.js";

/** Randomized pacing and input that doesn't look machine-generated. */
export class HumanBehavior {
  constructor(
    private page: Page,
    private minDelay: number = config.minDelayMs,
    private maxDelay: number = config.maxDelayMs,
  ) {}

  /** Randomized pause. Defaults to the configured in-action range. */
  async wait(minMs?: number, maxMs?: number): Promise<void> {
    const min = minMs ?? this.minDelay;
    const max = maxMs ?? this.maxDelay;
    const delay = min + Math.random() * Math.max(0, max - min);
    await this.page.waitForTimeout(delay);
  }

  /**
   * Types with variable per-character delay and occasional thinking pauses.
   * Playwright's `pressSequentially` handles contenteditable (LinkedIn's
   * Quill editors) correctly, which `page.type` on a raw selector did not.
   */
  async type(locator: Locator, text: string, opts?: { clear?: boolean }): Promise<void> {
    await locator.scrollIntoViewIfNeeded().catch(() => {});
    await locator.click();
    await this.wait(200, 600);

    if (opts?.clear) {
      // Ctrl+A then Delete works for both <textarea> and contenteditable.
      await this.page.keyboard.press("Control+A");
      await this.wait(100, 300);
      await this.page.keyboard.press("Delete");
      await this.wait(200, 500);
    }

    // Chunk the text so we can insert natural pauses at word boundaries
    // without paying a per-character round trip for the whole string.
    const words = text.split(/(\s+)/);
    for (const word of words) {
      if (!word) continue;
      await locator.pressSequentially(word, { delay: 40 + Math.random() * 90 });
      if (Math.random() < 0.08) await this.wait(400, 1400);
    }
  }

  async scroll(direction: "down" | "up" = "down", pixels?: number): Promise<void> {
    const distance = pixels ?? 300 + Math.random() * 500;
    await this.page.mouse.wheel(0, direction === "down" ? distance : -distance);
    await this.wait(400, 1200);
  }

  /** Moves the cursor in steps toward a slightly off-center point, then clicks. */
  async click(locator: Locator): Promise<void> {
    await locator.scrollIntoViewIfNeeded().catch(() => {});
    await this.wait(200, 700);

    const box = await locator.boundingBox();
    if (box) {
      await this.page.mouse.move(
        box.x + box.width / 2 + (Math.random() - 0.5) * (box.width * 0.4),
        box.y + box.height / 2 + (Math.random() - 0.5) * (box.height * 0.4),
        { steps: 12 + Math.floor(Math.random() * 18) },
      );
      await this.wait(120, 400);
    }

    await locator.click({ delay: 40 + Math.random() * 90 });
  }

  /**
   * A bit of aimless scrolling before acting. Landing on a profile and
   * immediately clicking Connect is a recognisable bot pattern.
   */
  async browseIdly(): Promise<void> {
    const rounds = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < rounds; i++) {
      await this.scroll(Math.random() < 0.75 ? "down" : "up", 150 + Math.random() * 400);
      if (Math.random() < 0.4) {
        await this.page.mouse.move(
          200 + Math.random() * 900,
          150 + Math.random() * 600,
          { steps: 10 },
        );
      }
      await this.wait(600, 2200);
    }
  }
}
