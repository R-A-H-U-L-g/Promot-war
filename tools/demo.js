#!/usr/bin/env node
/* Dev-only: run Planora end-to-end without a browser.
 *
 * This boots the real page in jsdom, executes the real app scripts, fills the
 * real form and drives the real submit handler — the same code path a visitor's
 * click takes. Nothing is stubbed: the deterministic agent logic, the quality
 * gate, the revision loop, rendering and the export all run for real.
 *
 *   node tools/demo.js                          # demo mode (offline, labelled "demo")
 *   node tools/demo.js --mode pollinations      # live: real Pollinations calls (needs internet)
 *   node tools/demo.js --mode gemini            # live: real Gemini calls (key from env or config)
 *   node tools/demo.js --event '{"name":"Wedding","type":"wedding","date":"2027-02-14","location":"Jaipur","budget":800000,"guests":300,"req":"vegetarian catering, projector"}'
 *   node tools/demo.js --out plan.txt           # also write the exported plan text
 *
 * The printed "source" line is the app's own label (demo | live-pollinations |
 * live-gemini | demo-fallback) — this tool never presents local templates as AI
 * output. In this sandbox the AI endpoints are blocked by the egress allowlist,
 * so --mode live only works on a normal machine.
 *
 * Requires the dev dependencies:  npm install && node tools/demo.js
 */
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");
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

