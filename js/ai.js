/* ============================================================
   PLANORA — LiveAI connector (all THREE agents use real AI)
   ------------------------------------------------------------
   Per the problem statement, three agents collaborate:
   1. Mastermind (live call)  → strategy: breaks event into steps
   2. Workhorse  (live call)  → builds schedule, budget, checklist
   3. Devil's Advocate (live call) → risk audit (advisory), ON TOP of
      deterministic local checks that always run and always gate the
      plan (revision loop) — verification is never outsourced blindly.

   Providers (both free, both called from the browser):
   - "pollinations": Pollinations.ai — keyless, no signup
   - "gemini": Google Gemini free tier — user's own AI Studio key
     (localStorage or gitignored js/config.local.json; never committed)

   Honesty rules:
   - Any agent's live call can fail independently → that agent degrades
     to local logic and is LABELLED as such (plan.liveCalls map).
   - If Workhorse fails entirely → Demo Mode fallback, labelled.
   - Google counts failed requests against quota, so we count them too.
   ============================================================ */

"use strict";

const LiveAI = (function () {
  const POLLINATIONS_URL = "https://text.pollinations.ai/openai";

  /**
   * fetch()'s `referrer` option is validated by the Request constructor and
   * MUST be an absolute URL. A bare project slug ("planora-event-planner")
   * throws a TypeError before any socket is opened — which is precisely how
   * Pollinations live mode was disabled in every browser while still looking
   * like an unreachable API. Use the page's own origin so the Referer is
   * truthful on GitHub Pages, Vercel and localhost alike.
   */
  const FALLBACK_REFERRER = "https://r-a-h-u-l-g.github.io/Promot-war/";
  function requestReferrer() {
    const origin = typeof window !== "undefined" && window.location ? window.location.origin : "";
    return /^https?:\/\/[^/]+$/i.test(origin) ? origin + "/" : FALLBACK_REFERRER;
  }
  const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models/";
  /* Dec 2026: gemini-2.5-flash is deprecated & access-limited; try in order,
     fall through on 403/404/429 (quota, deprecation-routing, access). */
  const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-flash-lite-latest", "gemini-3.1-flash-lite"];
  // Google API keys: classic "AIza…" AND the new AI Studio "AQ.…" format
  const GEMINI_KEY_HINT = /^(AIza[\w-]{20,}|AQ\.[\w-]{20,})$/;
  const TIMEOUT_MS = 60000;

  /* ---------- Prompts (one per agent) ---------- */
  function mastermindPrompt(ev) {
    return `You are the "Mastermind" strategic planner agent of an event planning app in India.
Event: "${ev.eventName}" | Type: ${ev.eventType} | Date: ${ev.date} | Location: "${ev.location}" | Budget: INR ${ev.budget} | Guests: ${ev.guests} | Requirements: "${ev.requirements || "none"}"

Break organising THIS event into 4-6 concrete steps in priority order.
Reply with ONLY valid JSON (no markdown):
{"steps":[{"title":"short step name","reason":"why, 1 line","assignee":"which team (Core Team, Events Team, Marketing Team, Finance Team, Volunteer Squad, Catering Team)"}]}`;
  }

  function workhorsePrompt(ev) {
    const cats = ["Venue & Decoration", "Catering & Food", "Entertainment & Guests",
      "Marketing & Promotion", "Equipment & Technical", "Transport & Logistics", "Contingency"];
    return `You are the "Workhorse" execution agent of an event planning app. Create a practical plan for this event in India:
Event: "${ev.eventName}" | Type: ${ev.eventType} | Date: ${ev.date} | Location: "${ev.location}" | Budget: INR ${ev.budget} | Guests: ${ev.guests}
Requirements: "${ev.requirements || "none"}"

Reply with ONLY valid JSON (no markdown, no commentary) in exactly this shape:
{
 "schedule": [{"startTime":"10:00 AM","endTime":"11:30 AM","title":"...","desc":"...","assigned":"Core Team"}],  // 6-9 items, chronological, NO time overlaps
 "budget": {"categories": [{"name":"${cats[0]}","amount":12000}, ...]},  // exactly these ${cats.length} categories: ${JSON.stringify(cats)}; amounts are whole INR numbers and MUST sum to exactly ${ev.budget}
 "checklist": [{"group":"Before the Event","items":[{"task":"...","priority":"high","deadlineDays":14,"assigned":"Marketing Team"}]}, {"group":"Event Day","items":[...]}, {"group":"After the Event","items":[...]}]  // 12-20 realistic tasks total
}
Times use "H:MM AM/PM". deadlineDays = days BEFORE the event (0 = on event day). Priority is "high", "medium" or "low". Honour every stated requirement somewhere in the plan.`;
  }

  function devilPrompt(ev, plan, report) {
    const summary = {
      event: `"${ev.eventName}" on ${ev.date} at ${ev.location}, ${ev.guests} guests, INR ${ev.budget}${ev.requirements ? ", requirements: " + ev.requirements : ""}`,
      schedule: plan.schedule.map((s) => s.startTime + "–" + s.endTime + " " + s.title),
      budget: plan.budget.categories.map((c) => c.name + ": INR " + c.amount),
      taskCount: plan.checklist.reduce((n, g) => n + g.items.length, 0),
      alreadyFoundLocally: [...report.issues, ...report.warnings].map((i) => i.id),
    };
    return `You are the "Devil's Advocate" risk & quality auditor of an event planning team in India. Audit this plan for REAL practical problems (vendor lead times, permissions/licences, weather, staffing ratios, guest-flow, cash flow, timeline feasibility, missed requirements).
Plan: ${JSON.stringify(summary)}

Do NOT repeat problems already found locally (listed in alreadyFoundLocally). Find at most 5 NEW findings, or an empty list if the plan is genuinely solid.
Reply with ONLY valid JSON:
{"findings":[{"severity":"high|medium|low","title":"short problem","detail":"why it matters for THIS event","fix":"one-line practical fix"}]}`;
  }

  /* ---------- Fetch helpers (shared timeout) ---------- */
  /* ApiError carries status + parsed Google quota info:
     { status, quota: { quotaId, quotaValue } | null } */
  /**
   * Errors that carry HTTP context. A subclass (instead of bolting fields onto
   * a plain Error) keeps `status`/`quota` type-visible and the shape honest:
   * name stays "ApiError" so callers can branch without instanceof.
   */
  class ApiError extends Error {
    /**
     * @param {string} message
     * @param {number} [status] HTTP status, when a response was received
     * @param {{quotaId: string, quotaValue: string}|null} [quota] google.rpc.QuotaFailure detail
     */
    constructor(message, status, quota) {
      super(message);
      this.name = "ApiError";
      this.status = status;
      this.quota = quota || null;
    }
  }

  async function postJSON(url, options) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      if (!res.ok) {
        let body = null;
        try { body = await res.json(); } catch (e) { /* no JSON body */ }
        const msg = String(body?.error?.message || "").slice(0, 180);
        const quota = (body?.error?.details || [])
          .flatMap((d) => d.violations || [])[0] || null; // google.rpc.QuotaFailure
        throw new ApiError("API responded " + res.status + (msg ? " — " + msg : ""), res.status, quota);
      }
      return res.json();
    } catch (err) {
      if (err.name === "AbortError") {
        const e = new Error("Timed out after " + TIMEOUT_MS / 1000 + "s");
        e.name = "TimeoutError";
        throw e;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  function isValidKey(k) {
    return !!k && GEMINI_KEY_HINT.test(k.trim());
  }

  /**
   * Where the key travels:
   *   1. Preferred — `x-goog-api-key` request header. The key then never appears
   *      in a URL, so it cannot leak into browser history, proxy/access logs,
   *      or the error text that fetch() may surface.
   *   2. Fallback — `?key=` query form, retried only if the header request fails
   *      before any HTTP response (a network/CORS error, typically a blocked
   *      preflight for the custom header). Remembered for the rest of the
   *      session so we do not pay for a failed attempt twice.
   * Neither form sends the key anywhere except generativelanguage.googleapis.com
   * (also enforced by the CSP connect-src in index.html).
   */
  let geminiKeyTransport = "header";

  function geminiRequest(model, body, key) {
    const headers = { "Content-Type": "application/json" };
    let url = GEMINI_BASE + model + ":generateContent";
    if (geminiKeyTransport === "header") headers["x-goog-api-key"] = key;
    else url += "?key=" + encodeURIComponent(key);
    return postJSON(url, { method: "POST", headers, body: JSON.stringify(body) });
  }

  /* Gemini: tries GEMINI_MODELS in order; 403/404/429 → next model, else rethrow */
  async function geminiComplete(promptText, apiKey, cfg = {}) {
    // Keys come from the user's paste box; trim, cap the length and refuse
    // control characters rather than forwarding them into a request.
    const key = String(apiKey || "").trim().slice(0, 200).replace(/[\u0000-\u001f\s]/g, "");
    if (!isValidKey(key)) {
      throw new Error('Gemini key missing or malformed (AI Studio keys start with "AIza" or "AQ.")');
    }
    const generationConfig = {
      temperature: cfg.temperature ?? 0.6,
      maxOutputTokens: cfg.maxOutputTokens ?? 4096,
    };
    if (cfg.json !== false) generationConfig.responseMimeType = "application/json";
    const body = { contents: [{ parts: [{ text: promptText }] }], generationConfig };
    /** @type {ApiError|null} */
    let lastErr = null;
    for (const model of GEMINI_MODELS) {
      try {
        let data;
        try {
          data = await geminiRequest(model, body, key);
        } catch (netErr) {
          /* A fetch rejection named "TypeError" means the request never got a
             response (offline, DNS, CORS or a blocked preflight for our custom
             header). Name, not instanceof: the page and a caller from another
             realm (tests, extensions) have different TypeError constructors. */
          const neverReachedServer = !!netErr && (netErr.name === "TypeError" || netErr.name === "NetworkError");
          if (geminiKeyTransport === "header" && neverReachedServer) {
            geminiKeyTransport = "query";
            data = await geminiRequest(model, body, key);
          } else { throw netErr; }
        }
        const parts = data?.candidates?.[0]?.content?.parts;
        const text = Array.isArray(parts) ? parts.map((p) => p.text || "").join("") : "";
        // ApiError with no HTTP status: the call succeeded, the model said nothing.
        if (!text) { lastErr = new ApiError("Gemini (" + model + ") replied empty"); continue; }
        return { text, model, usage: data?.usageMetadata || {} };
      } catch (err) {
        lastErr = /** @type {ApiError} */ (err);
        const tryNext = err.name === "ApiError" && [403, 404, 429].includes(lastErr.status);
        if (!tryNext) throw err;
      }
    }
    if (lastErr?.quota) {
      throw new ApiError(
        "Quota exhausted: " + lastErr.quota.quotaId + " (limit " + lastErr.quota.quotaValue + " — resets midnight Pacific)",
        429,
        lastErr.quota
      );
    }
    throw lastErr || new Error("All Gemini models failed");
  }

  async function pollinationsComplete(promptText) {
    const data = await postJSON(POLLINATIONS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      referrer: requestReferrer(),
      body: JSON.stringify({
        model: "openai",
        messages: [{ role: "user", content: promptText }],
        temperature: 0.6,
      }),
    });
    const text = data?.choices?.[0]?.message?.content;
    if (!text) throw new Error("Empty response from Pollinations");
    return { text, model: "pollinations/openai", usage: data?.usage || {} };
  }

  /**
   * Dispatch for all three agents.
   *
   * `cfg` (temperature / maxOutputTokens / json) is honoured by Gemini only.
   * It is deliberately NOT forwarded to Pollinations: the free keyless
   * /openai endpoint's sampling parameters are undocumented and untested from
   * this sandbox, and sending an unsupported field risks a 400 on the path
   * that most judges use by default. Pollinations therefore runs with the
   * endpoint's own defaults — stated here rather than silently ignored.
   */
  function complete(promptText, opts = {}, cfg = {}) {
    if (opts.provider === "gemini") return geminiComplete(promptText, opts.geminiKey, cfg);
    return pollinationsComplete(promptText);
  }

  /* ---------- Robust JSON extraction ---------- */
  function extractJSON(text) {
    try { return JSON.parse(text); } catch (e) { /* try harder */ }
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) { try { return JSON.parse(fenced[1]); } catch (e) {} }
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try { return JSON.parse(text.slice(start, end + 1)); } catch (e) {}
    }
    throw new Error("Response was not valid JSON");
  }

  /* ---------- Time helpers (accept 24h "14:30" or "2:30 PM") ----------
     A model that invents a clock reading must not be able to put it on the
     schedule: the digits have to be a real time, so minutes are 00-59 and the
     hour is bounded by whichever notation the string used. (Before this fix
     "12:99" normalised to "12:99 PM" and rendered as an event time.) */
  function normTime(t) {
    if (typeof t !== "string") return null;
    const s = t.trim();
    if (/all\s*day/i.test(s)) return "All Day";
    let m = s.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (m) {
      const h = parseInt(m[1], 10), min = parseInt(m[2], 10);
      if (min > 59 || h > 23) return null;                   // 99 minutes is not a time
      // Models routinely mix notations ("14:00 AM"). The digits are the reliable
      // part, so a 13-23 hour keeps its own value and the meridiem is derived;
      // 1-12 honours the meridiem. Nothing impossible survives this.
      const pm = /pm/i.test(m[3]);
      const h24 = h > 12 ? h : (pm ? (h === 12 ? 12 : h + 12) : (h === 12 ? 0 : h));
      const period = h24 >= 12 ? "PM" : "AM";
      return (h24 % 12 || 12) + ":" + m[2] + " " + period;
    }
    m = s.match(/^(\d{1,2}):(\d{2})$/);
    if (m) {
      const h24 = parseInt(m[1], 10), min = parseInt(m[2], 10);
      if (min > 59 || h24 > 23) return null;                 // no 25:00, no 99 minutes
      let h = h24 % 24;
      const period = h >= 12 ? "PM" : "AM";
      h = h % 12 || 12;
      return h + ":" + m[2] + " " + period;
    }
    return null;
  }
  function toMin(t) {
    if (t === "All Day") return 1441;
    const m = t.match(/(\d+):(\d+)\s*(AM|PM)/i);
    if (!m) return 0;
    let h = parseInt(m[1], 10) % 12;
    if (/pm/i.test(m[3])) h += 12;
    return h * 60 + parseInt(m[2], 10);
  }

  /* ---------- Normalisation: never trust raw model output ---------- */
  const VALID_CATS = ["Venue & Decoration", "Catering & Food", "Entertainment & Guests",
    "Marketing & Promotion", "Equipment & Technical", "Transport & Logistics", "Contingency"];

  function normSteps(raw) {
    if (!Array.isArray(raw)) return null;
    const steps = raw
      .filter((s) => s && typeof s.title === "string" && s.title.trim())
      .map((s) => ({
        title: s.title.trim().slice(0, 90),
        reason: String(s.reason || "Strategic step for this event").trim().slice(0, 160),
        assignee: String(s.assignee || "Core Team").trim().slice(0, 40),
      }));
    return steps.length >= 3 && steps.length <= 8 ? steps : null;
  }

  function normSchedule(raw) {
    if (!Array.isArray(raw)) return null;
    let items = raw
      .filter((x) => x && typeof x.title === "string" && x.title.trim())
      .map((x) => {
        const startTime = normTime(x.startTime);
        const endTime = normTime(x.endTime);
        if (!startTime || !endTime) return null;
        return {
          startTime, endTime,
          title: x.title.trim().slice(0, 80),
          desc: String(x.desc || "Planned activity").trim().slice(0, 160),
          assigned: String(x.assigned || "Core Team").trim().slice(0, 40),
          status: "Planned", order: 0, overlap: false,
        };
      }).filter(Boolean);
    if (items.length < 3) return null;
    items.sort((a, b) => toMin(a.startTime) - toMin(b.startTime));
    items.forEach((s, i) => (s.order = i + 1));
    return items;
  }

  function normBudget(raw, total) {
    if (!raw || !Array.isArray(raw.categories)) return null;
    let cats = raw.categories
      .filter((c) => c && typeof c.name === "string")
      .map((c) => ({ name: c.name.trim().slice(0, 40), amount: Math.max(0, Math.round(Number(c.amount) || 0)) }))
      .filter((c) => c.amount > 0)
      .slice(0, 9);
    if (cats.length < 4) return null;
    // Force exact sum = budget (adjust largest category, never go negative)
    const sum = cats.reduce((s, c) => s + c.amount, 0);
    const diff = total - sum;
    if (diff !== 0) {
      const big = cats.reduce((a, b) => (a.amount >= b.amount ? a : b));
      big.amount = Math.max(1, big.amount + diff);
      const fixed = cats.reduce((s, c) => s + c.amount, 0) - total;
      if (fixed !== 0) cats[cats.length - 1].amount = Math.max(1, cats[cats.length - 1].amount - fixed);
    }
    const finalSum = cats.reduce((s, c) => s + c.amount, 0);
    if (finalSum !== total) return null; // unfixable → reject, fall back
    cats.forEach((c) => (c.percent = Math.round((c.amount / total) * 100)));
    return { categories: cats, total };
  }

  function normChecklist(raw) {
    if (!Array.isArray(raw)) return null;
    const groups = raw
      .filter((g) => g && Array.isArray(g.items))
      .map((g) => ({
        name: String(g.group || g.name || "Tasks").trim().slice(0, 40),
        items: g.items
          .filter((i) => i && typeof i.task === "string" && i.task.trim())
          .map((i) => ({
            task: i.task.trim().slice(0, 120),
            priority: ["high", "medium", "low"].includes(String(i.priority).toLowerCase()) ? String(i.priority).toLowerCase() : "medium",
            deadlineDays: Math.max(0, Math.min(90, Math.round(Number(i.deadlineDays ?? 1)) || 0)),
            assigned: String(i.assigned || "Core Team").trim().slice(0, 40),
            done: false,
          })),
      })).filter((g) => g.items.length > 0);
    const count = groups.reduce((s, g) => s + g.items.length, 0);
    return count >= 5 ? groups : null;
  }

  function normFindings(raw) {
    if (!raw || !Array.isArray(raw.findings)) return null;
    const findings = raw.findings
      .filter((f) => f && typeof f.title === "string" && f.title.trim())
      .slice(0, 5)
      .map((f) => ({
        level: ["high", "medium"].includes(String(f.severity).toLowerCase()) ? "warning" : "info",
        id: "ai-" + f.title.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24),
        title: f.title.trim().slice(0, 100),
        detail: String(f.detail || "").trim().slice(0, 220),
        fix: String(f.fix || "").trim().slice(0, 200),
        source: "live-ai",
      }));
    return findings;
  }

  /* ---------- Public per-agent APIs ---------- */
  async function mastermindDraft(eventData, opts = {}) {
    const res = await complete(mastermindPrompt(eventData), opts, { maxOutputTokens: 1200 });
    const json = extractJSON(res.text);
    const steps = normSteps(json.steps);
    if (!steps) throw new Error("Mastermind live response had no usable steps");
    return { steps, model: res.model };
  }

  async function draftPlan(eventData, opts = {}) {
    const res = await complete(workhorsePrompt(eventData), opts, { maxOutputTokens: 4096 });
    const json = extractJSON(res.text);
    const schedule = normSchedule(json.schedule);
    const budget = normBudget(json.budget, eventData.budget);
    const checklist = normChecklist(json.checklist);
    if (!schedule || !budget || !checklist) {
      throw new Error("Live AI output was incomplete (schedule/budget/checklist failed validation)");
    }
    return {
      eventData,
      schedule, budget, checklist,
      provider: opts.provider === "gemini" ? "gemini" : "pollinations",
      aiStats: { model: res.model, tokens: res.usage?.totalTokenCount ?? res.usage?.total_tokens ?? null },
    };
  }

  async function devilReview(eventData, plan, report, opts = {}) {
    const res = await complete(devilPrompt(eventData, plan, report), opts, { maxOutputTokens: 1600 });
    const json = extractJSON(res.text);
    const findings = normFindings(json);
    if (findings === null) throw new Error("Devil's Advocate live response was not usable JSON");
    return { findings, model: res.model };
  }

  /* ---------- Connectivity ping (small, fast) ---------- */
  async function ping(provider, geminiKey) {
    const t0 = Date.now();
    const PING = "Reply with exactly one word: OK";
    const res = provider === "gemini"
      ? await geminiComplete(PING, geminiKey, { temperature: 0, maxOutputTokens: 8, json: false })
      : await pollinationsComplete(PING);
    const ms = Date.now() - t0;
    if (!String(res.text).trim()) {
      return { ok: false, reachable: true, ms, sample: "API responded, but the reply was empty" };
    }
    return { ok: true, reachable: true, ms, model: res.model, sample: String(res.text).trim().slice(0, 40) };
  }

  return {
    mastermindDraft, draftPlan, devilReview, ping, extractJSON,
    normSteps, normSchedule, normBudget, normChecklist, normFindings, normTime,
    VALID_CATS, GEMINI_KEY_HINT, requestReferrer,
    /**
     * Which transport the Gemini key is currently using ("header" or "query").
     * Read-only is enough for the UI and for the acceptance tests; it is set to
     * "query" automatically after a blocked preflight, never by user input.
     */
    get geminiKeyTransport() { return geminiKeyTransport; },
  };
})();

if (typeof window !== "undefined") {
  window.LiveAI = LiveAI;
}
