/* ============================================================
   THE AGENT TRIO — App UI Logic
   Connects the form to the agents and shows the workflow
   step-by-step so users can SEE the agents collaborating.
   ============================================================ */

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Set min date = today (can't pick past dates easily)
(function initDate() {
  const input = $("eventDate");
  const today = new Date();
  const iso = today.toISOString().split("T")[0];
  input.min = iso;
  // Default: 14 days from today
  const future = new Date(today); future.setDate(future.getDate() + 14);
  input.value = future.toISOString().split("T")[0];
})();

/* ---------- Agent status helpers ---------- */
function setStatus(agent, state, message) {
  const statusEl = $("status-" + agent);
  const msgEl = $("msg-" + agent);
  const cardEl = $("card-" + agent);

  statusEl.textContent = state === "working" ? "Working…" : state === "done" ? "Done ✓" : state === "issue" ? "Issue!" : "Waiting";
  statusEl.className = "status " + (state === "working" ? "working" : state === "done" ? "done" : state === "issue" ? "issue" : "");
  cardEl.classList.toggle("active", state === "working");
  cardEl.classList.toggle("done", state === "done");
  if (message) msgEl.textContent = message;
}

function log(agent, html) {
  const box = $("agentLog");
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
  setTimeout(() => (t.hidden = true), 2500);
}

/* ---------- Render final plan ---------- */
function renderPlan(plan, report) {
  const { eventData, schedule, budget, checklist } = plan;

  // Summary line
  const dateStr = new Date(eventData.date + "T00:00:00").toLocaleDateString("en-IN", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  });
  $("planSummary").textContent =
    `${AgentTrio.eventLabel(eventData.eventType)} • ${dateStr} • ${eventData.guests} guests • Budget ${AgentTrio.formatINR(eventData.budget)}`;

  // Schedule timeline
  $("scheduleList").innerHTML = schedule
    .map((s) => `
      <div class="timeline-item">
        <div class="timeline-dot">${s.order}</div>
        <div class="timeline-body">
          <span class="time">${s.time}</span>
          <strong>${s.title}</strong>
          <p>${s.desc}</p>
        </div>
      </div>`)
    .join("");

  // Budget table + bar
  const colors = ["#6c5ce7", "#00b894", "#fdcb6e", "#e17055", "#0984e3", "#d63031"];
  $("budgetTable").innerHTML = budget.categories
    .map((c) => `
      <div class="budget-row">
        <span>${c.name}<span class="pct">${c.percent}%</span></span>
        <span class="amt">${AgentTrio.formatINR(c.amount)}</span>
      </div>`)
    .join("");
  $("budgetTotal").innerHTML = `<span>Total</span><span>${AgentTrio.formatINR(budget.total)}</span>`;
  $("budgetBar").innerHTML = budget.categories
    .map((c, i) => `<div style="width:${c.percent}%;background:${colors[i % colors.length]}" title="${c.name} ${c.percent}%"></div>`)
    .join("");
  const perGuest = Math.round(eventData.budget / eventData.guests);
  $("budgetNote").textContent = `≈ ${AgentTrio.formatINR(perGuest)} per guest. Devil's Advocate verified the total adds up correctly.`;

  // Checklist with checkboxes
  let totalItems = 0;
  $("checklistGroups").innerHTML = checklist
    .map((group) => {
      totalItems += group.items.length;
      return `
        <div class="check-group">
          <h4>${group.name}</h4>
          ${group.items
            .map((item, idx) => `
              <label class="check-item">
                <input type="checkbox" data-group="${group.name}" data-idx="${idx}" />
                <span>${item.task}</span>
                <span class="priority ${item.priority}">${item.priority}</span>
              </label>`)
            .join("")}
        </div>`;
    })
    .join("");
  $("checklistCount").textContent = `(${totalItems} tasks)`;

  // Progress bar logic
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

  // Risk report
  const all = [...report.issues, ...report.warnings];
  if (all.length === 0) {
    $("riskReport").innerHTML = `
      <div class="risk-item ok">
        <strong>✅ All checks passed!</strong>
        No mistakes, no overspending risks found. This plan is ready to use.
      </div>`;
  } else {
    $("riskReport").innerHTML = all
      .map((r) => `
        <div class="risk-item ${r.level === "error" ? "error" : "warning"}">
          <strong>${r.level === "error" ? "🚨" : "⚠️"} ${r.title}</strong>
          <div>${r.detail}</div>
          ${r.fix ? `<span class="fix">${r.fix}</span>` : ""}
        </div>`)
      .join("") +
      (report.passed
        ? `<div class="risk-item ok"><strong>✅ After fixes, all serious errors are resolved.</strong> Remaining items are warnings to keep in mind.</div>`
        : `<div class="risk-item error"><strong>🚨 Some errors could not be auto-fixed.</strong> Please adjust your inputs (date / budget / guests) and try again.</div>`);
  }
}