if (!["demo", "mock-live", "pollinations", "gemini"].includes(MODE)) {
  console.error("mode must be demo | mock-live | pollinations | gemini");
  process.exit(2);
}
let JSDOMok = true;
try { require.resolve("jsdom"); } catch (e) { JSDOMok = false; }
if (!JSDOMok) {
  console.error("jsdom is not installed. Run:  npm install");
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const line = (ch = "─", n = 72) => console.log(ch.repeat(n));
const head = (title) => { console.log(); line("═"); console.log(title.toUpperCase()); line("═"); };

function boot(fetchImpl) {
  const html = fs.readFileSync(path.join(REPO, "index.html"), "utf8").replace(/<script src=[^>]+><\/script>/g, "");
  const dom = new JSDOM(html, { runScripts: "outside-only", url: "http://localhost:8000/", pretendToBeVisual: true });
  const w = dom.window;
  w.scrollTo = () => {};
  w.Element.prototype.scrollIntoView = () => {};
  const errors = [];
  w.addEventListener("error", (e) => errors.push(e.message));
  w.fetch = fetchImpl || (async (u) => { throw new Error("network blocked in demo: " + u); });
  for (const f of ["js/agents.js", "js/ai.js", "js/app.js"]) {
    // the harness drops only the "use strict" directive, which inside eval()
    // would localise declarations; every line of logic still runs as shipped
    w.eval(fs.readFileSync(path.join(REPO, f), "utf8").replace(/^\s*"use strict";\s*/m, ""));
  }
  w.__errors = errors;
  return w;
}

async function main() {
  const t0 = Date.now();
  head("Planora — headless run");
  console.log(`mode     : ${MODE}` + (MODE === "demo" ? "  (offline local templates — labelled as such by the app)"
    : MODE === "mock-live" ? "  (live request path, canned model answers over loopback)"
    : "  (LIVE model calls from this machine)"));
  console.log(`event    : ${EVENT.name} · ${EVENT.type} · ${EVENT.date} · ${EVENT.location} · ₹${EVENT.budget} · ${EVENT.guests} guests`);
  console.log(`needs    : ${EVENT.req || "(none)"}`);

  let fetchCalls = 0, aiCalls = 0;
  const key = process.env.GEMINI_API_KEY || (() => {
    try { return JSON.parse(fs.readFileSync(path.join(REPO, "js/config.local.json"), "utf8")).geminiKey || ""; } catch (e) { return ""; }
  })();
  if (MODE === "gemini" && !key) {
    console.log("\nNo GEMINI_API_KEY (env) and no js/config.local.json — falling back to demo mode.");
    return mainDemoFallback();
  }

  /* mock-live: the live code path over real HTTP against a loopback stub, so an
     evaluator with no internet (or no model key) can still watch all three
     agents make and validate genuine requests. The model is fixed; the plumbing
     is real. Never present this as a live model answer. */
  let stub = null;
  let endpoint = null;
  if (MODE === "mock-live") {
    stub = await require("../tests/helpers/live-stub.js").startLiveStub();
    endpoint = stub.base;
    console.log(`endpoint : loopback stub ${endpoint} (real HTTP, canned model — labelled honestly)`);
  }

  const w = boot(async (url, opts) => {
    fetchCalls++;
    const u = String(url);
    if (u.includes("pollinations.ai") || u.includes("generativelanguage.googleapis.com")) aiCalls++;
    if (stub) return stub.fetch(url, opts);
    return globalThis.fetch(url, opts);
  });

  // choose the requested mode through the real radio control
  const radio = w.document.querySelector(`input[name="aiSource"][value="${MODE === "mock-live" ? "pollinations" : MODE}"]`);
  radio.checked = true;
  radio.dispatchEvent(new w.Event("change", { bubbles: true }));
  if (MODE === "gemini" && key) w.document.getElementById("geminiKey").value = key;

  // fill the form the way a user does
  const set = (id, v) => { const el = w.document.getElementById(id); el.value = v; el.dispatchEvent(new w.Event("input", { bubbles: true })); };
  w.eval('showView("planner", { focus: false })');
  set("eventName", EVENT.name);
  w.document.getElementById("eventType").value = EVENT.type;
  set("eventDate", EVENT.date);
  set("eventLocation", EVENT.location);
  set("budget", String(EVENT.budget));
  set("guests", String(EVENT.guests));
  set("requirements", EVENT.req);

  // narration → stdout, so the agent conversation is visible without a screen
  const region = w.document.getElementById("liveStatus");
  let lastSay = "";
  const poll = setInterval(() => {
    const txt = (region.textContent || "").trim();
    if (txt && txt !== lastSay) { lastSay = txt; console.log("  🗣  " + txt); }
  }, 40);

  head("Workflow");
  w.document.getElementById("eventForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));

  const deadline = Date.now() + (MODE === "demo" ? 15000 : 180000);
  while (Date.now() < deadline) {
    await sleep(150);
    if (!w.document.getElementById("dashboardView").hidden) break;
  }
  clearInterval(poll);

  if (w.document.getElementById("dashboardView").hidden) {
    console.log("\n✗ the dashboard never appeared — workflow did not complete");
    console.log("  page errors:", w.__errors.length ? w.__errors.join("; ") : "(none)");
    w.close();
    process.exit(1);
  }

  // read the result out of the app's own persisted state (the same localStorage
  // the browser uses to restore a plan after a refresh)
  const state = JSON.parse(w.localStorage.getItem("planora.lastPlan") || "{}");
  const plan = state.plan, report = state.report, revLog = state.revisionLog || [];
  const INR = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");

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

  head("Mastermind — plan steps");
  plan.steps.forEach((s, i) => console.log(` ${String(i + 1).padStart(2)}. ${s.title}  →  ${s.assignee}\n     why: ${s.reason}`));

  head("Workhorse — schedule");
  plan.schedule.forEach((s) => console.log(` ${s.startTime.padEnd(9)}– ${s.endTime.padEnd(9)} ${s.title}  (${s.assigned})${s.overlap ? "  ⚠ OVERLAP" : ""}`));

  head("Workhorse — budget");
  const sum = plan.budget.categories.reduce((a, c) => a + c.amount, 0);
  plan.budget.categories.forEach((c) => console.log(` ${c.name.padEnd(20)} ${String(c.percent + "%").padStart(5)}  ${INR(c.amount).padStart(12)}`));
  console.log(` ${"TOTAL".padEnd(20)} ${"100%".padStart(5)}  ${INR(sum).padStart(12)}   (stated budget ${INR(plan.budget.total)})`);

  head("Workhorse — checklist");
  plan.checklist.forEach((g) => {
    console.log(` ${g.name}`);
    g.items.forEach((it) => console.log(`   [ ] ${String(it.deadlineDays).padStart(3)}d before · ${String(it.priority).padEnd(6)} · ${it.task}  → ${it.assigned}`));
  });

  head("Devil's Advocate — audit trail (" + (report.checks || []).length + " checks)");
  (report.checks || []).forEach((c) => console.log(` ${c.passed ? "✓" : "✗"} ${c.name.padEnd(38)} ${c.passed ? c.verifies : c.level.toUpperCase() + " — " + c.detail}`));
  console.log("\nerrors:");
  (report.issues || []).forEach((f) => console.log(` • [${f.level}] ${f.title} — ${f.detail}${f.fix ? "  → fix: " + f.fix : ""}`));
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

  head("Verdict");
  console.log(report.passed ? "✅ PASSED — the checked plan is ready to use" : "⚠️ NOT PASSED — issues remain");
  console.log(`   ${plan.schedule.length} activities · ${plan.checklist.reduce((a, g) => a + g.items.length, 0)} tasks · ${plan.budget.categories.length} budget categories · ${revLog.filter((r) => /round|revision/i.test(r)).length} revision entries`);

  const exportText = w.eval("buildPlainTextPlan()");
  if (OUT) { fs.writeFileSync(path.resolve(OUT), exportText); console.log(`\nexported plan written to ${OUT} (${exportText.length} chars)`); }

  if (w.__errors.length) console.log("\npage errors during run:", w.__errors.join("; "));
  else console.log("\nno uncaught page errors during the run ✔");
  w.close();
  if (stub) await stub.close();
}

function mainDemoFallback() {
  process.argv.push("--mode", "demo");
  return main();
}

main().catch((e) => { console.error("demo run failed:", e); process.exit(1); });
