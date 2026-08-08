import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { SessionManager } from "./browser/session-manager.js";
import { RateLimiter } from "./browser/rate-limiter.js";
import { LinkedInAuth } from "./linkedin/auth.js";
import { LinkedInConnections } from "./linkedin/connections.js";
import { LinkedInPosts } from "./linkedin/posts.js";
import { LinkedInProspects } from "./linkedin/prospects.js";
import { LinkedInProfile } from "./linkedin/profile.js";

const sessionManager = new SessionManager();
const rateLimiter = new RateLimiter(
  parseInt(process.env.MAX_ACTIONS_PER_HOUR || "30"),
  parseInt(process.env.MIN_DELAY_MS || "60000")
);

const server = new McpServer({
  name: "linkedin-mcp",
  version: "1.0.0",
});

// Helper to get authenticated page
async function getAuthedPage() {
  const email = process.env.LINKEDIN_EMAIL!;
  let session = await sessionManager.getSession(email);

  if (!session) {
    session = await sessionManager.createContext(email);
  }

  const { page } = session;

  // Check if logged in
  const isLoggedIn = await LinkedInAuth.isLoggedIn(page);
  if (!isLoggedIn) {
    await LinkedInAuth.login(page, email, process.env.LINKEDIN_PASSWORD!);
  }

  return page;
}

// Helper to check rate limits
function checkRateLimit(actionType: string) {
  const { allowed, waitMs, reason } = rateLimiter.canPerformAction(actionType);
  if (!allowed) {
    return { allowed: false, message: reason, waitMs };
  }
  rateLimiter.recordAction(actionType);
  return { allowed: true };
}

// ═══════════════════════════════════════════
// TOOL 1: Send Connection Request
// ═══════════════════════════════════════════
server.tool(
  "send_connection_request",
  "Send a LinkedIn connection request to a profile. Optionally include a personalized message.",
  {
    profileUrl: z.string().url().describe("Full LinkedIn profile URL"),
    message: z.string().max(300).optional().describe("Personalized connection note (max 300 chars)"),
  },
  async ({ profileUrl, message }) => {
    const rateCheck = checkRateLimit("connection_request");
    if (!rateCheck.allowed) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ status: "rate_limited", message: rateCheck.message }) }],
        isError: true,
      };
    }

    try {
      const page = await getAuthedPage();
      const connections = new LinkedInConnections(page);
      const result = await connections.sendConnectionRequest(profileUrl, message);

      return {
        content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
        isError: !result.success,
      };
    } catch (error: any) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ status: "error", message: error.message }) }],
        isError: true,
      };
    }
  }
);

// ═══════════════════════════════════════════
// TOOL 2: Comment on Post
// ═══════════════════════════════════════════
server.tool(
  "comment_on_post",
  "Add a comment to a LinkedIn post",
  {
    postUrl: z.string().url().describe("URL of the LinkedIn post"),
    comment: z.string().min(1).max(1250).describe("Comment text"),
  },
  async ({ postUrl, comment }) => {
    const rateCheck = checkRateLimit("comment");
    if (!rateCheck.allowed) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ status: "rate_limited", message: rateCheck.message }) }],
        isError: true,
      };
    }

    try {
      const page = await getAuthedPage();
      const posts = new LinkedInPosts(page);
      const result = await posts.commentOnPost(postUrl, comment);

      return {
        content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
        isError: !result.success,
      };
    } catch (error: any) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ status: "error", message: error.message }) }],
        isError: true,
      };
    }
  }
);

// ═══════════════════════════════════════════
// TOOL 3: Find Prospects
// ═══════════════════════════════════════════
server.tool(
  "find_prospects",
  "Search for prospects/leads on LinkedIn with advanced filters",
  {
    keywords: z.string().optional().describe("Search keywords"),
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    company: z.string().optional().describe("Current company"),
    location: z.string().optional(),
    industry: z.string().optional(),
    title: z.string().optional().describe("Job title"),
    connectionDegrees: z.array(z.enum(["1", "2", "3"])).optional().describe("1st, 2nd, 3rd degree connections"),
    limit: z.number().min(1).max(100).default(25),
  },
  async (criteria) => {
    const rateCheck = checkRateLimit("search");
    if (!rateCheck.allowed) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ status: "rate_limited", message: rateCheck.message }) }],
        isError: true,
      };
    }

    try {
      const page = await getAuthedPage();
      const prospects = new LinkedInProspects(page);
      const results = await prospects.searchPeople(criteria);

      return {
        content: [{
          type: "text" as const,
          text: JSON.stringify({
            status: "success",
            count: results.length,
            prospects: results,
          }, null, 2),
        }],
      };
    } catch (error: any) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ status: "error", message: error.message }) }],
        isError: true,
      };
    }
  }
);

