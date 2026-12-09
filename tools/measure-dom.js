/* Dev-only DOM-write measurement. Not part of the browser app, never shipped.
 *
 * What it measures: how many DOM mutations a user action causes.
 *
 * The optimization pass cached the Gemini key-status line by state instead of
 * re-rendering it on every keystroke. The honest way to A/B that is to run BOTH
 * implementations in the SAME jsdom document — so the tool loads js/app.js and
 * then loads it a second time with exactly one line neutralised
 * (`if (state === keyStatusState) return;` -> always false). Everything else is
 * byte-identical, so the difference is the guard and nothing else.
 *
 * Run: NODE_PATH=<jsdom path> node tools/measure-dom.js
 */
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");
const REPO = path.join(__dirname, "..");

const RAW_HTML = fs.readFileSync(path.join(REPO, "index.html"), "utf8");
const HTML = RAW_HTML.replace(/<script src=[^>]+><\/script>/g, "");
const APP_SRC = fs.readFileSync(path.join(REPO, "js/app.js"), "utf8");
const GUARD = 'if (state === keyStatusState) return;';
if (!APP_SRC.includes(GUARD)) throw new Error("the state cache guard moved — update this tool");
const NO_CACHE_SRC = APP_SRC.replace(GUARD, "if (false) return;");

const KEY = "AIzaSyDummyKeyForMeasurement0000000000";

/** Boot the app once, with the given app.js source, and count DOM writes to #keyStatus. */
async function measure(source) {
  const dom = new JSDOM(HTML, { runScripts: "outside-only", url: "http://localhost:8000/", pretendToBeVisual: true });
  const w = dom.window;
  w.scrollTo = () => {};
  w.Element.prototype.scrollIntoView = () => {};
  w.fetch = async () => { throw new Error("no network in measurement"); };
  for (const f of ["js/agents.js", "js/ai.js"]) {
    w.eval(fs.readFileSync(path.join(REPO, f), "utf8").replace(/^\s*"use strict";\s*/m, ""));
  }
  w.eval(source.replace(/^\s*"use strict";\s*/m, ""));

  // the status <small> is created on first update; make it exist, then observe it
  w.eval('updateKeyStatus()');
  const el = w.document.getElementById("keyStatus");
  let mutations = 0;
  const obs = new w.MutationObserver((records) => { mutations += records.length; });
  obs.observe(el, { childList: true, characterData: true, subtree: true, attributes: true });

  const field = w.document.getElementById("geminiKey");
  const t0 = process.hrtime.bigint();
  for (let i = 1; i <= KEY.length; i++) {
    field.value = KEY.slice(0, i);                       // one keystroke
    field.dispatchEvent(new w.Event("input", { bubbles: true }));
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  // jsdom delivers MutationRecords on a microtask: let them land before counting
  await new Promise((r) => setTimeout(r, 0));
  await Promise.resolve();
  obs.disconnect();
  const stored = w.localStorage.getItem("planora.geminiKey");
  const result = { mutations, ms, text: el.textContent, stored: stored === KEY };
  w.close();
  return result;
}

async function main() {
  const runs = { before: [], after: [] };
  for (let i = 0; i < 3; i++) {
    // interleave so jsdom/V8 warm-up cannot favour either side
    runs.after.push(await measure(APP_SRC));
    runs.before.push(await measure(NO_CACHE_SRC));
  }
  const best = (a) => a.reduce((x, y) => (y.ms < x.ms ? y : x));
  const before = best(runs.before), after = best(runs.after);
  if (before.mutations !== after.mutations) {
    console.log(`mutation counts differ across runs: before ${runs.before.map((r) => r.mutations)} after ${runs.after.map((r) => r.mutations)}`);
  }
  report(before, after);
}

function report(before, after) {
  console.log("typing a 34-character Gemini API key, one input event per character\n");
console.log(`  before (re-render every keystroke): ${before.mutations} DOM mutations, ${before.ms.toFixed(1)} ms`);
console.log(`  after  (state-cached)       : ${after.mutations} DOM mutations, ${after.ms.toFixed(1)} ms`);
const saving = before.mutations ? 100 * (1 - after.mutations / before.mutations) : 0;
console.log(`  => ${saving.toFixed(1)}% fewer DOM writes`);
console.log(`\n  same visible result: ${before.text === after.text && /Key active/.test(after.text)}`);
console.log(`  key still persisted synchronously: ${after.stored} (SEC13 depends on this)`);
}

main().catch((e) => { console.error(e); process.exit(2); });
