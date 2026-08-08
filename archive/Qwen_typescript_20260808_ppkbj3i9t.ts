import { Page } from "playwright";
import { HumanBehavior } from "../browser/human-behavior.js";

export class LinkedInProfile {
  private page: Page;
  private human: HumanBehavior;

  constructor(page: Page) {
    this.page = page;
    this.human = new HumanBehavior(page);
  }

  async updateProfile(fields: {
    headline?: string;
    about?: string;
    location?: string;
    industry?: string;
  }): Promise<{ success: boolean; message: string; updated: string[] }> {
    const updated: string[] = [];

    try {
      // Go to own profile
      await this.page.goto("https://www.linkedin.com/in/me/", {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });
      await this.human.wait(2000, 3000);

      // Click "Edit profile" / pencil icon
      const editBtn = await this.page.$('button[aria-label*="Edit profile" i], a[href*="/profile/edit"]');
      if (editBtn) {
        await this.human.humanClick('button[aria-label*="Edit profile" i], a[href*="/profile/edit"]');
        await this.human.wait(2000, 3000);
      }

      // Update headline
      if (fields.headline) {
        await this.updateSection('headline', fields.headline);
        updated.push('headline');
      }

      // Update about/summary
      if (fields.about) {
        await this.updateSection('about', fields.about);
        updated.push('about');
      }

      return { success: true, message: "Profile updated", updated };
    } catch (error: any) {
      return {
        success: false,
        message: `Profile update failed: ${error.message}`,
        updated,
      };
    }
  }

  private async updateSection(section: string, value: string): Promise<void> {
    // Click the edit pencil for the section
    const sectionSelectors: Record<string, string> = {
      headline: '[data-test-id="profile-header-edit-headline"], button[aria-label*="Edit headline" i]',
      about: '[data-test-id="profile-edit-about"], button[aria-label*="Edit about" i]',
      location: '[data-test-id="profile-edit-location"], button[aria-label*="Edit location" i]',
    };

    const editSelector = sectionSelectors[section];
    if (!editSelector) return;

    const editBtn = await this.page.$(editSelector);
    if (!editBtn) return;

    await this.human.humanClick(editSelector);
    await this.human.wait(1000, 2000);

    // Find the textarea/input
    const textarea = await this.page.$('textarea, input[type="text"]');
    if (textarea) {
      await this.human.type('textarea, input[type="text"]', value);
      await this.human.wait(500, 1000);
    }

    // Save
    await this.human.humanClick('button:has-text("Save"), button[data-test-modal-close-btn]');
    await this.human.wait(1000, 2000);
  }

  async getOwnProfile(): Promise<any> {
    try {
      await this.page.goto("https://www.linkedin.com/in/me/", {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });
      await this.human.wait(2000, 3000);

      return await this.page.evaluate(() => {
        const getText = (sel: string) => document.querySelector(sel)?.textContent?.trim() || '';
        return {
          name: getText('.text-heading-xlarge'),
          headline: getText('.text-body-medium.break-words'),
          location: getText('.text-body-small.pb2'),
          connections: getText('.t-bold > span'),
          about: getText('.pv-shared-text-with-see-more'),
          profileUrl: window.location.href,
        };
      });
    } catch (error: any) {
      throw new Error(`Failed to get profile: ${error.message}`);
    }
  }

  async analyzeProfile(): Promise<{
    score: number;
    suggestions: string[];
    current: any;
  }> {
    try {
      const profile = await this.getOwnProfile();
      const suggestions: string[] = [];
      let score = 0;

      // Basic analysis
      if (profile.headline && profile.headline.length > 10) {
        score += 20;
      } else {
        suggestions.push("Add a compelling headline (not just your job title)");
      }

      if (profile.about && profile.about.length > 100) {
        score += 20;
      } else {
        suggestions.push("Write a detailed 'About' section (at least 100 words)");
      }

      if (profile.location) {
        score += 10;
      } else {
        suggestions.push("Add your location");
      }

      // Check for profile photo
      await this.human.wait(1000, 2000);
      const hasPhoto = await this.page.$('.pv-top-card-profile-photo__image, img[alt*="profile photo"]');
      if (hasPhoto) {
        score += 20;
      } else {
        suggestions.push("Add a professional profile photo");
      }

      // Check for banner
      const hasBanner = await this.page.$('.profile-background-image, .pv-top-card__image');
      if (hasBanner) {
        score += 10;
      } else {
        suggestions.push("Add a background/banner image");
      }

      // Check experience
      const expSections = await this.page.$$('.pv-entity__position-group-pager');
      if (expSections.length > 0) {
        score += 10;
      } else {
        suggestions.push("Add your work experience");
      }

      // Check skills
      const skills = await this.page.$$('.pv-skill-category-entity__name-text');
      if (skills.length >= 5) {
        score += 10;
      } else {
        suggestions.push("Add at least 5 skills");
      }

      return {
        score: Math.min(100, score),
        suggestions,
        current: profile,
      };
    } catch (error: any) {
      throw new Error(`Profile analysis failed: ${error.message}`);
    }
  }
}