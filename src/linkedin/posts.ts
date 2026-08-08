import fs from "node:fs";
import type { Page } from "playwright";
import { HumanBehavior } from "../browser/human-behavior.js";
import { S } from "../browser/selectors.js";
import { findFirst, goto, requireFirst } from "../browser/dom.js";
import { config } from "../config.js";
import type { ActionResult } from "./connections.js";

const FEED_URL = "https://www.linkedin.com/feed/";

export class LinkedInPosts {
  private human: HumanBehavior;

  constructor(private page: Page) {
    this.human = new HumanBehavior(page);
  }

  /**
   * Comments on a post. LinkedIn's comment box is a Quill contenteditable, so
   * everything goes through pressSequentially rather than a textarea fill.
   */
  async commentOnPost(postUrl: string, comment: string): Promise<ActionResult> {
    if (!/linkedin\.com/i.test(postUrl)) {
      return { success: false, message: `"${postUrl}" is not a LinkedIn URL.` };
    }

    await goto(this.page, postUrl);
    await this.human.wait(1_500, 3_000);
    await this.human.scroll("down", 300);

    // The editor is usually present already; if not, the Comment button
    // reveals it.
    let editor = await findFirst(this.page, S.post.commentEditor, { timeoutMs: 4_000 });
    if (!editor) {
      const commentBtn = await findFirst(this.page, S.post.commentButton, { timeoutMs: 4_000 });
      if (commentBtn) {
        await this.human.click(commentBtn);
        await this.human.wait(1_200, 2_400);
        editor = await findFirst(this.page, S.post.commentEditor, { timeoutMs: 6_000 });
      }
    }

    if (!editor) {
      return {
        success: false,
        message:
          "Comment box not found. The post may have comments disabled, be behind a login " +
          "wall, or the URL may point to something other than a single post.",
      };
    }

    await this.human.type(editor, comment, { clear: true });
    await this.human.wait(1_000, 2_200);

    if (config.dryRun) {
      return {
        success: false,
        message: "DRY_RUN: comment was typed but not submitted.",
        postUrl,
      };
    }

    // The submit button stays disabled until the editor registers input, so
    // find it only after typing.
    const submit = await findFirst(this.page, S.post.commentSubmit, { timeoutMs: 5_000 });
    if (!submit) {
      return {
        success: false,
        message: "Comment was typed but the submit button could not be located.",
        postUrl,
      };
    }

    if (await submit.isDisabled().catch(() => false)) {
      return {
        success: false,
        message: "Submit button is disabled — LinkedIn did not register the typed text.",
        postUrl,
      };
    }

    await this.human.click(submit);
    await this.human.wait(2_000, 3_500);

    return { success: true, message: "Comment posted.", postUrl };
  }

  async createPost(
    content: string,
    options: { imagePath?: string } = {},
  ): Promise<ActionResult> {
    if (options.imagePath && !fs.existsSync(options.imagePath)) {
      return { success: false, message: `Image not found at "${options.imagePath}".` };
    }

    await goto(this.page, FEED_URL);
    await this.human.wait(1_500, 3_000);

    const trigger = await requireFirst(this.page, "Start a post button", S.post.shareBoxTrigger, {
      timeoutMs: 8_000,
    });
    await this.human.click(trigger);
    await this.human.wait(1_500, 2_800);

    const editor = await requireFirst(this.page, "post editor", S.post.shareEditor, {
      timeoutMs: 8_000,
    });
    await this.human.type(editor, content);
    await this.human.wait(1_000, 2_000);

    if (options.imagePath) {
      const photoBtn = await findFirst(this.page, S.post.addPhotoButton, { timeoutMs: 4_000 });
      if (photoBtn) {
        await this.human.click(photoBtn);
        await this.human.wait(1_000, 2_000);

        const fileInput = await findFirst(this.page, S.post.fileInput, { timeoutMs: 5_000 });
        if (fileInput) {
          await fileInput.setInputFiles(options.imagePath);
          await this.human.wait(2_500, 4_500);
          const done = await findFirst(this.page, S.post.photoDoneButton, { timeoutMs: 5_000 });
          if (done) {
            await this.human.click(done);
            await this.human.wait(1_000, 2_000);
          }
        }
      }
    }

    if (config.dryRun) {
      return { success: false, message: "DRY_RUN: post composed but not published." };
    }

    const postBtn = await requireFirst(this.page, "Post button", S.post.sharePostButton, {
      timeoutMs: 6_000,
    });
    await this.human.click(postBtn);
    await this.human.wait(2_500, 4_500);

    return { success: true, message: "Post published." };
  }

  async getFeedPosts(limit = 10): Promise<Array<Record<string, string>>> {
    await goto(this.page, FEED_URL);
    await this.human.wait(2_000, 3_500);

    const collected = new Map<string, Record<string, string>>();
    const selector = S.post.feedPost.join(", ");

    // Feed is virtualized — scroll until we have enough or run out.
    for (let round = 0; round < 8 && collected.size < limit; round++) {
      const batch = await this.page
        .$$eval(selector, (nodes) =>
          nodes.map((el) => {
            const pick = (sel: string) =>
              el.querySelector(sel)?.textContent?.trim().replace(/\s+/g, " ") ?? "";
            const urn = el.getAttribute("data-urn") ?? "";
            return {
              urn,
              author:
                pick(".update-components-actor__title span[aria-hidden='true']") ||
                pick(".update-components-actor__title"),
              authorHeadline: pick(".update-components-actor__description"),
              text: (
                pick(".update-components-text") || pick(".feed-shared-update-v2__description")
              ).slice(0, 500),
              socialCounts: pick(".social-details-social-counts"),
              postUrl: urn ? `https://www.linkedin.com/feed/update/${urn}/` : "",
            };
          }),
        )
        .catch(() => [] as Array<Record<string, string>>);

      for (const post of batch) {
        if (post.urn && !collected.has(post.urn)) collected.set(post.urn, post);
      }

      if (collected.size >= limit) break;
      await this.human.scroll("down", 900);
      await this.human.wait(1_200, 2_500);
    }

    return [...collected.values()].slice(0, limit);
  }
}
