import { Page } from "playwright";
import { HumanBehavior } from "../browser/human-behavior.js";

export class LinkedInPosts {
  private page: Page;
  private human: HumanBehavior;

  constructor(page: Page) {
    this.page = page;
    this.human = new HumanBehavior(page);
  }

  async commentOnPost(postUrl: string, comment: string): Promise<{ success: boolean; message: string }> {
    try {
      await this.page.goto(postUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
      await this.human.wait(2000, 4000);
      await this.human.randomInteraction();

      // Scroll to comment box
      await this.human.scroll("down", 300);

      // Click on comment input
      const commentInput = await this.page.$('[data-test-id="comment-input"], .ql-editor[role="textbox"], textarea[aria-label*="comment" i]');
      
      if (!commentInput) {
        // Try clicking "Comment" button first
        const commentBtn = await this.page.$('button:has-text("Comment"), [aria-label*="Comment" i]');
        if (commentBtn) {
          await this.human.humanClick('button:has-text("Comment")');
          await this.human.wait(1000, 2000);
        }
      }

      // Find the comment textarea
      const textarea = await this.page.$('.ql-editor[role="textbox"], [data-test-id="comment-input"], textarea');
      if (!textarea) {
        return { success: false, message: "Comment input not found" };
      }

      await this.human.humanClick('.ql-editor[role="textbox"], [data-test-id="comment-input"], textarea');
      await this.human.wait(500, 1000);

      // Type the comment
      await this.human.type('.ql-editor[role="textbox"], [data-test-id="comment-input"], textarea', comment);
      await this.human.wait(1000, 2000);

      // Click submit
      const submitBtn = await this.page.$('button[data-test-id="comment-submit"], button:has-text("Comment"):not([aria-label]), button[aria-label*="Submit" i]');
      if (submitBtn) {
        await this.human.humanClick('button[data-test-id="comment-submit"], button:has-text("Comment"), button[aria-label*="Submit" i]');
      } else {
        // Try pressing Enter
        await this.page.keyboard.press("Enter");
      }

      await this.human.wait(2000, 3000);

      return { success: true, message: "Comment posted successfully" };
    } catch (error: any) {
      return { success: false, message: `Failed to comment: ${error.message}` };
    }
  }

  async createPost(content: string, options?: {
    image?: string;
    article?: boolean;
    poll?: { question: string; options: string[] };
  }): Promise<{ success: boolean; message: string }> {
    try {
      await this.page.goto("https://www.linkedin.com/feed/", {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });
      await this.human.wait(2000, 3000);

      // Click "Start a post"
      await this.human.humanClick('[data-test-id="feed-identity-module"] button, button:has-text("Start a post")');
      await this.human.wait(2000, 3000);

      // Type content
      const editor = await this.page.$('.ql-editor[role="textbox"], [data-test-id="share-box-draft-field"]');
      if (editor) {
        await this.human.type('.ql-editor[role="textbox"], [data-test-id="share-box-draft-field"]', content);
      }

      await this.human.wait(1000, 2000);

      // Add image if provided
      if (options?.image) {
        const photoBtn = await this.page.$('button[aria-label*="Add a photo" i], button:has-text("Photo")');
        if (photoBtn) {
          await this.human.humanClick('button[aria-label*="Add a photo" i], button:has-text("Photo")');
          await this.human.wait(1000, 2000);

          const fileInput = await this.page.$('input[type="file"]');
          if (fileInput) {
            await fileInput.setInputFiles(options.image);
            await this.human.wait(3000, 5000);

            // Click Done
            await this.human.humanClick('button:has-text("Done")');
            await this.human.wait(1000, 2000);
          }
        }
      }

      // Click Post
      await this.human.humanClick('button[data-test-id="share-box-share-form-actions"], button:has-text("Post")');
      await this.human.wait(3000, 5000);

      return { success: true, message: "Post created successfully" };
    } catch (error: any) {
      return { success: false, message: `Failed to create post: ${error.message}` };
    }
  }

  async getFeedPosts(limit: number = 10): Promise<any[]> {
    try {
      await this.page.goto("https://www.linkedin.com/feed/", {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });
      await this.human.wait(3000, 5000);

      // Scroll to load posts
      for (let i = 0; i < 3; i++) {
        await this.human.scroll("down", 800);
        await this.human.wait(1500, 3000);
      }

      const posts = await this.page.$$eval('[data-urn]', (elements, max) => {
        return elements.slice(0, max).map((el) => {
          const urn = el.getAttribute('data-urn') || '';
          const author = el.querySelector('.feed-shared-actor__name')?.textContent?.trim() || '';
          const text = el.querySelector('.feed-shared-text')?.textContent?.trim()?.substring(0, 300) || '';
          const likes = el.querySelector('[data-test-id="social-actions__reaction-count"]')?.textContent?.trim() || '0';
          const comments = el.querySelector('[data-test-id="social-actions__comment-count"]')?.textContent?.trim() || '0';
          const link = el.querySelector('a[href*="/feed/update/"]')?.getAttribute('href') || '';

          return { urn, author, text, likes, comments, link: link ? `https://www.linkedin.com${link}` : '' };
        });
      }, limit);

      return posts;
    } catch (error: any) {
      throw new Error(`Failed to get feed: ${error.message}`);
    }
  }
}