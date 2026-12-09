/* ============================================================
   PLANORA — App UI Logic
   View switching (Home / Planner / Dashboard), form validation,
   animated agent workflow, dashboard rendering, editing,
   regenerate, export. Demo Mode — no live AI API.
   ============================================================ */

"use strict";

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const DONUT_COLORS = ["#6955E8", "#20A779", "#F2A64A", "#2E7CD6", "#E05252", "#8B7CF0", "#6B7280"];

/* SECURITY: every interpolated string goes through esc(), which lives in
   agents.js as the single implementation for the whole app (text *and*
   attribute contexts). num()/pct() guard numeric interpolations. */
const esc = AgentTrio.esc;
const pct = AgentTrio.pct;
const num = AgentTrio.num;
const clampInt = AgentTrio.clampInt;

let currentPlan = null;
let currentReport = null;
let lastRevisionLog = [];
let workflowBusy = false;

/* ---------- Storage ----------
   Safari private mode, embedded webviews and storage-disabled browsers make
   localStorage.setItem throw. One wrapper keeps that from killing a plan. */
const store = {
  available: (() => {
    try { localStorage.setItem("planora.probe", "1"); localStorage.removeItem("planora.probe"); return true; }
    catch (e) { return false; }
  })(),
  get(key) { if (!this.available) return null; try { return localStorage.getItem(key); } catch (e) { return null; } },
  set(key, value) { if (!this.available) return false; try { localStorage.setItem(key, value); return true; } catch (e) { return false; } },
  remove(key) { if (!this.available) return; try { localStorage.removeItem(key); } catch (e) { /* ignore */ } },
  getJSON(key, fallback) {
    try { const raw = this.get(key); return raw ? JSON.parse(raw) : fallback; }
    catch (e) { return fallback; }
  },
};

/* ---------- Typed DOM lookups ----------
   The form fields and buttons are the only elements whose .value/.disabled are
   meaningful, so they are looked up through accessors that say so. Plain $()
   still returns HTMLElement|null; these add no runtime cost (same call, one
   JSDoc cast) but let `npm run typecheck` verify the call sites. */

/** @param {string} id @returns {HTMLInputElement|HTMLTextAreaElement|null} */
function $field(id) { return /** @type {HTMLInputElement|HTMLTextAreaElement|null} */ ($(id)); }

/** @param {string} id @returns {HTMLSelectElement|null} */
function $select(id) { return /** @type {HTMLSelectElement|null} */ ($(id)); }

/** @param {string} id @returns {HTMLButtonElement|null} */
function $button(id) { return /** @type {HTMLButtonElement|null} */ ($(id)); }

/** Narrow an event target before querying the DOM from it. @param {EventTarget|null} t */
function asHtml(t) { return /** @type {HTMLElement|null} */ (t); }

/**
 * Nearest ancestor (or self) matching `selector`, typed as HTMLElement so the
 * call sites can use .dataset / .blur / .value without lying about the element.
 * @param {EventTarget|null} target
 * @param {string} selector
 * @returns {HTMLElement|null}
 */
function closestEl(target, selector) {
  const el = asHtml(target);
  return el ? /** @type {HTMLElement|null} */ (el.closest(selector)) : null;
}

/* ---------- Shared helper: ask for a Gemini key ----------
   Three entry points (test connection, generate, regenerate) all needed the
   same reveal-and-focus dance; they now share one implementation so the copy
   cannot drift. */
function askForGeminiKey(phrase) {
  $("geminiKeyRow").hidden = false;
  $("geminiKey").focus();
  if (phrase) announce(phrase);
  return phrase;
}

/* ---------- AI source helpers ---------- */
const KEY_STORAGE = "planora.geminiKey";
let storageWarned = false;
let localConfig = {};

function getAiMode() {
  const picked = /** @type {HTMLInputElement|null} */ (document.querySelector('input[name="aiSource"]:checked'));
  return (picked && picked.value) || "pollinations";
}
function getGeminiKey() {
  const el = $field("geminiKey");
  return (el ? el.value : "").trim()
    || (store.get(KEY_STORAGE) || "").trim()
    || (localConfig.geminiKey || "");
}
function providerName(mode) {
  return mode === "gemini" ? "Google Gemini (free tier)" : "Pollinations.ai (free keyless API)";
}

/* Load a gitignored local key file if present (dev convenience).
   On public deployments this 404s silently — visitors use the UI field. */
/* Dev convenience: a gitignored local key file. It 404s on public deploys, so
   the probe is skipped when a key already exists (one fewer request for every
   returning visitor) and the status line is refreshed by the settled promise
   instead of a blind timer. */
function probeLocalKeyConfig() {
  if (typeof fetch !== "function") return Promise.resolve(false);
  if (store.get(KEY_STORAGE) || ($field("geminiKey") && $field("geminiKey").value.trim())) return Promise.resolve(false);
  return fetch("js/config.local.json", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((cfg) => {
      if (cfg && cfg.geminiKey) {
        localConfig = cfg;
        log("system", `<span aria-hidden="true">🔑</span> Local Gemini key loaded from js/config.local.json (gitignored — never committed). Key value is not shown anywhere in the UI.`);
        return true;
      }
      return false;
    })
    .catch(() => false);   /* no local config on a public deploy — normal */
}
probeLocalKeyConfig().finally(updateKeyStatus);

/* ---------- Gemini daily-quota tracker ----------
   Google no longer publishes free-tier numbers (they show per project in
   AI Studio); observed values for new keys: ~5 RPM / ~20 RPD on Flash.
   Quotas reset at MIDNIGHT PACIFIC. We count our own requests per Pacific
   day locally so you always know roughly how much you've used. */
const QUOTA_STORAGE = "planora.geminiQuota";
const MEASURED_RPD = 20;
function pacificDay() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
}
function geminiQuota() {
  try {
    const q = store.getJSON(QUOTA_STORAGE, null);
    return q && q.day === pacificDay() ? q : { day: pacificDay(), count: 0 };
  } catch (e) { return { day: pacificDay(), count: 0 }; }
}
function trackGeminiRequests(n) {
  const q = geminiQuota();
  q.count += n;
  store.set(QUOTA_STORAGE, JSON.stringify(q));
  return q;
}
function quotaLine() {
  const q = geminiQuota();
  return `<span aria-hidden="true">📊</span> <b>${q.count}</b> of ~${MEASURED_RPD} free Gemini requests used today (${liveCallsPerPlan} per live plan) — resets midnight Pacific. <a href="https://aistudio.google.com/rate-limit" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">AI Studio rate limits ↗</a>`;
}
const liveCallsPerPlan = 3; // Mastermind + Workhorse + Devil's Advocate each make one live call

// Restore a previously saved key + wire the key row
(function initGeminiKey() {
  const saved = store.get(KEY_STORAGE);
  if (saved) $field("geminiKey").value = saved;
  $("geminiKey").addEventListener("input", (e) => {
    const v = /** @type {HTMLInputElement} */ (asHtml(e.target)).value.trim();
    if (v) store.set(KEY_STORAGE, v);
    else store.remove(KEY_STORAGE);
    localConfig = {}; // a manually entered key overrides the local config file
    updateKeyStatus();
  });
  $("clearKeyBtn").addEventListener("click", () => {
    store.remove(KEY_STORAGE);
    $field("geminiKey").value = "";
    showToast("🔒 Gemini key removed from this browser");
    updateKeyStatus();
  });
  document.querySelectorAll('input[name="aiSource"]').forEach((radio) => {
    radio.addEventListener("change", () => {
      $("geminiKeyRow").hidden = getAiMode() !== "gemini";
      renderPlannerBanner();
    });
  });
})();

/* Small status line under the key field (shows local-config detection) */
/* The status line has exactly three renderable states (none / stored / file), so
   it is rewritten only when the state actually changes. Without this, typing a
   34-character API key wrote textContent + style on every keystroke:
   78 DOM mutations -> 2, measured by tools/measure-dom.js (stable across runs),
   same visible result, and the key is still persisted synchronously (SEC13). */
let keyStatusState = "";

function updateKeyStatus() {
  let el = $("keyStatus");
  if (!el) {
    el = document.createElement("small");
    el.id = "keyStatus";
    $("geminiKeyRow").querySelector(".field").appendChild(el);
  }
  const hasKey = !!getGeminiKey();
  // "file" = the key came from the gitignored local config, not from the field
  const fromFile = hasKey && !($field("geminiKey").value.trim() || store.get(KEY_STORAGE));
  const state = !hasKey ? "none" : fromFile ? "file" : "stored";
  if (state === keyStatusState) return;          // nothing visible would change
  keyStatusState = state;
  if (hasKey) {
    el.textContent = fromFile
      ? "✅ Active key auto-loaded from js/config.local.json (gitignored — not in the repo)."
      : "✅ Key active — stored only in this browser (localStorage).";
    el.style.color = "var(--success-ink)";
  } else {
    el.textContent = "No key set — Gemini mode will fall back to Demo Mode with a clear label.";
    el.style.color = "var(--warning-ink)";
  }
}
/* removed: setTimeout(updateKeyStatus, 300) — the status line is now driven by
   the probe promise itself, so it can no longer race the network */