// ═══════════════════════════════════════════
// TOOL 4: Get Profile Details
// ═══════════════════════════════════════════
server.tool(
  "get_profile_details",
  "Get detailed information about a LinkedIn profile",
  {
    profileUrl: z.string().url().describe("LinkedIn profile URL"),
  },
  async ({ profileUrl }) => {
    try {
      const page = await getAuthedPage();
      const prospects = new LinkedInProspects(page);
      const profile = await prospects.getProfileDetails(profileUrl);

      return {
        content: [{ type: "text" as const, text: JSON.stringify(profile, null, 2) }],
      };
    } catch (error: any) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ status: "error", message: error.message }) }],
        isError: true,
      };
    }
  }
);

// ═══════════════════════════════════════════
// TOOL 5: Update Profile
// ═══════════════════════════════════════════
server.tool(
  "update_profile",
  "Update your own LinkedIn profile (headline, about, location)",
  {
    headline: z.string().max(220).optional().describe("New headline"),
    about: z.string().max(2600).optional().describe("New about/summary section"),
    location: z.string().optional().describe("New location"),
  },
  async (fields) => {
    const rateCheck = checkRateLimit("profile_update");
    if (!rateCheck.allowed) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ status: "rate_limited", message: rateCheck.message }) }],
        isError: true,
      };
    }

    try {
      const page = await getAuthedPage();
      const profile = new LinkedInProfile(page);
      const result = await profile.updateProfile(fields);

      return {
        content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
        isError: !result.success,
      };
    } catch (error: any) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ status: "error", message: error.message }) }],
        isError: true,
      };
    }
  }
);

// ═══════════════════════════════════════════
// TOOL 6: Analyze & Optimize Profile
// ═══════════════════════════════════════════
server.tool(
  "analyze_profile",
  "Analyze your LinkedIn profile and get optimization suggestions",
  {},
  async () => {
    try {
      const page = await getAuthedPage();
      const profile = new LinkedInProfile(page);
      const analysis = await profile.analyzeProfile();

      return {
        content: [{ type: "text" as const, text: JSON.stringify(analysis, null, 2) }],
      };
    } catch (error: any) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ status: "error", message: error.message }) }],
        isError: true,
      };
    }
  }
);

// ═══════════════════════════════════════════
// TOOL 7: Get Feed
// ═══════════════════════════════════════════
server.tool(
  "get_feed",
  "Get recent posts from your LinkedIn feed",
  {
    limit: z.number().min(1).max(50).default(10),
  },
  async ({ limit }) => {
    try {
      const page = await getAuthedPage();
      const posts = new LinkedInPosts(page);
      const feed = await posts.getFeedPosts(limit);

      return {
        content: [{
          type: "text" as const,
          text: JSON.stringify({ status: "success", posts: feed }, null, 2),
        }],
      };
    } catch (error: any) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ status: "error", message: error.message }) }],
        isError: true,
      };
    }
  }
);

// ═══════════════════════════════════════════
// TOOL 8: Create Post
// ═══════════════════════════════════════════
server.tool(
  "create_post",
  "Create a new LinkedIn post",
  {
    content: z.string().max(3000).describe("Post content"),
    imagePath: z.string().optional().describe("Path to image file to attach"),
  },
  async ({ content, imagePath }) => {
    const rateCheck = checkRateLimit("create_post");
    if (!rateCheck.allowed) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ status: "rate_limited", message: rateCheck.message }) }],
        isError: true,
      };
    }

    try {
      const page = await getAuthedPage();
      const posts = new LinkedInPosts(page);
      const result = await posts.createPost(content, { image: imagePath });

      return {
        content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
        isError: !result.success,
      };
    } catch (error: any) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ status: "error", message: error.message }) }],
        isError: true,
      };
    }
  }
);

// ═══════════════════════════════════════════
// TOOL 9: Rate Limit Status
// ═══════════════════════════════════════════
server.tool(
  "get_rate_limit_status",
  "Check current rate limit status",
  {},
  async () => {
    const stats = rateLimiter.getStats();
    return {
      content: [{ type: "text" as const, text: JSON.stringify(stats, null, 2) }],
    };
  }
);

// ═══════════════════════════════════════════
// Start Server
// ═══════════════════════════════════════════
async function main() {
  await sessionManager.init();

  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error("✅ LinkedIn MCP Server running (browser automation mode)");
  console.error("⚠️  WARNING: This uses browser automation which violates LinkedIn ToS");

  // Graceful shutdown
  process.on("SIGINT", async () => {
    console.error("Shutting down...");
    await sessionManager.closeAll();
    process.exit(0);
  });
}

main().catch(console.error);