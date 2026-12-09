/*
 * Shared jsdom harness for the dev tools (tools/demo.js, tools/measure-a11y.js).
 *
 * It boots the REAL page: index.html with its <script src> tags removed, then
 * the three shipped scripts evaluated in the same window realm, exactly as the
 * browser would run them. Nothing is stubbed inside the app — the agent logic,
 * quality gate, revision loop, rendering and export all execute for real. The
 * only change to the source is dropping the leading "use strict" directive,
 * because inside eval() a strict directive would localise the file-level
 * declarations and break the shared globals between the three scripts.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const REPO = path.join(__dirname, "..", "..");
const SCRIPTS = ["js/agents.js", "js/ai.js", "js/app.js"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {(url: string, opts?: object) => Promise<object>} [fetchImpl] window.fetch
 *   replacement; when omitted, any network use throws so an offline run cannot
 *   pretend it reached an API.
 */
function bootApp(fetchImpl) {
  const html = fs
    .readFileSync(path.join(REPO, "index.html"), "utf8")
    .replace(/<script src=[^>]+><\/script>/g, "");
  const dom = new JSDOM(html, {
    runScripts: "outside-only",
    url: "http://localhost:8000/",
    pretendToBeVisual: true,
  });
  const w = dom.window;
  w.scrollTo = () => {};
  w.Element.prototype.scrollIntoView = () => {};
  const errors = [];
  w.addEventListener("error", (e) => errors.push(e.message));
  w.fetch = fetchImpl || (async (u) => { throw new Error("network blocked in this run: " + u); });
  for (const f of SCRIPTS) {
    w.eval(fs.readFileSync(path.join(REPO, f), "utf8").replace(/^\s*"use strict";\s*/m, ""));
  }
  w.__errors = errors;
  return w;
}

/** Pick the AI mode through the real radio control, so its change handler runs. */
function selectMode(w, mode) {
  const value = mode === "mock-live" ? "pollinations" : mode;
  const radio = w.document.querySelector(`input[name="aiSource"][value="${value}"]`);
  radio.checked = true;
  radio.dispatchEvent(new w.Event("change", { bubbles: true }));
  return radio;
}

function setField(w, id, value) {
  const el = w.document.getElementById(id);
  el.value = value;
  el.dispatchEvent(new w.Event("input", { bubbles: true }));
}

/** Fill all nine inputs the way a user does (values, then input events). */
function fillForm(w, ev) {
  w.eval('showView("planner", { focus: false })');
  setField(w, "eventName", ev.name);
  w.document.getElementById("eventType").value = ev.type;
  setField(w, "eventDate", ev.date);
  setField(w, "eventLocation", ev.location);
  setField(w, "budget", String(ev.budget));
  setField(w, "guests", String(ev.guests));
  setField(w, "requirements", ev.req || "");
}

function submitForm(w) {
  w.document.getElementById("eventForm")
    .dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
}

const dashboardVisible = (w) => !w.document.getElementById("dashboardView").hidden;

async function waitForDashboard(w, ms) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (dashboardVisible(w)) return true;
    await sleep(150);
  }
  return dashboardVisible(w);
}

module.exports = {
  REPO, sleep, bootApp, selectMode, setField, fillForm, submitForm,
  dashboardVisible, waitForDashboard,
};