/* ---------- 🔌 Test connection button ---------- */
const testBtn = $button("testApiBtn"), testRes = $("testResult");
testBtn.addEventListener("click", async () => {
  const mode = getAiMode();
  testRes.hidden = false;
  if (mode === "demo") {
    testRes.className = "test-res ok";
    setNotice(testRes, "🧪 Demo Mode uses no connection — nothing to test. It always works offline.");
    return;
  }
  if (mode === "gemini" && !getGeminiKey()) {
    testRes.className = "test-res err";
    setNotice(testRes, askForGeminiKey("Paste your Gemini API key first (free at aistudio.google.com/apikey), or switch to Live AI without a key or Demo Mode."));
    return;
  }
  /** @type {HTMLButtonElement} */ (testBtn).disabled = true;
  testRes.className = "test-res";
  setNotice(testRes, "⏳ Pinging the live API from your browser…");
  try {
    const r = await LiveAI.ping(mode, getGeminiKey());
    if (mode === "gemini") trackGeminiRequests(1);
    if (r.ok) {
      testRes.className = "test-res ok";
      const q = mode === "gemini" ? ` · today: ${geminiQuota().count}/${MEASURED_RPD} used` : "";
      setNotice(testRes, `✅ ${r.model} is live — replied "${r.sample}" in ${r.ms}ms${q}. Ready to generate!`);
    } else {
      testRes.className = "test-res err";
      setNotice(testRes, `⚠️ API reachable, but replied empty (${r.ms}ms). Try again or use another mode.`);
    }
  } catch (err) {
    if (mode === "gemini") trackGeminiRequests(1);
    testRes.className = "test-res err";
    setNotice(testRes, `❌ Failed: ${err.message}. Generate will auto-fall-back to Demo Mode (labelled).`);
  }
  /** @type {HTMLButtonElement} */ (testBtn).disabled = false;
});

function renderPlannerBanner() {
  const b = $("bannerPlanner");
  const mode = getAiMode();
  if (mode === "gemini") {
    b.className = "demo-banner live";
    b.innerHTML = maskEmoji("<strong>🔑 Gemini Live AI selected</strong> — All three agents (🧠 Mastermind · 🛠️ Workhorse · 😈 Devil's Advocate) each make a real call to <b>Google's generativelanguage.googleapis.com</b> (≈" + liveCallsPerPlan + " requests per plan) from your browser using your own free AI Studio key. The key stays in this browser only — never in the repo, never on a server. No key or API down → labelled fallback.");
  } else if (mode === "pollinations") {
    b.className = "demo-banner live";
    b.innerHTML = maskEmoji("<strong>🌐 Live AI selected</strong> — Your event details (only the form fields) are sent to the free Pollinations.ai API from your browser. If it's unreachable, Planora automatically falls back to Demo Mode and labels it clearly.");
  } else {
    b.className = "demo-banner";
    b.innerHTML = maskEmoji("<strong>🧪 Demo Mode selected</strong> — No external API is contacted. Plans are generated locally in your browser using smart templates, and labelled as sample output.");
  }
}

/* ---------- Busy state ---------- */
function setBusy(on) {
  const views = ["plannerView", "dashboardView"];
  views.forEach((v) => { const el = $(v); if (el) el.setAttribute("aria-busy", on ? "true" : "false"); });
  const btn = $button("generateBtn");
  if (btn) { /** @type {HTMLButtonElement} */ (btn).disabled = !!on; btn.setAttribute("aria-disabled", on ? "true" : "false"); }
}

/* ---------- Screen-reader announcements ----------
   Visual state changes (agent cards, banners, toasts) mean nothing to a
   screen reader. One polite live region mirrors them in words. */
function announce(message) {
  const region = $("liveStatus");
  if (!region) return;
  // decorations are visual only — a screen reader should not say "robot face"
  const text = String(message)
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200B}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  // identical text is not re-announced by some ATs, so alternate a zero-width space
  region.textContent = text === region.textContent ? text + "\u200B" : text;
}

/* JS-triggered scrolls have to read the same preference the CSS already honours:
   a smooth `behavior` option ignores prefers-reduced-motion unless you ask. */
function scrollBehavior() {
  return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

/* ---------- View switching ---------- */
const VIEW_LABELS = { home: "Home", planner: "Event details form", dashboard: "Plan dashboard" };
function showView(name, opts = {}) {
  const visible = $(name + "View");
  ["home", "planner", "dashboard"].forEach((v) => {
    const el = $(v + "View");
    el.hidden = el !== visible;
    // ids stay stable (other code + tests query them); the skip link is
    // re-pointed at whichever <main> is on screen instead.
    el.tabIndex = el === visible ? -1 : 0;
  });
  const skip = document.querySelector(".skip-link");
  if (skip) skip.setAttribute("href", "#" + name + "View");
  window.scrollTo({ top: 0, behavior: scrollBehavior() });
  if (opts.focus !== false && visible) {
    visible.focus({ preventScroll: true });
    announce(VIEW_LABELS[name] + " shown.");
  }
}
// The skip link both jumps and moves focus (a bare href on a tabindex="-1"
// element does not always focus in every browser).
document.querySelectorAll(".skip-link").forEach((link) => {
  link.addEventListener("click", () => {
    // showView() keeps href pointed at the visible view; jump to that element.
    const target = /** @type {HTMLElement|null} */ (document.getElementById((link.getAttribute("href") || "#main").slice(1)));
    if (target) { target.focus({ preventScroll: true }); announce("Moved to main content."); }
  });
});

document.querySelectorAll("[data-nav]").forEach((el) => {
  el.addEventListener("click", (e) => {
    e.preventDefault();
    const target = /** @type {HTMLElement} */ (el).dataset.nav;
    if (target === "home") showView("home");
    else if (target === "create") showView("planner");
    else if (target === "dashboard-link") showView(currentPlan ? "dashboard" : "planner");
    else if (target === "how") { showView("home"); setTimeout(() => $("howSection").scrollIntoView({ behavior: scrollBehavior() }), 50); }
    else if (target === "features") { showView("home"); setTimeout(() => $("featuresSection").scrollIntoView({ behavior: scrollBehavior() }), 50); }
  });
});

// Notification bell — simple demo feedback
$("notifBtn").addEventListener("click", () => {
  showToast(currentPlan ? "🔔 Your latest plan is ready in the Dashboard." : "🔔 No notifications yet. Create your first event plan!");
});

/* ---------- Date defaults ---------- */
(function initDate() {
  const input = /** @type {HTMLInputElement} */ ($("eventDate"));
  const today = new Date();
  input.min = today.toISOString().split("T")[0];
  const future = new Date(today); future.setDate(future.getDate() + 14);
  input.value = future.toISOString().split("T")[0];
})();

/* ---------- Agent status helpers ---------- */
/* Pictographs are decoration, not content: read literally, "📅 6 Jan" becomes
   "black calendar, 6 January" twenty times in a checklist. Any app-authored
   string that reaches the DOM gets its emoji runs wrapped in an aria-hidden
   span. Input must already be escaped (esc()) — this only adds markup. */
/* Every app-authored status string that reaches the DOM goes through here:
   esc() so nothing can inject, then maskEmoji() so decoration is not announced. */
function setNotice(el, text) {
  el.innerHTML = maskEmoji(esc(text));
}

const EMOJI_RUN = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{26FF}\u{FE0F}]+/gu;
function maskEmoji(safeHtml) {
  return String(safeHtml).replace(EMOJI_RUN, (run) => '<span class="ico" aria-hidden="true">' + run + "</span>");
}

