/* ============================================================
   PLANORA — App UI Logic
   View switching (Home / Planner / Dashboard), form validation,
   animated agent workflow, dashboard rendering, editing,
   regenerate, export. Demo Mode — no live AI API.
   ============================================================ */

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const DONUT_COLORS = ["#6955E8", "#20A779", "#F2A64A", "#2E7CD6", "#E05252", "#8B7CF0", "#6B7280"];

let currentPlan = null;
let currentReport = null;

/* ---------- View switching ---------- */
function showView(name) {
  $("homeView").hidden = name !== "home";
  $("plannerView").hidden = name !== "planner";
  $("dashboardView").hidden = name !== "dashboard";
  window.scrollTo({ top: 0, behavior: "smooth" });
}
document.querySelectorAll("[data-nav]").forEach((el) => {
  el.addEventListener("click", (e) => {
    e.preventDefault();
    const target = el.dataset.nav;
    if (target === "home") showView("home");
    else if (target === "create") showView("planner");
    else if (target === "dashboard-link") showView(currentPlan ? "dashboard" : "planner");
    else if (target === "how") { showView("home"); setTimeout(() => $("howSection").scrollIntoView({ behavior: "smooth" }), 50); }
    else if (target === "features") { showView("home"); setTimeout(() => $("featuresSection").scrollIntoView({ behavior: "smooth" }), 50); }
  });
});

// Notification bell — simple demo feedback
$("notifBtn").addEventListener("click", () => {
  showToast(currentPlan ? "🔔 Your latest plan is ready in the Dashboard." : "🔔 No notifications yet. Create your first event plan!");
});

/* ---------- Date defaults ---------- */
(function initDate() {
  const input = $("eventDate");
  const today = new Date();
  input.min = today.toISOString().split("T")[0];
  const future = new Date(today); future.setDate(future.getDate() + 14);
  input.value = future.toISOString().split("T")[0];
})();

/* ---------- Agent status helpers ---------- */
function setStatus(agent, state, message) {
  const statusEl = $("status-" + agent);
  const msgEl = $("msg-" + agent);
  const cardEl = $("card-" + agent);
  const progressEl = $("progress-" + agent);
  const labels = { waiting: "Waiting", working: "Working", reviewing: "Reviewing", approved: "Approved ✓", issue: "Issue!" };
  const progress = { waiting: "0%", working: "55%", reviewing: "75%", approved: "100%", issue: "40%" };
  statusEl.textContent = labels[state] || state;
  statusEl.className = "status " + state;
  cardEl.classList.toggle("active", state === "working" || state === "reviewing");
  cardEl.classList.toggle("done", state === "approved");
  if (progressEl) progressEl.style.width = progress[state] || "0%";
  if (message) msgEl.textContent = message;
}

function log(agent, html) {
  const box = $("agentLog");
  const empty = box.querySelector(".log-empty");
  if (empty) empty.remove();
  const div = document.createElement("div");
  div.className = "log-entry " + agent;
  const names = { mastermind: "🧠 Mastermind", workhorse: "🛠️ Workhorse", devil: "😈 Devil's Advocate", system: "⚙️ System" };
  div.innerHTML = `<strong>${names[agent] || agent}:</strong> ${html}`;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

function showToast(text) {
  const t = $("toast");
  t.textContent = text;
  t.hidden = false;
  setTimeout(() => (t.hidden = true), 2600);
}

/* ---------- Form validation ---------- */
function readForm() {
  const data = {
    eventName: $("eventName").value.trim(),
    eventType: $("eventType").value,
    date: $("eventDate").value,
    location: $("eventLocation").value.trim(),
    budget: parseInt($("budget").value, 10),
    guests: parseInt($("guests").value, 10),
    requirements: $("requirements").value.trim(),
  };
  const errors = [];
  if (!data.eventName) errors.push("Please enter an event name.");
  if (!data.date) errors.push("Please pick an event date.");
  if (!data.location) errors.push("Please enter the event location.");
  if (!data.budget || data.budget < 1000) errors.push("Budget must be at least ₹1,000.");
  if (!data.guests || data.guests < 10 || data.guests > 10000) errors.push("Guests must be between 10 and 10,000.");
  return { data, errors };
}

/* ---------- Main workflow ---------- */
$("eventForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const { data, errors } = readForm();
  const errBox = $("formError");
  if (errors.length) {
    errBox.textContent = "⚠️ " + errors.join(" ");
    errBox.hidden = false;
    return;
  }
  errBox.hidden = true;
  await runWorkflow(data);
});

