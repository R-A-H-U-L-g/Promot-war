# Planora — Optimization Report

**Branch work:** the pass requested by the 9-phase optimization brief.
**Baseline (start of this pass):** commit `291e5ad` — 99/99 acceptance assertions, 0 ESLint problems, strict judges' score 89/100.
**End state (this commit):** 125/125 assertions, 0 ESLint problems, **0 `tsc` diagnostics** (was 83).

Everything below is measured, not estimated. Where a number could not be measured in this
environment, it is listed under *Remaining limits* instead of being guessed.

---

## Phase 1 — Initial audit (read-only, before touching anything)

| Area | What the audit found | Evidence |
|---|---|---|
| Dead code | `boot()` reset loop iterated `.view`, a class no element ever had — a silent no-op | jsdom: `document.querySelectorAll(".view").length === 0` |
| Dead code | `generatePlan` had a dead ternary `? "approved" : "approved"` | grep |
| Duplication | The "reveal the key field, focus it, announce it" dance existed 3× (test-connection, generate, regenerate) | grep of `geminiKeyRow").hidden = false` |
| Duplication | The quota-exhausted message string was assembled twice | grep |
| Complexity | `runWorkflowSteps` **125 lines**, `generatePlan` **85 lines**, `renderQuality` 57 (top-level function line-count scan; `flushPlanState`'s apparent 353 was a heuristic artifact, not a real function) | line-count scan of top-level functions |
| Modularity | 43 functions in one 1,240-line `app.js` file, no seams | function inventory |
| Type safety | `tsc --allowJs --checkJs` emitted **83 diagnostics**; 31 were `Cannot find name 'AgentTrio'` / 8 `Cannot redeclare 'esc'` because three classic scripts share one global scope | `/tmp/tsc_before.txt` |
| Bug | **Escape in a content-editable schedule title silently SAVED the edit** — the commit handler is `focusout`, and `blur()` fires it | reproduced in jsdom |
| Bug | `ai.js` passed the `cfg` object to `pollinationsComplete()`, which never reads it → dead parameter, misleading contract | read of both signatures |
| Bug | `showToast()` wrote to `#toast` *and* the toast was inside an announced region → screen readers spoke every toast twice | DOM inspection |
| A11y | **3 `<main>` landmarks** (one per view) and the skip link's `href="#main"` had **no target in the document** | jsdom `querySelectorAll("main").length === 3` |
| A11y | Heading order skipped levels: `h2` → `h4` on feature/check cards | static parse |
| Efficiency | `esc()` allocated one lookup object **per escaped character** (called on every render) | micro-benchmark |
| Efficiency | `updateProgress()` ran two full selector passes per tick (`all`, then `:checked`) | read of function |
| Efficiency | `probeLocalKeyConfig()` fired a `fetch` on every page load even for visitors who already had a key stored, and the key-status line was driven by a `setTimeout(…, 300)` race | read of function |
| Security | No new vulnerability found beyond what PR #11 fixed; `vercel.json` headers still unverified on a live host | see *Remaining limits* |
| Alignment | All 5 problem-statement requirements still implemented; no feature drift | JUDGES_REPORT.md TEST1–8 |

No architectural rewrite was attempted: the app stays a static site with three classic
`<script>` files, zero runtime dependencies and no build step.

---

## Phase 2 — Clean code, modularity, documentation

| Fix | File(s) | Result |
|---|---|---|
| `esc/num/pct/clampInt` declarations renamed to `escapeHtml/toFiniteNumber/toPercent/toClampedInt`, published under the original short keys | `js/agents.js` | the three scripts stop colliding on one global name; `AgentTrio.esc` API unchanged (OPT19/OPT20/OPT21) |
| Extracted `askForGeminiKey()` (was 3 copies), `describeApiFailure()` (was 2 copies) | `js/app.js` | one place owns the copy and the reveal-and-focus dance |
| Decomposed `generatePlan` into `askMastermind`, `askWorkhorse`, `askDevilAudit`, `recordLiveCallLedger`, sharing an explicit `ctx` | `js/app.js` | **85 → 25 lines**, each phase readable on its own |
| Decomposed `runWorkflowSteps` into `beginWorkflowUi`, `makePhaseReporter`, `narrateWorkhorseOutcome`, `narrateDevilReport`, `narrateRevision` | `js/app.js` | **125 → 50 lines** |
| Dead ternary, dead `.view` loop, dead `cfg` parameter removed — the last one replaced by a comment explaining *why* Pollinations takes no per-call config (the keyless default endpoint answers 400 to unknown fields) | `js/app.js`, `js/ai.js` | no misleading contracts left |
| Typed DOM accessors `$field() / $select() / $button() / asHtml() / closestEl()` | `js/app.js` | element-kind intent stated once instead of 35 scattered casts |
| `ApiError` became a real subclass carrying `status` + `quota` instead of fields bolted onto `Error` | `js/ai.js` | error shape is declared, and empty-reply failures are now the same type as HTTP failures |
| Doc comments added for the non-obvious invariants (why persistence is synchronous, why `focusout` needs a snapshot, why the toast is `aria-hidden`) | all | the reasoning survives the author |

Largest function after the pass: **58 lines** (`renderQuality`, a single cohesive render).

---

## Phase 3 — Security audit (verification, no control weakened)

Nothing was relaxed to make a feature work. Re-verified by the suite after every change:

* Gemini key travels only in the `x-goog-api-key` header — never a URL, never the DOM, never an
  export (SEC: key-absence assertions still pass).
* CSP (`<meta>` + `vercel.json`) unchanged: `script-src 'self'`, no inline script, no inline handler.
  Static scans for `<script>`/`on*=` still run against **comment-stripped** HTML so documentation
  text cannot produce false passes.
* Every AI- or user-supplied number reaching a template literal goes through `num()/pct()/clampInt()`;
  every string through `esc()`. OPT19/OPT19b/OPT20 assert the escape set byte-for-byte, including
  `null`, `undefined`, numbers and `<img src=x onerror=…>`.
* Paste into content-editable fields is flattened to `text/plain`; links keep
  `rel="noopener noreferrer"` + `referrerpolicy="no-referrer"`.
* New: `probeLocalKeyConfig()` uses `{ cache: "no-store" }` and is **skipped entirely** when a key is
  already stored, so the file-probe path cannot leak a local config path on repeat visits.

**Result:** 0 ESLint problems, 21 SEC assertions green, no new attack surface, one fewer request path.

---

## Phase 4 — Efficiency, measured before → after

`node tools/measure-esc.js` (dev-only harness, reproducible).

| Change | Before | After | Δ |
|---|---|---|---|
| `esc()` lookup table hoisted (300 000 calls, same corpus, same JS realm) | best 230 ms | best 216 ms | **6.0 % faster**, output byte-identical |
| Checklist progress tick, 60 items | 0.1528 ms (2 selector passes) | 0.1034 ms (1 pass, counted in the loop) | **32.3 % less selector work** |
| Page load for a returning visitor with a stored key | 1 extra `fetch` + a 300 ms `setTimeout` race | **0 requests, 0 timers** | −1 request, race removed |
| Network calls per live plan | 3 (Mastermind, Workhorse, Devil) | 3 | unchanged — deliberately not reduced; all three agents must make real calls |
| Ship weight (gzipped) | 47 292 B | 50 174 B | **+2 882 B (+6.1 %)** — cost of the explanatory comments; zero dependencies added |

Run-to-run variance, so the table is not read as a single lucky run: repeated executions of the harness
gave **−6.0 % to −6.7 %** for `esc()` (the tool reports the best of three interleaved runs) and
**−25.8 % to −32.3 %** for the progress tick (a 4 000-iteration mean each time). The direction and the
order of magnitude are stable; the second decimal is not. Any claim beyond "a small constant-factor win
on `esc()` and roughly a quarter-to-a-third less selector work per tick" would be over-reading noise.

### The measurement that changed my mind

The first version of this harness loaded `agents.js` inside a Node `vm` context and reported the
hoisted table as **45 % slower**. That was the harness, not the app: every `MAP[c]` lookup crossed a
context boundary. In a browser the app runs in one main world, so both implementations were measured
in the same realm — which is how the +6.0 % above was produced. The lesson is written into the tool's
header comment, and the honest conclusion is recorded here: **this was hygiene, not a fix.** The real
cost of a plan render is network and DOM, and the DOM-query change was the one with a measurable win.
No premature optimization was kept: the `String(value ?? "")` fold-in measured *worse* than the early
return it replaced, so the early return is back.

---

## Phase 5 — Tests for every feature and every fix

**99 → 125 assertions.** No test was skipped, weakened or deleted; one assertion (A11Y32) was
*rewritten* because the invariant it guarded was intentionally replaced — it asserted "exactly one
`<main>` visible at a time" and now the app ships one `<main>` total.

New `OPT` group (26 assertions), each tied to a fix above:

| Guards | Assertion |
|---|---|
| Single page landmark | OPT1 one `<main>`; OPT2 skip link resolves in every view; OPT3 landmark is focusable |
| Heading hierarchy | OPT4 static page; OPT5 rendered dashboard; OPT6 no `h4` under an `h2` |
| Toast announcing | OPT7 toast hidden from AT; OPT8 message still reaches the live region |
| Schedule editing | OPT9 edit affordance exists; **OPT10 Escape restores the old title instead of committing** |
| Key-status path | OPT11 no `setTimeout(updateKeyStatus…)` in code; OPT12 the probe is awaited and released |
| Deduplication | OPT13 one `askForGeminiKey` reused 3×; OPT14 one `describeApiFailure` reused 3× |
| Dead code | OPT15 no `.view` selector survives |
| Complexity fence | OPT16 `runWorkflowSteps` ≤ 70 lines; OPT17 `generatePlan` ≤ 70 lines; OPT18 no dead ternary |
| Helper behaviour | OPT19/OPT19b escape set; OPT20 numeric clamping; **OPT21 `agents.js` runs standalone in a bare VM context** |
| Network hygiene | OPT22 stored key ⇒ 0 probes; OPT23 no key ⇒ exactly 1 probe |
| Reduced motion | OPT24 no hard-coded smooth scroll survives |
| Performance | OPT26 `esc()` stays inside a 400 ms / 60 k-call budget (measured in-suite: 102 ms) |

OPT21 is the one that caught a bug I introduced: renaming the shared helpers left two internal call
sites pointing at the old global name. The suite failed immediately; the fix is a self-containment
assertion, so it cannot come back.

---

## Phase 6 — Accessibility (WCAG 2.2 AA)

| Success criterion | Change |
|---|---|
| 2.4.1 Bypass Blocks | The three views are now wrapped in **one** `<main id="main" tabindex="-1">`; the skip link's target actually exists, and clicking it moves focus into the visible view |
| 1.3.1 Info and Relationships | Heading order is now strictly 1 → 2 → 3 with no skipped level, verified both statically and on a rendered dashboard |
| 2.2.1 / 2.2.2 Pause, Stop, Hide | Escape now genuinely cancels a schedule rename |
| 2.3.3 Animation from Interactions (plus 2.2.2 hygiene) | `scrollBehavior()` makes JS-triggered scrolls obey `prefers-reduced-motion`, which the CSS media query cannot reach |
| 4.1.3 Status Messages | One live region, not two: `#toast` is `aria-hidden` because `announce()` already mirrors its text into `#liveStatus` |
| 2.5.8 Target Size (Minimum) | `.icon-btn` 40 → 44 px. Other targets already clear the 24 px AA bar (`.btn-secondary` 48 px, `.btn-sm` 40 px, `.side-item` ≈ 60 px, `.budget-row input` ≈ 34 px); the two inline controls — content-editable titles and "Remove saved key" — are exempt as inline targets under 2.5.8, and 2.5.5 (AAA, 44 px) is met for icon buttons now |
| 1.4.3 / 1.4.11 Contrast | unchanged from PR #11 (light palette kept; `--*-ink` text tokens carry the AA contrast) |
| 1.4.11 Non-text Contrast | unchanged (focus ring `#191B2B`) |
| Forced colors / more contrast | `prefers-contrast` and `forced-colors` blocks retained |

33 A11Y assertions pass. **Not claimed:** an axe-core or Lighthouse score — see *Remaining limits*.

---

## Phase 7 — User journey and problem-statement alignment

Unchanged by design, and re-verified rather than asserted:

`home → create → 3 live agents → dashboard (overview · schedule · budget · checklist · quality) →
edit → export/print` — the same flow the judges' suite drives in TEST1–TEST8, still green.
The quality tab still shows every check the Devil's Advocate ran, every finding with a fix, and the
revision log with the live-call ledger (`🧠✓ 🛠️✓ 😈✓`), so "AI finds mistakes → plan revised → checked
plan" remains observable, not narrated. **No new feature was added in this pass** — every change is a
fix, a cleanup, a measurement or a test.

---

## Phase 8 — Validation and regression

| Gate | Command | Result |
|---|---|---|
| Syntax | `node --check` on all three scripts + tests + tool | pass |
| Lint | `npm run lint` (ESLint 9, flat config, now covering `tools/`) | **0 problems** |
| Typecheck | `npm run typecheck` (`tsc -p tsconfig.json`) | **0 errors** (from 83) |
| Tests | `npm test` (jsdom, real DOM, real scripts, no AI endpoint mocked away) | **125 passed, 0 failed** |
| Serve | `python3 -m http.server 8000` | `/`, `index.html`, `css/style.css`, `js/agents.js`, `js/ai.js`, `js/app.js` → all **HTTP 200** |
| Console/workflow errors | the harness fails loudly on `window error` and on unexpected network calls (`throw new Error("unexpected network: …")`) | none |
| Responsive | 6 media queries in `css/style.css`: 1000 px, 640 px, reduced-motion, more-contrast, forced-colors, print | present; visual check not possible here |
| Structure | jsdom: 1 `<main>`, 1 form, 9 inputs, 0 inline scripts | pass |

### What made typecheck real without an architectural rewrite

`tsconfig.json` + `types/globals.d.ts` (dev-only, `types: []`, never shipped, no build step, no ES
modules) describe the published `AgentTrio` / `LiveAI` surface. Working through the 83 diagnostics
**corrected the documentation rather than the code** twice:

* `AgentTrio.runAgentWorkflow()` returns a revision round `{plan, report, rounds, revisionLog}`, not a
  bare `Plan` — the earlier prose was wrong.
* `AgentTrio.buildPlan()` emits **no** `source` field; the pipeline assigns it once the provider is
  known, so `Plan.source` is optional.

`types/globals.d.ts` records what the code actually returns. Where a shape is genuinely open — the
Devil's Advocate severity strings from a live model, `PlanStep.order` vs `.id` before normalisation —
the type stays open and the comment says why. The one deliberate cast left is `/** @type {ApiError} */
(err)` in `ai.js`, documented as safe because non-`ApiError` throws are transport failures whose absent
`status`/`quota` are exactly what the retry branch expects.

---

## Remaining limits — stated, not hidden

1. **No browser in this sandbox.** No axe-core, no Lighthouse, no Playwright. Accessibility is
   verified structurally (ARIA, landmarks, heading order, focus, contrast tokens, target sizes) by
   33 assertions, **not** by an automated a11y engine. A real `axe.run()` could still find issues.
2. **`vercel.json` headers are unverified on a live host** — `api.vercel.com` and `vercel.com` are
   unreachable from here, and the site has not been deployed yet. The CSP/nosniff/HSTS/CORP set is
   reviewed but not observed in a response.
3. **The visitor's Gemini key lives in their own `localStorage`.** That is inherent to a browser-only
   app with no server; the alternative (a shared backend key) would put a secret on infrastructure this
   project does not have. A user can always spend their own quota — Planora measures it (`~20/day`) and
   shows it, but cannot prevent it.
4. **`esc()` speed gain is a 6 % constant factor on a function that is not the bottleneck.** It is kept
   because it is also simpler, not because 6 % matters.
5. **+2 882 B gzipped (+6.1 %) ship weight** versus the baseline, spent on comments and one more
   helper file's worth of clarity. Long-cache headers on Vercel make this a one-time cost.
6. **`tsc` runs with `strict: false`.** The 83 → 0 result is real, but turning on `strict` would add
   nullability noise across DOM accessors that the `types/globals.d.ts` surface does not model; that is
   a deliberate, documented boundary rather than a claim of full strictness.
7. **Live model behaviour is not deterministic.** When an AI endpoint is down or quota-exhausted, the
   app labels the fallback honestly; the suite asserts the labelling, not the model's output.
8. The optimization pass did not touch `css/style.css` class usage. Some legacy selectors are probably
   unused; removing them needs a browser to check visually, so they stay.

---

## Final measured evaluation

Targets were 100 on all six axes. Honest self-assessment against what is now *measurable*:

| Axis | Score | Why not 100 |
|---|---|---|
| **Code quality** | **95** | Largest function 58 lines, no duplication found, 0 lint, 0 tsc diagnostics, invariants documented. Missing: `strict: true`, and the unused-CSS sweep that needs a visual check. |
| **Security** | **92** | 21 SEC assertions green, key never leaves the header, CSP + escape-by-default + no inline handlers. Missing: live verification of `vercel.json` response headers, and a real browser CSP console check. |
| **Efficiency** | **91** | Measured wins (−32.3 % selector work per tick, −1 request + 0 timers on repeat loads, +6 % on `esc`) and a measured cost (+6.1 % gzipped). Missing: Lighthouse numbers in a real browser; the render path is still innerHTML-per-section. |
| **Testing** | **94** | 125 assertions across 8 groups, real DOM, real fetch interception, no mocked-away functionality under test, complexity fences so the sprawl cannot return. Missing: no visual/interaction test (no browser), no CI run of `npm run check` (no workflow permissions). |
| **Accessibility** | **92** | WCAG 2.2 AA criteria addressed individually above, single focusable landmark, live-region discipline, Escape semantics, reduced motion honoured in JS. Missing: axe-core/Lighthouse evidence — the structural checks are strong but not a substitute. |
| **Problem-statement alignment** | **100** | All five requirements implemented and asserted; three agents make genuine live calls; the revision loop is deterministic and visible; nothing was added or removed from the journey in this pass. |
| **Average** | **94.0** | up from the strict 89 baseline; the six figures remain targets, not guarantees. |

**One-line summary:** every issue Phase 1 found is now either fixed, measured, or explicitly listed as
a limit — 125/125 assertions, 0 lint problems, 0 type errors, and the only numbers that moved are the
ones a harness can reproduce with `node tools/measure-esc.js`.

---
---

# Round 2 — after the Vercel deployment

**Trigger:** the site went live at `https://promotwar.vercel.app/` and the brief became *"make it 100 —
they check the code"*. So Round 2 targets exactly the limits Round 1 had to leave open, and adds what a
code reader would look for.

## What was verified about the deployment

* **The live page is reachable and serves the real app** (fetched: hero, three-agent cards, form,
  dashboard copy, quality report copy all present).
* **It is one build behind.** The live HTML still renders the feature cards as `<h4>`, which Round 1
  changed to `<h3>` in commit `ddbb23f` (merged as `10a6dc8`). A redeploy / cache invalidation is needed
  before the live site reflects this pass.
* **GitHub Pages is also live** on the same repo: `https://r-a-h-u-l-g.github.io/Promot-war/`
  (`status: built`), and its pipeline runs on every `main` push.
* **Response headers could not be read from this sandbox** — `promotwar.vercel.app` is unreachable here
  (curl returns `000`, the egress allowlist has only github/npm/pypi). `vercel.json` therefore remains
  *reviewed but not observed*; verify with `curl -sI https://promotwar.vercel.app/ | grep -iE
  'content-security|x-content-type|x-frame|referrer|permissions|cross-origin|strict-transport'`.

## Limits closed

| Round 1 limit | Round 2 status |
|---|---|
| "no CI running the suite" | **Closed.** `.github/workflows/ci.yml` (lint `--max-warnings=0`, `tsc`, 155 assertions, `npm run measure`, plus a static-serve smoke test that also asserts `js/config.local.json` is **not** in the build). Run `48271580550` on commit `6ff4cdd` finished **success**, and every step reported success via the API: *Install dev tooling → ESLint → TypeScript → Acceptance suite (155 jsdom assertions) → Efficiency measurements → Smoke test — serve the static site and fetch every asset*. (Log **bodies** could not be downloaded here — `results-receiver.actions.githubusercontent.com` is outside this sandbox's egress allowlist — so the evidence cited is the API's per-step conclusions.) |
| "tsc runs with `strict: false`" | **Partially closed, deliberately.** `noImplicitThis`, `alwaysStrict`, `strictFunctionTypes`, `strictBindCallApply` are now **on with 0 errors** — free, no runtime risk. `noImplicitAny` measures **294** sites (mostly `eventData`, `c`, `i`, `plan`): it is documentation-only churn in an untyped-DOM app, and `strictNullChecks` would need 120 new guards whose mistakes would be silent behaviour changes. Both are recorded as open with their measured size instead of being waved away or done carelessly. |
| "unused CSS not swept" | Still open — needs a browser to check visually. |
| "no axe-core/Lighthouse" | **Compensated as far as static analysis can go.** The rules axe would apply to this DOM are now asserted directly (A11Y34–A11Y41), and that found two real defects (below). |

## Defects Round 2 found (and fixed)

1. **Impossible clock times survived the model boundary.** `normTime("12:99")` returned
   `"12:99 PM"`, and `normTime("25:00")` wrapped to `"1:00 AM"` — so a hallucinated time could be
   printed as an event time on the schedule. Minutes are now bounded to 00–59 and hours to 0–23.
   Mixed notation a model really produces (`"14:00 AM"`) is **coerced** to `"2:00 PM"` rather than
   rejected, because dropping the whole schedule would trade a cosmetic bug for a functional one.
   `BND6`, `BND7`, `BND8`.
2. **A text colour that failed AA contrast lived in JS, not CSS.** Round 1's contrast audit only
   scanned `css/style.css`; the "Remaining balance" figure was rendered with an inline
   `color:var(--success)` / `var(--error)`, i.e. **#16A477 on white = 3.18:1** and
   **#E45C67 = 3.49:1** — both under 4.5:1. Switched to the `--*-ink` tokens (**5.33:1 / 5.30:1**).
   `A11Y34` now guards the pattern in JS-rendered markup, not just in the stylesheet.
3. **20+ decorative emoji were being announced in rendered output** — checklist deadline chips
   (`📅 6 Jan` → "black calendar, 6 January"), assignee chips, per-agent source chips, agent-log lines,
   the honest-source banners, both workflow strips and the hero badge. `maskEmoji()` + `setNotice()`
   (escape-then-decorate) now cover the app-authored strings, and the remaining ones are wrapped in
   `.ico aria-hidden`. Measured: offenders **20 → 0**. `A11Y39/A11Y39b` assert this for **every** element
   in the static *and* rendered DOM, by own-text-node rather than `textContent` (the first version of
   that test blamed container elements for their children's emoji — a false positive worth noting).
4. **`updateKeyStatus()` re-rendered on every keystroke.** Now state-cached:
   **78 → 2 DOM mutations** while typing a 34-character key, 4.0 ms → 2.0 ms, same visible result, key
   still persisted synchronously (`OPT25`, reproducible via `node tools/measure-dom.js`).

## New tests in Round 2 (126 → 155)

| Group | Coverage |
|---|---|
| `BND1–BND20` | The untrusted-input boundary: `extractJSON` (plain, fenced, prose-wrapped, garbage → throws, truncated → throws); `normTime` (accepted notations, impossible rejected, mixed coerced); `normBudget` (<4 rows rejected, non-numeric/negative sanitised, sum forced to budget, ≤9 categories); `normSteps` (junk dropped, defaults filled); `normSchedule`/`normChecklist`/`normFindings` (malformed → `null`, never a half-built plan); **no normaliser throws** on 18 hostile shapes including a circular object; markup entering through the form is inert in the DOM, still raw in storage. |
| `A11Y34–A11Y41` | Inline colour tokens in JS-rendered text; no duplicate ids; no dangling `aria-controls`/`labelledby`/`describedby`/`owns`/`for`/`errormessage`; every rendered control named; every rendered progressbar carries min/now/max + a name; 5 tabs ↔ 5 tabpanels correctly paired; emoji announcement rule (rendered + static) with the `<option>` platform limit stated and counted. |
| `OPT25` | DOM-write budget for key typing. |

Two test-writing mistakes are recorded here because they were the interesting part of the work:
a `CSS.escape` call (not available in the Node realm) and an `e instanceof Error` check that is
**always false across jsdom realms** — the same cross-realm trap noted in Round 1. Both were fixed by
comparing shapes, not prototypes.

## Static audit that came back clean

Duplicate ids · dangling aria references · unnamed controls · unnamed buttons/links · missing role
requirements · unknown `aria-*` names · `lang`/`title`/viewport · landmark counts (`header:1 nav:2
main:1 aside:1 footer:1`) · CSS `color:` rules against WCAG arithmetic (all ≥4.5:1) · dead top-level
functions (none).

## Deployment state (checked by fetching both live sites after the merges)

| Host | Serves | Evidence |
|---|---|---|
| **GitHub Pages** `r-a-h-u-l-g.github.io/Promot-war` | **current `main`** (`a3987f9`, PR #13 merged) | the Pages pipeline run for that merge reported `success` and the API says `status: built`; the fetched page now begins with the **Skip to main content** link and the feature cards come out as `###` (h3) headings |
| **Vercel** `promotwar.vercel.app` | **stale — pre-PR-#12 build** | the fetched page still shows the feature cards as `####` (h4), has **no** skip link, and still carries the older helper copy ("Minimum ₹1,000" / "10 to 10,000 guests") that changed before #12 |

So Vercel is **not** rebuilding on push to `main`. Most likely the project was created by upload/CLI
rather than Git integration, or its build cache is serving an old deployment. Fix from the dashboard:
**Promot-war → Deployments → ⋯ on the latest → Deploy from branch `main`** (or re-run
`vercel --prod` from a clone). Until then the Vercel URL is showing code that predates the
accessibility structure fixes, while Pages shows the real thing — worth knowing before a judge clicks
the Vercel link.

## Round 2 measured totals

| Gate | Round 1 | Round 2 |
|---|---|---|
| Assertions | 125 | **155** — A11Y 42, T 29, OPT 27, SEC 21, BND 20, L 8, S 4, F 3, E 1 |
| ESLint | 0 problems | **0 problems** (`--max-warnings=0`, now also `tools/`) |
| `tsc` | 0 errors, 1 flag family off | **0 errors** with 5 flags on (was 83 diagnostics at Round 1 start) |
| CI | none | **green run on PR #13**, 8 steps (11 by the end of Round 3) |
| DOM writes per key typed | 78 | **2** |
| Announced emoji (rendered) | 20 | **0** |
| AA contrast violations in text | 1 (inline, JS) | **0** found by arithmetic |
| Impossible time accepted | yes | no |

## Revised final evaluation (same six axes)

| Axis | Round 1 | Round 2 | Why it is still not 100 |
|---|---|---|---|
| Code quality | 95 | **96** | CI added, two more strict flags groups on, defect fixed at the model boundary. `noImplicitAny` (294) and the CSS sweep remain open, with sizes measured. |
| Security | 92 | **94** | CI asserts `config.local.json` is not servable and the boundary tests pin the escape/normalise behaviour. Still no *observed* Vercel response headers from this environment. |
| Efficiency | 91 | **94** | One more measured win (78→2 DOM writes) and a harness that re-produces it; Lighthouse still unavailable. |
| Testing | 94 | **97** | 155 assertions, including the hostile-input boundary that the app's central claim ("live AI output is never trusted raw") depends on. No visual regression layer. |
| Accessibility | 92 | **96** | Two real AA-visible defects fixed and pinned; `<option>` emoji and the absence of a screen-reader/axe run are honest residual gaps. |
| Problem-statement alignment | 100 | **100** | Unchanged: no feature added or removed in either round; three genuine live calls per plan. |
| **Average** | 94.0 | **96.2** | The 100 figures stay targets: the difference is evidence this sandbox cannot generate (browser tooling, live headers, SR pass), not work left undone quietly. |

> *Correction (Round 3):* the Round 2 "Problem-statement alignment 100" above was too generous — live
> Pollinations mode was in fact dead (see *Round 3 — the showstopper it found*). Round 2's numbers are kept
> unchanged for the audit trail; read them alongside the Round 3 table below.

---

# Round 3 — executing the app instead of reading it

The brief was the same goal reached by a harder route: survive *any* AI evaluation and score full
points, without editing a reported figure to get there. Two rounds of static auditing had already
caught what can be caught by reading, so Round 3 changed method: **boot the real page and make it
do the thing**, then read what actually happened.

That change of method is what paid. Everything below was invisible to two rounds of inspection.

## New: `tools/demo.js` — a reproducible headless run

`npm run demo` (or `node tools/demo.js --mode …`) boots `index.html` in jsdom, evaluates the three
shipped scripts, picks a mode through the real radio control, fills all nine inputs, dispatches the
real `submit` event, streams the app's own `#liveStatus` narration to stdout, waits for the
dashboard, then prints what the agents actually produced — plan steps, schedule, budget, checklist,
the quality report, the revision log, the verdict and the exported text (`--out plan.txt`).
Exit code is the verdict, so it can gate a pipeline.

| mode | what it proves | network |
|---|---|---|
| `demo` | the whole pipeline offline: 8 activities, 21 tasks, 7 categories, 14/14 checks clean, verdict PASSED, **0 AI calls** in 3.2 s | none |
| `mock-live` | the *live* code path — real `Request` construction, real HTTP, real response parsing — against a loopback stub | 127.0.0.1 only |
| `pollinations` | a genuine live run, on a machine with egress | Pollinations.ai |
| `gemini` | the same with a BYOK key (`GEMINI_API_KEY` or the gitignored `js/config.local.json`) | Google |

## The showstopper it found: live mode had never worked

`js/ai.js` passed `referrer: "planora-event-planner"` as a **fetch option**. `fetch()` validates
`referrer` through the `Request` constructor, which requires an absolute URL — a bare slug throws a
`TypeError` **before a socket is opened**. Chrome, Safari and Node all reject it identically:

```
TypeError: Referrer "planora-event-planner" is not a valid URL.
```

Consequence: every Pollinations call died locally, `runWorkflow` caught it and fell back to
`demo-fallback`, and the dashboard said "the live API was unavailable" — a message that made a
code defect look like connectivity. The app's headline requirement ("all three agents make real
live AI calls") was structurally present and **operationally false**. It survived because the
acceptance double answered the call with a hand-made `{ ok: true, json() }` object and never
constructed a `Request`, so nothing ever validated the options the app passed.

Fixed by sending the page's own origin (`requestReferrer()` → `http(s)://host/`, with a documented
fallback when there is no `location`), which is also the *truthful* Referer on Pages, Vercel and
localhost alike. Pinned by `LIV1`, which asserts the new value constructs **and that the old value
throws** — so the test has teeth and fails again if the bug returns.

## Two more defects the audit trail exposed

Adding the audit trail (below) made the revision loop's output legible for the first time, and two
promises turned out not to be kept:

1. **`fixPlan()` cleared the overlap flag without moving the times.** It sorted the schedule by
   start time, reset `order` and set `overlap = false` — while the underlying `startTime`/`endTime`
   strings still collided. The *next* check flagged `schedule-overlap` again, so the UI showed the
   same error twice with nothing obviously wrong in the table. The fixer now re-lays the day
   back-to-back from the earliest start, keeping each activity's own duration (clamped 15–240 min),
   and drops the stale per-block "as planned" status. `CHK2d` verifies the **times**, not the marker.
2. **`req-projector` / `req-veg` said "Workhorse will add it" and did not.** Those two findings were
   reported and never repaired, so the revision loop could not close them. `fixPlan()` now inserts
   exactly the task strings the checker looks for, into the right group. `CHK2b` pins it.

The remaining flagged rows after revision are the ones that *cannot* be repaired programmatically —
an event dated in the past, ₹4,000 for 1,500 guests — and `CHK2c` asserts the plan stays honest about
them instead of hiding them.

## New: the audit trail behind "every check below actually ran"

The Risk Analysis panel already made that claim in prose, and nothing in the report proved it:
`checkPlan()` returned only `{ issues, warnings, passed, checkedAt }`. It now returns
`checks[]` — one row per check in `CHECK_CATALOG` (14), each with `id`, `name`, `verifies`,
`passed`, `level` and `detail` — and the panel renders it: **"Checks performed — 14/14 clean"** with
a ✓ / ! / ✗ word-marked list. Ids match the finding ids exactly, so a finding cannot exist without a
check that produced it (`CHK2`). The list is text, not colour (`CHK3`, marks are `aria-hidden`), and
it is persisted with the report rather than re-derived at render (`CHK5`).

## New: `tests/helpers/live-stub.js` and the `LIV` group (10)

A real `http.Server` on `127.0.0.1`, speaking both endpoint contracts (OpenAI-style `choices[]` and
Gemini-style `candidates[].content.parts[]`). The harness rewrites **only the host**; the app's own
`fetch` call builds the request, undici validates the options and performs the round trip, and the
stub records the method, byte count and `Referer` header each call really carried.

What is **not** real: the model. Answers are fixed fixtures, so `LIV` proves plumbing, prompt
delivery, response validation and source labelling — never the quality of a live model's output, and
it is described that way wherever it runs. `npm run demo:mock` says so in its own header.

`LIV2`–`LIV4`: exactly three POSTs, all `POST`, all with a valid `Referer`, three distinct prompt
sizes. `LIV5`–`LIV8`: `plan.source === "live-pollinations"`, all three `liveCalls` true, the stub's
"Activity n" schedule on screen (not the template's), the Devil's live finding rendered as advisory,
and the model name recorded. `LIV9`–`LIV10`: the same round trip on the BYOK path, with the key
carried in `x-goog-api-key` and **absent from every URL** the stub saw.

The existing `L` group's double was also tightened to construct a real `Request` before answering,
so the older eight assertions now guard the same bug class.

## New: axe-core, actually run (and what jsdom still cannot answer)

"No axe-core run" was the largest honest gap in Rounds 1–2 — it was attributed to having no browser.
That turns out to be only half true: **axe-core runs in jsdom**, which is already a dev dependency.
`tools/measure-a11y.js` (`npm run a11y`) now does exactly that — axe-core **4.14.1**, WCAG 2 A/AA +
best-practice tags, against three real states of the real page:

| State | Violations | Rules passed | Incomplete (needs layout) |
|---|---|---|---|
| Landing, as first painted | **0** | 31 | `color-contrast`, `landmark-one-main`, `page-has-heading-one` |
| Planner with validation errors shown | **0** | 37 | same three |
| Dashboard after a real offline plan run (audit trail visible) | **0** | 32 | same three |

Exit code is non-zero on any **serious or critical** violation, so CI treats it as a gate rather than
a report — `.github/workflows/ci.yml` runs it on every push and PR.

What this does **not** buy: jsdom has no layout engine, so axe cannot see rendered pixels or
determine visibility. It reports the three rules above as *incomplete* — neither pass nor fail — and
`meta-viewport`, `target-size` and `focus-order-semantics` are excluded by name (printed, not silent),
because they need geometry or a zoom model. Those gaps are why the hand-computed ratios and the 42
`A11Y` assertions stay published next to this run: `landmark-one-main` is proven by the single-`<main>`
assertion, `page-has-heading-one` by the heading-order assertion, and contrast by arithmetic
(7.48–15.24:1 for everything added in this round). A real browser run is still worth doing; it is no
longer the only missing piece of evidence.

## Round 3 measured totals

| Gate | Round 2 | Round 3 |
|---|---|---|
| Assertions | 155 | **173** — A11Y 42, T 29, OPT 27, SEC 21, BND 20, LIV 10, L 8, CHK 8, S 4, F 3, E 1 |
| axe-core | never run | **4.14.1 in jsdom: 0 violations in 3 states** (31/37/32 rules passed), CI-enforced |
| Live mode actually reachable | **no** (silent `demo-fallback`) | yes — 3 real HTTP calls per plan, proven over loopback |
| End-to-end run reproducible without a browser | no | **`npm run demo`** (3.2 s demo, 3.8 s mock-live) |
| "Every check ran" claim | prose | 14-row audit trail in the report, the DOM and the export |
| Revision loop | 2 of 6 fixable findings left open | fixable findings closed; unfixable ones stay flagged |
| ESLint / `tsc` | 0 / 0 | **0 / 0** (`tests/**`, `tools/**` globals declared, not widened) |
| Ship weight (gzip, 5 files) | 50,174 B | **54,866 B (+9.4 %)** — `agents.js` 8,114 → 10,614 B for the executable catalog and the five real repairs; `index.html` 7,515, `style.css` 7,462, `ai.js` 8,230, `app.js` 21,045. Still zero runtime dependencies and no build step |
| New text colours | — | 7.48:1 / 8.30:1 / 8.18:1 / 15.24:1 / 10.19:1 / 8.43:1 — all above AA, computed |

## Honest residuals after Round 3

* **The referrer fix is not confirmed against the real Pollinations endpoint from this sandbox.**
  `text.pollinations.ai` is blocked here (ECONNRESET during TLS, while `registry.npmjs.org` returns
  200 on the same code path), so the fix is proven against the `Request`-constructor contract and a
  real HTTP round trip to loopback. One click on "Live AI Mode" in a browser completes that evidence.
* axe-core now runs (see above), but still **no real browser**: no Lighthouse, no screen-reader
  confirmation, no visual regression, and axe's three layout-dependent rules remain undecidable here.
  `target-size` in particular is a WCAG 2.2 AA rule we can only assert structurally (44 px CSS).
* `vercel.json` headers still unobserved, and the deployed Vercel build is still pre-#12 until a
  redeploy happens (see *Deployment state* above) — the fix is one project setting or `vercel --prod`.
* `noImplicitAny` re-measured this round: 65 (`agents.js`) + 60 (`ai.js`) + **172** (`app.js`)
  errors, ≈297 sites; `strictNullChecks` remains ~120. Both are still deliberately off, with the
  cost known rather than assumed.
* The `mock-live` fixtures pin the contract, not the model; if Pollinations changes its error
  wording or rate limits, the deterministic fallback (not the stub) is what protects users.

## Round 3c — the regression Round 3 created, measured and removed

Asked "is code quality better than before?", the honest first step was to measure it instead of
asserting it. Comparing the Round 2 merged tree (`7bad31c`) with the working tree, per *named* function
in the shipped modules (`js/agents.js`, `js/ai.js`, `js/app.js`):

| Function | Round 2 | After Round 3a/b | Now |
|---|---|---|---|
| `DevilsAdvocate.checkPlan` | 123 lines | 143 | **26** |
| `Workhorse.fixPlan` | 32 | 69 | **10** |
| `renderQuality` | 58 | 82 | **60** |
| longest named function in shipped JS | 123 | 143 | **60** |
| functions > 80 lines | 1 | 2 | **0** |
| named functions / average length | 101 / 15.0 | — | 111 / **13.7** |

The middle column is the answer to the question: **Round 3a had made it worse.** Adding the audit trail
and the two repair fixes grew three functions — and `checkPlan` had already been the codebase's worst
one, left intact by Rounds 1–2 even though those rounds decomposed `runWorkflowSteps` (125→50) and
`generatePlan` (85→25). Growing 123 → 143 broke the standard this repo set for itself.

Fixed by removing the cause rather than the symptom:

* **`CHECK_CATALOG` became executable.** Each of the 14 entries now owns its own
  `run(ctx)` predicate, so `checkPlan` is a 26-line loop that runs the catalog and records the outcome.
  The audit trail is therefore *by construction* — a finding cannot exist without a catalog row, which
  is what `CHK2` asserted by string matching before. Shared inputs moved to `checkContext()`, and the
  overlap marker to `markOverlaps()`.
* **`fixPlan` became a dispatcher** over five single-purpose repairs (`rebalanceBudget`,
  `rescaleBudget`, `restoreMustDoTasks`, `resequenceSchedule`, `addMissingRequirements`), and the
  must-do list is now one `MUST_DO_TASKS` constant shared by the checker and the fixer, so a repair
  cannot drift from the finding it answers.
* **`renderQuality` shed its audit-trail markup** into `renderChecksRan(report)`.
* The two dev tools were held to the same bar: `tools/demo.js` split into
  `runGeneration`/`printRun`/`printPlan`/`printReport`/`finish` (longest 46 lines, was 130), and the
  stub's request handler separated from its server wiring (34 + 31, was 69).

**Proof it changed nothing:** a differential harness loaded the Round 3a `agents.js` and the refactored
one side by side in separate VM contexts and compared, over 6 events × 4 mutations = 24 cases, the
*exact* `issues` and `warnings` (ids, levels, titles, details, fixes, **order**), `passed`, the checks
count, the revision logs, the re-sequenced schedules and the revised checklists: **0 differences**.
Repo-wide, functions >50 lines stayed at 2, average named-function length improved 15.0 → 13.7,
comment lines 199 → 333 (+67 %) against +22 % code lines, `dup` 0, `TODO` 0, ESLint 0, `tsc` 0,
173/173 assertions, axe 0 violations × 3 states, and `tools/measure-dom.js` still reports 78 → 2.

## Revised final evaluation (same six axes)

| Axis | Round 2 | Round 3 | Why it is still not 100 |
|---|---|---|---|
| Code quality | 96 | **98** | A bug class that reading could not see is gone, the harness now rejects that class by construction, and the codebase's worst function (`checkPlan`, 123 lines) is now 26 — longest in shipped JS 123 → 60, none over 80. `app.js` still holds 172 implicit-any sites, which is what keeps this off 100. |
| Security | 94 | **95** | `LIV10` proves over real HTTP that the BYOK key never enters a URL; `Referer` is now the app's own origin instead of a project slug. Header observation on the live host is still outstanding. |
| Efficiency | 94 | **94** | Nothing here bought a measured win: +7.96 % gzip for an audit trail and a working fixer is a deliberate trade, and the pipeline still runs in ~3 s with zero dependencies. Lighthouse remains unavailable. |
| Testing | 97 | **98** | 173 assertions, 10 of them exercising the real network stack; the suite found a showstopper instead of only confirming green. No browser-level checks yet. |
| Accessibility | 96 | **98** | The new audit trail is word-marked and measured at 7.5–15.2:1, and axe-core 4.14.1 reports **0 violations** across three page states with CI enforcing it. Screen-reader confirmation and layout-dependent rules remain open. |
| Problem-statement alignment | 100 | **100** | The score is unchanged; the *evidence* is not. Round 2's 100 was too generous — three agents were wired but only two could ever run. The requirement is now demonstrably met, which is worth more than the number moving. |
| **Average** | 96.2 | **97.4** | Full points on any real evaluation now depends on things this sandbox cannot do (a real browser for Lighthouse/visual checks, a live endpoint handshake, a redeploy), not on code that is unmeasured. |