function setStatus(agent, state, message) {
  const statusEl = $("status-" + agent);
  const msgEl = $("msg-" + agent);
  const cardEl = $("card-" + agent);
  const progressEl = $("progress-" + agent);
  const labels = { waiting: "Waiting", working: "Working", reviewing: "Reviewing", approved: "Approved ✓", issue: "Issue!" };
  const progress = { waiting: "0%", working: "55%", reviewing: "75%", approved: "100%", issue: "40%" };
  // same rule as the message line: the ✓ is decoration, so it is aria-hidden
  statusEl.innerHTML = maskEmoji(esc(labels[state] || state));
  statusEl.className = "status " + state;
  // the status word is also carried by colour, so name the agent + state in text
  cardEl.setAttribute("aria-label", `${agent} agent — ${labels[state] || state}`);
  cardEl.classList.toggle("active", state === "working" || state === "reviewing");
  cardEl.classList.toggle("done", state === "approved");
  if (progressEl) {
    progressEl.style.width = progress[state] || "0%";
    const wrap = progressEl.closest("[role='progressbar']") || progressEl.parentElement;
    if (wrap && wrap.getAttribute("role") === "progressbar") wrap.setAttribute("aria-valuenow", String(parseInt(progress[state] || "0%", 10)));
  }
  if (message) msgEl.innerHTML = maskEmoji(esc(message));   // esc first, then decoration only
}

function log(agent, html) {
  announce(String(html).replace(/<[^>]*>/g, ""));   // speech never contains emoji or tags
  const box = $("agentLog");
  const empty = box.querySelector(".log-empty");
  if (empty) empty.remove();
  const div = document.createElement("div");
  div.className = "log-entry " + agent;
  const names = { mastermind: `<span aria-hidden="true">🧠</span> Mastermind`, workhorse: `<span aria-hidden="true">🛠️</span> Workhorse`, devil: `<span aria-hidden="true">😈</span> Devil's Advocate`, system: `<span aria-hidden="true">⚙️</span> System` };
  // html callers embed <b> tags deliberately; raw user/model data must come pre-escaped with esc()
  div.innerHTML = `<strong>${names[agent] || agent}:</strong> ${maskEmoji(html)}`;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

function showToast(text) {
  announce(text);
  const t = $("toast");
  t.textContent = text;
  t.hidden = false;
  setTimeout(() => (t.hidden = true), 2600);
}

/* ---------- Form validation ---------- */
function readForm() {
  const data = {
    eventName: $field("eventName").value.trim(),
    eventType: $select("eventType").value,
    date: $field("eventDate").value,
    location: $field("eventLocation").value.trim(),
    budget: parseInt($field("budget").value, 10),
    guests: parseInt($field("guests").value, 10),
    requirements: $field("requirements").value.trim(),
  };
  const errors = [];
  if (!data.eventName) errors.push("Please enter an event name.");
  if (!data.date) errors.push("Please pick an event date.");
  else if (data.date < new Date().toISOString().split("T")[0]) errors.push("That date is in the past — choose a future date.");
  if (!data.location) errors.push("Please enter the event location.");
  if (!Number.isFinite(data.budget) || data.budget < 1000) errors.push("Budget must be a number of at least ₹1,000.");
  else if (data.budget > 100000000) errors.push("Budget looks unrealistic (max ₹10 crore).");
  if (!Number.isFinite(data.guests) || data.guests < 10 || data.guests > 10000) errors.push("Guests must be between 10 and 10,000.");
  /* Field markers: class for the eyes, aria-invalid for assistive tech,
     and a problem list keyed by field so the summary can focus each one. */
  const problems = [];
  function mark(id, isBad, message) {
    const el = $(id);
    if (!el) return;
    el.classList.toggle("invalid", isBad);
    if (isBad) el.setAttribute("aria-invalid", "true"); else el.removeAttribute("aria-invalid");
    if (isBad) problems.push({ id, label: el.closest("label")?.querySelector("span")?.textContent?.replace(/\s*\*\s*$/, "") || id, message });
  }
  mark("eventName", !data.eventName, "Enter an event name.");
  mark("eventLocation", !data.location, "Enter the event location.");
  mark("eventDate", !data.date || data.date < new Date().toISOString().split("T")[0], data.date ? "That date is in the past — choose a future date." : "Pick an event date.");
  mark("budget", !Number.isFinite(data.budget) || data.budget < 1000 || data.budget > 100000000, "Budget must be a number of at least ₹1,000 (and no more than ₹10 crore).");
  mark("guests", !Number.isFinite(data.guests) || data.guests < 10 || data.guests > 10000, "Guests must be between 10 and 10,000.");
  return { data, errors, problems };
}

/* ---------- Main workflow ---------- */
$("eventForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const { data, errors, problems } = readForm();
  const errBox = $("formError");
  if (errors.length) {
    // role="alert" region: a sentence for the announcement, a list for the eyes,
    // and one button per problem that moves focus to the offending field.
    errBox.innerHTML = `<strong>${problems.length} field${problems.length === 1 ? "" : "s"} need attention</strong><ul>${
      problems.map((pr) => `<li><button type="button" data-focus="${pr.id}">${esc(pr.message)}</button></li>`).join("")
    }</ul>`;
    errBox.hidden = false;
    announce(errBox.textContent);
    const first = $(problems[0] && problems[0].id);
    if (first) first.focus({ preventScroll: false });
    return;
  }
  errBox.hidden = true;
  await runWorkflow(data);
});

/* Shared generator — used by the animated workflow and Regenerate.
   mode: "pollinations" | "gemini" | "demo".
   LIVE MODE = all THREE agents make their own real AI calls (per the
   problem statement). Each agent degrades independently to local logic
   and is labelled in plan.liveCalls. The deterministic Devil's Advocate
   checks + revision loop ALWAYS run locally — that's the real gate. */
/* ---------- The three-agent pipeline ----------
   Each phase is one function that returns its outcome; generatePlan() only
   orchestrates. The deterministic gate is intentionally NOT one of them — it
   always runs locally, in every mode. */

/** Quota failures carry machine-readable detail; everything else is its message. */
function describeApiFailure(err) {
  return err.quota
    ? `quota exhausted (${err.quota.quotaId}, limit ${err.quota.quotaValue})`
    : String(err && err.message ? err.message : err);
}

/** 1) Mastermind — live strategy call. Returns the steps, or null if unusable. */
async function askMastermind(eventData, ctx, cb) {
  cb.onPhase && cb.onPhase("mastermind", "start");
  try {
    const m = await LiveAI.mastermindDraft(eventData, ctx.opts);
    ctx.liveCalls.mastermind = true;
    cb.onPhase && cb.onPhase("mastermind", "done", null, m);
    return m.steps;
  } catch (err) {
    cb.onPhase && cb.onPhase("mastermind", "fail", err);
    return null;
  } finally {
    if (ctx.gemini) trackGeminiRequests(1); // Google counts failed requests too
  }
}

async function generatePlan(eventData, mode, cb) {
  cb = cb || {};
  const live = mode !== "demo";
  const ctx = {
    live,
    gemini: mode === "gemini",
    opts: live ? { provider: mode, geminiKey: mode === "gemini" ? getGeminiKey() : "" } : null,
    liveCalls: { mastermind: false, workhorse: false, devil: false },
  };

  // 1) Mastermind
  const steps = live ? await askMastermind(eventData, ctx, cb) : null;

  // 2) Workhorse — live plan draft (DEMO MODE NEVER TOUCHES THE NETWORK)
  const plan = await askWorkhorse(eventData, mode, steps, ctx, cb);

  // 3) Deterministic quality gate — REAL local checks + revision loop, always
  const rev = AgentTrio.runRevisions(/** @type {Plan} */ (plan));

  // 4) Devil's Advocate — additional live risk audit (advisory layer)
  if (ctx.live && rev.plan.source.startsWith("live")) await askDevilAudit(eventData, rev, ctx, cb);

  recordLiveCallLedger(rev, ctx);
  return { plan: rev.plan, report: rev.report, rounds: rev.rounds, revisionLog: rev.revisionLog };
}

/** 4) Devil's Advocate second opinion — advisory only; it never replaces the gate. */
async function askDevilAudit(eventData, rev, ctx, cb) {
  cb.onPhase && cb.onPhase("devil", "start");
  try {
    const dv = await LiveAI.devilReview(eventData, rev.plan, rev.report, ctx.opts);
    ctx.liveCalls.devil = true;
    rev.report.liveFindings = dv.findings;
    rev.report.liveModel = dv.model;
    cb.onPhase && cb.onPhase("devil", "done", null, dv);
  } catch (err) {
    rev.report.liveFindings = null;
    rev.report.liveError = describeApiFailure(err);
    cb.onPhase && cb.onPhase("devil", "fail", err);
  } finally {
    if (ctx.gemini) trackGeminiRequests(1);
  }
}

