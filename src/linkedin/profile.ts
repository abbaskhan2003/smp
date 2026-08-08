import type { Page } from "playwright";
import { HumanBehavior } from "../browser/human-behavior.js";
import { S } from "../browser/selectors.js";
import { exists, findFirst, goto, requireFirst, textOf } from "../browser/dom.js";
import { config } from "../config.js";
import { log } from "../logger.js";
import type { ActionResult } from "./connections.js";

const OWN_PROFILE_URL = "https://www.linkedin.com/in/me/";

export interface ProfileFields {
  headline?: string;
  about?: string;
}

export class LinkedInProfile {
  private human: HumanBehavior;

  constructor(private page: Page) {
    this.human = new HumanBehavior(page);
  }

  async getOwnProfile(): Promise<Record<string, unknown>> {
    await goto(this.page, OWN_PROFILE_URL);
    await this.human.wait(1_500, 3_000);

    // Expand the About section so we capture the full text, not the teaser.
    const seeMore = await findFirst(this.page, S.profile.showMoreText, { timeoutMs: 2_500 });
    if (seeMore) await seeMore.click().catch(() => {});
    await this.human.wait(500, 1_200);

    const about = await findFirst(this.page, S.profile.aboutSection, { timeoutMs: 3_000 });

    return {
      name: await textOf(this.page, S.profile.topCardName),
      headline: await textOf(this.page, S.profile.topCardHeadline),
      location: await textOf(this.page, S.profile.topCardLocation),
      about: about
        ? ((await about.textContent()) ?? "").trim().replace(/\s+/g, " ").replace(/^About\s*/i, "")
        : "",
      profileUrl: this.page.url().split("?")[0],
    };
  }

  /**
   * Updates headline and/or About.
   *
   * Headline lives in the "Edit intro" modal; About has its own modal. Both
   * are edited and saved independently, so a failure on one still commits the
   * other — hence the per-field `updated` / `failed` reporting.
   *
   * Location is deliberately not supported: it is a typeahead that requires
   * picking a LinkedIn-canonical region from a dropdown, and silently keeps
   * the old value if the typed text doesn't resolve. Change it by hand.
   */
  async updateProfile(fields: ProfileFields): Promise<ActionResult> {
    if (!fields.headline && !fields.about) {
      return { success: false, message: "Nothing to update — pass headline and/or about." };
    }
    if (fields.headline && fields.headline.length > 220) {
      return {
        success: false,
        message: `Headline is ${fields.headline.length} chars; LinkedIn's limit is 220.`,
      };
    }
    if (fields.about && fields.about.length > 2_600) {
      return {
        success: false,
        message: `About is ${fields.about.length} chars; LinkedIn's limit is 2,600.`,
      };
    }

    const updated: string[] = [];
    const failed: Array<{ field: string; reason: string }> = [];

    await goto(this.page, OWN_PROFILE_URL);
    await this.human.wait(1_500, 2_800);

    if (fields.headline) {
      try {
        await this.editViaModal(
          S.profile.editIntroButton,
          "Edit intro",
          S.profile.headlineField,
          fields.headline,
        );
        updated.push("headline");
      } catch (err) {
        failed.push({ field: "headline", reason: (err as Error).message });
      }
      await this.human.wait(1_500, 3_000);
    }

    if (fields.about) {
      try {
        await goto(this.page, OWN_PROFILE_URL);
        await this.human.wait(1_200, 2_400);
        await this.editViaModal(
          S.profile.editAboutButton,
          "Edit about",
          S.profile.aboutField,
          fields.about,
        );
        updated.push("about");
      } catch (err) {
        failed.push({ field: "about", reason: (err as Error).message });
      }
    }

    const allOk = failed.length === 0;
    return {
      success: allOk && updated.length > 0,
      message: allOk
        ? `Updated: ${updated.join(", ")}.`
        : `Updated: ${updated.join(", ") || "nothing"}. Failed: ${failed
            .map((f) => `${f.field} (${f.reason})`)
            .join("; ")}`,
      updated,
      failed,
    };
  }

