import type { Page } from "playwright";
import { HumanBehavior } from "../browser/human-behavior.js";
import { S } from "../browser/selectors.js";
import { findFirst, goto, normalizeProfileUrl, textOf } from "../browser/dom.js";
import { log } from "../logger.js";

export interface ProspectCriteria {
  keywords?: string;
  title?: string;
  company?: string;
  location?: string;
  industry?: string;
  connectionDegrees?: Array<"1" | "2" | "3">;
  limit?: number;
}

export interface Prospect {
  name: string;
  headline: string;
  location: string;
  profileUrl: string;
  connectionDegree: string;
}

/** LinkedIn's `network` filter uses F(irst) / S(econd) / O(ut of network). */
const DEGREE_CODES: Record<string, string> = { "1": "F", "2": "S", "3": "O" };

export class LinkedInProspects {
  private human: HumanBehavior;

  constructor(private page: Page) {
    this.human = new HumanBehavior(page);
  }

  /**
   * Builds a people-search URL.
   *
   * Note on filters: LinkedIn's `title`, `currentCompany`, `geoUrn` and
   * `industry` params expect internal numeric IDs, not free text — passing
   * text is silently ignored. So free-text title/company/location/industry
   * are folded into the keyword query, which does work. `network` is the one
   * filter that takes literal codes.
   */
  private buildSearchUrl(criteria: ProspectCriteria, page: number): string {
    const keywordParts = [
      criteria.keywords,
      criteria.title,
      criteria.company,
      criteria.location,
      criteria.industry,
    ].filter((v): v is string => Boolean(v && v.trim()));

    const params = new URLSearchParams();
    if (keywordParts.length) params.set("keywords", keywordParts.join(" "));

    if (criteria.connectionDegrees?.length) {
      const codes = criteria.connectionDegrees
        .map((d) => DEGREE_CODES[d])
        .filter(Boolean);
      if (codes.length) {
        params.set("network", JSON.stringify(codes));
      }
    }

    if (page > 1) params.set("page", String(page));

    return `https://www.linkedin.com/search/results/people/?${params.toString()}`;
  }

  async searchPeople(criteria: ProspectCriteria): Promise<Prospect[]> {
    const limit = Math.min(criteria.limit ?? 25, 100);
    const results: Prospect[] = [];
    const seen = new Set<string>();
    const selector = S.search.resultItem.join(", ");

    // ~10 results per page; cap pages so a bad selector can't loop forever.
    const maxPages = Math.min(Math.ceil(limit / 10) + 1, 10);

    for (let pageNum = 1; pageNum <= maxPages && results.length < limit; pageNum++) {
      await goto(this.page, this.buildSearchUrl(criteria, pageNum));
      await this.human.wait(2_000, 3_500);

      // Results lazy-load; a couple of scrolls materializes the full page.
      await this.human.scroll("down", 800);
      await this.human.wait(900, 1_800);
      await this.human.scroll("down", 800);
      await this.human.wait(900, 1_800);

      const present = await findFirst(this.page, S.search.resultItem, { timeoutMs: 6_000 });
      if (!present) {
        log.warn(`No search results matched on page ${pageNum}`);
        break;
      }

      const batch = await this.page.$$eval(selector, (nodes) =>
        nodes.map((el) => {
          const clean = (s: string | null | undefined) =>
            (s ?? "").trim().replace(/\s+/g, " ");
          const anchor = el.querySelector('a[href*="/in/"]') as HTMLAnchorElement | null;

          // The visible name sits in an aria-hidden span; the sibling
          // visually-hidden span holds screen-reader duplicate text.
          const nameNode =
            el.querySelector('a[href*="/in/"] span[aria-hidden="true"]') ??
            el.querySelector('a[href*="/in/"] span span') ??
            anchor;

          const subtitles = Array.from(
            el.querySelectorAll("div.t-14, .entity-result__primary-subtitle, .entity-result__secondary-subtitle"),
          ).map((n) => clean(n.textContent));

          const degreeMatch = clean(el.textContent).match(/·\s*(1st|2nd|3rd)/);

          return {
            name: clean(nameNode?.textContent),
            headline: subtitles[0] ?? "",
            location: subtitles[1] ?? "",
            profileUrl: anchor?.href?.split("?")[0] ?? "",
            connectionDegree: degreeMatch?.[1] ?? "",
          };
        }),
      );

      let addedThisPage = 0;
      for (const p of batch) {
        if (!p.profileUrl || !p.profileUrl.includes("/in/")) continue;
        if (seen.has(p.profileUrl)) continue;
        seen.add(p.profileUrl);
        results.push(p);
        addedThisPage++;
        if (results.length >= limit) break;
      }

      // No new profiles means we've exhausted the result set.
      if (addedThisPage === 0) break;
    }

    return results.slice(0, limit);
  }

  /** Scrapes a single profile. Read-only. */
  async getProfileDetails(profileUrl: string): Promise<Record<string, unknown>> {
    const url = normalizeProfileUrl(profileUrl);
    await goto(this.page, url);
    await this.human.wait(1_500, 3_000);
    await this.human.scroll("down", 600);
    await this.human.wait(800, 1_600);

    const name = await textOf(this.page, S.profile.topCardName);
    const headline = await textOf(this.page, S.profile.topCardHeadline);
    const location = await textOf(this.page, S.profile.topCardLocation);

    const about = await this.sectionText(S.profile.aboutSection);
    const experience = await this.sectionItems(S.profile.experienceSection);
    const education = await this.sectionItems(S.profile.educationSection);
    const skills = await this.sectionItems(S.profile.skillsSection);

    return {
      name,
      headline,
      location,
      about,
      experience: experience.slice(0, 10),
      education: education.slice(0, 5),
      skills: skills.slice(0, 20).map((s) => s.title).filter(Boolean),
      profileUrl: url,
    };
  }

  private async sectionText(candidates: readonly string[]): Promise<string> {
    const section = await findFirst(this.page, candidates, { timeoutMs: 3_000 });
    if (!section) return "";
    const raw = ((await section.textContent()) ?? "").trim().replace(/\s+/g, " ");
    // Strip the leading section header and LinkedIn's duplicated a11y text.
    return raw.replace(/^About\s*/i, "").slice(0, 2_000);
  }

  /**
   * Profile sections all share the same list-row markup. Each row repeats its
   * text twice (once aria-hidden for sighted users, once visually-hidden for
   * screen readers), so we read only the aria-hidden copy.
   */
  private async sectionItems(
    candidates: readonly string[],
  ): Promise<Array<{ title: string; subtitle: string; meta: string }>> {
    const section = await findFirst(this.page, candidates, { timeoutMs: 3_000 });
    if (!section) return [];

    return section
      .locator(S.profile.sectionListItem.join(", "))
      .evaluateAll((nodes) =>
        nodes.map((el) => {
          const lines = Array.from(el.querySelectorAll('span[aria-hidden="true"]'))
            .map((n) => (n.textContent ?? "").trim().replace(/\s+/g, " "))
            .filter(Boolean);
          return {
            title: lines[0] ?? "",
            subtitle: lines[1] ?? "",
            meta: lines[2] ?? "",
          };
        }),
      )
      .catch(() => []);
  }
}