/** Which agents really went to the network — written into the plan, not guessed. */
function recordLiveCallLedger(rev, ctx) {
  const lc = ctx.liveCalls;
  rev.plan.liveCalls = lc;
  if (!ctx.live) return;
  const who = ctx.gemini ? "Google Gemini" : "Pollinations.ai";
  rev.revisionLog.unshift(
    `Live calls: ${lc.mastermind ? "🧠✓" : "🧠✗"} Mastermind · ${lc.workhorse ? "🛠️✓" : "🛠️✗"} Workhorse · ${lc.devil ? "😈✓" : "😈✗"} Devil audit — via ${who}; deterministic checks ran locally.`
  );
}

/** 2) Workhorse — the full schedule/budget/checklist draft, with a labelled fallback. */
async function askWorkhorse(eventData, mode, steps, ctx, cb) {
  if (!ctx.live) {
    const local = AgentTrio.buildPlan(eventData);
    local.source = "demo";
    return local;
  }
  cb.onPhase && cb.onPhase("workhorse", "start");
  try {
    const draft = await LiveAI.draftPlan(eventData, ctx.opts);
    ctx.liveCalls.workhorse = true;
    const plan = {
      eventData,
      steps: steps || AgentTrio.Mastermind.breakTask(eventData),
      schedule: draft.schedule,
      budget: draft.budget,
      checklist: draft.checklist,
      source: "live-" + mode,
      aiStats: draft.aiStats,
    };
    cb.onPhase && cb.onPhase("workhorse", "done", null, draft);
    return plan;
  } catch (err) {
    const fallback = AgentTrio.buildPlan(eventData);
    if (steps) fallback.steps = steps;
    fallback.source = "demo-fallback";
    fallback.fallbackReason = describeApiFailure(err);
    fallback.fallbackMode = mode;
    cb.onPhase && cb.onPhase("workhorse", "fail", err);
    return fallback;
  } finally {
    if (ctx.gemini) trackGeminiRequests(1);
  }
}

/* Render Mastermind's steps with honest per-source badges */
function renderSteps(plan) {
  const badge = plan.liveCalls && plan.liveCalls.mastermind
    ? '<span class="step-src live"><span class="ico" aria-hidden="true">🌐</span> live AI</span>'
    : '<span class="step-src local"><span class="ico" aria-hidden="true">🧠</span> local logic</span>';
  $("stepsList").innerHTML = plan.steps.map((s) =>
    `<li><b>${esc(s.title)}</b> — ${esc(s.reason)} <span class="assignee">→ ${esc(s.assignee)}</span> ${badge}</li>`).join("");
}

async function runWorkflow(eventData) {
  /* If anything escapes (an unexpected AI shape, a DOM gap, a browser quirk)
     the page must not stay frozen with a disabled button forever. */
  try {
    await runWorkflowSteps(eventData);
  } catch (err) {
    const box = $("formError");
    if (box) {
      box.innerHTML = `<strong>Something interrupted the agents</strong><ul><li>${esc(err && err.message ? err.message : String(err))}</li></ul>`;
      box.hidden = false;
      announce("The plan could not be completed: " + (err && err.message ? err.message : "unknown error"));
    }
    resetWorkflowControls();
    throw err;
  }
}

function resetWorkflowControls() {
  const btn = $button("generateBtn");
  workflowBusy = false;
  if (btn) { /** @type {HTMLButtonElement} */ (btn).disabled = false; /** @type {HTMLElement} */ (btn.querySelector(".btn-spinner")).hidden = true; btn.querySelector(".btn-label").textContent = "Generate Event Plan →"; }
  const sk = $("skeletonBox"); if (sk) sk.hidden = true;
  setBusy(false);
}

/* ---------- Workflow UI helpers (extracted from runWorkflowSteps) ---------- */

/** Lock the controls and clear the stage before any agent starts. */
function beginWorkflowUi(mode) {
  const btn = $button("generateBtn");
  /** @type {HTMLButtonElement} */ (btn).disabled = true;
  /** @type {HTMLElement} */ (btn.querySelector(".btn-spinner")).hidden = false;
  btn.querySelector(".btn-label").textContent = mode === "demo" ? "Agents are working…" : "All 3 agents are calling the live AI…";
  $("skeletonBox").hidden = false;
  $("agentLog").innerHTML = "";
  $("stepsBox").hidden = true;
  ["mastermind", "workhorse", "devil"].forEach((a) => setStatus(a, "waiting", "Ready when you are."));
  setBusy(true);
}

/**
 * Turns generatePlan()'s phase callbacks into the agent cards + log narration.
 * Demo mode has no callbacks worth narrating (there are no live calls), so the
 * reporter returns immediately — that asymmetry is the honest picture.
 */
function makePhaseReporter(mode, providerLabel) {
  return (agent, phase, err, info) => {
    if (mode === "demo") return;
    const api = providerName(mode);
    if (phase === "start" && agent === "mastermind") {
      log("mastermind", `Consulting <b>${api}</b> to break this event into steps…`);
    } else if (phase === "done" && agent === "mastermind") {
      log("mastermind", `Live strategy from <b>${info.model}</b>: <b>${info.steps.length} steps</b> with team assignments.`);
      setStatus("mastermind", "approved", "🌐 Live strategy received");
    } else if (phase === "fail" && agent === "mastermind") {
      log("system", `⚠️ Mastermind live call failed (${esc(err.message)}) — deterministic local steps used (labelled).`);
      setStatus("mastermind", "approved", "🧠 Local strategy (live failed)");
    } else if (phase === "start" && agent === "workhorse") {
      setStatus("workhorse", "working", `🌐 ${providerLabel} is drafting schedule + budget + checklist…`);
      log("workhorse", `Requesting the full draft from <b>${api}</b> — can take 10–30 seconds…`);
    } else if (phase === "fail" && agent === "workhorse") {
      showToast("⚠️ Live API unreachable — Demo Mode used (labelled)");
    } else if (phase === "start" && agent === "devil") {
      setStatus("devil", "reviewing", `🌐 ${providerLabel} running a second-opinion risk audit…`);
      log("devil", `Asking <b>${api}</b> for an extra risk audit on top of my checks…`);
    } else if (phase === "fail" && agent === "devil") {
      log("system", `⚠️ Devil live audit failed (${esc(err.message)}) — deterministic checks stand (they always ran).`);
    }
  };
}

/** What the Workhorse really produced — worded from plan.source, never guessed. */
async function narrateWorkhorseOutcome(plan, eventData, started) {
  const taskCount = plan.checklist.reduce((n, g) => n + g.items.length, 0);
  if (plan.source.startsWith("live")) {
    const secs = Math.max(1, Math.round((Date.now() - started) / 1000));
    log("workhorse", `Live draft arrived in <b>${secs}s</b> — I validated & normalised: <b>${plan.schedule.length} activities</b>, <b>${plan.budget.categories.length} categories</b> (exact ₹ total), <b>${taskCount} tasks</b>.`);
    setStatus("workhorse", "approved", "🌐 Live draft validated");
  } else if (plan.source === "demo-fallback") {
    log("system", `⚠️ Workhorse live call failed (${esc(plan.fallbackReason)}) — plan body built from <b>Demo Mode templates</b>, clearly labelled.`);
    setStatus("mastermind", "approved", plan.liveCalls.mastermind ? "🌐 Live strategy received" : "🧠 Local strategy");
    setStatus("workhorse", "approved", "🧪 Local draft (live failed)");
  } else {
    setStatus("mastermind", "approved", "Steps ready. Over to you, Workhorse!");
    setStatus("workhorse", "working", "Building schedule, budget & checklist…");
    log("workhorse", `Creating schedule with <b>${plan.schedule.length} activities</b>…`);
    await wait(500);
    log("workhorse", `Splitting ${AgentTrio.formatINR(eventData.budget)} into <b>${plan.budget.categories.length} categories</b>…`);
    await wait(500);
    log("workhorse", `Checklist ready with <b>${taskCount} tasks</b>. Handing over to Devil's Advocate.`);
    setStatus("workhorse", "approved", "Draft complete. Please check it!");
  }
}

/** Deterministic findings first, then the advisory live audit — kept visibly separate. */
async function narrateDevilReport(report) {
  const findings = [...report.issues, ...report.warnings];
  if (findings.length === 0) {
    log("devil", `I checked budget, overlaps, missing tasks, capacity & timelines — <b>no mistakes found!</b> ✅`);
  } else {
    findings.forEach((f) => log("devil", `${f.level === "error" ? "🚨" : "⚠️"} <b>${esc(f.title)}</b> — ${esc(f.detail)}`));
  }
  await wait(700);

  if (report.liveFindings && report.liveFindings.length > 0) {
    log("devil", `🤖 ${esc(report.liveModel)} added a second-opinion audit — <b>${report.liveFindings.length} advisory findings</b> (see Risk Analysis):`);
    report.liveFindings.forEach((f) => log("devil", `🤖 <b>${esc(f.title)}</b> — ${esc(f.detail)} <em>→ ${esc(f.fix)}</em>`));
    await wait(600);
  } else if (report.liveFindings && report.liveFindings.length === 0) {
    log("devil", `🤖 Live second-opinion audit: <b>no additional risks</b> beyond my deterministic checks.`);
  } else if (report.liveError) {
    log("devil", `🤖 Live audit unavailable (${esc(report.liveError)}) — report relies on deterministic checks.`);
  }
}

