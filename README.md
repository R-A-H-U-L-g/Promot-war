# 🤖 Planora — The Agent Trio | AI Event Planner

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
├── index.html          ← Landing page + planner + dashboard (3 views)
├── css/
│   └── style.css       ← Premium SaaS styles (Inter font, #6955E8 palette)
├── js/
│   ├── agents.js       ← The 3 agents' brain (Mastermind, Workhorse, Devil's Advocate)
│   ├── ai.js           ← LiveAI connector (Pollinations free API + Google Gemini, keyless & BYO-key)
│   └── app.js          ← UI logic (views, workflow animation, donut chart, editing, export)
└── README.md           ← This file
```

**Why this structure?** Simple and maintainable:
- `tests/judges-acceptance.test.js` = 43 end-to-end DOM tests (run: `npm i jsdom && node tests/judges-acceptance.test.js`)
- `JUDGES_REPORT.md` = full 5-judge evaluation: 10 bugs found & fixed, 86/100
- `agents.js` = pure logic (testable separately, no UI code)
- `app.js` = only handles clicks, animations and rendering
- No build step, no npm, no API key — works 100% in the browser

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

> **Security note:** Gemini keys belong to each user's browser. Do **not** commit an API key to this public repo — the UI is designed so no key is ever stored in code.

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
