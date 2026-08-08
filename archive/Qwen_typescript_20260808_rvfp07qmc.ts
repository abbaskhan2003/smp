import { Page } from "playwright";

export class HumanBehavior {
  private page: Page;
  private minDelay: number;
  private maxDelay: number;

  constructor(page: Page, minDelay = 2000, maxDelay = 8000) {
    this.page = page;
    this.minDelay = minDelay;
    this.maxDelay = maxDelay;
  }

  // Random delay between actions
  async wait(minMs?: number, maxMs?: number): Promise<void> {
    const min = minMs || this.minDelay;
    const max = maxMs || this.maxDelay;
    const delay = min + Math.random() * (max - min);
    await this.page.waitForTimeout(delay);
  }

  // Simulate human typing with variable speed
  async type(selector: string, text: string): Promise<void> {
    await this.page.click(selector, { clickCount: 3 }); // Select all first
    await this.wait(300, 800);

    for (const char of text) {
      await this.page.type(selector, char, {
        delay: 50 + Math.random() * 150, // 50-200ms per character
      });

      // Occasional pause (thinking)
      if (Math.random() < 0.05) {
        await this.wait(500, 2000);
      }
    }
  }

  // Simulate human scrolling
  async scroll(direction: "down" | "up" = "down", pixels?: number): Promise<void> {
    const distance = pixels || 300 + Math.random() * 500;
    const sign = direction === "down" ? 1 : -1;

    await this.page.mouse.wheel(0, distance * sign);
    await this.wait(500, 1500);
  }

  // Simulate mouse movement to element
  async moveToElement(selector: string): Promise<void> {
    const element = await this.page.$(selector);
    if (!element) return;

    const box = await element.boundingBox();
    if (!box) return;

    // Move in steps (not teleport)
    const steps = 10 + Math.floor(Math.random() * 20);
    await this.page.mouse.move(
      box.x + box.width / 2 + (Math.random() - 0.5) * 10,
      box.y + box.height / 2 + (Math.random() - 0.5) * 10,
      { steps }
    );
    await this.wait(200, 600);
  }

  // Click with human-like behavior
  async humanClick(selector: string): Promise<void> {
    await this.moveToElement(selector);
    await this.wait(100, 400);

    const element = await this.page.$(selector);
    if (element) {
      await element.click({
        delay: 50 + Math.random() * 100,
      });
    }
  }

  // Random page interaction (looks more human)
  async randomInteraction(): Promise<void> {
    const actions = [
      () => this.scroll("down", 200),
      () => this.scroll("up", 150),
      () => this.page.mouse.move(Math.random() * 800, Math.random() * 600),
      () => this.wait(1000, 3000),
    ];

    const action = actions[Math.floor(Math.random() * actions.length)];
    await action();
  }
}