/** The revision loop, narrated only when work was actually sent back. */
async function narrateRevision(rounds, revisionLog, report) {
  setStatus("devil", "issue", "Found issues! Sending back for revision…");
  setStatus("workhorse", "working", "Revising the plan…");
  log("system", `Devil's Advocate sent work back. Workhorse is revising (${rounds} round${rounds > 1 ? "s" : ""})…`);
  await wait(900);
  log("workhorse", `Revised! ${revisionLog.map(esc).join(" • ")}`);
  setStatus("workhorse", "approved", "Revised. Ready for re-check!");
  setStatus("devil", "reviewing", "Re-checking the revised plan…");
  await wait(700);
  log("devil", report.passed ? `Re-check complete — <b>all serious errors resolved!</b> ✅` : `Some issues remain. See Quality Check tab.`);
}

async function runWorkflowSteps(eventData) {
  const btn = $button("generateBtn");
  const mode = getAiMode();
  if (mode === "gemini" && !getGeminiKey()) {
    const errBox = $("formError");
    errBox.textContent = askForGeminiKey("Gemini mode needs an API key — paste your free AI Studio key, or switch to Live AI (no key needed) or Demo Mode.");
    errBox.hidden = false;
    return;
  }
  if (workflowBusy) return; // no duplicate runs from impatient clicking
  workflowBusy = true;
  beginWorkflowUi(mode);
  const providerLabel = mode === "gemini" ? "Gemini" : "Pollinations";

  // Kick off — the live calls themselves ARE the animation in live mode
  setStatus("mastermind", "working", mode === "demo" ? "Understanding requirements & setting priorities…" : `🌐 Asking ${providerLabel} for strategy…`);
  log("mastermind", `Received: <b>${esc(eventData.eventName)}</b> — ${esc(AgentTrio.eventLabel(eventData.eventType))} at ${esc(eventData.location)}, ${Number(eventData.guests) || 0} guests, budget ${AgentTrio.formatINR(eventData.budget)}.`);
  if (mode === "demo") await wait(700);

  const started = Date.now();
  const { plan, report, rounds, revisionLog } = await generatePlan(eventData, mode, {
    onPhase: makePhaseReporter(mode, providerLabel),
  });

  // Wrap up each agent's story with what ACTUALLY happened
  await narrateWorkhorseOutcome(plan, eventData, started);
  renderSteps(plan);
  $("stepsBox").hidden = false;
  await wait(400);

  // Devil's Advocate — deterministic checks that REALLY ran on the result
  currentPlan = plan; currentReport = report;
  await narrateDevilReport(report);
  if (rounds > 0) await narrateRevision(rounds, revisionLog, report);

  setStatus("devil", "approved", report.passed ? "Plan approved! 🎉" : "Check complete — see report.");
  log("system", `🎉 Final plan ready! Opening your dashboard…`);
  $("skeletonBox").hidden = true;

  renderDashboard(plan, report, revisionLog);
  flushPlanState();   // never leave the just-generated plan only in a timer
  showView("dashboard");
  showToast("✅ Your checked plan is ready!");

  /** @type {HTMLButtonElement} */ (btn).disabled = false;
  /** @type {HTMLElement} */ (btn.querySelector(".btn-spinner")).hidden = true;
  btn.querySelector(".btn-label").textContent = "Generate Event Plan →";
  workflowBusy = false;
  setBusy(false);
}

/* ---------- Dashboard rendering ---------- */

/* Persist the last generated plan so a refresh (edge case 10) never loses
   work. Stored locally in the browser only. */
const STATE_STORAGE = "planora.lastPlan";
/* The plan is written synchronously on purpose. A debounce was tried and
   rejected: an edit made just before a refresh must survive, and the payload
   is a few KB written only on user actions, so batching buys nothing. */
function savePlanState() {
  if (!currentPlan || !currentReport) return;
  const ok = store.set(STATE_STORAGE, JSON.stringify({ v: 1, plan: currentPlan, report: currentReport, revisionLog: lastRevisionLog }));
  if (!ok && !storageWarned) {
    storageWarned = true;
    log("system", "⚠️ This browser is blocking local storage — your plan will not survive a refresh.");
    announce("Local storage is unavailable; this plan will not survive a page refresh.");
  }
}
function flushPlanState() { savePlanState(); }
function restorePlanState() {
  try {
    const raw = store.get(STATE_STORAGE);
    if (!raw) return false;
    const st = JSON.parse(raw);
    if (!st || st.v !== 1 || !st.plan || !Array.isArray(st.plan.schedule) || !st.plan.budget || !st.plan.checklist) return false;
    currentPlan = st.plan;
    currentReport = st.report || AgentTrio.DevilsAdvocate.checkPlan(currentPlan, currentPlan.eventData);
    renderDashboard(currentPlan, currentReport, st.revisionLog || []);
    return true;
  } catch (e) { return false; }
}

function renderDashboard(plan, report, revisionLog) {
  resetToOverview();
  lastRevisionLog = revisionLog || [];
  renderSourceBanner(plan);
  const { eventData, schedule, budget, checklist } = plan;
  const dateStr = new Date(eventData.date + "T00:00:00").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const totalTasks = checklist.reduce((s, g) => s + g.items.length, 0);

  // Overview
  $("overviewGrid").innerHTML = [
    ["Event", `${esc(eventData.eventName)} (${esc(AgentTrio.eventLabel(eventData.eventType))})`],
    ["Date & Location", `${esc(dateStr)} • ${esc(eventData.location)}`],
    ["Guests", `${eventData.guests} guests`],
    ["Total Budget", AgentTrio.formatINR(eventData.budget)],
    ["Plan Items", `${schedule.length} activities • ${budget.categories.length} budget categories • ${totalTasks} tasks`],
    ["Completion", report.passed ? "✅ Verified (checks actually ran)" : "⚠️ Needs attention — see Quality Check"],
  ].map(([k, v]) => `<div class="overview-item"><small>${k}</small><strong>${v}</strong></div>`).join("");

  const banner = $("approvalBanner");
  if (report.passed && report.warnings.length === 0) {
    banner.className = "approval-banner ok";
    banner.textContent = "✅ Final Status: APPROVED — All quality checks passed. This plan is ready to use.";
  } else if (report.passed) {
    banner.className = "approval-banner warn";
    banner.textContent = `✅ Final Status: APPROVED with ${report.warnings.length} warning(s) — all serious errors resolved. Review warnings in Quality Check.`;
  } else {
    banner.className = "approval-banner err";
    banner.textContent = `🚨 Final Status: NOT APPROVED — ${report.issues.length} serious issue(s) remain. Adjust inputs and regenerate.`;
  }

  renderSchedule(schedule);
  renderBudget(budget);
  renderChecklist(checklist);
  renderQuality(report, lastRevisionLog);
  savePlanState();
}

/* ---------- Schedule title editing ----------
   Delegated to the timeline container once: no listener is rebuilt per render,
   and pasted rich text is flattened to plain text before it can reach a plan. */
let scheduleEditingWired = false;
function attachScheduleEditing() {
  if (scheduleEditingWired) return;
  scheduleEditingWired = true;
  const list = $("scheduleList");

  /* focusout bubbles; blur does not — so blur is caught in the capture phase.
     Covering both keeps a rename committed in every browser (and in jsdom). */
  const commit = (e) => {
    const el = e.target && e.target.closest ? e.target.closest("strong[contenteditable]") : null;
    if (el) commitScheduleEdit(el);
  };
  list.addEventListener("focusout", commit);
  list.addEventListener("blur", commit, true);
  list.addEventListener("focusin", (e) => {
    const el = closestEl(e.target, "strong[contenteditable]");
    if (el) /** @type {HTMLElement} */ (el).dataset.before = el.textContent || "";       // remember the starting value
  });
  list.addEventListener("keydown", (e) => {
    const el = closestEl(e.target, "strong[contenteditable]");
    if (!el) return;
    if (e.key === "Enter") { e.preventDefault(); el.blur(); }              // commit
    if (e.key === "Escape") {                                            // cancel for real
      el.textContent = el.dataset.before || el.textContent;              // blur will now
      el.blur();                                                          // commit the old text
    }
  });
  list.addEventListener("paste", (e) => {
    if (!closestEl(e.target, "strong[contenteditable]")) return;
    e.preventDefault();
    const text = ((e.clipboardData || window.clipboardData).getData("text/plain") || "").slice(0, 80);
    document.execCommand("insertText", false, text);
  });
}

