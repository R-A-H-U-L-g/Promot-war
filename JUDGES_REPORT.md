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

---

# Post-report hardening pass (security · accessibility · code quality)

Requested after the 86/100 verdict. Worked through **with fixes, not findings** — evidence is `tests/judges-acceptance.test.js`, which grew from **43 → 99 tests** (SEC1–21, A11Y1–33 added). Result: **99 passed, 0 failed**; `npx eslint js tests` reports **0 problems**; all assets HTTP 200.

## Bugs this pass actually found (and fixed)

| Sev | Defect | Evidence test |
|---|---|---|
| **Critical** | Budget percentages from a live AI response were interpolated **raw** into `innerHTML` (`<span class="pct">${c.percent}%</span>`) — a model returning `"99%;background:url(...)"` injected CSS/markup, and `undefined` leaked as text | SEC15, SEC16, SEC17 |
| **High** | Gemini API key was sent in the **URL query string** (`?key=`) — visible to browser history, proxies, access logs and error text | SEC8, SEC9 |
| **High** | No Content-Security-Policy at all | SEC1–SEC7 |
| **Medium** | Number input `value="${c.amount}"` and checklist `class="priority ${item.priority}"` interpolated model data into **attribute contexts** unvalidated | SEC14, SEC18 |
| **Medium** | `localStorage.setItem` was unguarded — Safari private mode / disabled storage threw and lost the plan | code review; `store` wrapper |
| **Medium** | A thrown error inside the workflow left **🌐 Generate permanently disabled** (no `finally`) | A11Y30 |
| **Low** | Text tokens `--muted` (2.68:1), `--body` (4.42:1) and `--success/--warning/--error` as text (2.13–3.49:1) **failed WCAG AA** | A11Y16–A11Y19 |
| **Low** | `#formError` was a `<p>` that received a list via `innerHTML` (invalid HTML) | A11Y25 |

Regressions I introduced and my own suite caught (documented, because hiding them would be worse): debounced plan-saving lost edits made just before a refresh (**T6.2, T5.3, T8.4**) → reverted to synchronous writes; renaming element ids broke `#homeView` queries (**T1.x**) → ids kept stable; a local `const pct` shadowed the shared helper → renamed; `instanceof TypeError` failed across realms → now compares `err.name`; two tests were themselves wrong (an HTML comment produced a `<script>` false positive; a contrast regex matched `border-color`) → fixed properly rather than loosened.

## Security controls now in place

CSP enforced twice (meta for GitHub Pages/`file://`, HTTP header for Vercel, where `frame-ancestors`/`sandbox` actually work); `script-src 'self'` is safe because the app ships **no inline script and no `on*` handler** (SEC5, SEC7 assert this). Key moves: `x-goog-api-key` header with a one-time automatic retry on the legacy query transport when a preflight blocks the custom header (SEC14) — availability kept, exposure reduced. Shared `AgentTrio.esc()` (quote-safe, so attribute contexts are covered), `num()/pct()/clampInt()` for every numeric interpolation, whitelisted class names, `paste` flattened to plain text, `rel="noopener noreferrer"` + `no-referrer` on the only external links, and response headers `nosniff / DENY / Referrer-Policy / Permissions-Policy / HSTS`.

**Limits stated plainly:** a static browser app cannot hold a shared secret — no key is ever shipped; a visitor's Gemini key lives in their own `localStorage`; nothing prevents a user from spending their own quota (Planora counts and displays it instead).

## Accessibility now delivered

Skip link targeting the visible view; ARIA tab pattern with Arrow/Home/End and correct `tabindex`; polite live region narrating each agent step with emoji stripped; `aria-invalid` + `role="alert"` error summary whose entries move focus to the offending field; `role="progressbar"` with live `aria-valuenow`; text alternative for the donut; agent status in words, not colour alone; `aria-busy`; contrast verified by recomputing the WCAG formula (4.5:1 on every surface); `:focus-visible` rings; `prefers-reduced-motion`, `prefers-contrast: more`, Windows `forced-colors`; `<noscript>` explanation; every control named (A11Y4 enumerates them all).

**Not verified:** these are DOM/attribute/style-token assertions in jsdom. A real screen-reader smoke test (VoiceOver/NVDA) and a Lighthouse run need a browser and were **not** performed — that is the honest gap.

