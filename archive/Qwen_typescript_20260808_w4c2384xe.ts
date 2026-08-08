import { Page } from "playwright";
import { HumanBehavior } from "../browser/human-behavior.js";

export class LinkedInProspects {
  private page: Page;
  private human: HumanBehavior;

  constructor(page: Page) {
    this.page = page;
    this.human = new HumanBehavior(page);
  }

  async searchPeople(criteria: {
    keywords?: string;
    firstName?: string;
    lastName?: string;
    company?: string;
    location?: string;
    industry?: string;
    title?: string;
    connectionDegree?: ("1" | "2" | "3")[];
    limit?: number;
  }): Promise<any[]> {
    try {
      // Build LinkedIn search URL
      let searchUrl = "https://www.linkedin.com/search/results/people/?";
      const params = new URLSearchParams();

      if (criteria.keywords) params.set("keywords", criteria.keywords);
      if (criteria.firstName) params.set("firstName", criteria.firstName);
      if (criteria.lastName) params.set("lastName", criteria.lastName);
      if (criteria.company) params.set("currentCompany", criteria.company);
      if (criteria.location) params.set("location", criteria.location);
      if (criteria.industry) params.set("industry", criteria.industry);
      if (criteria.title) params.set("title", criteria.title);
      if (criteria.connectionDegrees) {
        params.set("network", criteria.connectionDegrees.map(d => `["${d}"]`).join(","));
      }

      searchUrl += params.toString();

      await this.page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
      await this.human.wait(3000, 5000);

      const limit = criteria.limit || 25;
      const allResults: any[] = [];

      // Scroll and collect results
      let lastHeight = 0;
      while (allResults.length < limit) {
        const results = await this.page.$$eval('.reusable-search__result-container', (elements) => {
          return elements.map((el) => {
            const name = el.querySelector('.entity-result__title-text a span')?.textContent?.trim() || '';
            const headline = el.querySelector('.entity-result__primary-subtitle')?.textContent?.trim() || '';
            const location = el.querySelector('.entity-result__secondary-subtitle')?.textContent?.trim() || '';
            const snippet = el.querySelector('.entity-result__simple-insight')?.textContent?.trim() || '';
            const link = (el.querySelector('.entity-result__title-text a') as HTMLAnchorElement)?.href || '';
            const mutualConnections = el.querySelector('.entity-result__simple-insight-see-more')?.textContent?.trim() || '';

            return { name, headline, location, snippet, link, mutualConnections };
          });
        });

        allResults.push(...results);

        // Scroll for more
        await this.human.scroll("down", 600);
        await this.human.wait(2000, 4000);

        const currentHeight = await this.page.evaluate(() => document.body.scrollHeight);
        if (currentHeight === lastHeight) break; // No more content
        lastHeight = currentHeight;

        if (allResults.length >= limit) break;
      }

      return allResults.slice(0, limit);
    } catch (error: any) {
      throw new Error(`Search failed: ${error.message}`);
    }
  }

  async getProfileDetails(profileUrl: string): Promise<any> {
    try {
      await this.page.goto(profileUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
      await this.human.wait(2000, 4000);
      await this.human.scroll("down", 300);

      const profile = await this.page.evaluate(() => {
        const getText = (sel: string) => document.querySelector(sel)?.textContent?.trim() || '';
        
        return {
          name: getText('.text-heading-xlarge'),
          headline: getText('.text-body-medium.break-words'),
          location: getText('.text-body-small.pb2'),
          connections: getText('.t-bold > span'),
          about: getText('.pv-shared-text-with-see-more'),
          experience: Array.from(document.querySelectorAll('.pv-entity__position-group-pager')).map(el => ({
            title: el.querySelector('.t-bold')?.textContent?.trim() || '',
            company: el.querySelector('.pv-entity__secondary-title')?.textContent?.trim() || '',
            duration: el.querySelector('.t-normal.t-black--light')?.textContent?.trim() || '',
          })),
          education: Array.from(document.querySelectorAll('.pv-education-entity')).map(el => ({
            school: el.querySelector('.pv-entity__school-name')?.textContent?.trim() || '',
            degree: el.querySelector('.pv-entity__degree-name')?.textContent?.trim() || '',
          })),
          skills: Array.from(document.querySelectorAll('.pv-skill-category-entity__name-text')).map(el =>
            el.textContent?.trim() || ''
          ),
        };
      });

      return profile;
    } catch (error: any) {
      throw new Error(`Failed to get profile: ${error.message}`);
    }
  }
}