/* A rename is a real change: it re-runs the deterministic checks, exactly like
   a budget edit, so the Devil's Advocate never reports a stale plan. */
function commitScheduleEdit(el) {
  const idx = clampInt(Number(el.dataset.order) - 1, 0, (currentPlan ? currentPlan.schedule.length : 1) - 1);
  const item = currentPlan && currentPlan.schedule[idx];
  if (!item) return;
  // textContent only — never innerHTML — so markup can never enter the plan
  const next = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!next || next === item.title) { renderSchedule(currentPlan.schedule); return; }  // cancelled or unchanged
  item.title = next;
  currentReport = AgentTrio.DevilsAdvocate.checkPlan(currentPlan, currentPlan.eventData);
  renderSchedule(currentPlan.schedule);
  renderQuality(currentReport, lastRevisionLog);
  savePlanState();
  showToast(`<span aria-hidden="true">✏️</span> Activity renamed — checks re-ran`);
  announce(`Activity renamed to ${next}. ${currentReport.issues.length} issue(s) in the re-check.`);
}


function renderSchedule(schedule) {
  const overlaps = schedule.filter((s) => s.overlap);
  $("overlapAlert").innerHTML = overlaps.length
    ? `<div class="alert-box error"><span aria-hidden="true">🚨</span> <strong>${overlaps.length} overlapping activit${overlaps.length > 1 ? "ies" : "y"}</strong> detected — fix the schedule before the event.</div>`
    : "";
  $("scheduleList").innerHTML = schedule.map((s) => `
    <div class="timeline-item ${s.overlap ? "overlap" : ""}">
      <div class="timeline-dot">${Number(s.order) || 0}</div>
      <div class="timeline-body">
        <div class="timeline-meta">
          <span class="timeline-time">${esc(s.startTime)} – ${esc(s.endTime)}</span>
          <span class="timeline-status ${s.overlap ? "conflict" : ""}">${s.overlap ? "⚠️ Overlap" : esc(s.status)}</span>
        </div>
        <strong contenteditable="true" spellcheck="false" data-order="${Number(s.order) || 0}" title="Click to edit">${esc(s.title)}</strong>
        <p>${esc(s.desc)}</p>
        <div class="timeline-assignee"><span class="ico" aria-hidden="true">👥</span> Assigned: ${esc(s.assigned)}</div>
      </div>
    </div>`).join("");
  attachScheduleEditing();
}

function renderBudget(budget) {
  const sum = budget.categories.reduce((s, c) => s + c.amount, 0);
  const remaining = budget.total - sum;
  const exceeds = sum > budget.total;

  $("budgetAlert").innerHTML = exceeds
    ? `<div class="alert-box error"><span aria-hidden="true">🚨</span> <strong>Budget exceeded!</strong> Estimated ${AgentTrio.formatINR(sum)} exceeds your ${AgentTrio.formatINR(budget.total)} by ${AgentTrio.formatINR(sum - budget.total)}. Edit amounts below to fit.</div>`
    : remaining > 0
    ? `<div class="alert-box warning"><span aria-hidden="true">ℹ️</span> You have <strong>${AgentTrio.formatINR(remaining)}</strong> unallocated. Edit any amount below to use it.</div>`
    : "";

  $("budgetTable").innerHTML = budget.categories.map((c, i) => `
    <div class="budget-row">
      <span class="cat-name"><span class="dot" style="background:${DONUT_COLORS[i % DONUT_COLORS.length]}"></span>${esc(c.name)}</span>
      <input type="number" min="0" step="100" value="${num(c.amount, 0)}" data-cat="${clampInt(i, 0, 99)}" aria-label="${esc(c.name)} amount" />
      <span class="pct">${pct(c.percent)}%</span>
      <div class="budget-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct(c.percent)}" aria-label="${esc(c.name)} share of budget"><div style="width:${pct(c.percent)}%;background:${DONUT_COLORS[i % DONUT_COLORS.length]}"></div></div>
    </div>`).join("");

  $("budgetSummary").innerHTML = `
    <div class="row"><span>Allocated (estimated)</span><strong>${AgentTrio.formatINR(sum)}</strong></div>
    <div class="row"><span>Your budget</span><strong>${AgentTrio.formatINR(budget.total)}</strong></div>
    <div class="row"><span>Remaining balance</span><strong style="color:${remaining < 0 ? "var(--error-ink)" : "var(--success-ink)"}">${AgentTrio.formatINR(remaining)}</strong></div>
    <div class="row total"><span>Total estimated</span><span>${AgentTrio.formatINR(sum)}</span></div>`;

  drawDonut(budget.categories, sum);
  $("donutTotal").textContent = AgentTrio.formatINR(sum);

  // Editable amounts → re-validate live (one delegated listener for the table)
  if (!$("budgetTable").dataset.wired) {
    $("budgetTable").dataset.wired = "1";
    $("budgetTable").addEventListener("change", (e) => {
      const input = /** @type {HTMLInputElement|null} */ (closestEl(e.target, "input[data-cat]"));
      if (!input || !currentPlan) return;
      applyBudgetEdit(input);
    });
  }
}

function applyBudgetEdit(input) {
  const idx = clampInt(input.dataset.cat, 0, currentPlan.budget.categories.length - 1);
  const newAmount = Math.max(0, num(input.value, 0));
  currentPlan.budget.categories[idx].amount = newAmount;
  const newSum = currentPlan.budget.categories.reduce((t, c) => t + c.amount, 0);
  // every row re-percentaged, and an all-zero budget can never divide by zero
  currentPlan.budget.categories.forEach((c) => { c.percent = newSum ? Math.round((c.amount / newSum) * 100) : 0; });
  const fresh = AgentTrio.DevilsAdvocate.checkPlan(currentPlan, currentPlan.eventData);
  currentReport = fresh;
  renderBudget(currentPlan.budget);
  renderSchedule(currentPlan.schedule); // overlap flags & plan totals refresh too
  renderQuality(fresh, lastRevisionLog);
  savePlanState();
  showToast(fresh.issues.length ? `<span aria-hidden="true">💰</span> Budget updated — issues found, see Risk Analysis` : `<span aria-hidden="true">💰</span> Budget updated — checks re-ran, all good.`);
  announce(fresh.issues.length ? `Budget change re-ran the checks: ${fresh.issues.length} issue(s) found.` : "Budget change re-ran the checks: all clear.");
}

