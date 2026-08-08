import type { Page } from "playwright";
import { HumanBehavior } from "../browser/human-behavior.js";
import { S } from "../browser/selectors.js";
import { exists, findFirst, goto, normalizeProfileUrl, requireFirst } from "../browser/dom.js";
import { config } from "../config.js";
import { log } from "../logger.js";

export interface ActionResult {
  success: boolean;
  message: string;
  [key: string]: unknown;
}

export class LinkedInConnections {
  private human: HumanBehavior;

  constructor(private page: Page) {
    this.human = new HumanBehavior(page);
  }

  /**
   * Sends a connection request, optionally with a note.
   *
   * LinkedIn's note field is capped at 300 characters, and free accounts get
   * a limited number of noted invites per month — beyond that the "Add a note"
   * button disappears and we send without one rather than failing.
   */
  async sendConnectionRequest(profileUrl: string, message?: string): Promise<ActionResult> {
    const url = normalizeProfileUrl(profileUrl);

    if (message && message.length > 300) {
      return {
        success: false,
        message: `Note is ${message.length} chars; LinkedIn's limit is 300.`,
      };
    }

    await goto(this.page, url);

    // Look like someone who actually read the profile before connecting.
    await this.human.browseIdly();

    if (await exists(this.page, S.connect.pendingIndicator, { timeoutMs: 2_500 })) {
      return { success: false, message: "An invitation to this person is already pending." };
    }

    let connectBtn = await findFirst(this.page, S.connect.connectButton, { timeoutMs: 4_000 });

    // On most profiles Connect is demoted into the "More" dropdown.
    if (!connectBtn) {
      const moreBtn = await findFirst(this.page, S.connect.moreButton, { timeoutMs: 4_000 });
      if (moreBtn) {
        await this.human.click(moreBtn);
        await this.human.wait(800, 1_800);
        connectBtn = await findFirst(this.page, S.connect.connectInDropdown, { timeoutMs: 4_000 });
      }
    }

    if (!connectBtn) {
      return {
        success: false,
        message:
          "No Connect control found. The profile may be out of network, already connected, " +
          "have invites disabled, or you may have hit LinkedIn's weekly invite ceiling.",
      };
    }

    await this.human.click(connectBtn);
    await this.human.wait(1_200, 2_500);

    // Adding a note is optional and its button is not always offered.
    let noteAttached = false;
    if (message) {
      const addNote = await findFirst(this.page, S.connect.addNoteButton, { timeoutMs: 3_000 });
      if (addNote) {
        await this.human.click(addNote);
        await this.human.wait(700, 1_600);

        const textarea = await findFirst(this.page, S.connect.noteTextarea, { timeoutMs: 4_000 });
        if (textarea) {
          await this.human.type(textarea, message, { clear: true });
          noteAttached = true;
          await this.human.wait(600, 1_400);
        }
      } else {
        log.warn("'Add a note' unavailable — sending invite without a note");
      }
    }

    if (config.dryRun) {
      const dismiss = await findFirst(this.page, S.connect.dismissModal, { timeoutMs: 2_000 });
      if (dismiss) await dismiss.click().catch(() => {});
      return {
        success: false,
        message: "DRY_RUN: reached the Send step and stopped without sending.",
        profileUrl: url,
        noteAttached,
      };
    }

    const sendBtn = await requireFirst(this.page, "Send invitation button", S.connect.sendButton, {
      timeoutMs: 5_000,
    });
    await this.human.click(sendBtn);
    await this.human.wait(1_800, 3_200);

    // The invite modal closing is our success signal.
    const modalStillOpen = await exists(this.page, S.connect.modal, { timeoutMs: 2_500 });
    if (modalStillOpen) {
      return {
        success: false,
        message:
          "Send was clicked but the dialog is still open — LinkedIn may have blocked the invite " +
          "(weekly limit) or shown an extra prompt.",
        profileUrl: url,
      };
    }

    return {
      success: true,
      message: noteAttached
        ? "Connection request sent with a personalized note."
        : "Connection request sent.",
      profileUrl: url,
      noteAttached,
    };
  }

  /** "People you may know" style suggestions from the My Network page. */
  async getSuggestions(limit = 10): Promise<Array<Record<string, string>>> {
    await goto(this.page, "https://www.linkedin.com/mynetwork/");
    await this.human.wait(2_000, 3_500);

    for (let i = 0; i < 3; i++) {
      await this.human.scroll("down", 700);
      await this.human.wait(900, 2_000);
    }

    const container = await findFirst(this.page, S.network.suggestionCard, { timeoutMs: 6_000 });
    if (!container) return [];

    const selector = S.network.suggestionCard.join(", ");
    return this.page.$$eval(
      selector,
      (nodes, max) =>
        nodes.slice(0, max).map((el) => {
          const pick = (sel: string) =>
            el.querySelector(sel)?.textContent?.trim().replace(/\s+/g, " ") ?? "";
          const anchor = el.querySelector('a[href*="/in/"]') as HTMLAnchorElement | null;
          return {
            name: pick(".discover-person-card__name") || pick('[class*="name"]'),
            headline:
              pick(".discover-person-card__occupation") || pick('[class*="occupation"]'),
            profileUrl: anchor?.href?.split("?")[0] ?? "",
          };
        }),
      limit,
    );
  }
}
