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
| CI | none | **green run on PR #13**, 8 steps |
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