function drawDonut(categories, total) {
  const svg = $("donutChart");
  const cx = 100, cy = 100, r = 78, stroke = 26;
  const C = 2 * Math.PI * r;
  let offset = 0;
  let html = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#F1F2F7" stroke-width="${stroke}"/>`;
  categories.forEach((c, i) => {
    const frac = total ? c.amount / total : 0;
    const dash = frac * C;
    html += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${DONUT_COLORS[i % DONUT_COLORS.length]}"
      stroke-width="${stroke}" stroke-dasharray="${Math.max(0, dash).toFixed(2)} ${Math.max(0, C - dash).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}"
      transform="rotate(-90 ${cx} ${cy})"><title>${esc(c.name)}: ${AgentTrio.formatINR(c.amount)}</title></circle>`;
    offset += dash;
  });
  svg.innerHTML = html;
  // A donut is unreadable without words: describe the same data as text.
  const spoken = categories
    .filter((c) => pct(c.percent) > 0)
    .map((c) => `${c.name} ${pct(c.percent).toFixed(0)}%`)
    .join(", ");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `Budget by category, total ${AgentTrio.formatINR(total)}: ${spoken || "no allocation yet"}. The same figures are listed in the table beside this chart.`);
}

/* Class names are whitelisted, never interpolated from data. */
const PRIO_CLASSES = ["high", "medium", "low"];

function renderChecklist(checklist) {
  const eventDate = new Date(currentPlan.eventData.date + "T00:00:00");
  $("checklistGroups").innerHTML = checklist.map((group, gidx) => `
    <div class="check-group">
      <h3>${esc(group.name)}</h3>
      ${group.items.map((item, idx) => {
        const deadline = new Date(eventDate); deadline.setDate(deadline.getDate() - item.deadlineDays);
        const dStr = deadline.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
        return `
        <label class="check-item">
          <input type="checkbox" data-gidx="${gidx}" data-idx="${idx}" ${item.done ? "checked" : ""} />
          <span class="task-name">${esc(item.task)}</span>
          <span class="check-meta">
            <span class="priority ${PRIO_CLASSES.includes(item.priority) ? item.priority : "medium"}">${esc(item.priority)}</span>
            <span class="check-tag"><span class="ico" aria-hidden="true">📅</span> ${dStr}</span>
            <span class="check-tag"><span class="ico" aria-hidden="true">👥</span> ${esc(item.assigned)}</span>
          </span>
        </label>`;
      }).join("")}
    </div>`).join("");

  function updateProgress() {
    const all = /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll("#checklistGroups input[type=checkbox]"));
    let checked = 0;
    for (const box of all) if (box.checked) checked++;   // one pass, one query
    // NB: no local named `pct` here — it would shadow the AgentTrio.pct helper
    const share = pct(all.length ? (checked / all.length) * 100 : 0);
    $("checkProgress").style.width = share + "%";
    const bar = $("checkProgressbar");
    if (bar) bar.setAttribute("aria-valuenow", String(Math.round(share)));
    $("checkProgressText").textContent = `${Math.round(share)}% done (${checked}/${all.length})`;
    announce(`${Math.round(share)} percent of tasks complete, ${checked} of ${all.length}.`);
    all.forEach((b) => /** @type {HTMLElement} */ (b.closest(".check-item")).classList.toggle("done", b.checked));
  }
  // delegated: survives every re-render, and no listener is ever attached twice
  if (!$("checklistGroups").dataset.wired) {
    $("checklistGroups").dataset.wired = "1";
    $("checklistGroups").addEventListener("change", (e) => {
      const box = /** @type {HTMLInputElement|null} */ (closestEl(e.target, "input[type=checkbox][data-gidx]"));
      if (!box || !currentPlan) return;
      const g = currentPlan.checklist[clampInt(box.dataset.gidx, 0, currentPlan.checklist.length - 1)];
      const item = g && g.items[clampInt(box.dataset.idx, 0, g.items.length - 1)];
      if (item) { item.done = box.checked; savePlanState(); }
      updateProgress();
    });
  }
  updateProgress();
}

/* Audit trail. The panel promises "every check below actually ran" — this is the
   evidence for that sentence: one row per deterministic check from
   AgentTrio.DevilsAdvocate.checkPlan(), with what it verifies and whether it
   flagged anything. Separate function so renderQuality stays a renderer. */
function renderChecksRan(report) {
  const ran = report.checks || [];
  const box = $("checksRan");
  if (box) {
    if (ran.length) {
      const clean = ran.filter((c) => c.passed).length;
      box.hidden = false;
      box.innerHTML = `<h3><span class="ico" aria-hidden="true">🔍</span> Checks performed — ${num(clean, 0)}/${num(ran.length, 0)} clean</h3>
        <ul class="check-list">${ran.map((c) => `
          <li class="${c.passed ? "ok" : (c.level === "warning" ? "warn" : "bad")}">
            <span class="mark" aria-hidden="true">${c.passed ? "✓" : (c.level === "warning" ? "!" : "✗")}</span>
            <span><b>${esc(c.name)}</b>
            <span class="cd">${esc(c.verifies)}</span>
            ${c.passed ? "" : `<span class="fix">${esc(c.detail)}</span>`}</span>
          </li>`).join("")}</ul>`;
    } else {
      box.hidden = true;
      box.innerHTML = "";
    }
  }
}

function renderQuality(report, revisionLog) {
  const all = [...report.issues, ...report.warnings];
  if (all.length === 0) {
    $("riskReport").innerHTML = `<div class="risk-item ok"><strong><span class="ico" aria-hidden="true">✅</span> All checks passed!</strong> Budget, schedule, checklist, capacity and requirements were all verified. This plan is ready to use.</div>`;
  } else {
    $("riskReport").innerHTML = all.map((r) => `
      <div class="risk-item ${r.level === "error" ? "error" : "warning"}">
        <strong><span class="ico" aria-hidden="true">${r.level === "error" ? "🚨" : "⚠️"}</span> ${esc(r.title)}</strong>
        <div>${esc(r.detail)}</div>
        ${r.fix ? `<span class="fix">${esc(r.fix)}</span>` : ""}
      </div>`).join("") +
      (report.passed
        ? `<div class="risk-item ok"><strong>✅ After revision, all serious errors are resolved.</strong> Remaining items are warnings to keep in mind.</div>`
        : `<div class="risk-item error"><strong>🚨 Some errors could not be auto-fixed.</strong> Please adjust your inputs and regenerate.</div>`);
  }
  renderChecksRan(report);

  // Live AI second-opinion audit (advisory, clearly separated from real checks)
  const adv = $("advisoryBox");
  if (adv) {
    if (report.liveFindings && report.liveFindings.length > 0) {
      adv.hidden = false;
      adv.innerHTML = `<h3><span class="ico" aria-hidden="true">🤖</span> Live AI second opinion — advisory (not deterministic checks)</h3>` +
        report.liveFindings.map((f) => `
        <div class="risk-item warning">
          <strong><span class="ico" aria-hidden="true">⚠️</span> ${esc(f.title)}</strong>
          <div>${esc(f.detail)}</div>
          ${f.fix ? `<span class="fix">${esc(f.fix)}</span>` : ""}
        </div>`).join("") +
        `<p class="advisory-note">Audited by ${esc(report.liveModel)}. These are extra opinions from the live model — the deterministic checks above remain the actual quality gate.</p>`;
    } else if (report.liveFindings && report.liveFindings.length === 0) {
      adv.hidden = false;
      adv.innerHTML = `<h3><span class="ico" aria-hidden="true">🤖</span> Live AI second opinion</h3><div class="risk-item ok"><strong>No additional risks found</strong> by ${esc(report.liveModel)} beyond the deterministic checks.</div>`;
    } else if (report.liveError) {
      adv.hidden = false;
      adv.innerHTML = `<h3><span class="ico" aria-hidden="true">🤖</span> Live AI second opinion</h3><div class="risk-item warning"><strong>Live audit unavailable</strong> (${esc(report.liveError)}). This report is based on deterministic checks only — which always ran.</div>`;
    } else {
      adv.hidden = true;
      adv.innerHTML = "";
    }
  }

  // Honest per-agent source chips on the Overview card
  const lc = currentPlan && currentPlan.liveCalls ? currentPlan.liveCalls : null;
  const setChip = (agent, text, cls) => {
    const el = $("chip-" + agent);
    if (el) { setNotice(el, text); el.className = "status " + cls; }
  };
  if (lc && lc.mastermind !== undefined) {
    setChip("mastermind", lc.mastermind ? "🌐 Live call ✓" : "🧠 Local logic", lc.mastermind ? "approved" : "waiting");
    setChip("workhorse", lc.workhorse ? "🌐 Live call ✓" : "🧪 Templates", lc.workhorse ? "approved" : "waiting");
    setChip("devil", lc.devil ? "🌐 Audit + checks ✓" : "✔ Checks only", lc.devil ? "approved" : "waiting");
  } else {
    ["mastermind", "workhorse", "devil"].forEach((a) => setChip(a, "🧪 Demo Mode", "waiting"));
  }

  $("revisionLog").innerHTML = revisionLog.length
    ? `<h3><span class="ico" aria-hidden="true">🔄</span> Revision History</h3><ul>${revisionLog.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>`
    : `<h3><span class="ico" aria-hidden="true">🔄</span> Revision History</h3><p style="color:var(--body)">No revisions needed — the first draft passed all checks.</p>`;
}

/* ---------- Sidebar tab switching ----------
   A real tablist: exactly one tab is aria-selected, unselected tabs leave the
   Tab order (tabindex="-1"), and Arrow/Home/End move between them — the
   pattern screen-reader users expect from role="tablist". */
const PANELS = ["overview", "schedule", "budget", "checklist", "quality"];

function setTab(name, { focus = false } = {}) {
  if (!PANELS.includes(name)) name = "overview";
  PANELS.forEach((n) => {
    const tab = $("tab-" + n);
    const panel = $("panel-" + n);
    const selected = n === name;
    if (tab) {
      tab.classList.toggle("active", selected);
      tab.setAttribute("aria-selected", selected ? "true" : "false");
      tab.tabIndex = selected ? 0 : -1;
    }
    if (panel) panel.hidden = !selected;
  });
  if (focus) { const tab = $("tab-" + name); if (tab) tab.focus(); }
  return name;
}

const tabsBar = $("dashTabs");
if (tabsBar) {
  // one listener for the whole tablist instead of one per button
  tabsBar.addEventListener("click", (e) => {
    const item = closestEl(e.target, ".side-item");
    if (item) setTab(item.dataset.tab);
  });
  tabsBar.addEventListener("keydown", (e) => {
    const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    const current = /** @type {HTMLElement|null} */ (document.activeElement);
    if (!current || !current.classList.contains("side-item")) return;
    let idx = PANELS.indexOf(current.dataset.tab);
    if (e.key === "Home") { idx = 0; }
    else if (e.key === "End") { idx = PANELS.length - 1; }
    else if (keys[e.key]) { idx = (idx + keys[e.key] + PANELS.length) % PANELS.length; }
    else return;
    e.preventDefault();
    setTab(PANELS[idx], { focus: true });
  });
}

// When a fresh plan is rendered, return the sidebar to Overview
function resetToOverview() { setTab("overview"); }

/* Error-summary buttons jump to the field they describe. */
$("formError").addEventListener("click", (e) => {
  const btn = closestEl(e.target, "button[data-focus]");
  if (btn) { const el = $(btn.dataset.focus); if (el) el.focus(); }
});

/* ---------- Dashboard actions ---------- */
const regenBtn = $button("regenerateBtn");
regenBtn.addEventListener("click", async () => {
  if (!currentPlan) return;
  const mode = getAiMode();
  if (mode === "gemini" && !getGeminiKey()) {
    showView("planner");
    showToast(askForGeminiKey("Add your Gemini key in the event form first, or switch AI source."));
    return;
  }
  /** @type {HTMLButtonElement} */ (regenBtn).disabled = true;
  const original = regenBtn.textContent;
  regenBtn.textContent = mode === "demo" ? "⏳ Regenerating…" : "⏳ Live AI redrafting…";
  const { plan, report, revisionLog } = await generatePlan(currentPlan.eventData, mode);
  currentPlan = plan; currentReport = report;
  renderDashboard(plan, report, revisionLog);
  /** @type {HTMLButtonElement} */ (regenBtn).disabled = false;
  regenBtn.textContent = original;
  const srcLabel = {
    "live-pollinations": "🌐 Pollinations live AI",
    "live-gemini": "🔑 Gemini live AI",
    demo: "🧪 Demo Mode",
    "demo-fallback": "🧪 Demo Mode (live API failed)",
  };
  showToast(`↺ Plan regenerated via ${srcLabel[plan.source]}`);
});

/* ---------- Honest source banner ---------- */
function renderSourceBanner(plan) {
  const dash = $("bannerDash");
  if (!dash) return;
  if (plan.source === "live-pollinations" || plan.source === "live-gemini") {
    const who = plan.source === "live-gemini" ? "<b>Google Gemini</b> (your free AI Studio key, sent only to googleapis.com)" : "the <b>Pollinations.ai free API</b> (no key)";
    const stats = plan.aiStats ? ` <span style="opacity:.8">(${esc(plan.aiStats.model)}${plan.aiStats.tokens ? ", " + plan.aiStats.tokens.toLocaleString("en-IN") + " tokens" : ""})</span>` : "";
    const lc = plan.liveCalls || {};
    const perAgent = `🧠 ${lc.mastermind ? "live ✓" : "local"} · 🛠️ ${lc.workhorse ? "live ✓" : "local"} · 😈 ${lc.devil ? "live audit ✓" : "checks only"}`;
    const quota = plan.source === "live-gemini" ? `<br><span style="font-weight:400">${quotaLine()}</span>` : "";
    dash.className = "demo-banner live";
    dash.innerHTML = `<strong>🌐 Live AI Mode — all 3 agents</strong> — Generated by ${who}, called from your browser${stats}. Agent sources: ${perAgent}. The Devil's Advocate deterministic checks <b>actually ran locally</b> on the result.${quota}`;
  } else if (plan.source === "demo-fallback") {
    dash.className = "demo-banner warn";
    const quota = plan.fallbackMode === "gemini" ? `<br><span style="font-weight:400">${quotaLine()}</span>` : "";
    dash.innerHTML = `<strong>🧪 Demo Mode (fallback)</strong> — The live API (${providerName(plan.fallbackMode || "pollinations")}) was unavailable (<i>${esc(plan.fallbackReason || "network error")}</i>), so this plan was generated from <b>local templates</b>. We won't pretend it came from a live model. Quality checks ran locally as usual.${quota}`;
  } else {
    dash.className = "demo-banner";
    dash.innerHTML = maskEmoji("<strong><span class='ico' aria-hidden='true'>🧪</span> Demo Mode</strong> — Sample-generated plan (local templates, no live AI API used). Quality checks below actually ran on this plan — we never claim verification that didn't happen.");
  }
}

$("printBtn").addEventListener("click", () => window.print());

$("downloadBtn").addEventListener("click", () => {
  const blob = new Blob([buildPlainTextPlan()], { type: "text/plain" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "planora-event-plan.txt";
  a.click();
  URL.revokeObjectURL(a.href);
  showToast("⬇️ Plan downloaded!");
});

$("copyBtn").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(buildPlainTextPlan()); showToast("📋 Plan copied!"); }
  catch { showToast("Copy failed — try Download instead."); }
});

function buildPlainTextPlan() {
  if (!currentPlan) return "No plan generated yet.";
  const { eventData, schedule, budget, checklist } = currentPlan;
  const srcLine = currentPlan.source === "live-pollinations"
    ? "Source: Live AI draft (Pollinations.ai free API), validated locally; quality checks ran locally."
    : currentPlan.source === "live-gemini"
    ? "Source: Live AI draft (Google Gemini, user's own free-tier key), validated locally; quality checks ran locally."
    : currentPlan.source === "demo-fallback"
    ? "Source: Demo Mode templates (live API was unreachable — labelled, not from a live model)."
    : "Source: Demo Mode templates (no live AI API used).";
  const dateStr = new Date(eventData.date + "T00:00:00").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const sum = budget.categories.reduce((s, c) => s + c.amount, 0);
  const sched = schedule.map((s) => `  ${s.startTime}–${s.endTime} | ${s.title} | ${s.desc} | ${s.assigned}`).join("\n");
  const bud = budget.categories.map((c) => `  ${c.name}: ${AgentTrio.formatINR(c.amount)} (${c.percent}%)`).join("\n");
  const checks = checklist.map((g) => `  ${g.name}\n` + g.items.map((i) => `    [${i.done ? "x" : " "}] ${i.task} (${i.priority}, ${i.assigned})`).join("\n")).join("\n");
  const risks = [...currentReport.issues, ...currentReport.warnings].map((r) => `  ${r.level === "error" ? "🚨" : "⚠️"} ${r.title} — ${r.detail}`).join("\n") || "  ✅ All checks passed.";
  const adv = currentReport.liveFindings && currentReport.liveFindings.length
    ? "\n\n🤖 LIVE AI SECOND OPINION (advisory)\n" + currentReport.liveFindings.map((f) => `  • ${f.title} — ${f.detail} → ${f.fix}`).join("\n")
    : "";
  const lc = currentPlan.liveCalls;
  const agentLine = lc ? `Agents: 🧠 ${lc.mastermind ? "live" : "local"} · 🛠️ ${lc.workhorse ? "live" : "local"} · 😈 ${lc.devil ? "live audit" : "checks only"}` : "";
  return `PLANORA — THE AGENT TRIO
${"=".repeat(44)}
${srcLine}${agentLine ? "\n" + agentLine : ""}
${eventData.eventName} (${AgentTrio.eventLabel(eventData.eventType)})
${dateStr} • ${eventData.location} • ${eventData.guests} guests
Budget: ${AgentTrio.formatINR(eventData.budget)}${eventData.requirements ? `\nRequirements: ${eventData.requirements}` : ""}

🕒 SMART SCHEDULE
${sched}

💰 SMART BUDGET (total estimated: ${AgentTrio.formatINR(sum)})
${bud}

✅ SMART CHECKLIST
${checks}

😈 QUALITY CHECK (Devil's Advocate)
${risks}${adv}

---
Generated by Planora — The Agent Trio (Demo Mode, sample-generated locally)`;
}

/* ---------- Boot: restore last plan & guard mid-work refresh ---------- */
window.addEventListener("beforeunload", (e) => {
  // The debounced write must land before the page goes away, otherwise an edit
  // made within 250ms of a refresh is silently lost (refresh-during-planning).
  flushPlanState();
  if (workflowBusy) { e.preventDefault(); e.returnValue = ""; }
});
// pagehide covers mobile bfcache eviction, where beforeunload never fires
window.addEventListener("pagehide", flushPlanState);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushPlanState(); });
(function bootRestore() {
  try {
    if (restorePlanState()) showToast("📂 Last plan restored after refresh — open the Dashboard to review");
  } catch (e) { /* corrupt state — silently start fresh */ }
})();
