#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import type { Page } from "playwright";

import { config } from "./config.js";
import { auditAction, log } from "./logger.js";
import { sessionManager } from "./browser/session-manager.js";
import { rateLimiter, type ActionType } from "./browser/rate-limiter.js";
import { CheckpointError, SelectorError } from "./browser/dom.js";
import { LinkedInAuth, NotLoggedInError } from "./linkedin/auth.js";
import { LinkedInConnections } from "./linkedin/connections.js";
import { LinkedInPosts } from "./linkedin/posts.js";
import { LinkedInProspects } from "./linkedin/prospects.js";
import { LinkedInProfile } from "./linkedin/profile.js";

const server = new McpServer({ name: "linkedin-mcp", version: "1.0.0" });

/** Serializes browser work — one page, so concurrent tool calls would collide. */
let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn);
  queue = next.catch(() => {});
  return next;
}

function ok(payload: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }] };
}

function err(payload: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
    isError: true,
  };
}

async function getPage(): Promise<Page> {
  const page = await sessionManager.getPage();
  await LinkedInAuth.ensureLoggedIn(page);
  return page;
}

/**
 * Wraps every tool: serializes browser access, enforces the rate limit,
 * records the action only if it actually ran, and maps errors to useful text.
 */
async function runTool<T>(
  action: ActionType,
  target: string | undefined,
  fn: (page: Page) => Promise<T>,
) {
  return serialize(async () => {
    const check = rateLimiter.check(action);
    if (!check.allowed) {
      log.warn(`Rate limited: ${action} — ${check.reason}`);
      return err({
        status: "rate_limited",
        action,
        message: check.reason,
        retryAfterSeconds: Math.ceil(check.waitMs / 1000),
        limits: rateLimiter.stats(),
      });
    }

    try {
      const page = await getPage();
      const result = await fn(page);

      // Only successful state changes consume budget.
      const succeeded =
        typeof result === "object" && result !== null && "success" in result
          ? Boolean((result as { success: unknown }).success)
          : true;

      if (succeeded) rateLimiter.record(action);
      auditAction({
        action,
        target,
        success: succeeded,
        detail:
          typeof result === "object" && result !== null && "message" in result
            ? String((result as { message: unknown }).message)
            : undefined,
      });

      return succeeded ? ok(result) : err({ status: "failed", ...(result as object) });
    } catch (error) {
      const e = error as Error;
      auditAction({ action, target, success: false, detail: e.message });

      if (e instanceof CheckpointError) {
        log.error("Checkpoint encountered — halting", e.message);
        return err({ status: "checkpoint", action, message: e.message });
      }
      if (e instanceof NotLoggedInError) {
        return err({ status: "not_logged_in", action, message: e.message });
      }
      if (e instanceof SelectorError) {
        return err({ status: "selector_stale", action, message: e.message });
      }
      log.error(`Tool ${action} failed`, e.message);
      return err({ status: "error", action, message: e.message });
    }
  });
}

// ── Tool 1: send_connection_request ────────────────────────────────
server.tool(
  "send_connection_request",
  "Send a LinkedIn connection request to a person's profile, optionally with a personalized note (max 300 chars). Rate limited; check get_rate_limit_status first if sending several.",
  {
    profileUrl: z.string().describe("LinkedIn profile URL, e.g. https://www.linkedin.com/in/someone"),
    message: z
      .string()
      .max(300)
      .optional()
      .describe("Personalized note, max 300 characters. Strongly improves acceptance rate."),
  },
  async ({ profileUrl, message }) =>
    runTool("connection_request", profileUrl, (page) =>
      new LinkedInConnections(page).sendConnectionRequest(profileUrl, message),
    ),
);

// ── Tool 2: comment_on_post ────────────────────────────────────────
server.tool(
  "comment_on_post",
  "Post a comment on a LinkedIn post, given the post's URL.",
  {
    postUrl: z.string().describe("URL of the LinkedIn post"),
    comment: z.string().min(1).max(1_250).describe("Comment text, max 1250 characters"),
  },
  async ({ postUrl, comment }) =>
    runTool("comment", postUrl, (page) => new LinkedInPosts(page).commentOnPost(postUrl, comment)),
);

// ── Tool 3: find_prospects ─────────────────────────────────────────
server.tool(
  "find_prospects",
  "Search LinkedIn for people matching criteria. Returns name, headline, location, connection degree and profile URL. Read-only.",
  {
    keywords: z.string().optional().describe("Free-text search terms"),
    title: z.string().optional().describe("Job title, folded into the keyword query"),
    company: z.string().optional().describe("Company name, folded into the keyword query"),
    location: z.string().optional().describe("Location, folded into the keyword query"),
    industry: z.string().optional().describe("Industry, folded into the keyword query"),
    connectionDegrees: z
      .array(z.enum(["1", "2", "3"]))
      .optional()
      .describe("Filter by connection degree: 1st, 2nd, or 3rd+"),
    limit: z.number().min(1).max(100).default(25).describe("Max results (default 25)"),
  },
  async (criteria) =>
    runTool("search", criteria.keywords, async (page) => {
      const results = await new LinkedInProspects(page).searchPeople(criteria);
      return { success: true, count: results.length, prospects: results };
    }),
);