  /** Opens a section's edit modal, replaces the field value, and saves. */
  private async editViaModal(
    openButton: readonly string[],
    label: string,
    field: readonly string[],
    value: string,
  ): Promise<void> {
    const editBtn = await requireFirst(this.page, `${label} button`, openButton, {
      timeoutMs: 6_000,
    });
    await this.human.click(editBtn);
    await this.human.wait(1_200, 2_400);

    const input = await requireFirst(this.page, `${label} field`, field, { timeoutMs: 6_000 });
    await this.human.type(input, value, { clear: true });
    await this.human.wait(700, 1_600);

    if (config.dryRun) {
      const dismiss = await findFirst(this.page, S.connect.dismissModal, { timeoutMs: 2_000 });
      if (dismiss) await dismiss.click().catch(() => {});
      throw new Error("DRY_RUN: edit staged but not saved");
    }

    const save = await requireFirst(this.page, `${label} save button`, S.profile.saveButton, {
      timeoutMs: 5_000,
    });
    await this.human.click(save);
    await this.human.wait(1_800, 3_200);

    // The modal closing is the save confirmation.
    if (await exists(this.page, S.connect.modal, { timeoutMs: 2_500 })) {
      throw new Error("save clicked but the modal stayed open — value may be invalid");
    }
  }

  /**
   * Scores the profile out of 100 and returns concrete suggestions.
   * Purely read-only — it changes nothing, so it costs no write budget.
   */
  async analyzeProfile(): Promise<{
    score: number;
    grade: string;
    suggestions: string[];
    current: Record<string, unknown>;
  }> {
    const profile = await this.getOwnProfile();
    const suggestions: string[] = [];
    let score = 0;

    const headline = String(profile.headline ?? "");
    const about = String(profile.about ?? "");

    // Headline — 20
    if (headline.length >= 60) {
      score += 20;
    } else if (headline.length >= 20) {
      score += 12;
      suggestions.push(
        `Headline is ${headline.length} chars. You get 220 — use them for specialty, ` +
          `outcomes and keywords recruiters actually search.`,
      );
    } else {
      suggestions.push("Write a real headline — not just your job title. It's your top search signal.");
    }

    // About — 20
    if (about.length >= 600) {
      score += 20;
    } else if (about.length >= 200) {
      score += 12;
      suggestions.push(`About is ${about.length} chars. Aim for 600+ to rank and to convert visitors.`);
    } else {
      suggestions.push("Add an About section of at least 3 paragraphs covering who you help and how.");
    }

    // Location — 5
    if (String(profile.location ?? "").length > 2) score += 5;
    else suggestions.push("Set your location — it drives recruiter and local-search filtering.");

    // Photo — 15
    if (await exists(this.page, S.profile.photo, { timeoutMs: 3_000 })) {
      score += 15;
    } else {
      suggestions.push("Add a professional profile photo. Profiles with one get far more engagement.");
    }

    // Banner — 10
    if (await exists(this.page, S.profile.banner, { timeoutMs: 2_500 })) {
      score += 10;
    } else {
      suggestions.push("Add a background banner — free visual real estate for your positioning.");
    }

    // Experience — 15
    const expCount = await this.countSectionItems(S.profile.experienceSection);
    if (expCount >= 2) score += 15;
    else if (expCount === 1) {
      score += 8;
      suggestions.push("Add more roles to Experience, each with a results-focused description.");
    } else suggestions.push("Add your work experience — this section carries heavy search weight.");

    // Education — 5
    if ((await this.countSectionItems(S.profile.educationSection)) > 0) score += 5;
    else suggestions.push("Add education, even if informal — it fills a section recruiters filter on.");

    // Skills — 10
    const skillCount = await this.countSectionItems(S.profile.skillsSection);
    if (skillCount >= 5) score += 10;
    else {
      score += Math.min(skillCount * 2, 8);
      suggestions.push(`You have ~${skillCount} skills listed. Add at least 5 (LinkedIn allows 50).`);
    }

    score = Math.min(100, score);
    const grade =
      score >= 90 ? "Excellent" : score >= 75 ? "Strong" : score >= 55 ? "Adequate" : "Needs work";

    log.info(`Profile analyzed: ${score}/100`);
    return { score, grade, suggestions, current: profile };
  }

  private async countSectionItems(candidates: readonly string[]): Promise<number> {
    const section = await findFirst(this.page, candidates, { timeoutMs: 3_000 });
    if (!section) return 0;
    return section
      .locator(S.profile.sectionListItem.join(", "))
      .count()
      .catch(() => 0);
  }
}
