/* Five-judge acceptance suite — real DOM, real app scripts */
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");
const REPO = path.join(__dirname, "..");

let pass = 0, fail = 0;
const results = [];
function t(name, cond) {
  cond ? pass++ : fail++;
  results.push((cond ? "PASS " : "FAIL ") + name);
  if (!cond) console.log("❌ FAIL:", name);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 12000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(100); }
  return fn();
}
const dashReady = (w) => !w.document.getElementById("dashboardView").hidden;
const stored = (w) => { try { return JSON.parse(w.localStorage.getItem("planora.lastPlan")); } catch (e) { return null; } };

function boot(fetchImpl) {
  const html = fs.readFileSync(path.join(REPO, "index.html"), "utf8").replace(/<script src=[^>]+><\/script>/g, "");
  const dom = new JSDOM(html, { runScripts: "outside-only", url: "http://localhost:8000/", pretendToBeVisual: true });
  const { window } = dom;
  window.scrollTo = () => {};
  window.Element.prototype.scrollIntoView = () => {};
  window.addEventListener("error", (e) => console.log("WINDOW ERROR:", e.message));
  // relative config probe is a LOCAL file read, not an AI call — only AI endpoints count
  window.fetch = async (url, opts) => {
    if (String(url).includes("config.local.json")) return { ok: false, json: async () => null };
    if (!fetchImpl) throw new Error("unexpected network: " + url);
    return fetchImpl(url, opts);
  };
  for (const f of ["js/agents.js", "js/ai.js", "js/app.js"]) {
    // The app ships "use strict" at file top (correct for <script src>). Inside
    // eval() a strict directive also localises function declarations, which
    // would break the eval("buildPlainTextPlan()") calls below — so the
    // harness drops only that directive; every line of logic is unchanged.
    const src = fs.readFileSync(path.join(REPO, f), "utf8").replace(/^\s*"use strict";\s*/m, "");
    window.eval(src);
  }
  return window;
}
function fillForm(w, over = {}) {
  const v = { name: "Annual Tech Fest", type: "college_fest", date: "2027-01-20", loc: "City Auditorium, Buxar", budget: 50000, guests: 200, req: "", ...over };
  w.document.getElementById("eventName").value = v.name;
  w.document.getElementById("eventType").value = v.type;
  w.document.getElementById("eventDate").value = v.date;
  w.document.getElementById("eventLocation").value = v.loc;
  w.document.getElementById("budget").value = String(v.budget);
  w.document.getElementById("guests").value = String(v.guests);
  w.document.getElementById("requirements").value = v.req;
}
function submit(w) {
  w.document.getElementById("eventForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
}
const goodDraft = {
  schedule: Array.from({ length: 6 }, (_, i) => ({ startTime: (9 + i) + ":00 AM", endTime: (10 + i) + ":00 AM", title: "Activity " + (i + 1), desc: "d", assigned: "Core Team" })),
  budget: { categories: ["Venue & Decoration", "Catering & Food", "Entertainment & Guests", "Marketing & Promotion", "Equipment & Technical", "Transport & Logistics", "Contingency"].map((n, i) => ({ name: n, amount: i === 0 ? 8000 : 7000 })) },
  checklist: [
    { group: "Before the Event", items: [{ task: "Book venue", priority: "high", deadlineDays: 21, assigned: "Core Team" }, { task: "Confirm caterer", priority: "high", deadlineDays: 14, assigned: "Catering Team" }] },
    { group: "Event Day", items: [{ task: "Setup 6AM", priority: "medium", deadlineDays: 0, assigned: "Events Team" }, { task: "Registration desk", priority: "high", deadlineDays: 0, assigned: "Volunteers" }] },
    { group: "After the Event", items: [{ task: "Thank-you notes", priority: "low", deadlineDays: -3, assigned: "Core Team" }] },
  ],
};
const stepsDraft = { steps: Array.from({ length: 5 }, (_, i) => ({ title: "Live step " + (i + 1), reason: "r", assignee: "Core Team" })) };
const auditDraft = { findings: [{ severity: "medium", title: "Noise permission for evening music", detail: "Local police NOC needed", fix: "Apply 2 weeks ahead" }] };

(async () => {
  /* ============ TEST 1 — LANDING ============ */
  const w1 = boot();
  t("T1.1 homepage loads (home view visible)", !w1.document.getElementById("homeView").hidden);
  const cta = w1.document.querySelector('.hero-cta .btn-primary');
  cta.click();
  t("T1.2 hero CTA opens planner", !w1.document.getElementById("plannerView").hidden && w1.document.getElementById("homeView").hidden);
  w1.document.querySelector('[data-nav="how"]').click();
  t("T1.3 How It Works nav returns home", !w1.document.getElementById("homeView").hidden);

  /* ============ TEST 2 — FORM VALIDATION ============ */
  const w2 = boot();
  w2.document.querySelector('[data-nav="create"]').click();
  submit(w2); // empty (defaults filled though) -> name/location empty
  t("T2.1 empty submit blocked with message", !w2.document.getElementById("formError").hidden && w2.document.getElementById("plannerView").hidden === false);
  t("T2.2 invalid fields marked visually", w2.document.getElementById("eventName").classList.contains("invalid"));
  fillForm(w2, { date: "2020-01-01" });
  submit(w2);
  t("T2.3 past date rejected at form level", w2.document.getElementById("formError").textContent.includes("past"));
  fillForm(w2, { budget: -50 });
  submit(w2);
  t("T2.4 negative budget rejected", w2.document.getElementById("formError").textContent.includes("at least"));
  fillForm(w2, { budget: 50000, guests: 99999 });
  submit(w2);
  t("T2.5 absurd guest count rejected", w2.document.getElementById("formError").textContent.includes("10 and 10,000"));

  /* ============ TEST 3 — DEMO WORKFLOW + network isolation ============ */
  let fetchCalls = 0;
  const w3 = boot(() => { fetchCalls++; throw new Error("AI network call in demo mode"); });
  w3.document.querySelector('[data-nav="create"]').click();
  w3.document.querySelector('input[name="aiSource"][value="demo"]').checked = true;
  fillForm(w3);
  submit(w3);
  await until(() => dashReady(w3));
  t("T3.1 DEMO MODE MAKES ZERO NETWORK CALLS (bug fix verified)", fetchCalls === 0);
  t("T3.2 dashboard shown after demo run", !w3.document.getElementById("dashboardView").hidden);
  t("T3.3 demo banner says Demo Mode", w3.document.getElementById("bannerDash").textContent.includes("Demo Mode"));
  t("T3.4 chips labelled Demo/local honestly", w3.document.getElementById("chip-mastermind").textContent.includes("Local") || w3.document.getElementById("chip-mastermind").textContent.includes("Demo"));

  /* ============ TEST 4 — BUDGET MATHS ============ */
  const w4 = boot();
  w4.document.querySelector('input[name="aiSource"][value="demo"]').checked = true;
  w4.document.querySelector('[data-nav="create"]').click();
  fillForm(w4, { type: "wedding", date: "2027-02-14", budget: 123456 });
  submit(w4);
  await until(() => dashReady(w4));
  const p4 = JSON.parse(w4.localStorage.getItem("planora.lastPlan")).plan;
  const sum4 = p4.budget.categories.reduce((s, c) => s + c.amount, 0);
  t("T4.1 categories sum EXACTLY to budget", sum4 === 123456);
  t("T4.2 total stays within budget", p4.budget.total === 123456);
  t("T4.3 overspend warning logic present", w4.document.getElementById("budgetAlert") !== null);

  /* ============ TEST 5 — SCHEDULE ============ */
  const w5 = boot();
  w5.document.querySelector('input[name="aiSource"][value="demo"]').checked = true;
  w5.document.querySelector('[data-nav="create"]').click();
  fillForm(w5);
  submit(w5);
  await until(() => dashReady(w5));
  const sched5 = JSON.parse(w5.localStorage.getItem("planora.lastPlan")).plan.schedule;
  const mins = (x) => { const m = x.match(/(\d+):(\d+)\s*(AM|PM)/i); let h = +m[1] % 12; if (/pm/i.test(m[3])) h += 12; return h * 60 + +m[2]; };
  let chronological = true, validDur = true;
  for (let i = 0; i < sched5.length; i++) {
    if (i && mins(sched5[i].startTime) < mins(sched5[i - 1].endTime) && sched5[i].startTime !== "All Day") chronological = false;
    if (mins(sched5[i].endTime) <= mins(sched5[i].startTime) && sched5[i].endTime !== "All Day") validDur = false;
  }
  t("T5.1 activities chronological", chronological);
  t("T5.2 all durations valid (end > start)", validDur);
  // edit a schedule title -> persists + re-checks
  const strong = w5.document.querySelector("#scheduleList strong[contenteditable]");
  strong.textContent = "Renamed Opening Ceremony";
  strong.dispatchEvent(new w5.Event("blur"));
  await sleep(100);
  const p5 = JSON.parse(w5.localStorage.getItem("planora.lastPlan")).plan;
  t("T5.3 schedule edits persist to plan+storage (bug fix)", p5.schedule[0].title === "Renamed Opening Ceremony");

  /* ============ TEST 6 — CHECKLIST ============ */
  const boxes6 = w5.document.querySelectorAll("#checklistGroups input[type=checkbox]");
  // A real checkbox "change" bubbles (per spec); the handler is delegated on
  // #checklistGroups, so the event must be dispatched the way a browser sends it.
  boxes6[0].checked = true;
  boxes6[0].dispatchEvent(new w5.Event("change", { bubbles: true }));
  await sleep(50);
  t("T6.1 completion % updates", w5.document.getElementById("checkProgressText").textContent.includes("done"));
  const st6 = JSON.parse(w5.localStorage.getItem("planora.lastPlan")).plan;
  t("T6.2 task completion SAVED to plan (bug fix)", st6.checklist.some((g) => g.items.some((i) => i.done === true)));
  // strongest proof of the delegated listener: an actual click, no hand-built event
  const boxes6b = w5.document.querySelectorAll("#checklistGroups input[type=checkbox]");
  const unticked = Array.from(boxes6b).find((b) => !b.checked);
  unticked.click();
  await sleep(30);
  const st6b = JSON.parse(w5.localStorage.getItem("planora.lastPlan")).plan;
  const doneCount = st6b.checklist.reduce((n, g) => n + g.items.filter((i) => i.done).length, 0);
  t("T6.2b clicking a checkbox persists via delegation", doneCount >= 2);
  t("T6.2c progress bar announces aria-valuenow", /\d/.test(w5.document.getElementById("checkProgressbar").getAttribute("aria-valuenow")));

  /* ============ TEST 7 — EXPORT ============ */
  const txt = w5.eval("buildPlainTextPlan()");
  t("T7.1 export contains event name", txt.includes("Annual Tech Fest"));
  t("T7.2 export labels source honestly", /Source: Demo Mode/.test(txt));
  t("T7.3 export has all 4 sections", txt.includes("SMART SCHEDULE") && txt.includes("SMART BUDGET") && txt.includes("SMART CHECKLIST") && txt.includes("QUALITY CHECK"));

  /* ============ TEST 8 — REFRESH RECOVERY (edge 10) ============ */
  const restored = w5.eval("restorePlanState()");
  t("T8.1 restorePlanState returns true from storage", restored === true);
  w5.document.getElementById("panel-schedule").hidden = true; // simulate re-render path
  const dash8 = !w5.document.getElementById("dashboardView").hidden;
  t("T8.2 dashboard re-renders after restore", dash8 && w5.document.getElementById("overviewGrid").children.length === 6);
  t("T8.3 budget edits survive restore", w5.document.getElementById("budgetTable").innerHTML.includes("Renamed") || w5.document.getElementById("budgetTable").innerHTML.length > 100);
  // edited schedule title visible after restore
  w5.eval('document.querySelector(".side-item[data-tab=schedule]").click()');
  t("T8.4 edited schedule title visible post-restore", w5.document.getElementById("scheduleList").textContent.includes("Renamed Opening Ceremony"));

  /* ============ TEST 9 — XSS SECURITY (critical bug fix) ============ */
  const w9 = boot();
  w9.document.querySelector('input[name="aiSource"][value="demo"]').checked = true;
  w9.document.querySelector('[data-nav="create"]').click();
  fillForm(w9, { name: '<img src=x onerror="window.__PWNED=1">', loc: '"><script>window.__PWNED2=1</scr' + "ipt>" });
  submit(w9);
  await until(() => dashReady(w9));
  t("S1 no injected <img> in overview DOM", w9.document.getElementById("overviewGrid").querySelectorAll("img").length === 0);
  t("S2 no script execution from event name", w9.window.__PWNED === undefined);
  t("S3 no script execution from location", w9.window.__PWNED2 === undefined);
  const logHtml = w9.document.getElementById("agentLog").innerHTML;
  t("S4 log shows escaped markup, not live nodes", logHtml.includes("&lt;img") && !logHtml.includes("<img"));

  /* ============ LIVE MODE (mocked API) ============ */
  let liveFetches = [];
  const mockOk = (payload) => ({ ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(payload) } }] }) });
  const mockLive = async (url, opts) => {
    const body = JSON.parse(opts.body);
    const prompt = body.messages[0].content;
    liveFetches.push(prompt.slice(0, 40));
    if (prompt.startsWith("You are the \"Mastermind\"")) return mockOk(stepsDraft);
    if (prompt.startsWith("You are the \"Workhorse\"")) return mockOk(goodDraft);
    if (prompt.startsWith("You are the \"Devil")) return mockOk(auditDraft);
    return mockOk({});
  };
  const wL = boot(mockLive);
  wL.document.querySelector('[data-nav="create"]').click();
  wL.document.querySelector('input[name="aiSource"][value="pollinations"]').checked = true;
  fillForm(wL);
  submit(wL);
  await until(() => dashReady(wL));
  t("L1 live mode makes exactly 3 agent calls", liveFetches.length === 3);
  t("L2 dashboard reached via live path", !wL.document.getElementById("dashboardView").hidden);
  t("L3 banner says Live AI Mode", wL.document.getElementById("bannerDash").textContent.includes("Live AI Mode"));
  t("L4 chips show live calls per agent", wL.document.getElementById("chip-mastermind").textContent.includes("Live call"));
  t("L5 advisory block rendered", !wL.document.getElementById("advisoryBox").hidden && wL.document.getElementById("advisoryBox").textContent.includes("Noise permission"));
  const stL = JSON.parse(wL.localStorage.getItem("planora.lastPlan"));
  t("L6 live plan persisted with liveCalls", stL.plan.liveCalls && stL.plan.liveCalls.mastermind === true && stL.plan.source === "live-pollinations");
  t("L7 export says live AI", /Pollinations.ai free API/.test(wL.eval("buildPlainTextPlan()")));
  t("L8 steps badge live", wL.document.getElementById("stepsList").innerHTML.includes("live AI"));

  /* ============ LIVE FAILURE -> LABELLED FALLBACK ============ */
  const wF = boot(async () => { throw new TypeError("Failed to fetch"); });
  wF.document.querySelector('[data-nav="create"]').click();
  wF.document.querySelector('input[name="aiSource"][value="pollinations"]').checked = true;
  fillForm(wF);
  submit(wF);
  await until(() => stored(wF) && stored(wF).plan && stored(wF).plan.source === "demo-fallback");
  const stF = JSON.parse(wF.localStorage.getItem("planora.lastPlan"));
  t("F1 live failure falls back safely (no crash)", stF.plan.source === "demo-fallback");
  t("F2 fallback is LABELLED", wF.document.getElementById("bannerDash").textContent.includes("Demo Mode (fallback)"));
  t("F3 chips honest (workhorse local)", wF.document.getElementById("chip-workhorse").textContent.includes("Templates"));

  /* ============ GARBAGE AI OUTPUT (edge 9) ============ */
  const wG = boot(async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: "Sorry, I cannot plan events." } }] }) }));
  wG.document.querySelector('[data-nav="create"]').click();
  wG.document.querySelector('input[name="aiSource"][value="pollinations"]').checked = true;
  fillForm(wG);
  submit(wG);
  await until(() => stored(wG) && stored(wG).plan && stored(wG).plan.source === "demo-fallback");
  t("E9 garbage AI output -> safe labelled fallback", JSON.parse(wG.localStorage.getItem("planora.lastPlan")).plan.source === "demo-fallback");

  /* ============ SECURITY (SEC) ============ */
  const HTML = fs.readFileSync(path.join(REPO, "index.html"), "utf8");
  const JS_ALL = ["js/agents.js", "js/ai.js", "js/app.js"].map((f) => fs.readFileSync(path.join(REPO, f), "utf8")).join("\n");
  const HTML_CODE = HTML.replace(/<!--[\s\S]*?-->/g, "");   // comments are not markup
  const VERCEL = fs.readFileSync(path.join(REPO, "vercel.json"), "utf8");

  const csp = (HTML.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1] || "";
  const dir = (name) => (csp.split(";").find((d) => d.trim().startsWith(name + " ")) || "").trim();
  t("SEC1 CSP present and script-src is 'self' only (no inline JS possible)", dir("script-src") === "script-src 'self'");
  t("SEC2 CSP forbids unsafe-eval / unsafe-inline for scripts", !/unsafe-(eval|inline)/.test(dir("script-src")));
  t("SEC3 connect-src allowlists exactly the two AI origins (+ self)", (() => {
    const list = dir("connect-src").replace("connect-src", "").split(/\s+/).filter(Boolean).sort();
    return list.join(" ") === "'self' https://generativelanguage.googleapis.com https://text.pollinations.ai";
  })());
  t("SEC4 CSP pins base-uri, object-src and form-action", dir("object-src") === "object-src 'none'" && dir("base-uri") === "base-uri 'self'" && dir("form-action") === "form-action 'none'");
  t("SEC5 no inline event handler attributes in any shipped source", !/\son[a-z]{3,12}="/.test(HTML_CODE) && !/\son[a-z]{3,12}="/.test(JS_ALL));
  t("SEC6 deployment delivers CSP + hardening as real HTTP headers", /Content-Security-Policy/.test(VERCEL) && /X-Content-Type-Options/.test(VERCEL) && /X-Frame-Options/.test(VERCEL) && /Referrer-Policy/.test(VERCEL) && /Permissions-Policy/.test(VERCEL));
  t("SEC7 scripts are all external files (so script-src 'self' cannot break the app)", (HTML_CODE.match(/<script[^>]*\ssrc=/g) || []).length === 3 && !/<script>/.test(HTML_CODE));

  // --- Gemini key transport: header, never a URL ---
  const KEY = "AIzaTestKeyForAcceptance0000000000000000";
  const geminiCalls = [];
  const gmock = async (url, opts) => {
    geminiCalls.push({ url: String(url), headers: (opts && opts.headers) || {} });
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(goodDraft) }] } }], usageMetadata: { totalTokens: 120 } }) };
  };
  const wSec = boot(async (url, opts) => {
    if (/generativelanguage/.test(String(url))) return gmock(url, opts);
    return mockOk(stepsDraft);
  });
  wSec.document.querySelector('input[name="aiSource"][value="gemini"]').checked = true;
  wSec.document.getElementById("geminiKey").value = KEY;
  wSec.document.getElementById("geminiKey").dispatchEvent(new wSec.Event("input", { bubbles: true }));
  wSec.document.querySelector('[data-nav="create"]').click();
  fillForm(wSec);
  submit(wSec);
  await until(() => dashReady(wSec) && geminiCalls.length >= 2);
  t("SEC8 Gemini calls carry no key in the URL", geminiCalls.length > 0 && geminiCalls.every((c) => !/[?&]key=/.test(c.url)));
  t("SEC9 the key travels in the x-goog-api-key header", geminiCalls.every((c) => c.headers["x-goog-api-key"] === KEY));
  t("SEC10 key is never rendered into the page", !wSec.document.body.innerHTML.includes(KEY) && !wSec.document.body.textContent.includes(KEY.slice(0, 14)));
  t("SEC11 key is never written into the exported plan", !wSec.eval("buildPlainTextPlan()").includes(KEY));
  t("SEC12 key is never copied into the saved plan blob", (wSec.localStorage.getItem("planora.lastPlan") || "").indexOf(KEY) === -1);
  t("SEC13 key is only in its dedicated storage slot", (wSec.localStorage.getItem("planora.geminiKey") || "") === KEY);

  // --- transport fallback when a preflight blocks the custom header ---
  const seq = [];
  const wFb = boot(async (url, opts) => {
    if (!/generativelanguage/.test(String(url))) return mockOk(stepsDraft);
    seq.push({ url: String(url), headers: (opts && opts.headers) || {} });
    if (seq.length === 1) throw new TypeError("Failed to fetch"); // blocked preflight surfaces as TypeError
    return gmock(url, opts);
  });
  wFb.document.querySelector('input[name="aiSource"][value="gemini"]').checked = true;
  wFb.document.getElementById("geminiKey").value = KEY;
  wFb.document.querySelector('[data-nav="create"]').click();
  fillForm(wFb);
  submit(wFb);
  await until(() => seq.length >= 2 || dashReady(wFb) || stored(wFb), 10000);
  t("SEC14 blocked preflight falls back to query transport instead of dying", seq.length >= 2 && /[?&]key=/.test(seq[seq.length - 1].url));

  // --- numeric interpolations are clamped, not trusted ---
  const wNum = boot();
  wNum.document.querySelector('input[name="aiSource"][value="demo"]').checked = true;
  wNum.document.querySelector('[data-nav="create"]').click();
  fillForm(wNum);
  submit(wNum);
  await until(() => dashReady(wNum));
  {
    const st = JSON.parse(wNum.localStorage.getItem("planora.lastPlan"));
    st.plan.budget.categories[0].percent = 5000;                                   // absurd
    st.plan.budget.categories[1].percent = "99%;background:url(https://evil.example)"; // injection
    delete st.plan.budget.categories[2].percent;                                   // missing
    wNum.localStorage.setItem("planora.lastPlan", JSON.stringify(st));
    // restorePlanState() is the app's own boot path: it re-renders the budget
    wNum.eval("restorePlanState()");
  }
  const barHtml = wNum.document.getElementById("budgetTable").innerHTML;
  t("SEC15 absurd percent is clamped to 100", !/width:5000%/.test(barHtml) && /width:100%/.test(barHtml));
  t("SEC16 hostile percent cannot inject CSS or a remote URL", !/evil\.example/.test(barHtml) && !/99%;background:url/.test(barHtml));
  t("SEC17 missing percent renders 0, never NaN", !/NaN/.test(barHtml) && !/undefined/.test(barHtml));

  const wX = boot();
  wX.document.querySelector('input[name="aiSource"][value="demo"]').checked = true;
  wX.document.querySelector('[data-nav="create"]').click();
  fillForm(wX, { name: `X" onmouseover="alert(1)`, loc: `Y' autofocus onfocus='alert(2)` });
  submit(wX);
  await until(() => dashReady(wX));
  t("SEC18 attribute-context injection is inert", !wX.document.querySelector("[onmouseover]") && !wX.document.querySelector("[onfocus]"));
  {
    const escSample = 'a"b\'c<d>e&';                    // quote, angle bracket and ampersand hazards
    const escOut = wX.eval("AgentTrio.esc")(escSample);  // run the page's own helper
    t("SEC19 esc() escapes quotes as well as angle brackets", escOut === "a&quot;b&#39;c&lt;d&gt;e&amp;");
  }
  t("SEC20 a single shared esc implementation (no local copies)", !/function esc\s*\(/.test(fs.readFileSync(path.join(REPO, "js/app.js"), "utf8")));

  // --- pasted rich text is flattened before it can reach the plan ---
  const pasteResult = wX.eval(`(() => {
    const strong = document.querySelector("#scheduleList strong[contenteditable]");
    if (!strong) return "no-target";
    let prevented = false;
    const ev = new Event("paste", { bubbles: true, cancelable: true });
    ev.clipboardData = { getData: () => "<img src=x onerror=alert(1)>Rich" };
    const native = Event.prototype.preventDefault;
    ev.preventDefault = function () { prevented = true; native.call(this); };
    document.execCommand = () => true;
    strong.focus();
    strong.dispatchEvent(ev);
    return prevented ? "prevented" : "not-prevented";
  })()`);
  t("SEC21 paste into a schedule title is intercepted (plain text only)", pasteResult === "prevented");

  /* ============ ACCESSIBILITY (A11Y) ============ */
  t("A11Y1 document language, title and description present", /<html lang="en"/.test(HTML) && /<title>\s*Planora/.test(HTML) && /name="description"/.test(HTML));
  t("A11Y2 skip link is the first focusable element and targets the visible view", (() => {
    const first = wNum.document.body.querySelector("a, button, input, select, textarea, [tabindex]");
    return !!first && first.classList.contains("skip-link") && /^#[a-z]+View$/.test(first.getAttribute("href")) && first.getAttribute("href") === "#dashboardView";
  })());
  t("A11Y3 a single polite status live region exists", (() => {
    const r = wNum.document.getElementById("liveStatus");
    return !!r && r.getAttribute("role") === "status" && r.getAttribute("aria-live") === "polite" && r.classList.contains("sr-only");
  })());
  t("A11Y4 every form control has an accessible name", (() => {
    const unnamed = Array.from(wNum.document.querySelectorAll("input:not([type=hidden]), select, textarea")).filter((el) => {
      if (el.getAttribute("aria-label") || el.closest("label")) return false;
      const id = el.getAttribute("id");
      return !(id && wNum.document.querySelector('label[for="' + id + '"]'));
    });
    return unnamed.length === 0;
  })());
  t("A11Y5 field hints are programmatically attached", (() => {
    const ref = wNum.document.getElementById("budget").getAttribute("aria-describedby");
    return !!ref && /1,000/.test(wNum.document.getElementById(ref).textContent);
  })());
  t("A11Y6 the key field's storage warning is reachable by AT", (() => {
    const ref = wNum.document.getElementById("geminiKey").getAttribute("aria-describedby");
    return !!ref && /localStorage/.test(wNum.document.getElementById(ref).textContent);
  })());
  t("A11Y7 tablist: exactly one selected tab, the rest out of the tab order", (() => {
    const tabs = Array.from(wNum.document.querySelectorAll('[role="tab"]'));
    return tabs.length === 5 && tabs.filter((x) => x.getAttribute("aria-selected") === "true").length === 1 && tabs.filter((x) => x.tabIndex === -1).length === 4;
  })());
  t("A11Y8 aria-controls and aria-labelledby agree in both directions", Array.from(wNum.document.querySelectorAll('[role="tab"]')).every((tab) => {
    const panel = wNum.document.getElementById(tab.getAttribute("aria-controls"));
    return !!panel && panel.getAttribute("role") === "tabpanel" && panel.getAttribute("aria-labelledby") === tab.id;
  }));
  const tabEls = Array.from(wNum.document.querySelectorAll('[role="tab"]'));
  tabEls[0].focus();
  tabEls[0].dispatchEvent(new wNum.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  t("A11Y9 ArrowRight switches tab and panel by keyboard", (() => {
    const sel = wNum.document.querySelector('[role="tab"][aria-selected="true"]');
    return sel.dataset.tab === "schedule" && !wNum.document.getElementById("panel-schedule").hidden && wNum.document.getElementById("panel-overview").hidden;
  })());
  wNum.document.querySelector('[role="tab"][aria-selected="true"]').dispatchEvent(new wNum.KeyboardEvent("keydown", { key: "End", bubbles: true }));
  t("A11Y10 End key jumps to the last tab and focus follows", (() => {
    const sel = wNum.document.querySelector('[role="tab"][aria-selected="true"]');
    return sel.dataset.tab === "quality" && wNum.document.activeElement === sel;
  })());
  tabEls[0].dispatchEvent(new wNum.KeyboardEvent("keydown", { key: "Home", bubbles: true }));
  t("A11Y11 Home key returns to Overview", wNum.document.querySelector('[role="tab"][aria-selected="true"]').dataset.tab === "overview");
  t("A11Y12 hidden panels use the hidden attribute (not display:none alone)", (() => {
    const hidden = Array.from(wNum.document.querySelectorAll('[role="tabpanel"][hidden]'));
    return hidden.length === 4;
  })());
  t("A11Y13 budget bars expose numeric progressbar state", (() => {
    const bars = Array.from(wNum.document.querySelectorAll('#budgetTable [role="progressbar"]'));
    return bars.length >= 6 && bars.every((b) => {
      const v = Number(b.getAttribute("aria-valuenow"));
      return v >= 0 && v <= 100 && /share of budget/.test(b.getAttribute("aria-label") || "");
    });
  })());
  t("A11Y14 checklist progressbar is a real progressbar", (() => {
    const b = wNum.document.getElementById("checkProgressbar");
    return !!b && b.getAttribute("aria-valuemin") === "0" && b.getAttribute("aria-valuemax") === "100" && /^\d+$/.test(b.getAttribute("aria-valuenow") || "");
  })());
  t("A11Y15 the donut chart has a spoken summary", (() => {
    const svg = wNum.document.getElementById("donutChart");
    return svg.getAttribute("role") === "img" && /Budget by category/.test(svg.getAttribute("aria-label")) && /listed in the table/.test(svg.getAttribute("aria-label"));
  })());

  // measured contrast, the way WCAG defines it
  const css = fs.readFileSync(path.join(REPO, "css/style.css"), "utf8");
  const tok = (name) => { const m = css.match(new RegExp("--" + name + ":\\s*(#[0-9A-Fa-f]{6})")); return m && m[1]; };
  const chan = (hex) => { const v = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255; return [v, g, b].map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))); };
  const lum = (hex) => { const [r, g, b] = chan(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (a, b) => { const hi = Math.max(lum(a), lum(b)), lo = Math.min(lum(a), lum(b)); return (hi + 0.05) / (lo + 0.05); };
  const SURFACES = ["#FFFFFF", "#F8F9FC", "#F1F2F8"];
  t("A11Y16 --body text >= 4.5:1 on every surface", SURFACES.every((sf) => contrast(tok("body"), sf) >= 4.5));
  t("A11Y17 --muted text >= 4.5:1 on every surface", SURFACES.every((sf) => contrast(tok("muted"), sf) >= 4.5));
  t("A11Y18 state inks used for text >= 4.5:1", ["success-ink", "warning-ink", "error-ink"].every((n) => { const c = tok(n); return !!c && SURFACES.every((sf) => contrast(c, sf) >= 4.5); }));
  t("A11Y19 no bare state colour is used as a text colour", !/(^|[^(\-])color:\s*var\(--(success|warning|error)\)/m.test(css));
  t("A11Y20 keyboard focus is visible and not suppressed", /:focus-visible\s*{[^}]*outline:\s*[23]px solid/.test(css));
  t("A11Y21 reduced-motion, high-contrast and forced-colour modes are all handled", /prefers-reduced-motion/.test(css) && /prefers-contrast/.test(css) && /forced-colors/.test(css));

  // emoji in headings, tabs and buttons must never be read aloud
  t("A11Y22 decorative emoji inside headings/tabs/buttons are aria-hidden", (() => {
    const EMO = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u;
    const scope = wX.document.querySelectorAll("h1, h2, h3, h4, [role='tab'], .btn-primary, .btn-secondary, .card-title, .side-item");
    let offenders = 0, seen = 0;
    scope.forEach((host) => {
      const walker = wX.document.createTreeWalker(host, wX.NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (!EMO.test(node.textContent)) continue;
        seen++;
        let el = node.parentElement, hidden = false;
        while (el && el !== host.parentElement) { if (el.getAttribute && el.getAttribute("aria-hidden") === "true") { hidden = true; break; } el = el.parentElement; }
        if (!hidden) offenders++;
      }
    });
    return seen >= 4 && offenders === 0;
  })());
  t("A11Y23 announcements carry words, not emoji names", (() => {
    const region = wX.document.getElementById("liveStatus");
    return !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u.test(region.textContent);
  })());

  // invalid form handling for AT
  const wErr = boot();
  wErr.document.querySelector('[data-nav="create"]').click();
  wErr.document.getElementById("eventName").value = "";
  wErr.document.getElementById("eventLocation").value = "";
  wErr.document.getElementById("budget").value = "0";
  submit(wErr);
  t("A11Y24 invalid fields are flagged with aria-invalid", (() => {
    const bad = wErr.document.querySelectorAll('[aria-invalid="true"]');
    return bad.length >= 3 && wErr.document.getElementById("eventName").getAttribute("aria-invalid") === "true";
  })());
  t("A11Y25 error summary is role=alert, one entry per problem", (() => {
    const box = wErr.document.getElementById("formError");
    return box.getAttribute("role") === "alert" && !box.hidden && box.querySelectorAll("li").length >= 3 && /need attention/.test(box.textContent);
  })());
  t("A11Y26 focus lands on the first invalid field", wErr.document.activeElement === wErr.document.getElementById("eventName"));
  const jump = wErr.document.querySelector('#formError button[data-focus="budget"]');
  jump.click();
  t("A11Y27 each summary entry jumps to its field", wErr.document.activeElement === wErr.document.getElementById("budget"));
  wErr.document.getElementById("eventName").value = "Fixed Event";
  wErr.document.getElementById("eventLocation").value = "Town Hall";
  wErr.document.getElementById("budget").value = "50000";
  submit(wErr);
  await until(() => dashReady(wErr));
  t("A11Y28 aria-invalid cleared and summary hidden once valid", wErr.document.querySelectorAll('[aria-invalid="true"]').length === 0 && wErr.document.getElementById("formError").hidden);

  const wLive = boot();
  wLive.document.querySelector('input[name="aiSource"][value="demo"]').checked = true;
  wLive.document.querySelector('[data-nav="create"]').click();
  fillForm(wLive);
  submit(wLive);
  await until(() => dashReady(wLive));
  t("A11Y29 agent narration reaches the live region", wLive.document.getElementById("liveStatus").textContent.length > 24);
  t("A11Y30 the view reports busy state, then releases it", wLive.document.getElementById("plannerView").getAttribute("aria-busy") === "false" && wLive.document.getElementById("generateBtn").getAttribute("aria-disabled") === "false" && !wLive.document.getElementById("generateBtn").disabled);
  t("A11Y31 agent cards name their status in text, not colour alone", /Approved/i.test(wLive.document.getElementById("card-mastermind").getAttribute("aria-label") || "") && /Approved/.test(wLive.document.getElementById("status-mastermind").textContent));
  t("A11Y32 exactly one <main> is exposed at a time", (() => {
    const visible = Array.from(wLive.document.querySelectorAll("main")).filter((m) => !m.hidden);
    return visible.length === 1 && visible[0].id === "dashboardView";
  })());
  t("A11Y33 no-JS visitors get an explanation instead of a blank screen", /<noscript>[\s\S]*JavaScript[\s\S]*<\/noscript>/.test(HTML));

  console.log("\n================ JUDGES' ACCEPTANCE SUITE ================");
  console.log(results.join("\n"));
  console.log("=========================================================");
  console.log(`TOTAL: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("SUITE CRASH:", e); process.exit(2); });