// ── Tool 4: get_profile_details ────────────────────────────────────
server.tool(
  "get_profile_details",
  "Fetch a LinkedIn profile's details: headline, about, experience, education, skills. Read-only. Useful for personalizing a connection note before sending one.",
  { profileUrl: z.string().describe("LinkedIn profile URL") },
  async ({ profileUrl }) =>
    runTool("profile_view", profileUrl, async (page) => {
      const profile = await new LinkedInProspects(page).getProfileDetails(profileUrl);
      return { success: true, ...profile };
    }),
);

// ── Tool 5: update_profile ─────────────────────────────────────────
server.tool(
  "update_profile",
  "Update your own LinkedIn headline and/or About section. Location is not supported (it requires picking from LinkedIn's region typeahead).",
  {
    headline: z.string().max(220).optional().describe("New headline, max 220 chars"),
    about: z.string().max(2_600).optional().describe("New About section, max 2600 chars"),
  },
  async (fields) =>
    runTool("profile_update", "own-profile", (page) =>
      new LinkedInProfile(page).updateProfile(fields),
    ),
);

// ── Tool 6: analyze_profile ────────────────────────────────────────
server.tool(
  "analyze_profile",
  "Score your own LinkedIn profile out of 100 and get concrete optimization suggestions. Read-only — pair with update_profile to act on the suggestions.",
  {},
  async () =>
    runTool("profile_view", "own-profile", async (page) => {
      const analysis = await new LinkedInProfile(page).analyzeProfile();
      return { success: true, ...analysis };
    }),
);

// ── Tool 7: get_feed ───────────────────────────────────────────────
server.tool(
  "get_feed",
  "Read recent posts from your LinkedIn feed, with author, text and post URL. Read-only. Use it to find posts worth commenting on.",
  { limit: z.number().min(1).max(50).default(10) },
  async ({ limit }) =>
    runTool("feed_read", undefined, async (page) => {
      const posts = await new LinkedInPosts(page).getFeedPosts(limit);
      return { success: true, count: posts.length, posts };
    }),
);

// ── Tool 8: create_post ────────────────────────────────────────────
server.tool(
  "create_post",
  "Publish a new post to your LinkedIn feed, optionally with an image.",
  {
    content: z.string().min(1).max(3_000).describe("Post body, max 3000 characters"),
    imagePath: z.string().optional().describe("Absolute path to a local image to attach"),
  },
  async ({ content, imagePath }) =>
    runTool("create_post", undefined, (page) =>
      new LinkedInPosts(page).createPost(content, { imagePath }),
    ),
);

// ── Tool 9: get_connection_suggestions ─────────────────────────────
server.tool(
  "get_connection_suggestions",
  "Get 'People you may know' suggestions from your My Network page. Read-only.",
  { limit: z.number().min(1).max(50).default(10) },
  async ({ limit }) =>
    runTool("search", undefined, async (page) => {
      const people = await new LinkedInConnections(page).getSuggestions(limit);
      return { success: true, count: people.length, suggestions: people };
    }),
);

// ── Tool 10: get_rate_limit_status ─────────────────────────────────
server.tool(
  "get_rate_limit_status",
  "Show how much of the hourly and daily action budget is left, per action type. Costs nothing — call it before planning a batch of actions.",
  {},
  async () => ok({ status: "ok", dryRun: config.dryRun, limits: rateLimiter.stats() }),
);

// ── Startup ────────────────────────────────────────────────────────
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);

  log.info("LinkedIn MCP server ready (browser automation mode)");
  if (config.dryRun) log.warn("DRY_RUN is on — write actions will stop before submitting");
  log.info(
    `Limits: ${config.maxActionsPerHour}/hour, ${config.maxActionsPerDay}/day, ` +
      `min ${Math.round(config.minActionIntervalMs / 1000)}s between writes`,
  );

  // The browser launches lazily on first tool use, so the server registers
  // with the MCP client instantly instead of waiting on Chrome.

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info(`${signal} received, shutting down`);
    await sessionManager.close();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("uncaughtException", (e) => log.error("Uncaught exception", String(e)));
  process.on("unhandledRejection", (e) => log.error("Unhandled rejection", String(e)));
}

main().catch((e) => {
  log.error("Fatal startup error", String(e));
  process.exit(1);
});
