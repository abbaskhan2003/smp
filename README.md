# LinkedIn MCP

An MCP server that lets an AI agent operate your LinkedIn account through a real Chrome browser.

**Capabilities:** connection requests · commenting on posts · prospect search · profile optimization & updating

---

## Read this first

This drives LinkedIn's web UI with a browser. It does not use an official API, because LinkedIn's public APIs do not expose connection requests or people search to third parties.

That means:

- **Automated access breaches LinkedIn's User Agreement.** The realistic consequence is not legal — it's that the automated account gets restricted or permanently banned, taking any Sales Navigator seat with it.
- **Use an account you can afford to lose.** Don't point this at an account your income depends on.
- **The rate limits in this project are deliberately conservative.** They are the main thing standing between you and a restriction. Raising them raises your risk roughly proportionally.
- **The UI changes without notice.** When a tool starts returning `selector_stale`, LinkedIn shipped a redesign. Fix is one file: `src/browser/selectors.ts`.

---

## Setup

### 1. Install

```bash
npm install
```

Google Chrome is used by default (`BROWSER_CHANNEL=chrome`) and was detected on this machine. If you'd rather use Playwright's bundled Chromium, run `npx playwright install chromium` and set `BROWSER_CHANNEL=chromium`.

### 2. Configure

```bash
cp .env.example .env
```

You do **not** need to put your password in `.env`. Leave `LINKEDIN_PASSWORD` blank.

### 3. Log in once

```bash
npm run setup
```

A Chrome window opens. Sign in by hand, including 2FA and any device verification. The script detects success automatically and stores the session in a persistent Chrome profile under `sessions/`.

You only do this once. The MCP server reuses that profile silently from then on.

> This is why the password stays out of your config. A scripted password login on a cold browser profile is the single most reliable way to trigger a LinkedIn security checkpoint.

### 4. Build and register

```bash
npm run build
```

Then point your MCP client at the built server. For Claude Desktop / Claude Code, in `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "linkedin": {
      "command": "node",
      "args": ["D:\\Linkedin MCP\\build\\index.js"],
      "cwd": "D:\\Linkedin MCP"
    }
  }
}
```

`cwd` matters — it's how the server finds `.env`, `sessions/` and `data/`.

---

## Try it safely first

Set `DRY_RUN=true` in `.env`. Every write action then navigates, locates its target and types its content, but **stops before the final submit**. This validates that the selectors still match without touching your account.

Run `analyze_profile` first — it's read-only and exercises most of the profile selectors at once.

---

## Tools

| Tool | Type | What it does |
|---|---|---|
| `send_connection_request` | write | Sends an invite, optionally with a ≤300-char note |
| `comment_on_post` | write | Comments on a post by URL |
| `create_post` | write | Publishes a post, optionally with an image |
| `update_profile` | write | Updates your headline and/or About section |
| `find_prospects` | read | People search with filters; returns name, headline, location, degree, URL |
| `get_profile_details` | read | Scrapes a profile: about, experience, education, skills |
| `analyze_profile` | read | Scores your profile /100 with concrete suggestions |
| `get_feed` | read | Recent feed posts with URLs — feed this into `comment_on_post` |
| `get_connection_suggestions` | read | "People you may know" |
| `get_rate_limit_status` | free | Remaining budget per action type |

A natural chain: `find_prospects` → `get_profile_details` → write a personalized note → `send_connection_request`.

### On `find_prospects` filters

LinkedIn's `title`, `currentCompany`, `geoUrn` and `industry` URL parameters expect internal numeric IDs, not text — passing text is silently ignored. So those fields are folded into the keyword query, which does work. `connectionDegrees` is the one filter passed as a real filter.

### On `update_profile`

Headline and About only. Location is deliberately unsupported: it's a typeahead requiring selection from LinkedIn's canonical region list, and it silently keeps the old value if the typed text doesn't resolve — a silent no-op is worse than no feature.

---

## Rate limits

Writes (connect, comment, post, profile update) share one budget. Reads are tracked separately and more loosely.

