# 🤖 Planora — The Agent Trio | AI Event Planner

[![CI](https://github.com/R-A-H-U-L-g/Promot-war/actions/workflows/ci.yml/badge.svg)](https://github.com/R-A-H-U-L-g/Promot-war/actions/workflows/ci.yml)

A premium SaaS-style web app where **three AI agents work as a team** to create a practical, checked and ready-to-use event plan.

> **Problem:** Organising an event by hand takes time, and problems like overspending, clashing timings or forgotten items show up too late. A single AI can draft a plan quickly, but it may not catch its own mistakes.

> **Solution:** Three agents — one plans, one builds, one double-checks.



---

## 👥 The Agent Trio

In **Live AI mode, all three agents make their own real API calls** (≈3 calls per plan):

| Agent | Role | Live mode | Always (even offline) |
|-------|------|-----------|------------------------|
| 🧠 **Mastermind** | Strategic Planner | Live call → breaks event into prioritized, assigned steps | Deterministic local steps |
| 🛠️ **Workhorse** | Execution Specialist | Live call → schedule, 7-category budget, checklist | Local templates |
| 😈 **Devil's Advocate** | Quality & Risk Checker | **Extra** live risk audit (advisory) | **Deterministic checks + revision loop — the real gate, always runs locally** |

**Workflow:** 🧠 Mastermind → 🛠️ Workhorse → 😈 Devil's Advocate → Final Verified Plan.
If the deterministic checks find issues, work goes **back to Workhorse to fix**, then it's **re-checked** (max 2 rounds).

**Honesty (per the problem statement):** each agent's source (live vs local) is labelled in
`plan.liveCalls` and shown on the Overview chips, the Risk Analysis tab, and exports. The live
Devil's Advocate audit is *advisory only* — the actual pass/fail gate is the deterministic
checks, which genuinely run. We never claim verification that didn't happen, and a fallback is
never presented as a live-model result.

---

## 🚀 How to Use

1. Open `index.html` (or the live preview)
2. Click **"Create My Event Plan"**
3. Fill the form: Event Name, Type, Date, Location, Budget (₹), Guests, Requirements (optional)
4. Click **"✦ Generate My Event Plan"** and watch the agents work in the live log
5. Explore your dashboard:
   - **A. Event Overview** — summary + final approval status
   - **B. Smart Schedule** — timeline with start/end times, assigned teams, overlap detection (click any activity to edit)
   - **C. Smart Budget** — 7 categories, donut chart, progress bars, editable amounts, overspend warnings
   - **D. Smart Checklist** — priorities, deadlines, assignees, live progress
   - **😈 Quality Check** — every check that actually ran, plus revision history
6. **Regenerate**, **Print / Save PDF**, **Download (.txt)** or **Copy** your plan anytime

---

## 📁 Project Structure

```
Promot-war/
├── index.html          ← Landing page + planner + dashboard (3 views), CSP, ARIA wiring
├── css/
│   └── style.css       ← Premium SaaS styles (Inter, #6955E8, AA-verified tokens, focus/skip-link/sr-only)
├── js/
│   ├── agents.js       ← The 3 agents' brain + shared escape/number helpers (AgentTrio.esc/num/pct/clampInt)
│   ├── ai.js           ← LiveAI connector (Pollinations keyless + Gemini BYO key via header)
│   └── app.js          ← UI logic (views, workflow, live announcements, editing, export)
├── scripts/
│   └── screenshot.js   ← 16:9 capture of the real page (uses your installed Chrome)
├── tests/
│   ├── judges-acceptance.test.js  ← 173 DOM tests: A11Y×42, T×29, OPT×27, SEC×21, BND×20, LIV×10, L×8, CHK×8
│   └── helpers/
│       ├── live-stub.js ← loopback HTTP stand-in for both AI endpoints (real Request, fixed answers)
│       └── jsdom-app.js ← the boot/fill/submit harness shared by both dev tools
├── tools/
│   ├── demo.js         ← headless end-to-end run: boots the page, submits the form, prints the result
│   ├── measure-a11y.js ← axe-core 4.14.1 over three page states (jsdom engine, CI-gated)
│   ├── measure-esc.js  ← dev-only perf harness: proves the esc() and DOM-query numbers
│   └── measure-dom.js  ← dev-only: DOM-write counts (78 → 2 for key typing)
├── types/
│   └── globals.d.ts    ← dev-only shape of AgentTrio/LiveAI for `tsc` (never shipped)
├── tsconfig.json       ← dev-only typecheck of the three scripts (no build step, no emit)
├── eslint.config.mjs   ← dev-only lint rules (0 problems today)
├── OPTIMIZATION_REPORT.md ← 9-phase audit: issues found, fixes, measurements, limits
├── package.json        ← dev-only: jsdom + eslint + typescript + axe-core. Runtime dependencies: none
├── vercel.json         ← zero-config static deploy + security response headers
├── .github/workflows/ci.yml ← CI: lint + types + 173 tests + 2 demo runs + axe-core + smoke test
├── JUDGES_REPORT.md    ← 5-judge evaluation (86/100) + post-report hardening log
└── README.md           ← This file
```

**Why this structure?** Simple and maintainable:
- `tests/judges-acceptance.test.js` = 173 end-to-end DOM tests (`npm install && npm test`)
- `tools/demo.js` = the same journey without a browser: `npm run demo` (offline) or `npm run demo:mock` (live request path over loopback)
- `OPTIMIZATION_REPORT.md` = before/after audit with reproducible measurements (`node tools/measure-esc.js`)
- `JUDGES_REPORT.md` = full 5-judge evaluation: 10 bugs found & fixed, 86/100, plus the hardening pass
- `agents.js` = pure logic (testable separately, no UI code)
- `app.js` = only handles clicks, animations, accessibility state and rendering
- The deployed site has **no runtime dependency, no build step and no API key** — `package.json` exists purely so tests and linting are one command

---

## 🌐 Live AI & 🧪 Demo Mode (Important)

Pick one before generating. The source is **always labelled** in the log, the dashboard banner, and exported plans — we never pretend a mock response came from a live model.

| Mode | Provider | Needs a key? | What happens |
|------|----------|--------------|--------------|
| 🌐 **Live AI — Free** | **Pollinations.ai** | No | All 3 agents call a real AI API from your browser. Free & keyless. |
| 🔑 **Live AI — Gemini** | **Google Gemini** (2.5-flash → flash-lite-latest → 3.1-flash-lite fallback chain) | Yes (free tier) | Each agent calls Google from your browser (≈3 req/plan). Key stored **only** in your browser (`localStorage` or gitignored `js/config.local.json`), sent **only** to `googleapis.com`. Never touches the repo or any server. |
| 🧪 **Demo Mode** | Local templates | No | Fully offline. Sample plan from smart templates in `agents.js`. |

**Safety & honesty:**
- Live API output is **never trusted blindly** — the schedule is sorted and overlap-checked, the budget is forced to an exact ₹ total, and any incomplete or malformed response is rejected.
- If a live call fails or times out (60s), Planora **automatically falls back to Demo Mode** and says so clearly.
- In every mode, the **Devil's Advocate quality checks run locally for real** on whatever plan exists, and can send it back for revision.
  The Risk Analysis tab lists **all 14 checks by name** ("Checks performed — 14/14 clean") with what each one verifies, so the claim
  "every check actually ran" is evidence you can read, not prose you have to trust.
- **Verified in Round 3, not assumed:** the Pollinations path previously set `referrer` to a bare project slug, which the `Request`
  constructor rejects — so live mode failed before reaching the network and silently served the labelled fallback. It now sends the
  page's own origin, and `LIV1`–`LIV8` in the acceptance suite drive three real HTTP round trips over loopback to prove it
  (`npm run demo:mock` shows the requests and their `Referer` headers).

> **Security note:** Gemini keys belong to each user's browser. Do **not** commit an API key to this public repo — the UI is designed so no key is ever stored in code.

### 🔒 Security

Static browser app — there is no server, no cookie, no session, no database. What that means in practice:

| Control | Where | Why |
|---|---|---|
| **Content-Security-Policy** | `<meta>` in `index.html` **and** a real HTTP header in `vercel.json` | `script-src 'self'` is enforceable because the app has **no inline scripts and no `on*=` handlers**; `connect-src` lists only Pollinations + `generativelanguage.googleapis.com` |
| **API key in a header, not a URL** | `js/ai.js` → `x-goog-api-key` | a key in a query string lands in browser history, proxies and access logs. If a network blocks the custom header, it retries once with the old transport so Gemini mode never silently dies |
| **Every interpolation escaped** | `AgentTrio.esc()` (one shared implementation) | form values *and* model output pass through it — including quote-safe output for attribute contexts |
| **Numbers treated as numbers** | `AgentTrio.num() / pct() / clampInt()` | AI-produced `percent`/`amount` values are clamped before they reach a `style` attribute; a hostile `"99%;background:url(…)"` renders as `99%` |
| **Class names whitelisted** | checklist priorities, tab ids | data never chooses a CSS class or an element id |
| **Pasted rich text flattened** | schedule title editing | `paste` is intercepted and inserted as plain text; edits are read with `textContent`, never `innerHTML` |
| **Response headers** | `vercel.json` | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `Referrerpolicy`, `Permissions-Policy` (camera/mic/geolocation/payment/usb all off), HSTS |

**Honest limits.** A browser-only app cannot keep a *shared* secret: anything embedded in shipped JS is public. So Planora never embeds a key — live-by-default Pollinations is keyless, and a Gemini key is supplied by the visitor and kept in *their* `localStorage`. `js/config.local.json` is a gitignored dev convenience and is never committed. A public repo also cannot stop a visitor from spending *their own* quota — Planora instead counts Gemini requests and shows the number.

### ♿ Accessibility (WCAG 2.2 AA)

- **Contrast measured, not assumed** — `--body`, `--muted` and the `--*-ink` state colours all clear **4.5:1** on every surface in the palette (`border-color`/`accent-color` keep the brighter hues, since they are graphics, not text). The test suite recomputes the WCAG formula itself.
- **Keyboard**: one focusable `<main id="main">` landmark for the whole single-page app (the skip link has a real target and moves focus into whichever view is on screen), visible `:focus-visible` rings, dashboard tabs follow the ARIA tab pattern (Arrow/Home/End, one `aria-selected`, others out of the tab order), error-summary entries jump focus to the offending field, **Escape cancels** a schedule rename instead of saving it.
- **Structure**: heading order is strictly `h1 → h2 → h3` with no skipped level, and cards are `h3` — asserted both on the static HTML and on a rendered dashboard.
- **Screen readers**: one polite live region narrates agent progress (emoji stripped), tabs use `role="tab/tabpanel"`, progress bars expose `aria-valuenow`, the donut chart carries a spoken summary, agent cards state their status in words, invalid fields get `aria-invalid` plus a `role="alert"` summary.
- **Not colour-only**: status, risk level and validation all carry text as well as colour; `prefers-contrast: more` and Windows `forced-colors` are handled.
- **One announcement, not two**: `#toast` is `aria-hidden` because `announce()` already mirrors its text into the single polite live region.
- **Target sizes**: buttons 44–48 px, icon buttons 44 px — past WCAG 2.2's 2.5.8 minimum and 2.5.5's 44 px enhanced target; the two inline controls (editable titles, "Remove saved key") fall under 2.5.8's inline exception.
- **Other**: `prefers-reduced-motion` respected in CSS *and* in the scrolls JS triggers itself (`scrollBehavior()`), `<noscript>` explains why JS is required, every control has an accessible name, decorative emoji are `aria-hidden` so they are not read aloud.
- **Verified how?** 42 A11Y assertions + 27 OPT assertions in the suite, **plus a real axe-core run**:
  `npm run a11y` executes axe-core 4.14.1 (WCAG 2 A/AA + best-practice) in jsdom against three page states
  — landing, planner with validation errors, dashboard with a generated plan — and reports **0 violations**
  (31/37/32 rules passed). CI fails on any serious/critical violation. What is still *not* claimed:
  Lighthouse, a screen-reader pass, or the three rules axe cannot decide without a layout engine
  (`color-contrast`, `landmark-one-main`, `page-has-heading-one`) — those are covered by computed ratios
  and explicit assertions instead. See `OPTIMIZATION_REPORT.md` → *Round 3*.

### 🧪 Tests and linting

```bash
npm install        # dev-only: jsdom + eslint + typescript (the app itself has zero dependencies)
npm test           # 173 acceptance tests: 3 views, form, agents, budget maths, schedule,
                   # checklist, export, refresh recovery, live-agent calls —
                   # A11Y×42, T×29, OPT×27, SEC×21, BND×20, LIV×10, L×8, CHK×8, S×4, F×3, E×1
npm run lint       # eslint over js/, tests/ and tools/ — currently 0 problems
npm run typecheck  # tsc --checkJs against the three scripts — currently 0 errors (was 83)
npm run a11y       # axe-core 4.14 over 3 real page states (0 violations today, non-zero exit on serious+)
npm run measure    # before/after numbers for the efficiency claims in OPTIMIZATION_REPORT.md
npm run check      # lint + typecheck + test, in one go
```

### ▶️ Watch the three agents work, without a browser

`tools/demo.js` boots the real `index.html` in jsdom, runs the real scripts, fills the real form,
dispatches the real `submit`, streams the app's own narration to your terminal and prints the
persisted result — no screen recording needed:

```bash
npm run demo         # offline: 14/14 checks clean, verdict PASSED, 0 AI calls, ~3 s
npm run demo:mock    # live request path over loopback HTTP: 3 real POSTs, ~4 s
npm run demo:pollinations   # genuine live calls (needs internet)
GEMINI_API_KEY=… npm run demo:gemini   # genuine live calls on your own key
node tools/demo.js --mode demo --out plan.txt    # also writes the plain-text export
node tools/demo.js --mode demo --event '{"name":"Wedding","eventType":"wedding","date":"2027-02-14","location":"Patna","budget":400000,"guests":350,"requirements":"veg"}'
```

`demo:mock` needs no internet and no key: it runs the live code path against a **loopback stub**
(`tests/helpers/live-stub.js`), so the `Request` construction, HTTP round trip, JSON extraction,
validation and source labelling are all exercised for real — while the model answers are fixed
fixtures. That proves the plumbing; it is never presented as a live model's output.

### Adding more AI providers

`js/ai.js` is the single connection point. To add a provider, write one `fetch<Name>()` function that returns the model's text, branch to it inside `fetchDraft()`, and the shared normalisation + Devil's Advocate checks handle the rest. All three agents keep the same Mastermind → Workhorse → Devil's Advocate flow.

---

### 📸 16:9 screenshots (for submissions / slides)

Real captures need a browser, so run this on your machine — it uses your installed Chrome (no Chromium download) and writes exactly 16:9 PNGs at 3840×2160:

```bash
npm i playwright                                   # once
node scripts/screenshot.js http://localhost:8000/index.html   # or your Vercel URL
# → screenshots/01-home-hero-16x9.png
# → screenshots/02-home-features-16x9.png
```

## 🌐 Deploy Free (2 minutes)

This is a static website — deploy anywhere for free:

**GitHub Pages:**
1. Push this repo to GitHub
2. Settings → Pages → Source: `main` branch, `/ (root)`
3. Your app is live at `https://<username>.github.io/Promot-war/`

**Vercel (recommended — free, auto-redeploys on every push to `main`):**

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/R-A-H-U-L-g/Promot-war)

1. Click the button above (or go to [vercel.com/new](https://vercel.com/new) → Import `R-A-H-U-L-g/Promot-war`)
2. Vercel detects a static site via `vercel.json` — **no build command, no output dir, no env vars needed**
3. Deploy → you get `https://<project>.vercel.app` in ~30 seconds, HTTPS + CDN included

**Live instances (both from `main`):**

| Host | URL | Notes |
|---|---|---|
| Vercel | https://promotwar.vercel.app/ | `vercel.json` supplies the security headers — **check it is rebuilding**: it was observed serving a stale build after merges to `main` (Deployments → Deploy from branch `main`, or `vercel --prod`) |
| GitHub Pages | https://r-a-h-u-l-g.github.io/Promot-war/ | same static files; GitHub's own headers, no CSP header (the `<meta>` CSP still applies) |

Check the headers actually arrived (they are the one claim here that a sandbox cannot verify):

```bash
curl -sI https://promotwar.vercel.app/ | grep -iE 'content-security|x-content-type|x-frame|referrer|permissions|cross-origin|strict-transport'
```

If a merge to `main` does not appear on the site within a minute, trigger **Deployments → Refresh** (or
push again): Vercel caches the static build, and a stale build was observed once after merging PR #12.

> Note: the Gemini key is never deployed — visitors either paste their own (browser localStorage) or use the keyless 🌐 Pollinations mode.

**Netlify:**
1. Drag the project folder onto [netlify.com/drop](https://app.netlify.com/drop) — no build command needed

---

## 🧪 Examples to Try

| Try this | What Devil's Advocate catches |
|----------|-------------------------------|
| Budget ₹5,000 for 500 guests | 🚨 Budget per guest too low |
| Past date | 🚨 Event date in the past |
| Budget ₹5,00,000 for 50 guests | ⚠️ Budget per guest very high (overspending risk) |
| 2,000 guests, small venue budget | 🚨 Venue capacity mismatch |
| Requirements: "projector needed" | ✅ Auto-added to checklist |
| Requirements: "vegetarian food" | ✅ Auto-added to checklist |

---

## 💡 Why 3 Agents (not 1)?

A single AI drafts fast but can't reliably catch its own mistakes. By giving the **checker role to a separate agent** (Devil's Advocate), the system:
- Catches overspending before it happens (budget never silently exceeds)
- Detects schedule overlaps with real time comparison
- Ensures critical tasks (venue, food) are never forgotten
- Checks guest count vs venue capacity
- Produces a plan that's **practical, checked and ready to use**

---

Built as a simple multi-agent demo. No data leaves your browser. ❤️