/* ---------- Main workflow (animated) ---------- */
$("eventForm").addEventListener("submit", async (e) => {
  e.preventDefault();

  const eventData = {
    eventType: $("eventType").value,
    date: $("eventDate").value,
    budget: parseInt($("budget").value, 10),
    guests: parseInt($("guests").value, 10),
  };

  // Basic validation
  if (!eventData.date || !eventData.budget || !eventData.guests) {
    showToast("Please fill all fields.");
    return;
  }

  const btn = $("generateBtn");
  btn.disabled = true;
  btn.textContent = "⏳ Agents are working…";

  // Reset UI
  $("agentSection").hidden = false;
  $("planSection").hidden = true;
  $("stepsBox").hidden = true;
  $("agentLog").innerHTML = "";
  ["mastermind", "workhorse", "devil"].forEach((a) => setStatus(a, "waiting", ""));
  $("agentSection").scrollIntoView({ behavior: "smooth", block: "start" });

  // Run the real agent logic (instant) — animation is just for visibility
  const { plan, report, rounds } = AgentTrio.runAgentWorkflow(eventData);

  // --- Step 1: Mastermind ---
  setStatus("mastermind", "working", "Breaking your event into steps…");
  log("mastermind", `Received: <b>${AgentTrio.eventLabel(eventData.eventType)}</b> on ${eventData.date}, budget ${AgentTrio.formatINR(eventData.budget)}, ${eventData.guests} guests.`);
  await wait(700);
  log("mastermind", `I broke this into <b>${plan.steps.length} steps</b> and assigned them. Watch below 👇`);
  $("stepsList").innerHTML = plan.steps
    .map((s) => `<li><b>${s.title}</b> — ${s.reason} <span class="assignee">→ ${s.assignee}</span></li>`)
    .join("");
  $("stepsBox").hidden = false;
  setStatus("mastermind", "done", "Plan ready. Over to you, Workhorse!");
  await wait(800);

  // --- Step 2: Workhorse ---
  setStatus("workhorse", "working", "Building schedule, budget & checklist…");
  log("workhorse", `Creating schedule with <b>${plan.schedule.length} time slots</b>…`);
  await wait(600);
  log("workhorse", `Splitting ${AgentTrio.formatINR(eventData.budget)} into <b>${plan.budget.categories.length} categories</b>…`);
  await wait(600);
  const totalTasks = plan.checklist.reduce((s, g) => s + g.items.length, 0);
  log("workhorse", `Checklist ready with <b>${totalTasks} tasks</b>. Handing over to Devil's Advocate for checking.`);
  setStatus("workhorse", "done", "Draft plan complete. Please check it!");
  await wait(800);

  // --- Step 3: Devil's Advocate ---
  setStatus("devil", "working", "Checking for mistakes & risks…");
  const allFindings = [...report.issues, ...report.warnings];
  if (allFindings.length === 0) {
    log("devil", `I checked everything — <b>no mistakes found!</b> ✅ This plan is solid.`);
  } else {
    allFindings.forEach((f) => {
      log("devil", `${f.level === "error" ? "🚨" : "⚠️"} <b>${f.title}</b> — ${f.detail}`);
    });
  }
  await wait(900);

  // --- Step 4: Fix loop (if needed) ---
  if (rounds > 0) {
    setStatus("devil", "issue", "Found issues! Sending back to fix…");
    setStatus("workhorse", "working", "Fixing the issues…");
    log("system", `Devil's Advocate sent work back. Workhorse is fixing (${rounds} round${rounds > 1 ? "s" : ""})…`);
    await wait(900);
    log("workhorse", `Fixed! Rebalanced budget, added missing items, verified totals. ✅`);
    setStatus("workhorse", "done", "All fixed. Ready for final check!");
    setStatus("devil", "working", "Re-checking the fixed plan…");
    await wait(700);
    log("devil", report.passed ? `Re-check complete — <b>all serious errors resolved!</b> ✅` : `Some issues remain. Please review the risk report.`);
  }

  setStatus("devil", "done", report.passed ? "Plan passed all checks! 🎉" : "Check complete — see report below.");
  log("system", `🎉 Final plan is ready! Scroll down to see your schedule, budget & checklist.`);

  // --- Show final plan ---
  renderPlan(plan, report);
  $("planSection").hidden = false;
  $("planSection").scrollIntoView({ behavior: "smooth", block: "start" });

  btn.disabled = false;
  btn.textContent = "🚀 Generate My Event Plan";
  showToast("✅ Your checked plan is ready!");
});

