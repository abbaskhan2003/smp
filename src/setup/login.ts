/**
 * One-time interactive login.
 *
 *   npm run setup
 *
 * Opens a real Chrome window against the persistent profile and waits for you
 * to sign in by hand — including 2FA, CAPTCHA, or any device verification.
 * Once the feed loads, the session is stored in the profile directory and the
 * MCP server reuses it silently from then on.
 *
 * Doing it this way means the password never has to live in a config file, and
 * it avoids the scripted-login checkpoint that a cold automated sign-in
 * reliably triggers.
 */
import { sessionManager } from "../browser/session-manager.js";
import { LinkedInAuth } from "../linkedin/auth.js";
import { config } from "../config.js";

const TIMEOUT_MS = 5 * 60 * 1_000;
const POLL_MS = 3_000;

function say(msg: string) {
  process.stderr.write(`${msg}\n`);
}

async function main() {
  say("");
  say("═══════════════════════════════════════════════════════");
  say("  LinkedIn MCP — one-time login");
  say("═══════════════════════════════════════════════════════");
  say("");
  say(`Profile directory: ${config.profileDir}`);
  say("");

  if (config.headless) {
    say("⚠  HEADLESS=true in .env. Forcing a visible window for this login.");
    say("");
  }

  // A visible window is mandatory here regardless of config.
  const { page } = await sessionManager.launch({ forceHeaded: true });

  if (await LinkedInAuth.isLoggedIn(page).catch(() => false)) {
    say("✓ Already logged in — this profile has a valid session.");
    say("  Nothing to do. Start the server with `npm start`.");
    await sessionManager.close();
    return;
  }

  await page.goto("https://www.linkedin.com/login", { waitUntil: "domcontentloaded" });

  if (config.email) {
    // Convenience only — fills the email box, never the password.
    await page.fill("#username", config.email).catch(() => {});
  }

  say("A Chrome window is open. Please:");
  say("");
  say("   1. Sign in to LinkedIn");
  say("   2. Complete 2FA / any security check if prompted");
  say("   3. Wait until your feed loads");
  say("");
  say("This script detects success automatically. Do not close the window.");
  say("");

  const deadline = Date.now() + TIMEOUT_MS;
  let loggedIn = false;

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, POLL_MS));

    if (page.isClosed()) {
      say("✗ Browser window was closed before login completed.");
      break;
    }

    const url = page.url();
    if (url.includes("/feed") || url.includes("/in/")) {
      // Confirm properly rather than trusting the URL alone.
      if (await LinkedInAuth.isLoggedIn(page).catch(() => false)) {
        loggedIn = true;
        break;
      }
    }

    const remaining = Math.ceil((deadline - Date.now()) / 1000);
    if (remaining % 30 === 0) say(`   …waiting (${remaining}s left)`);
  }

  if (loggedIn) {
    // Give Chrome a moment to flush cookies to the profile on disk.
    await new Promise((r) => setTimeout(r, 2_000));
    say("");
    say("✓ Logged in. Session saved to the browser profile.");
    say("");
    say("Next steps:");
    say("   npm start          — run the MCP server");
    say("   or point your MCP client at build/index.js (see README)");
    say("");
  } else {
    say("");
    say("✗ Login not detected within the time limit.");
    say("  Re-run `npm run setup` and complete the sign-in.");
    say("");
  }

  await sessionManager.close();
  process.exit(loggedIn ? 0 : 1);
}

main().catch((e) => {
  say(`Setup failed: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