/* Shared generator — used by the animated workflow and Regenerate.
   Returns { plan, report, rounds, revisionLog } with plan.source labelled honestly. */
async function generatePlan(eventData, useLive) {
  if (!useLive) {
    const full = AgentTrio.runAgentWorkflow(eventData);
    full.plan.source = "demo";
    return full;
  }
  try {
    const draft = await LiveAI.draftPlan(eventData);
    const rev = AgentTrio.runRevisions(draft);
    rev.plan.source = "live";
    rev.revisionLog.unshift("Draft generated by live AI (Pollinations.ai — free keyless API); quality checks ran locally.");
    return rev;
  } catch (err) {
    const full = AgentTrio.runAgentWorkflow(eventData);
    full.plan.source = "demo-fallback";
    full.plan.fallbackReason = err.message;
    full.revisionLog.unshift(`Live AI call failed (${err.message}) — Demo Mode templates used instead.`);
    return full;
  }
}

async function runWorkflow(eventData) {
  const btn = $("generateBtn");
  const useLive = (document.querySelector('input[name="aiSource"]:checked') || {}).value === "live";
  btn.disabled = true;
  btn.querySelector(".btn-spinner").hidden = false;
  btn.querySelector(".btn-label").textContent = useLive ? "Live AI is drafting your plan…" : "Agents are working…";
  $("skeletonBox").hidden = false;
  $("agentLog").innerHTML = "";
  $("stepsBox").hidden = true;
  ["mastermind", "workhorse", "devil"].forEach((a) => setStatus(a, "waiting", "Ready when you are."));

  // 1) Mastermind — always local deterministic strategy (honest)
  setStatus("mastermind", "working", "Understanding requirements & setting priorities…");
  log("mastermind", `Received: <b>${eventData.eventName}</b> — ${AgentTrio.eventLabel(eventData.eventType)} at ${eventData.location}, ${eventData.guests} guests, budget ${AgentTrio.formatINR(eventData.budget)}.`);
  await wait(700);

  // 2) Workhorse — live API call or local templates
  setStatus("mastermind", "approved", useLive ? "Steps ready. Workhorse, call the live API!" : "Steps ready. Over to you, Workhorse!");
  setStatus("workhorse", "working", useLive ? "🌐 Connected to Pollinations.ai — drafting your plan…" : "Building schedule, budget & checklist…");
  if (useLive) log("workhorse", "Sending your event to the <b>free live AI API (Pollinations.ai)</b> from your browser — this can take 10–30 seconds…");
  const started = Date.now();
  const { plan, report, rounds, revisionLog } = await generatePlan(eventData, useLive);

  // 3) Narrate what actually happened
  if (plan.source === "live") {
    log("workhorse", `Live AI responded in <b>${Math.max(1, Math.round((Date.now() - started) / 1000))}s</b>. I validated & normalised: <b>${plan.schedule.length} activities</b>, <b>${plan.budget.categories.length} budget categories</b> (exact ₹ total), <b>${plan.checklist.reduce((s, g) => s + g.items.length, 0)} tasks</b>.`);
  } else if (plan.source === "demo-fallback") {
    log("system", `⚠️ Live AI unavailable (${plan.fallbackReason}). Fell back to <b>Demo Mode templates</b> — clearly labelled.`);
    log("workhorse", `Built locally instead: <b>${plan.schedule.length} activities</b>, <b>${plan.budget.categories.length} categories</b>, <b>${plan.checklist.reduce((s, g) => s + g.items.length, 0)} tasks</b>.`);
    showToast("⚠️ Live API unreachable — Demo Mode used (labelled)");
  } else {
    log("workhorse", `Creating schedule with <b>${plan.schedule.length} activities</b>…`);
    await wait(500);
    log("workhorse", `Splitting ${AgentTrio.formatINR(eventData.budget)} into <b>${plan.budget.categories.length} categories</b>…`);
    await wait(500);
    log("workhorse", `Checklist ready with <b>${plan.checklist.reduce((s, g) => s + g.items.length, 0)} tasks</b>. Handing over to Devil's Advocate.`);
  }
  $("stepsList").innerHTML = plan.steps.map((s) => `<li><b>${s.title}</b> — ${s.reason} <span class="assignee">→ ${s.assignee}</span></li>`).join("");
  $("stepsBox").hidden = false;
  setStatus("workhorse", "approved", "Draft complete. Please check it!");
  await wait(600);

  // 4) Devil's Advocate — real checks that ran on the real result
  currentPlan = plan; currentReport = report;
  setStatus("devil", "reviewing", "Reviewing for mistakes & risks…");
  const findings = [...report.issues, ...report.warnings];
  if (findings.length === 0) {
    log("devil", `I checked budget, overlaps, missing tasks, capacity & timelines — <b>no mistakes found!</b> ✅`);
  } else {
    findings.forEach((f) => log("devil", `${f.level === "error" ? "🚨" : "⚠️"} <b>${f.title}</b> — ${f.detail}`));
  }
  await wait(900);

  // Revision loop
  if (rounds > 0) {
    setStatus("devil", "issue", "Found issues! Sending back for revision…");
    setStatus("workhorse", "working", "Revising the plan…");
    log("system", `Devil's Advocate sent work back. Workhorse is revising (${rounds} round${rounds > 1 ? "s" : ""})…`);
    await wait(900);
    log("workhorse", `Revised! ${revisionLog.join(" • ")}`);
    setStatus("workhorse", "approved", "Revised. Ready for re-check!");
    setStatus("devil", "reviewing", "Re-checking the revised plan…");
    await wait(700);
    log("devil", report.passed ? `Re-check complete — <b>all serious errors resolved!</b> ✅` : `Some issues remain. See Quality Check tab.`);
  }

  setStatus("devil", "approved", report.passed ? "Plan approved! 🎉" : "Check complete — see report.");
  log("system", `🎉 Final plan ready! Opening your dashboard…`);
  $("skeletonBox").hidden = true;

  renderDashboard(plan, report, revisionLog);
  showView("dashboard");
  showToast("✅ Your checked plan is ready!");

  btn.disabled = false;
  btn.querySelector(".btn-spinner").hidden = true;
  btn.querySelector(".btn-label").textContent = "✦ Generate Event Plan →";
}

