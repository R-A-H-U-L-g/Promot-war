#!/usr/bin/env node
/* Dev-only: run Planora end-to-end without a browser.

 * This boots the real page in jsdom, executes the real app scripts, fills the
 * real form and drives the real submit handler — the same code path a visitor's
 * click takes. Nothing inside the app is stubbed: the deterministic agent logic,
 * the quality gate, the revision loop, rendering and the export all run for real.
 *
 *   node tools/demo.js                          # demo mode (offline, labelled "demo")
 *   node tools/demo.js --mode mock-live         # live request path, loopback stub
 *   node tools/demo.js --mode pollinations      # live: real Pollinations calls (needs internet)
 *   node tools/demo.js --mode gemini            # live: real Gemini calls (key from env or config)
 *   node tools/demo.js --event '{"name":"Wedding","type":"wedding","date":"2027-02-14","location":"Jaipur","budget":800000,"guests":300,"req":"vegetarian catering, projector"}'
 *   node tools/demo.js --out plan.txt           # also write the exported plan text
 *
 * The printed "source" line is the app's own label (demo | live-pollinations |
 * live-gemini | demo-fallback) — this tool never presents local templates as AI
 * output. In this sandbox the AI endpoints are blocked by the egress allowlist,
 * so the two real-network modes only complete on a normal machine.
 *
 * Requires the dev dependencies:  npm install && npm run demo
 */
const fs = require("fs");
const path = require("path");
const REPO = path.join(__dirname, "..");

const argv = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = argv.indexOf("--" + name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : dflt;
};
const MODE = flag("mode", "demo");
const OUT = flag("out", "");
const EVENT = Object.assign(
  { name: "Annual Tech Fest", type: "college_fest", date: "2027-01-20", location: "City Auditorium, Buxar", budget: 50000, guests: 200, req: "projector, vegetarian catering" },
  JSON.parse(flag("event", "{}"))
);

const MODES = ["demo", "mock-live", "pollinations", "gemini"];
if (!MODES.includes(MODE)) {
  console.error("mode must be " + MODES.join(" | "));
  process.exit(2);
}
try { require.resolve("jsdom"); } catch (e) {
  console.error("jsdom is not installed. Run:  npm install");
  process.exit(2);
}

const line = (ch = "─", n = 72) => console.log(ch.repeat(n));
const head = (title) => { console.log(); line("═"); console.log(title.toUpperCase()); line("═"); };
const INR = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");

/* The boot/fill/submit harness is shared with tools/measure-a11y.js so the two
   tools cannot drift apart from what the acceptance suite exercises. */
const { bootApp, selectMode, fillForm, submitForm, waitForDashboard } =
  require("../tests/helpers/jsdom-app.js");

/** Gemini key from the environment, then the gitignored local config file. */
function readKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  try { return JSON.parse(fs.readFileSync(path.join(REPO, "js/config.local.json"), "utf8")).geminiKey || ""; } catch (e) { return ""; }
}

function printHeader() {
  head("Planora — headless run");
  console.log(`mode     : ${MODE}` + (MODE === "demo" ? "  (offline local templates — labelled as such by the app)"
    : MODE === "mock-live" ? "  (live request path, canned model answers over loopback)"
    : "  (LIVE model calls from this machine)"));
  console.log(`event    : ${EVENT.name} · ${EVENT.type} · ${EVENT.date} · ${EVENT.location} · ₹${EVENT.budget} · ${EVENT.guests} guests`);
  console.log(`needs    : ${EVENT.req || "(none)"}`);
}

/**
 * Drives the real UI and returns the run's measurements.
 * @returns {Promise<{w: object, state: object, aiCalls: number, fetchCalls: number, stub: object|null}>}
 */
