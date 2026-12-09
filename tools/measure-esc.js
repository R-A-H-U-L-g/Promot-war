/**
 * Dev-only measurement harness. Not part of the browser app, never shipped.
 *
 * The optimization pass changed two things on hot paths, and the project rule is
 * "measure, don't guess":
 *
 *   1. AgentTrio.esc() used to allocate a lookup object for EVERY escaped
 *      character; it now shares one hoisted table. This script proves the output
 *      is byte-identical and measures the difference.
 *   2. The checklist progress tick queried the DOM twice; it now queries once and
 *      counts in the same loop. Section 3 measures that.
 *
 * Run:  node tools/measure-esc.js
 * Section 3 needs jsdom (devDependency): NODE_PATH=... node tools/measure-esc.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const REPO = path.join(__dirname, "..");

const N = Number(process.argv[2] || 300000);
const agentsSrc = fs.readFileSync(path.join(REPO, "js/agents.js"), "utf8");

/* ------------------------------------------------------------------ *
 * How to read these numbers — the trap this harness almost fell into *
 * ------------------------------------------------------------------ *
 * Both implementations must run in the SAME JS realm as the benchmark loop.    *
 * Loading agents.js inside a `vm` context (or jsdom's window) makes every      *
 * ESC_APPEARANCES[c] lookup cross a context boundary, which reverses the sign: *
 * the hoisted table then measures ~45% SLOWER. That is an artifact of the      *
 * sandbox, not of the browser, where the app runs in a single main world.      *
 * So the current implementation is extracted from js/agents.js as text and     *
 * evaluated in this realm, side by side with the previous one.                 */

/** The previous implementation, kept verbatim so the comparison is honest. */
function escOld(value) {
  if (value === null || value === undefined) return "";
  return String(value).replace(/[&<>"']/g, (c) => {
    const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return map[c];
  });
}

const from = agentsSrc.indexOf("const ESC_APPEARANCES");
const to = agentsSrc.indexOf("\n}", from);
if (from < 0 || to < 0) throw new Error("esc implementation not found in js/agents.js");
const currentSrc = agentsSrc
  .slice(from, to + 2)
  .replace("function escapeHtml(", "function escCurrent(");
const escCurrent = new Function(currentSrc + "\nreturn escCurrent;")();

// the real shipped function, from a sandboxed load — used for correctness only
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(agentsSrc, ctx);
const escShipped = ctx.window.AgentTrio.esc;

const CORPUS = [
  '<div class="a" data-x=\'b\'>&</div>',
  'Rahul & "Priya" <team> — 50% off',
  "plain text without entities",
  "a<b>c>d>e\"f'g&h",
];

// --- 1. output identity -----------------------------------------------------
let identical = true;
for (const input of CORPUS.concat([null, undefined, 0, 7, "", {}, []])) {
  const a = String(escOld(input)), b = String(escCurrent(input)), c = String(escShipped(input));
  if (a !== b || b !== c) { identical = false; console.log("  differs on:", JSON.stringify(input), a, "|", b, "|", c); }
}
console.log("esc() old vs new vs shipped byte-identical:", identical);

// --- 2. throughput ----------------------------------------------------------
const bench = (fn, input) => {
  const t0 = process.hrtime.bigint();
  let acc = 0;
  for (let i = 0; i < N; i++) acc += fn(input).length;
  if (!acc) throw new Error("unreachable");
  return Number(process.hrtime.bigint() - t0) / 1e6;
};

const best = { old: Infinity, new: Infinity };
for (let run = 1; run <= 3; run++) {
  // interleave the two so JIT/GC drift affects both sides equally
  const o = bench(escOld, CORPUS[0]);
  const n = bench(escCurrent, CORPUS[0]);
  best.old = Math.min(best.old, o);
  best.new = Math.min(best.new, n);
  console.log(`run ${run}: old ${o.toFixed(0)}ms  new ${n.toFixed(0)}ms  ${(100 * (1 - n / o)).toFixed(1)}% faster`);
}
console.log(`\nbest per ${N} calls: ${best.old.toFixed(0)}ms -> ${best.new.toFixed(0)}ms (${(100 * (1 - best.new / best.old)).toFixed(1)}% faster)`);
console.log("interpretation: a small constant-factor win on the app's most-called pure function;");
console.log("the real cost of a plan render is network + DOM, so treat this as hygiene, not a fix.");

// --- 3. checklist progress tick (needs jsdom) -------------------------------
let JSDOM = null;
try { JSDOM = require("jsdom").JSDOM; } catch (e) { /* optional */ }
if (!JSDOM) {
  console.log("\nchecklist tick: jsdom not installed — `npm i --no-save jsdom` to enable");
} else {
  const html = fs.readFileSync(path.join(REPO, "index.html"), "utf8").replace(/<script[^>]*><\/script>/g, "");
  const dom = new JSDOM(html, { runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window;
  w.fetch = async () => { throw new Error("no network in bench"); };
  w.scrollTo = () => {};
  w.Element.prototype.scrollIntoView = () => {};
  for (const f of ["js/agents.js", "js/ai.js", "js/app.js"]) {
    w.eval(fs.readFileSync(path.join(REPO, f), "utf8").replace(/^\s*"use strict";\s*/m, ""));
  }
  // 60 checkboxes: the realistic size of a generated checklist
  w.document.getElementById("checklistGroups").innerHTML = Array.from({ length: 60 }, (_, i) =>
    `<label class="check-item"><input type="checkbox" data-gidx="0" data-cidx="${i}" ${i % 2 ? "checked" : ""}><span>task ${i}</span></label>`
  ).join("");
  const SEL = "#checklistGroups input[type=checkbox]";
  // before: two full selector passes per tick (all items, then :checked)
  const oldTick = () => w.document.querySelectorAll(SEL).length + w.document.querySelectorAll(SEL + ":checked").length;
  // after: one pass, checked counted in the same loop (what updateProgress does now)
  const newTick = () => { const all = w.document.querySelectorAll(SEL); let c = 0; for (const b of all) if (b.checked) c++; return all.length + c; };
  const measure = (fn, iters) => { const t0 = process.hrtime.bigint(); for (let i = 0; i < iters; i++) fn(); return Number(process.hrtime.bigint() - t0) / 1e6 / iters; };
  measure(oldTick, 500); measure(newTick, 500); // warm up
  const o = measure(oldTick, 4000), n = measure(newTick, 4000);
  console.log(`\nchecklist progress tick over 60 items: ${o.toFixed(4)}ms (2 queries) -> ${n.toFixed(4)}ms (1 query) = ${(100 * (1 - n / o)).toFixed(1)}% less selector work`);
  w.close();
}