/* ---------- Dashboard rendering ---------- */
function renderDashboard(plan, report, revisionLog) {
  resetToOverview();
  renderSourceBanner(plan);
  const { eventData, schedule, budget, checklist } = plan;
  const dateStr = new Date(eventData.date + "T00:00:00").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const totalTasks = checklist.reduce((s, g) => s + g.items.length, 0);

  // Overview
  $("overviewGrid").innerHTML = [
    ["Event", `${eventData.eventName} (${AgentTrio.eventLabel(eventData.eventType)})`],
    ["Date & Location", `${dateStr} • ${eventData.location}`],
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
  renderQuality(report, revisionLog || []);
}

function renderSchedule(schedule) {
  const overlaps = schedule.filter((s) => s.overlap);
  $("overlapAlert").innerHTML = overlaps.length
    ? `<div class="alert-box error">🚨 <strong>${overlaps.length} overlapping activit${overlaps.length > 1 ? "ies" : "y"}</strong> detected — fix the schedule before the event.</div>`
    : "";
  $("scheduleList").innerHTML = schedule.map((s) => `
    <div class="timeline-item ${s.overlap ? "overlap" : ""}">
      <div class="timeline-dot">${s.order}</div>
      <div class="timeline-body">
        <div class="timeline-meta">
          <span class="timeline-time">${s.startTime} – ${s.endTime}</span>
          <span class="timeline-status ${s.overlap ? "conflict" : ""}">${s.overlap ? "⚠️ Overlap" : s.status}</span>
        </div>
        <strong contenteditable="true" spellcheck="false" title="Click to edit">${s.title}</strong>
        <p>${s.desc}</p>
        <div class="timeline-assignee">👥 Assigned: ${s.assigned}</div>
      </div>
    </div>`).join("");
}

function renderBudget(budget) {
  const sum = budget.categories.reduce((s, c) => s + c.amount, 0);
  const remaining = budget.total - sum;
  const exceeds = sum > budget.total;

  $("budgetAlert").innerHTML = exceeds
    ? `<div class="alert-box error">🚨 <strong>Budget exceeded!</strong> Estimated ${AgentTrio.formatINR(sum)} exceeds your ${AgentTrio.formatINR(budget.total)} by ${AgentTrio.formatINR(sum - budget.total)}. Edit amounts below to fit.</div>`
    : remaining > 0
    ? `<div class="alert-box warning">ℹ️ You have <strong>${AgentTrio.formatINR(remaining)}</strong> unallocated. Edit any amount below to use it.</div>`
    : "";

  $("budgetTable").innerHTML = budget.categories.map((c, i) => `
    <div class="budget-row">
      <span class="cat-name"><span class="dot" style="background:${DONUT_COLORS[i % DONUT_COLORS.length]}"></span>${c.name}</span>
      <input type="number" min="0" step="100" value="${c.amount}" data-cat="${i}" aria-label="${c.name} amount" />
      <span class="pct">${c.percent}%</span>
      <div class="budget-progress"><div style="width:${c.percent}%;background:${DONUT_COLORS[i % DONUT_COLORS.length]}"></div></div>
    </div>`).join("");

  $("budgetSummary").innerHTML = `
    <div class="row"><span>Allocated (estimated)</span><strong>${AgentTrio.formatINR(sum)}</strong></div>
    <div class="row"><span>Your budget</span><strong>${AgentTrio.formatINR(budget.total)}</strong></div>
    <div class="row"><span>Remaining balance</span><strong style="color:${remaining < 0 ? "var(--error)" : "var(--success)"}">${AgentTrio.formatINR(remaining)}</strong></div>
    <div class="row total"><span>Total estimated</span><span>${AgentTrio.formatINR(sum)}</span></div>`;

  drawDonut(budget.categories, sum);
  $("donutTotal").textContent = AgentTrio.formatINR(sum);

  // Editable amounts → re-validate live
  document.querySelectorAll("#budgetTable input").forEach((input) => {
    input.addEventListener("change", () => {
      const idx = parseInt(input.dataset.cat, 10);
      const newAmount = Math.max(0, parseInt(input.value, 10) || 0);
      currentPlan.budget.categories[idx].amount = newAmount;
      const newSum = currentPlan.budget.categories.reduce((s, c) => s + c.amount, 0);
      currentPlan.budget.categories[idx].percent = Math.round((newAmount / newSum) * 100);
      const fresh = AgentTrio.DevilsAdvocate.checkPlan(currentPlan, currentPlan.eventData);
      currentReport = fresh;
      renderBudget(currentPlan.budget);
      renderQuality(fresh, []);
      showToast("💰 Budget updated — quality checks re-ran.");
    });
  });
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
      stroke-width="${stroke}" stroke-dasharray="${dash} ${C - dash}" stroke-dashoffset="${-offset}"
      transform="rotate(-90 ${cx} ${cy})"><title>${c.name}: ${AgentTrio.formatINR(c.amount)}</title></circle>`;
    offset += dash;
  });
  svg.innerHTML = html;
}

function renderChecklist(checklist) {
  const eventDate = new Date(currentPlan.eventData.date + "T00:00:00");
  $("checklistGroups").innerHTML = checklist.map((group) => `
    <div class="check-group">
      <h4>${group.name}</h4>
      ${group.items.map((item, idx) => {
        const deadline = new Date(eventDate); deadline.setDate(deadline.getDate() - item.deadlineDays);
        const dStr = deadline.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
        return `
        <label class="check-item">
          <input type="checkbox" data-group="${group.name}" data-idx="${idx}" ${item.done ? "checked" : ""} />
          <span class="task-name">${item.task}</span>
          <span class="check-meta">
            <span class="priority ${item.priority}">${item.priority}</span>
            <span class="check-tag">📅 ${dStr}</span>
            <span class="check-tag">👥 ${item.assigned}</span>
          </span>
        </label>`;
      }).join("")}
    </div>`).join("");

  const boxes = document.querySelectorAll("#checklistGroups input[type=checkbox]");
  function updateProgress() {
    const checked = document.querySelectorAll("#checklistGroups input:checked").length;
    const pct = boxes.length ? Math.round((checked / boxes.length) * 100) : 0;
    $("checkProgress").style.width = pct + "%";
    $("checkProgressText").textContent = `${pct}% done (${checked}/${boxes.length})`;
    boxes.forEach((b) => b.closest(".check-item").classList.toggle("done", b.checked));
  }
  boxes.forEach((b) => b.addEventListener("change", updateProgress));
  updateProgress();
}

function renderQuality(report, revisionLog) {
  const all = [...report.issues, ...report.warnings];
  if (all.length === 0) {
    $("riskReport").innerHTML = `<div class="risk-item ok"><strong>✅ All checks passed!</strong> Budget, schedule, checklist, capacity and requirements were all verified. This plan is ready to use.</div>`;
  } else {
    $("riskReport").innerHTML = all.map((r) => `
      <div class="risk-item ${r.level === "error" ? "error" : "warning"}">
        <strong>${r.level === "error" ? "🚨" : "⚠️"} ${r.title}</strong>
        <div>${r.detail}</div>
        ${r.fix ? `<span class="fix">${r.fix}</span>` : ""}
      </div>`).join("") +
      (report.passed
        ? `<div class="risk-item ok"><strong>✅ After revision, all serious errors are resolved.</strong> Remaining items are warnings to keep in mind.</div>`
        : `<div class="risk-item error"><strong>🚨 Some errors could not be auto-fixed.</strong> Please adjust your inputs and regenerate.</div>`);
  }
  $("revisionLog").innerHTML = revisionLog.length
    ? `<h4>🔄 Revision History</h4><ul>${revisionLog.map((r) => `<li>${r}</li>`).join("")}</ul>`
    : `<h4>🔄 Revision History</h4><p style="color:var(--body)">No revisions needed — the first draft passed all checks.</p>`;
}

/* ---------- Sidebar tab switching ---------- */
const PANELS = ["overview", "schedule", "budget", "checklist", "quality"];
document.querySelectorAll(".side-item").forEach((item) => {
  item.addEventListener("click", () => {
    document.querySelectorAll(".side-item").forEach((t) => t.classList.remove("active"));
    item.classList.add("active");
    PANELS.forEach((name) => {
      const panel = $("panel-" + name);
      if (panel) panel.hidden = name !== item.dataset.tab;
    });
  });
});

// When a fresh plan is rendered, return the sidebar to Overview
function resetToOverview() {
  document.querySelectorAll(".side-item").forEach((t) => t.classList.toggle("active", t.dataset.tab === "overview"));
  PANELS.forEach((name) => {
    const panel = $("panel-" + name);
    if (panel) panel.hidden = name !== "overview";
  });
}

/* ---------- Dashboard actions ---------- */
const regenBtn = $("regenerateBtn");
regenBtn.addEventListener("click", async () => {
  if (!currentPlan) return;
  const useLive = (document.querySelector('input[name="aiSource"]:checked') || {}).value === "live";
  regenBtn.disabled = true;
  const original = regenBtn.textContent;
  regenBtn.textContent = useLive ? "⏳ Live AI redrafting…" : "⏳ Regenerating…";
  const { plan, report, revisionLog } = await generatePlan(currentPlan.eventData, useLive);
  currentPlan = plan; currentReport = report;
  renderDashboard(plan, report, revisionLog);
  regenBtn.disabled = false;
  regenBtn.textContent = original;
  const srcLabel = { live: "🌐 live AI", demo: "🧪 Demo Mode", "demo-fallback": "🧪 Demo Mode (live API failed)" };
  showToast(`↺ Plan regenerated via ${srcLabel[plan.source]}`);
});

/* ---------- Honest source banner ---------- */
function renderSourceBanner(plan) {
  const dash = $("bannerDash");
  if (!dash) return;
  if (plan.source === "live") {
    dash.className = "demo-banner live";
    dash.innerHTML = "<strong>🌐 Live AI Mode</strong> — This plan's draft was generated by the <b>Pollinations.ai free API</b> (called from your browser, no key). The Devil's Advocate quality checks <b>actually ran locally</b> on the result. Nothing here is a template.";
  } else if (plan.source === "demo-fallback") {
    dash.className = "demo-banner warn";
    dash.innerHTML = `<strong>🧪 Demo Mode (fallback)</strong> — The live API was unreachable (<i>${plan.fallbackReason || "network error"}</i>), so this plan was generated from <b>local templates</b>. We won't pretend it came from a live model. Quality checks ran locally as usual.`;
  } else {
    dash.className = "demo-banner";
    dash.innerHTML = "<strong>🧪 Demo Mode</strong> — Sample-generated plan (local templates, no live AI API used). Quality checks below actually ran on this plan — we never claim verification that didn't happen.";
  }
}