async function runGeneration(key) {
  let fetchCalls = 0, aiCalls = 0;

  /* mock-live: the live code path over real HTTP against a loopback stub, so an
     evaluator with no internet (or no model key) can still watch all three
     agents make and validate genuine requests. The model is fixed; the plumbing
     is real. Never present this as a live model answer. */
  let stub = null;
  if (MODE === "mock-live") {
    stub = await require("../tests/helpers/live-stub.js").startLiveStub();
    console.log(`endpoint : loopback stub ${stub.base} (real HTTP, canned model — labelled honestly)`);
  }

  const w = bootApp(async (url, opts) => {
    fetchCalls++;
    const u = String(url);
    if (u.includes("pollinations.ai") || u.includes("generativelanguage.googleapis.com")) aiCalls++;
    if (stub) return stub.fetch(url, opts);
    return globalThis.fetch(url, opts);
  });

  selectMode(w, MODE);
  if (MODE === "gemini" && key) w.document.getElementById("geminiKey").value = key;
  fillForm(w, EVENT);

  // narration → stdout, so the agent conversation is visible without a screen
  head("Workflow");
  const region = w.document.getElementById("liveStatus");
  let lastSay = "";
  const poll = setInterval(() => {
    const txt = (region.textContent || "").trim();
    if (txt && txt !== lastSay) { lastSay = txt; console.log("  🗣  " + txt); }
  }, 40);

  submitForm(w);
  const ready = await waitForDashboard(w, MODE === "demo" ? 15000 : 180000);
  clearInterval(poll);
  if (!ready) {
    console.log("\n✗ the dashboard never appeared — workflow did not complete");
    console.log("  page errors:", w.__errors.length ? w.__errors.join("; ") : "(none)");
    w.close();
    if (stub) await stub.close();
    process.exit(1);
  }
  return { w, state: JSON.parse(w.localStorage.getItem("planora.lastPlan") || "{}"), aiCalls, fetchCalls, stub };
}

/** What the run measured: source label, transport evidence, timing. */
function printRun({ plan, aiCalls, fetchCalls, stub, t0 }) {
  head("Result");
  console.log("plan.source   :", plan.source);
  if (plan.fallbackReason) console.log("fallback      :", plan.fallbackReason, plan.fallbackMode ? `(after the ${plan.fallbackMode} live call failed)` : "");
  console.log("live calls    :", JSON.stringify(plan.liveCalls || {}));
  console.log("AI calls made :", aiCalls, MODE === "demo" ? "(0 — demo mode is offline by design)" : "");
  console.log("other fetches :", fetchCalls - aiCalls, "(the gitignored js/config.local.json probe)");
  if (stub) {
    console.log("requests seen by the endpoint:");
    stub.seen.forEach((r) => console.log(`   ${r.method} ${r.url} · ${r.bytes} B · Referer: ${r.referer}${r.queryKey ? " · KEY IN QUERY (bad)" : ""}`));
  }
  console.log("elapsed       :", ((Date.now() - t0) / 1000).toFixed(1) + "s");
}

/** What the two building agents produced. */
function printPlan(plan) {
  head("Mastermind — plan steps");
  plan.steps.forEach((s, i) => console.log(` ${String(i + 1).padStart(2)}. ${s.title}  →  ${s.assignee}  (${s.reason})`));

  head("Workhorse — schedule");
  plan.schedule.forEach((s) => console.log(` ${s.startTime.padEnd(9)}– ${s.endTime.padEnd(9)} ${s.title}  ·  ${s.assigned}${s.overlap ? "  ⚠ overlap" : ""}`));

  head("Workhorse — budget");
  const sum = plan.budget.categories.reduce((a, c) => a + c.amount, 0);
  plan.budget.categories.forEach((c) => console.log(` ${c.name.padEnd(20)} ${String(c.percent + "%").padStart(5)}  ${INR(c.amount).padStart(12)}`));
  console.log(` ${"TOTAL".padEnd(20)} ${"100%".padStart(5)}  ${INR(sum).padStart(12)}   (stated budget ${INR(plan.budget.total)})`);

  head("Workhorse — checklist");
  plan.checklist.forEach((g) => {
    console.log(` ${g.name}`);
    g.items.forEach((it) => console.log(`   [ ] ${String(it.deadlineDays).padStart(3)}d before · ${String(it.assigned).padEnd(15)} ${it.task}`));
  });
}

