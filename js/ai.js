/* ============================================================
   PLANORA — LiveAI connector
   ------------------------------------------------------------
   Real live AI with two providers, both usable from a static
   repo with NO server:

   1. "pollinations" (default) — Pollinations.ai text API.
      Free, keyless, no signup. Called straight from the browser.
   2. "gemini" — Google Gemini (gemini-2.5-flash) on the Google AI
      Studio FREE tier. The user pastes their own key; it is stored
      only in their browser (localStorage) and sent only to
      googleapis.com. Nothing is committed to the repo.

   Honesty rules:
   - If the API fails / is unreachable / returns junk, we fall
     back to the local template engine and LABEL it Demo Mode.
   - The Devil's Advocate quality checks always run locally on
     whatever plan exists (live or demo) — verification is real.
   ============================================================ */

const LiveAI = (function () {
  const POLLINATIONS_URL = "https://text.pollinations.ai/openai";
  const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models/";
  /* Dec 2026: gemini-2.5-flash is deprecated & routed elsewhere; free tiers
     are tiny (~20 req/day measured) and per-project. Try in order, fall
     through on quota/routing errors. */
  const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-flash-lite-latest", "gemini-3.1-flash-lite"];
  // Google API keys: classic "AIza…" AND the new AI Studio "AQ.…" format
  const GEMINI_KEY_HINT = /^(AIza[\w-]{20,}|AQ\.[\w-]{20,})$/;
  const TIMEOUT_MS = 60000;

  /* ---------- Prompt ---------- */
  function buildPrompt(ev) {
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

  /* ---------- Fetch helpers (shared timeout) ---------- */
  /* ApiError carries status + parsed Google quota info:
     { status, quota: { quotaId, quotaValue } | null } */
  async function postJSON(url, options) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      if (!res.ok) {
        let body = null;
        try { body = await res.json(); } catch (e) { /* no JSON body */ }
        const msg = String(body?.error?.message || "").slice(0, 180);
        const err = new Error("API responded " + res.status + (msg ? " — " + msg : ""));
        err.name = "ApiError";
        err.status = res.status;
        err.quota = (body?.error?.details || [])
          .flatMap((d) => d.violations || [])[0] || null; // google.rpc.QuotaFailure
        throw err;
      }
      return res.json();
    } catch (err) {
      if (err.name === "AbortError") { const e = new Error("Timed out after " + TIMEOUT_MS / 1000 + "s"); e.name = "TimeoutError"; throw e; }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchPollinations(ev) {
    const data = await postJSON(POLLINATIONS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      referrer: "planora-event-planner",
      body: JSON.stringify({
        model: "openai",
        messages: [{ role: "user", content: buildPrompt(ev) }],
        temperature: 0.6,
      }),
    });
    const text = data?.choices?.[0]?.message?.content;
    if (!text) throw new Error("Empty response from Pollinations");
    return { text, model: "pollinations/openai", usage: data?.usage || {} };
  }

  function isValidKey(k) {
    return !!k && GEMINI_KEY_HINT.test(k.trim());
  }

  async function fetchGemini(ev, apiKey) {
    if (!isValidKey(apiKey)) {
      throw new Error('Gemini key missing or malformed (AI Studio keys start with "AIza" or "AQ.")');
    }
    const body = JSON.stringify({
      contents: [{ parts: [{ text: buildPrompt(ev) }] }],
      generationConfig: { temperature: 0.6, responseMimeType: "application/json" },
    });
    let lastErr;
    for (const model of GEMINI_MODELS) {
      try {
        const data = await postJSON(GEMINI_BASE + model + ":generateContent?key=" + encodeURIComponent(apiKey.trim()), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
        });
        const parts = data?.candidates?.[0]?.content?.parts;
        const text = Array.isArray(parts) ? parts.map((p) => p.text || "").join("") : "";
        if (!text) { lastErr = new Error("Gemini (" + model + ") replied empty"); continue; }
        return { text, model, usage: data?.usageMetadata || {} };
      } catch (err) {
        lastErr = err;
        // Fall through to the next model on quota / deprecation-routing / access errors
        const retryOtherModel = err.name === "ApiError" && [403, 404, 429].includes(err.status);
        if (!retryOtherModel) throw err;
      }
    }
    throw lastErr || new Error("All Gemini models failed");
  }

  async function fetchDraft(ev, opts = {}) {
    if (opts.provider === "gemini") return fetchGemini(ev, opts.geminiKey);
    return fetchPollinations(ev);
  }

  /* ---------- Connectivity ping (small, fast, no plan needed) ---------- */
  async function ping(provider, geminiKey) {
    const t0 = Date.now();
    let text, usedModel;
    if (provider === "gemini") {
      if (!isValidKey(geminiKey)) {
        throw new Error('Gemini key missing or malformed (keys start with "AIza" or "AQ.")');
      }
      let lastErr;
      for (const model of GEMINI_MODELS) {
        try {
          const data = await postJSON(GEMINI_BASE + model + ":generateContent?key=" + encodeURIComponent(geminiKey.trim()), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: "Reply with exactly one word: OK" }] }],
              generationConfig: { temperature: 0, maxOutputTokens: 8 },
            }),
          });
          const parts = data?.candidates?.[0]?.content?.parts;
          text = Array.isArray(parts) ? parts.map((p) => p.text || "").join("") : "";
          if (!text) { lastErr = new Error("Gemini (" + model + ") replied empty"); continue; }
          usedModel = model;
          break;
        } catch (err) {
          lastErr = err;
          const tryNext = err.name === "ApiError" && [403, 404, 429].includes(err.status);
          if (!tryNext) throw err;
        }
      }
      if (!text) {
        if (lastErr?.quota) {
          const e = new Error("Quota exhausted: " + lastErr.quota.quotaId + " (limit " + lastErr.quota.quotaValue + " — resets midnight Pacific)");
          e.quota = lastErr.quota;
          throw e;
        }
        throw lastErr || new Error("All Gemini models failed");
      }
    } else {
      const data = await postJSON(POLLINATIONS_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        referrer: "planora-event-planner",
        body: JSON.stringify({
          model: "openai",
          messages: [{ role: "user", content: "Reply with exactly one word: OK" }],
          temperature: 0,
        }),
      });
      text = data?.choices?.[0]?.message?.content || "";
    }
    const ms = Date.now() - t0;
    if (!String(text).trim()) {
      return { ok: false, reachable: true, ms, sample: "API responded, but the reply was empty" };
    }
    return { ok: true, reachable: true, ms, model: usedModel || "pollinations/openai", sample: String(text).trim().slice(0, 40) };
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

  /* ---------- Time helpers (accept 24h "14:30" or "2:30 PM") ---------- */
  function normTime(t) {
    if (typeof t !== "string") return null;
    const s = t.trim();
    if (/all\s*day/i.test(s)) return "All Day";
    let m = s.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (m) return m[1].replace(/^0/, "") + ":" + m[2] + " " + m[3].toUpperCase();
    m = s.match(/^(\d{1,2}):(\d{2})$/);
    if (m) {
      let h = parseInt(m[1], 10) % 24, min = m[2];
      const period = h >= 12 ? "PM" : "AM";
      h = h % 12 || 12;
      return h + ":" + min + " " + period;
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

  /* ---------- Public: returns a plan draft or throws ---------- */
  async function draftPlan(eventData, opts = {}) {
    const { Mastermind } = window.AgentTrio;
    const { text, model, usage } = await fetchDraft(eventData, opts);
    const json = extractJSON(text);
    const schedule = normSchedule(json.schedule);
    const budget = normBudget(json.budget, eventData.budget);
    const checklist = normChecklist(json.checklist);
    if (!schedule || !budget || !checklist) {
      throw new Error("Live AI output was incomplete (schedule/budget/checklist failed validation)");
    }
    return {
      eventData,
      steps: Mastermind.breakTask(eventData), // Mastermind stays deterministic — honest
      schedule, budget, checklist,
      provider: opts.provider === "gemini" ? "gemini" : "pollinations",
      aiStats: { model, tokens: usage?.totalTokenCount ?? usage?.total_tokens ?? null },
    };
  }

  return { draftPlan, ping, extractJSON, normSchedule, normBudget, normChecklist, normTime, buildPrompt, VALID_CATS, GEMINI_KEY_HINT };
})();

if (typeof window !== "undefined") {
  window.LiveAI = LiveAI;
}