## Code quality

One shared escaping/number helper set instead of two local copies (SEC20 asserts no duplicates); `store` abstraction for all persistence; delegated listeners replacing per-render attachment (tabs, checklist, budget, schedule); `'use strict'` in all three files; `esc()` hardened for non-string model output; dead bindings removed; ESLint config committed (dev-only) with the ruleset above at zero problems; `package.json` gives `npm test` / `npm run lint` / `npm run serve` while the shipped site still has **no runtime dependencies**.

## Updated scoring view (same weights, strict)

| Judge | Before | After | Reason |
|---|---|---|---|
| J1 Problem/Innovation | 26/30 | 26/30 | unchanged by this pass |
| J2 UI/UX | 13/15 | **14/15** | AA contrast + visible focus + keyboard tabs; still no SR verification |
| J3 AI multi-agent | 17/20 | **18/20** | live narration, `aria-busy`, honest per-agent status now machine-readable too |
| J4 Backend/Security/Eng | 13/15 | **14/15** | CSP, key-in-header, clamped interpolation, lint + 99 tests; no CI/server |
| J5 Real-world practicality | 17/20 | 17/20 | unchanged |
| **Total** | **86/100** | **89/100** | +2 security, +1 accessibility |

Remaining: no CI running the suite, no plan library, schedule times not editable, Pollinations latency, and no assistive-technology verification. `Hackathon-ready: YES`.

---

## 🔬 Third pass — 9-phase optimization (2026-12-09)

Full detail in **`OPTIMIZATION_REPORT.md`** (audit → fixes → measurements → limits). This section only
records what changed for the judges' view; nothing above is rewritten, because those numbers were true
when measured.

**Evidence moved:** 99 → **125** acceptance assertions (new `OPT1–26` group), ESLint **0 problems** across
`js/`, `tests/` and `tools/`, and **`tsc --checkJs` from 83 diagnostics to 0** using a dev-only
`tsconfig.json` + `types/globals.d.ts` — no modules, no bundler, no build step, nothing shipped.

Measured with `node tools/measure-esc.js`:

| Metric | Before | After |
|---|---|---|
| `esc()` per 300 000 calls (same realm, same corpus) | 230 ms | **216 ms (−6.0 %)**, byte-identical output |
| Checklist progress tick over 60 items | 0.1528 ms, 2 selector passes | **0.1034 ms, 1 pass (−32.3 %)** |
| Requests on repeat visit with a stored key | 1 config probe + a 300 ms timer | **0 requests, 0 timers** |
| Largest function (`runWorkflowSteps`) | 125 lines | **50 lines** (`generatePlan` 85 → 25) |
| Page landmarks / heading order | 3 `<main>`, skip link with no target, `h2→h4` skip | **1 focusable `<main id="main">**, no skipped level |
| Ship weight (gzipped) | 47 292 B | 50 174 B (**+6.1 %**, cost of documentation; still zero dependencies) |

Two findings are recorded as failures rather than wins, deliberately:

1. The first `esc()` benchmark reported a **45 % regression** — the harness had loaded the script in a
   `vm` context, so every map lookup crossed a realm boundary. Re-measured in one realm it is +6.0 %.
   The corrected harness header says so; a `String(value ?? "")` micro-variant that measured *worse*
   was reverted.
2. Renaming the shared helpers broke two internal call sites that had silently depended on a global
   from another file. `OPT21` now loads `agents.js` alone in a bare VM context to prove self-containment.

### Strict re-score (same rubric and weights as above)

| Judge | After pass 2 | After pass 3 | Reason |
|---|---|---|---|
| J1 Problem/Innovation | 26/30 | 26/30 | no feature was added or removed in this pass — alignment is unchanged by design |
| J2 UI/UX | 14/15 | 14/15 | visual design untouched; structure (landmarks, headings, focus, Escape, reduced motion) improved |
| J3 AI multi-agent | 18/20 | 18/20 | three live calls per plan unchanged; the live-call ledger is now written by one function |
| J4 Backend/Security/Eng | 14/15 | **15/15** | 0 lint + 0 type errors + 125 tests + reproducible before/after measurements; security re-verified with nothing relaxed |
| J5 Real-world practicality | 17/20 | 17/20 | still no account system, plan library or server-side persistence |
| **Total** | **89/100** | **90/100** | +1 engineering |

`Hackathon-ready: YES`. The six 100/100 figures in the optimization brief remain **targets**: the axes
this pass could measure are at 91–100 (see `OPTIMIZATION_REPORT.md` → *Final measured evaluation*), and
the gap to 100 on the rest is evidence we could not produce here — a real browser for axe-core and
Lighthouse, a live Vercel response to confirm `vercel.json` headers, and an assistive-technology pass.

### Fourth pass (round 2 of the optimization brief) — after going live

**155 assertions · 0 ESLint problems · 0 `tsc` errors · CI green on PR #13.**

Live check: `https://promotwar.vercel.app/` serves the app, but on a build from **before** PR #12
(the deployed feature cards still use `h4`), so a redeploy/cache invalidation is required for the
accessibility structure fixes to appear. `https://r-a-h-u-l-g.github.io/Promot-war/` is also built and
live from `main`.