document.querySelectorAll('input[name="aiSource"]').forEach((radio) => {
  radio.addEventListener("change", () => {
    const b = $("bannerPlanner");
    if (radio.value === "live" && radio.checked) {
      b.className = "demo-banner live";
      b.innerHTML = "<strong>🌐 Live AI selected</strong> — Your event details (only the form fields) are sent to the free Pollinations.ai API from your browser. If it's unreachable, Planora automatically falls back to Demo Mode and labels it clearly.";
    } else if (radio.value === "demo" && radio.checked) {
      b.className = "demo-banner";
      b.innerHTML = "<strong>🧪 Demo Mode selected</strong> — No external API is contacted. Plans are generated locally in your browser using smart templates, and labelled as sample output.";
    }
  });
});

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
  const srcLine = currentPlan.source === "live"
    ? "Source: Live AI draft (Pollinations.ai free API), validated locally; quality checks ran locally."
    : currentPlan.source === "demo-fallback"
    ? "Source: Demo Mode templates (live API was unreachable — labelled, not from a live model)."
    : "Source: Demo Mode templates (no live AI API used).";
  const dateStr = new Date(eventData.date + "T00:00:00").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const sum = budget.categories.reduce((s, c) => s + c.amount, 0);
  const sched = schedule.map((s) => `  ${s.startTime}–${s.endTime} | ${s.title} | ${s.desc} | ${s.assigned}`).join("\n");
  const bud = budget.categories.map((c) => `  ${c.name}: ${AgentTrio.formatINR(c.amount)} (${c.percent}%)`).join("\n");
  const checks = checklist.map((g) => `  ${g.name}\n` + g.items.map((i) => `    [${i.done ? "x" : " "}] ${i.task} (${i.priority}, ${i.assigned})`).join("\n")).join("\n");
  const risks = [...currentReport.issues, ...currentReport.warnings].map((r) => `  ${r.level === "error" ? "🚨" : "⚠️"} ${r.title} — ${r.detail}`).join("\n") || "  ✅ All checks passed.";
  return `PLANORA — THE AGENT TRIO
${"=".repeat(44)}
${srcLine}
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
${risks}

---
Generated by Planora — The Agent Trio (Demo Mode, sample-generated locally)`;
}