| Limit | Default | Env var |
|---|---|---|
| Writes per hour | 15 | `MAX_ACTIONS_PER_HOUR` |
| Writes per day | 80 | `MAX_ACTIONS_PER_DAY` |
| Min gap between writes | 90s | `MIN_ACTION_INTERVAL_MS` |

Plus per-action daily sub-caps, hardcoded in `src/browser/rate-limiter.ts`:

- connection requests: **20/day** (LinkedIn's own weekly ceiling is ~100 for most accounts)
- comments: 25/day · posts: 3/day · profile updates: 10/day

State persists to `data/rate-limit.json`, so limits survive a server restart. Every write attempt is appended to `data/actions.log` — if LinkedIn flags something, that's your reconstruction trail.

Budget is consumed only when an action **succeeds**. A failed attempt doesn't eat your quota.

---

## When something breaks

Errors come back with a `status` field:

| `status` | Meaning | Fix |
|---|---|---|
| `not_logged_in` | Session expired | `npm run setup` |
| `checkpoint` | LinkedIn security challenge | **Stop.** Run `npm run setup`, clear it by hand, and leave the account alone for a day |
| `selector_stale` | LinkedIn changed its markup | Update `src/browser/selectors.ts` — the message names the selectors it tried |
| `rate_limited` | Budget exhausted | Includes `retryAfterSeconds` |

On `checkpoint` the server halts rather than retrying. Retrying into a checkpoint is what escalates a soft flag into a hard restriction.

### Fixing stale selectors

`src/browser/selectors.ts` holds every selector, each as a fallback chain tried in order:

1. role / aria-label / stable `data-*` — survive redesigns
2. semantic class fragments — survive minor tweaks
3. generated LinkedIn classnames — break often

Add a new tier-1 selector at the top of the relevant chain. Verify with `DRY_RUN=true` before going live.

**Most fragile, in order:** feed post internals → search result rows → profile section rows → the connect flow → login. The connect and comment flows lean on `aria-label`, which LinkedIn changes least because accessibility requires it.

---

## Architecture

```
src/
  index.ts                 MCP server, tool definitions, error mapping
  config.ts                typed env config
  logger.ts                stderr logging + action audit trail
  browser/
    session-manager.ts     persistent Chrome profile, one shared context
    human-behavior.ts      randomized pacing, typing, mouse movement
    rate-limiter.ts        disk-backed hourly/daily/per-type caps
    selectors.ts           every LinkedIn selector, with fallback chains
    dom.ts                 findFirst/requireFirst, checkpoint detection
  linkedin/
    auth.ts                session check, optional password fallback
    connections.ts         invites, suggestions
    posts.ts               comment, create, read feed
    prospects.ts           people search, profile scraping
    profile.ts             own-profile read, update, analysis
  setup/login.ts           one-time interactive login
```

Design decisions worth knowing:

- **One persistent Chrome profile, not `storageState`.** Cookies, localStorage, IndexedDB and fingerprint all persist, so LinkedIn treats the browser as a returning device instead of challenging it every run.
- **The user agent is never randomized.** A profile whose UA changes between sessions is a detection signal, not a defense. Real Chrome reports its own.
- **Images are not blocked.** A "browser" that never fetches an image is trivially identifiable.
- **Tool calls are serialized.** One browser page is shared, so concurrent calls would collide. Requests queue.
- **The browser launches lazily**, on first tool use, so the server registers with your MCP client instantly.

`archive/` holds the original design drafts this was built from.

---

## Verified

- `tsc` clean, 14 modules emitted
- MCP handshake over stdio; all 10 tools register and round-trip
- Chrome launches via the `chrome` channel; `navigator.webdriver` undefined, 5 plugins, no headless marker in the UA
- Rate limiter: 11/11 tests — caps, precedence, per-type sub-caps, and persistence across restart

Not verified, because it requires a live logged-in account: the actual selectors against real LinkedIn pages. Run with `DRY_RUN=true` first.