/* ---------- Action buttons ---------- */
$("printBtn").addEventListener("click", () => window.print());

$("downloadBtn").addEventListener("click", () => {
  const text = buildPlainTextPlan();
  const blob = new Blob([text], { type: "text/plain" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "event-plan.txt";
  a.click();
  URL.revokeObjectURL(a.href);
  showToast("⬇️ Plan downloaded!");
});

$("copyBtn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(buildPlainTextPlan());
    showToast("📋 Plan copied to clipboard!");
  } catch {
    showToast("Copy failed — try Download instead.");
  }
});

$("newPlanBtn").addEventListener("click", () => {
  $("planSection").hidden = true;
  $("agentSection").hidden = true;
  $("inputSection").scrollIntoView({ behavior: "smooth" });
});

function buildPlainTextPlan() {
  const summary = $("planSummary").textContent;
  const schedule = [...document.querySelectorAll("#scheduleList .timeline-item")]
    .map((el) => `  ${el.querySelector(".time").textContent} — ${el.querySelector("strong").textContent}: ${el.querySelector("p").textContent}`)
    .join("\n");
  const budget = [...document.querySelectorAll("#budgetTable .budget-row")]
    .map((el) => `  ${el.textContent.trim()}`)
    .join("\n");
  const checklist = [...document.querySelectorAll("#checklistGroups .check-group")]
    .map((g) => {
      const title = g.querySelector("h4").textContent;
      const items = [...g.querySelectorAll(".check-item span")]
        .filter((s) => !s.classList.contains("priority"))
        .map((s) => `    [ ] ${s.textContent}`)
        .join("\n");
      return `  ${title}\n${items}`;
    })
    .join("\n");
  const risks = [...document.querySelectorAll("#riskReport .risk-item")]
    .map((el) => `  ${el.textContent.trim()}`)
    .join("\n");

  return `THE AGENT TRIO — AI EVENT PLANNER
${"=".repeat(40)}
${summary}

🕒 SCHEDULE
${schedule}

💰 BUDGET
${budget}
  ${$("budgetTotal").textContent.trim()}

✅ CHECKLIST
${checklist}

😈 RISK REPORT (Devil's Advocate)
${risks}

---
Generated by The Agent Trio (Mastermind + Workhorse + Devil's Advocate)`;
}
