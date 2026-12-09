/*
 * Loopback stand-in for the two live AI endpoints (Pollinations /openai and
 * Gemini generateContent).
 *
 * WHY THIS EXISTS
 *   text.pollinations.ai and generativelanguage.googleapis.com are unreachable
 *   from CI and from this sandbox, so the live agent path could never be
 *   exercised end-to-end there. A previous in-test double returned a fabricated
 *   `{ ok: true, json() }` object and ignored the fetch options entirely — which
 *   is exactly how a malformed `referrer` option survived for weeks: nothing
 *   ever constructed a real Request, so nothing ever rejected it.
 *
 * WHAT IS REAL HERE
 *   A genuine HTTP server on 127.0.0.1. The app calls the global fetch() with its
 *   own url/method/headers/body/referrer/signal; undici validates the Request,
 *   opens a socket, sends the request (including the Referer header, which the
 *   stub records) and parses a real Response. Only the endpoint HOST is
 *   rewritten to loopback, so the code under test — request construction, prompt
 *   building, JSON extraction, schedule/budget/checklist validation, source
 *   labelling and fallback behaviour — runs exactly as shipped.
 *
 * WHAT IS NOT REAL
 *   The model. Answers are fixed fixtures, so this proves the plumbing, not the
 *   quality of any particular model's output. Never describe a run through this
 *   stub as a live model call.
 */
"use strict";

const http = require("http");

/* Accepted plan shapes for the current app (js/ai.js validators). */
const goodDraft = {
  schedule: Array.from({ length: 6 }, (_, i) => ({ startTime: (9 + i) + ":00 AM", endTime: (10 + i) + ":00 AM", title: "Activity " + (i + 1), desc: "d", assigned: "Core Team" })),
  budget: { categories: ["Venue & Decoration", "Catering & Food", "Entertainment & Guests", "Marketing & Promotion", "Equipment & Technical", "Transport & Logistics", "Contingency"].map((n, i) => ({ name: n, amount: i === 0 ? 8000 : 7000 })) },
  checklist: [
    { group: "Before the Event", items: [{ task: "Book venue & confirm date", priority: "high", deadlineDays: 21, assigned: "Core Team" }, { task: "Confirm caterer & finalize menu", priority: "high", deadlineDays: 14, assigned: "Catering Team" }] },
    { group: "Event Day", items: [{ task: "Setup 6AM", priority: "medium", deadlineDays: 0, assigned: "Events Team" }, { task: "Registration desk", priority: "high", deadlineDays: 0, assigned: "Volunteers" }] },
    { group: "After the Event", items: [{ task: "Thank-you notes", priority: "low", deadlineDays: 3, assigned: "Core Team" }] },
  ],
};
const stepsDraft = { steps: Array.from({ length: 5 }, (_, i) => ({ title: "Live step " + (i + 1), reason: "because", assignee: "Core Team" })) };
const auditDraft = { findings: [{ severity: "medium", title: "Noise permission for evening music", detail: "Local police NOC needed", fix: "Apply 2 weeks ahead" }] };

/** Route a prompt to the fixture the corresponding agent expects. */
function textFor(prompt) {
  if (/exactly one word/i.test(prompt)) return "OK";                       // connectivity ping
  if (prompt.indexOf('You are the "Mastermind"') === 0) return JSON.stringify(stepsDraft);
  if (prompt.indexOf('You are the "Workhorse"') === 0) return JSON.stringify(goodDraft);
  if (prompt.indexOf('You are the "Devil') === 0) return JSON.stringify(auditDraft);
  return JSON.stringify({});
}

/** Pull the prompt out of whichever request shape arrived, and answer it. */
function handle(req, res, seen) {
  let raw = "";
  req.on("data", (chunk) => { raw += chunk; });
  req.on("end", () => {
    const isGemini = req.url.includes(":generateContent");
    let text;
    try {
      const body = JSON.parse(raw);
      text = textFor(isGemini ? body.contents[0].parts[0].text : body.messages[0].content);
    } catch (e) {
      seen.push({ url: req.url, bad: e.message });
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "stub could not parse the request body: " + e.message } }));
      return;
    }
    seen.push({
      url: req.url,
      method: req.method,
      referer: req.headers.referer || null,
      apiKeyHeader: req.headers["x-goog-api-key"] || null,
      queryKey: (req.url.match(/[?&]key=([^&]+)/) || [])[1] || null,
      bytes: raw.length,
    });
    // Both transports answer with their own documented envelope, not a shared one.
    const payload = isGemini
      ? { candidates: [{ content: { parts: [{ text }] } }], usageMetadata: { totalTokenCount: 424 } }
      : { choices: [{ message: { content: text } }], usage: { total_tokens: 424 } };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(payload));
  });
}

function startLiveStub() {
  const seen = [];
  const server = http.createServer((req, res) => handle(req, res, seen));
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const base = "http://127.0.0.1:" + server.address().port;
      resolve({
        base,
        seen,
        server,
        close: () => new Promise((done) => server.close(done)),
        /**
         * window.fetch replacement: rewrites the endpoint host to loopback and
         * hands everything else to the real fetch, translating the jsdom-realm
         * AbortSignal into a Node one (undici rejects cross-realm instances).
         */
        fetch: async (url, opts = {}) => {
          const u = String(url)
            .replace("https://text.pollinations.ai", base)
            .replace("https://generativelanguage.googleapis.com", base);
          const init = { ...opts };
          delete init.signal;
          if (opts && opts.signal) {
            const ctrl = new AbortController();
            if (opts.signal.aborted) ctrl.abort();
            else opts.signal.addEventListener("abort", () => ctrl.abort());
            init.signal = ctrl.signal;
          }
          return fetch(u, init);
        },
      });
    });
  });
}

module.exports = { startLiveStub, goodDraft, stepsDraft, auditDraft, textFor };