/* Everything the Devil produced: the audit trail, the findings behind it and
   the revision history. Plain text so it can be pasted into a submission. */
function printReport(report, revLog) {
  head("Devil's Advocate — audit trail (" + (report.checks || []).length + " checks)");
  (report.checks || []).forEach((c) => console.log(` ${c.passed ? "✓" : "✗"} ${c.name.padEnd(38)} ${c.passed ? c.verifies : c.level.toUpperCase() + " — " + c.detail}`));
  console.log("\nerrors:");
  (report.issues || []).forEach((f) => console.log(` • [${f.level}] ${f.title} — ${f.detail}${f.fix ? " → " + f.fix : ""}`));
  if (!(report.issues || []).length) console.log(" (none)");
  console.log("\nwarnings:");
  (report.warnings || []).forEach((f) => console.log(` • [${f.level}] ${f.title} — ${f.detail}`));
  if (!(report.warnings || []).length) console.log(" (none)");
  if (report.liveFindings) {
    console.log("\nlive second-opinion findings (advisory, from the model):");
    report.liveFindings.forEach((f) => console.log(` • ${f.title} — ${f.detail}`));
  }
  if (report.liveError) console.log("\nlive audit note:", report.liveError);

  head("Revision log");
  revLog.forEach((r) => console.log(" • " + r));
}

/** Verdict, export, page errors, teardown. */
function finish(w, stub, plan, report) {
  head("Verdict");
  console.log(report.passed ? "✅ PASSED — the checked plan is ready to use" : "⚠️ NOT PASSED — issues remain");
  console.log(`   ${plan.schedule.length} activities · ${plan.checklist.reduce((a, g) => a + g.items.length, 0)} tasks · ${plan.budget.categories.length} budget categories · ${(JSON.parse(w.localStorage.getItem("planora.lastPlan") || "{}").revisionLog || []).length} revision entries`);

  const exportText = w.eval("buildPlainTextPlan()");
  if (OUT) { fs.writeFileSync(path.resolve(OUT), exportText); console.log(`\nexported plan written to ${OUT} (${exportText.length} chars)`); }

  if (w.__errors.length) console.log("\npage errors during run:", w.__errors.join("; "));
  else console.log("\nno uncaught page errors during the run ✔");
  w.close();
  if (stub) return stub.close();
}

async function main() {
  const t0 = Date.now();
  printHeader();
  const key = readKey();
  if (MODE === "gemini" && !key) {
    console.log("\nNo GEMINI_API_KEY (env) and no js/config.local.json — running demo mode instead.");
    return demoOnly(t0);
  }
  const run = await runGeneration(key);
  const plan = run.state.plan || {}, report = run.state.report || {}, revLog = run.state.revisionLog || [];
  printRun({ plan, aiCalls: run.aiCalls, fetchCalls: run.fetchCalls, stub: run.stub, t0 });
  printPlan(plan);
  printReport(report, revLog);
  process.exitCode = plan && Object.keys(plan).length ? 0 : 1;
  await finish(run.w, run.stub, plan, report);
}

/* Same pipeline, forced offline — used when a live mode was requested but the
   credentials for it are missing, so the run still produces readable evidence. */
async function demoOnly(t0) {
  const w = bootApp();
  selectMode(w, "demo");
  fillForm(w, EVENT);
  head("Workflow");
  submitForm(w);
  await waitForDashboard(w, 15000);
  const state = JSON.parse(w.localStorage.getItem("planora.lastPlan") || "{}");
  printRun({ plan: state.plan || {}, aiCalls: 0, fetchCalls: 0, stub: null, t0 });
  printPlan(state.plan || {});
  printReport(state.report || {}, state.revisionLog || []);
  finish(w, null, state.plan || {}, state.report || {});
}

main().catch((e) => { console.error("demo run failed:", e); process.exit(1); });
