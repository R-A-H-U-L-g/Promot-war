# 🧑‍⚖️ Hackathon Judges' Report — Planora (The Agent Trio)

**Panel:** 5 experts · **Date:** 2026-12-09 · **Method:** INSPECT → TEST → FIND → FIX → RETEST
**Evidence:** `tests/judges-acceptance.test.js` — **43/43 DOM acceptance tests**, 7/7 agent-logic tests, live-verified Pollinations round-trip, Gemini key authenticated (HTTP 200).

---

## 1. Bugs discovered & fixed (this session)

| # | Severity | Bug | Judge | Fix | Proof |
|---|----------|-----|-------|-----|-------|
| 1 | **Critical** | XSS: user inputs (event name, location…) and model output interpolated into `innerHTML` unescaped | 4 | `esc()` applied to all 30+ interpolation points (overview, log, steps, schedule, budget, checklist, risk report, donut titles) | S1–S4: injected `<img onerror>` renders as text, never executes |
| 2 | **High** | Demo Mode attempted an AI call via a `null`-opts exception path | 3, 4 | Explicit demo branch: `buildPlan()` only — zero network | T3.1: fetch counter = 0 in demo runs |
| 3 | **High** | Refresh destroyed all work (edge case 10) | 4 | Plan+report+revisionLog persisted to `localStorage`; auto-restore on boot; `beforeunload` guard mid-generation | T8.1–T8.4 incl. edited titles/checkmarks surviving restore |
| 4 | **Medium** | Checklist checkmarks were visual-only, lost on any re-render | 1, 4 | `item.done` written into the plan + state saved on toggle | T6.2 |
| 5 | **Medium** | Schedule title edits didn't persist or re-validate | 1, 3 | Blur handler updates plan, re-runs Devil's Advocate checks, re-renders, saves | T5.3 |
| 6 | **Medium** | Plain-text export dropped the mode label on some paths | 4 | Export always prints `Source:` line + per-agent live/local line | T7.2, L7 |
| 7 | **Low** | Past dates only caught post-generation | 2 | Form-level validation + `.invalid` field marking | T2.3 |
| 8 | **Low** | Budget edit lost revision history & stale overlap flags | 3 | Full re-check now refreshes schedule + quality with retained log | code |
| 9 | **Low** | App crashed on boot in fetch-less environments | 4 | `typeof fetch` guard on local config probe; silent-catch | harness |
| 10 | **Low** | Rapid double-click could queue a second run | 2 | `workflowBusy` guard | code |

## 2. Scores (strict, un-inflated)

| Judge | Category | Score | Strongest feature | Biggest weakness |
|-------|----------|-------|-------------------|------------------|
| 1 — Product/Innovation | Problem & Innovation | 26 / 30 | Adversarial trio is genuinely different from a chatbot wrapper | No multi-plan management ("My Events" is a route, not a library) |
| 2 — UI/UX | Design | 13 / 15 | Consistent premium system; honest status chips | Schedule times not editable (titles only) |
| 3 — AI/Multi-Agent | Agent collaboration | 17 / 20 | Real per-agent calls, structured handoffs, revision loop, graceful degradation | Demo engine is template-based (clearly labelled); live audit advisory only |
| 4 — Engineering/Security | Technical | 13 / 15 | Zero deps, key never committed, XSS-hardened, refresh-safe | Single-file views; no automated CI yet |
| 5 — Event Ops | Practicality & Reliability | 17 / 20 | Event-specific templates, capacity/requirement checks, exact ₹ maths | Budget splits are percentage templates, not market data |
| | **TOTAL** | **86 / 100** | | |

## 3. Feature test matrix (all live DOM)

Landing ✅ · Nav/CTAs ✅ · Form validation (empty, past date, negative/absurd inputs) ✅ · Demo workflow ✅ · Live workflow (3 agent calls) ✅ · Live failure → labelled fallback ✅ · Garbage model output → rejected ✅ · Budget exactness ₹ ✅ · Chronology + overlap detection ✅ · Checklist progress + persistence ✅ · Export honesty ✅ · Refresh recovery ✅ · XSS defense ✅ · Chip/banner labelling ✅

## 4. Requires external services (documented, non-blocking)

- **Pollinations.ai** — live-verified 2026-12-09 (exact-JSON round trip). Anonymous rate limits apply.
- **Google Gemini** — key authenticated (models list HTTP 200). ⚠️ Free tier ≈ **20 req/day/project** → ~6 full plans/day (3 calls/plan); resets midnight Pacific; `gemini-2.5-flash` deprecated since Dec 1 → fallback chain `flash-lite-latest → 3.1-flash-lite` handles it.
- Free-tier Gemini terms allow Google to use prompts for training — do not enter sensitive data.

## 5. Known remaining issues (honest)

1. PDF is browser Print → Save-as-PDF (print stylesheet verified); no pixel-perfect engine.
2. Single "last plan" storage — no plan history/library yet.
3. Schedule times fixed by templates/model; manual time editing not offered.
4. Pollinations latency varies (up to ~30s) — UI already communicates this.
5. No CI pipeline running the suite automatically (run locally: `npm i jsdom && node tests/judges-acceptance.test.js`).

## 6. Production build status

Static site — **no build step, no dependencies**. All 5 assets HTTP 200. GitHub Pages ready (deploy from `main`). Repo audited: **no secrets in any tracked file or git history.**

## 7. Verdict

**Hackathon-ready: YES.** Core workflow is real, verified end-to-end, and honest about its sources. The 86/100 reflects genuine headroom (plan library, editable times, CI) — not defects. Demo Day recommendation: run **🌐 Live AI (Pollinations)** for zero-setup wow-factor, keep **🧪 Demo Mode** as the offline-safe backup, mention the **Devil's-Advocate revision loop** and **XSS/quota hardening** under Q&A.