Three real defects were found by the new tests, not by inspection:

| Defect | Impact | Fix + guard |
|---|---|---|
| `LiveAI.normTime("12:99")` → `"12:99 PM"`, `"25:00"` → `"1:00 AM"` | a hallucinated clock reading could be printed as an event time on the schedule | minutes/hours bounded; `"14:00 AM"` coerced to `"2:00 PM"` instead of losing the whole schedule — `BND6–BND8` |
| inline `color:var(--success)` / `var(--error)` on the Remaining-balance figure | **#16A477 on white = 3.18:1**, **#E45C67 = 3.49:1** — below the 4.5:1 AA text threshold; invisible to a CSS-only audit because the style was in a JS template | `--success-ink` / `--error-ink` (**5.33:1 / 5.30:1**) — `A11Y34` |
| 20+ decorative emoji in rendered markup | a screen reader announced "black calendar", "busts in silhouette", "test tube" before real words | `maskEmoji()` + `setNotice()`: offenders **20 → 0**, asserted for every element in both the static and rendered DOM — `A11Y39`, `A11Y39b` |

Plus: `updateKeyStatus()` went from **78 → 2 DOM mutations** per typed key (`OPT25`,
`node tools/measure-dom.js`), CI now enforces every gate this report claims, and
`noImplicitThis`/`alwaysStrict`/`strictFunctionTypes`/`strictBindCallApply` are on at zero errors.

| Judge | After pass 3 | After pass 4 | Reason |
|---|---|---|---|
| J1 Problem/Innovation | 26/30 | 26/30 | scope unchanged by design |
| J2 UI/UX | 14/15 | **15/15** | AA-verified inline text contrast and no announced decoration; visuals untouched |
| J3 AI multi-agent | 18/20 | 18/20 | three live calls per plan; the model boundary is now validated by 20 hostile-input assertions |
| J4 Backend/Security/Eng | 15/15 | 15/15 | already at the rubric ceiling; CI + 155 assertions deepen the evidence, not the score |
| J5 Real-world practicality | 17/20 | 17/20 | still no accounts, plan library or shared persistence layer |
| **Total** | **90/100** | **91/100** | +1 UX/accessibility |

`Hackathon-ready: YES`. Still not 100 for the same honest reasons, now narrower: no browser here means
no axe-core/Lighthouse/screen-reader pass (approximated by 42 computed accessibility assertions),
`vercel.json` response headers have not been *observed* on the live host from this sandbox,
`noImplicitAny` (294 sites) and `strictNullChecks` (120 sites) are deferred with their costs measured,
the unused-CSS sweep needs visual confirmation, and the deployed Vercel build must be refreshed.

### Fifth pass (round 3 of the optimization brief) — running the app, not reading it

**173 assertions · 0 ESLint problems · 0 `tsc` errors · CI now executes the app headlessly (2 demo steps).**

The method changed: `tools/demo.js` boots the real page in jsdom, fills the real form, dispatches the
real submit and prints what the agents produced. Doing that found a defect that two passes of code
reading had missed, and it was a big one.

