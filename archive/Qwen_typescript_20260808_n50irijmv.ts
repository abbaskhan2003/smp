import { chromium, Browser, BrowserContext, Page } from "playwright-extra";
import stealth from "playwright-extra-plugin-stealth";
import path from "path";
import fs from "fs";
import { v4 as uuid } from "uuid";

// Apply stealth plugin
chromium.use(stealth());

const SESSION_DIR = process.env.SESSION_DIR || "./sessions";

interface SessionInfo {
  id: string;
  contextId: string;
  email: string;
  createdAt: number;
  lastActive: number;
}

export class SessionManager {
  private browser: Browser | null = null;
  private contexts: Map<string, BrowserContext> = new Map();
  private sessions: Map<string, SessionInfo> = new Map();

  async init(): Promise<void> {
    if (!fs.existsSync(SESSION_DIR)) {
      fs.mkdirSync(SESSION_DIR, { recursive: true });
    }

    this.browser = await chromium.launch({
      headless: false, // LinkedIn detects headless more aggressively
      args: [
        "--disable-blink-features=AutomationControlled",
        "--disable-features=IsolateOrigins,site-per-process",
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-accelerated-2d-canvas",
        "--disable-gpu",
        "--window-size=1920,1080",
      ],
    });
  }

  async createContext(email: string): Promise<{ context: BrowserContext; page: Page }> {
    const sessionId = uuid();
    const storagePath = path.join(SESSION_DIR, `${email.replace(/[^a-zA-Z0-9]/g, "_")}.json`);

    // Load existing session if available
    let storageState;
    if (fs.existsSync(storagePath)) {
      try {
        storageState = JSON.parse(fs.readFileSync(storagePath, "utf-8"));
      } catch {
        storageState = undefined;
      }
    }

    const context = await this.browser!.newContext({
      storageState,
      userAgent: this.getRandomUserAgent(),
      viewport: { width: 1920, height: 1080 },
      locale: "en-US",
      timezoneId: "America/New_York",
      geolocation: { longitude: -74.006, latitude: 40.7128 },
      permissions: ["geolocation"],
      extraHTTPHeaders: {
        "Accept-Language": "en-US,en;q=0.9",
        "Accept-Encoding": "gzip, deflate, br",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Connection": "keep-alive",
        "Upgrade-Insecure-Requests": "1",
      },
    });

    // Block images/fonts for performance (optional)
    await context.route("**/*.{png,jpg,jpeg,gif,svg,woff,woff2,ttf}", (route) =>
      route.abort()
    );

    // Set cookies to appear human
    await context.addCookies([
      {
        name: "li_theme",
        value: "system",
        domain: ".linkedin.com",
        path: "/",
      },
    ]);

    const page = await context.newPage();

    // Store session info
    const sessionInfo: SessionInfo = {
      id: sessionId,
      contextId: email,
      email,
      createdAt: Date.now(),
      lastActive: Date.now(),
    };
    this.sessions.set(sessionId, sessionInfo);
    this.contexts.set(sessionId, context);

    // Save session on close
    context.on("close", async () => {
      await this.saveSession(context, email);
    });

    return { context, page };
  }

  async saveSession(context: BrowserContext, email: string): Promise<void> {
    const storagePath = path.join(SESSION_DIR, `${email.replace(/[^a-zA-Z0-9]/g, "_")}.json`);
    const state = await context.storageState();
    fs.writeFileSync(storagePath, JSON.stringify(state, null, 2));
  }

  async getSession(email: string): Promise<{ context: BrowserContext; page: Page } | null> {
    for (const [id, info] of this.sessions) {
      if (info.email === email) {
        const context = this.contexts.get(id)!;
        const pages = context.pages();
        const page = pages[0] || await context.newPage();
        info.lastActive = Date.now();
        return { context, page };
      }
    }
    return null;
  }

  private getRandomUserAgent(): string {
    const agents = [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
    ];
    return agents[Math.floor(Math.random() * agents.length)];
  }

  async closeAll(): Promise<void> {
    for (const [id, context] of this.contexts) {
      const info = this.sessions.get(id);
      if (info) {
        await this.saveSession(context, info.email);
      }
      await context.close();
    }
    await this.browser?.close();
  }
}