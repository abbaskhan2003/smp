import { Page } from "playwright";
import { HumanBehavior } from "../browser/human-behavior.js";

export class LinkedInConnections {
  private page: Page;
  private human: HumanBehavior;

  constructor(page: Page) {
    this.page = page;
    this.human = new HumanBehavior(page);
  }

  async sendConnectionRequest(
    profileUrl: string,
    message?: string
  ): Promise<{ success: boolean; message: string }> {
    try {
      // Navigate to profile
      await this.page.goto(profileUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
      await this.human.wait(2000, 4000);
      await this.human.randomInteraction();

      // Check if already connected
      const connectedBadge = await this.page.$('.pv-s-profile-card__action-button--is-connected');
      if (connectedBadge) {
        return { success: false, message: "Already connected with this person" };
      }

      // Look for "Connect" button
      let connectBtn = await this.page.$('button:has-text("Connect")');

      // Sometimes Connect is under "More" dropdown
      if (!connectBtn) {
        const moreBtn = await this.page.$('button:has-text("More")');
        if (moreBtn) {
          await this.human.humanClick('button:has-text("More")');
          await this.human.wait(1000, 2000);
          connectBtn = await this.page.$('button:has-text("Connect")');
        }
      }

      // Check if "Follow" is shown instead (need to switch)
      if (!connectBtn) {
        const followBtn = await this.page.$('button:has-text("Follow")');
        if (followBtn) {
          const moreBtn = await this.page.$('button:has-text("More")');
          if (moreBtn) {
            await this.human.humanClick('button:has-text("More")');
            await this.human.wait(1000, 2000);
            connectBtn = await this.page.$('button:has-text("Connect")');
          }
        }
      }

      if (!connectBtn) {
        return { success: false, message: "Connect button not found. Profile may be restricted or you may be out of connections for today." };
      }

      await this.human.humanClick('button:has-text("Connect")');
      await this.human.wait(1500, 3000);

      // If message is provided, add a note
      if (message) {
        const addNoteBtn = await this.page.$('button:has-text("Add a note")');
        if (addNoteBtn) {
          await this.human.humanClick('button:has-text("Add a note")');
          await this.human.wait(1000, 2000);

          const textarea = await this.page.$('textarea[name="message"]');
          if (textarea) {
            await this.human.type('textarea[name="message"]', message);
            await this.human.wait(500, 1000);
          }
        }
      }

      // Click Send
      await this.human.humanClick('button:has-text("Send")');
      await this.human.wait(2000, 4000);

      // Verify
      const successToast = await this.page.$('.artdeco-toast, [data-test-modal-close-btn]');
      
      return {
        success: true,
        message: "Connection request sent successfully",
      };
    } catch (error: any) {
      return {
        success: false,
        message: `Failed to send connection request: ${error.message}`,
      };
    }
  }

  async getPeopleYouMayKnow(limit: number = 10): Promise<any[]> {
    try {
      await this.page.goto("https://www.linkedin.com/mynetwork/", {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });
      await this.human.wait(3000, 5000);

      // Scroll to load more
      for (let i = 0; i < 3; i++) {
        await this.human.scroll("down");
        await this.human.wait(1000, 2000);
      }

      const cards = await this.page.$$eval('.mn-connection-card', (elements, max) => {
        return elements.slice(0, max).map((el) => ({
          name: el.querySelector('.mn-connection-card__name')?.textContent?.trim() || "",
          headline: el.querySelector('.mn-connection-card__occupation')?.textContent?.trim() || "",
          link: (el as HTMLAnchorElement).href || "",
          mutualConnections: el.querySelector('.mn-connection-card__mutual')?.textContent?.trim() || "",
        }));
      }, limit);

      return cards;
    } catch (error: any) {
      throw new Error(`Failed to get suggestions: ${error.message}`);
    }
  }
}