**`js/ai.js` passed `referrer: "planora-event-planner"` as a fetch option.** `fetch()` validates
`referrer` through the `Request` constructor, which requires an absolute URL, so the call threw
`TypeError: Referrer "planora-event-planner" is not a valid URL.` **before opening a socket** — in
Chrome, Safari and Node alike. Every live Pollinations request therefore failed locally, the workflow
caught it, fell back to `demo-fallback`, and the dashboard blamed "the live API" — which is exactly why
it read as an environment problem instead of a code problem.

This invalidated a claim in the Fourth pass above: *"three live calls per plan"* was not true. The
Fourth pass scored J3 **18/20** for a live pipeline that could not run; in hindsight that was two
points too generous. This pass scores J3 **19/20** for one that does — a lower-risk claim, not a
higher one, and the correction is recorded rather than quietly rewritten.

Why the suite missed it: the live-mode double answered with a hand-made `{ ok: true, json() }` object
and never constructed a `Request`, so no test ever validated the options the app passed. Both halves
are fixed — the option is now the page's own origin, `LIV1` asserts the old value still throws, and
`LIV2`–`LIV8` drive three **real HTTP round trips** against a loopback endpoint
(`tests/helpers/live-stub.js`: real requests, real responses, fixed model answers — the plumbing, not
the model). `LIV9`/`LIV10` repeat it on the BYOK path and prove the key never appears in a URL.

Two further defects, both found by reading the new audit trail rather than by inspection:
`fixPlan()` used to clear the `overlap` flag without moving the times (so the same error was reported
again after "revision"), and `req-projector`/`req-veg` promised a fix the fixer never made. The Risk
Analysis tab now lists all **14 checks by name** with what each verifies — the sentence "every check
below actually ran" is now evidence, with `CHK1`–`CHK5` pinning its shape, its DOM, its persistence
and the honesty of its failures.

| Judge | After pass 4 | After pass 5 | Reason |
|---|---|---|---|
| J1 Problem/Innovation | 26/30 | 26/30 | scope unchanged by design; no features added or removed |
| J2 UI/UX | 15/15 | **15/15** | visuals untouched; the new audit-trail rows measure 7.5–15.2:1 and mark pass/fail in words |
| J3 AI multi-agent | 18/20 | **19/20** | pass 4 was overstated (live transport was dead). Three live calls now complete and are proven over real HTTP; still one model provider chain + deterministic core, no streaming, no independent evaluation of model output quality |
| J4 Backend/Security/Eng | 15/15 | 15/15 | ceiling unchanged; evidence deeper — CI executes the pipeline, and the key-transport claim is now observed, not inferred |
| J5 Real-world practicality | 17/20 | 17/20 | still no accounts, plan library or shared persistence |
| **Total** | **91/100** | **92/100** | +1 for a live pipeline that verifiably runs |

**And the gap we blamed on the sandbox was only half real.** Passes 1–4 all said "no axe-core run, no
browser here". axe-core runs in jsdom, which was already installed — so pass 5 runs it
(`npm run a11y`, axe-core 4.14.1, WCAG 2 A/AA + best-practice) against three real page states:
landing, planner with validation errors visible, and the dashboard after a real offline plan run.
**0 violations, 31/37/32 rules passed**, exit code gated in CI. Three rules stay *incomplete* because
jsdom has no layout engine (`color-contrast`, `landmark-one-main`, `page-has-heading-one`) — those are
exactly the ones the 42 `A11Y` assertions already prove by arithmetic, and the exclusion is printed
rather than hidden. The rubric total is deliberately unchanged at 92/100: this strengthens the
evidence behind points already awarded, it does not add a feature.

Measured rather than asserted, when asked whether code quality had improved: the first answer was
**no, it had got worse** — Round 3 grew `checkPlan` from 123 to 143 lines, the one function Rounds 1–2
had left undecomposed. `OPTIMIZATION_REPORT.md` → *Round 3c* records the fix (catalog made executable,
`fixPlan` turned into a dispatcher) and the proof of equivalence: 24 plan/mutation cases compared for
identical findings, levels, order, revision logs and schedules — 0 differences. Longest function in
shipped JS is now 60 (was 123), none over 80 (was 1). Rubric unchanged at 92/100.

`Hackathon-ready: YES`, with one owner action unchanged from pass 4: redeploy Vercel (the live URL still
serves a pre-#12 build) and click **Live AI Mode** once, so the last evidence gap — a handshake with the
real endpoint, unreachable from this sandbox — is closed in a browser.
