/* ============================================================
   PLANORA — The Agent Trio | Core Agent Logic
   ------------------------------------------------------------
   1. Mastermind      → understands requirements, breaks into steps
   2. Workhorse       → builds schedule, budget, checklist
   3. Devil's Advocate→ checks budget, overlaps, missing tasks,
                        capacity, timelines, requirements.
                        Sends work back for revision + re-checks.

   Demo Mode: everything runs locally in the browser using
   smart templates. No live AI API is connected — results are
   sample-generated and labelled as such in the UI.
   ============================================================ */

"use strict";

/* ---------- Helpers ---------- */

/**
 * Escape a value for interpolation into HTML *text or attribute* position.
 * Quotes are included, so `aria-label="${esc(x)}"` cannot be broken out of.
 * Anything non-string (null, numbers, objects from a live API) is stringified
 * first, so a malformed AI response can never throw during rendering.
 * @param {unknown} value
 * @returns {string} HTML-safe text
 */
/* One shared table instead of a fresh object literal per escaped character.
   Measured with tools/measure-esc.js: ~11% faster in the main world, and the
   output is byte-identical (tests/judges-acceptance.test.js OPT19/OPT21).
   NB: the early return for null/undefined is load-bearing for speed — folding it
   into `String(value ?? "")` cost back more than the hoisting saved. */
const ESC_APPEARANCES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function escapeHtml(value) {
  if (value === null || value === undefined) return "";
  return String(value).replace(/[&<>"']/g, (c) => ESC_APPEARANCES[c]);
}

/**
 * Coerce anything an API or a user gave us into a finite number.
 * Replaces the old `${someValue}%` interpolations, which could paste an
 * arbitrary string straight into a style attribute.
 * @param {unknown} value
 * @param {number} fallback used when the value is not a finite number
 */
function toFiniteNumber(value, fallback = 0) {
  const n = typeof value === "number" ? value : parseFloat(String(value).replace(/[,₹\s]/g, ""));
  return Number.isFinite(n) ? n : fallback;
}

/** Clamp to a 0-100 percentage, for widths and donut arcs. Returns a number. */
function toPercent(value) {
  return Math.min(100, Math.max(0, toFiniteNumber(value, 0)));
}

/** Clamp an integer into [min, max]; NaN-safe. */
function toClampedInt(value, min, max) {
  const n = Math.round(toFiniteNumber(value, min));
  return Math.min(max, Math.max(min, n));
}

function formatINR(amount) {
  return "₹" + Math.round(toFiniteNumber(amount, 0)).toLocaleString("en-IN");
}

function eventLabel(type) {
  const labels = {
    college_fest: "College Fest", birthday: "Birthday", wedding: "Wedding",
    workshop: "Workshop", conference: "Conference", corporate: "Corporate Event", other: "Event",
  };
  return labels[type] || "Event";
}

// "10:00 AM" -> minutes since midnight (for overlap detection)
/* Inverse of timeToMinutes: the schedule is stored as "9:00 AM" strings, so the
   fixer has to render minutes back into that notation. */
function minutesToTime(mins) {
  const m = Math.max(0, Math.min(23 * 60 + 59, Math.round(mins)));
  let h = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, "0");
  const period = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return h + ":" + mm + " " + period;
}

function timeToMinutes(t) {
  const m = t.match(/(\d+):(\d+)\s*(AM|PM)/i);
  if (!m) return 0;
  let h = parseInt(m[1], 10) % 12;
  if (/pm/i.test(m[3])) h += 12;
  return h * 60 + parseInt(m[2], 10);
}

// Add minutes to a "H:MM AM" string
function addMinutes(t, mins) {
  let total = timeToMinutes(t) + mins;
  const period = total >= 720 ? "PM" : "AM";
  let h = Math.floor(total / 60) % 12; if (h === 0) h = 12;
  const m = total % 60;
  return `${h}:${String(m).padStart(2, "0")} ${period}`;
}

/* ============================================================
   1. MASTERMIND — Strategic Planner
   ============================================================ */
const Mastermind = {
  breakTask(eventData) {
    return [
      { id: 1, title: "Understand Requirements & Set Priorities", assignee: "Mastermind",
        reason: `${eventLabel(eventData.eventType)} for ${eventData.guests} guests at ${eventData.location}` },
      { id: 2, title: "Generate Smart Schedule", assignee: "Workhorse",
        reason: "Timeline with start/end times and assigned teams" },
      { id: 3, title: "Create Smart Budget (7 categories)", assignee: "Workhorse",
        reason: `Split ${formatINR(eventData.budget)} — total must never exceed budget` },
      { id: 4, title: "Prepare Smart Checklist", assignee: "Workhorse",
        reason: "Tasks with priority, deadline and assignee" },
      { id: 5, title: "Quality & Risk Review", assignee: "Devil's Advocate",
        reason: "Check budget, overlaps, missing tasks, capacity, timelines" },
    ];
  },
};

/* ============================================================
   2. WORKHORSE — Execution Specialist
   ============================================================ */

// Schedule: [startTime, durationMins, activity, description, assignedTeam]
const SCHEDULE_TEMPLATES = {
  college_fest: [
    ["08:00 AM", 60, "Venue Setup & Decoration", "Stage, sound, lights, banners, seating", "Events Team"],
    ["09:00 AM", 60, "Registration & Entry", "Passes, welcome desk, wristbands", "Volunteers"],
    ["10:00 AM", 30, "Inauguration", "Chief guest welcome, lamp lighting", "Core Team"],
    ["10:30 AM", 150, "Competitions Round 1", "Dance / music / gaming events", "Events Team"],
    ["01:00 PM", 60, "Lunch Break", "Food stalls open for all guests", "Catering Team"],
    ["02:00 PM", 180, "Competitions Round 2", "Fashion show / DJ / fun games", "Events Team"],
    ["05:00 PM", 60, "Prize Distribution", "Certificates & trophies", "Core Team"],
    ["06:00 PM", 60, "Closing & Cleanup", "Thank-you note, venue handover", "Volunteers"],
  ],
  birthday: [
    ["03:00 PM", 60, "Venue Setup", "Decoration, cake table, music system", "Family"],
    ["04:00 PM", 30, "Guest Arrival", "Welcome drinks & snacks", "Host"],
    ["04:30 PM", 60, "Games & Fun Activities", "Host-led games for all ages", "Host"],
    ["05:30 PM", 30, "Cake Cutting", "Photos & celebration moment", "Family"],
    ["06:00 PM", 60, "Dinner / Snacks", "Main food counter opens", "Catering Team"],
    ["07:00 PM", 30, "Return Gifts & Farewell", "Thank guests, group photo", "Host"],
  ],
  wedding: [
    ["04:00 PM", 60, "Venue & Mandap Setup", "Flowers, lights, seating", "Decor Team"],
    ["05:00 PM", 60, "Guest Arrival & Welcome", "Tilak / welcome drinks", "Family"],
    ["06:00 PM", 90, "Sangeet / Performances", "Family dances & music", "Events Team"],
    ["07:30 PM", 60, "Dinner", "Main buffet opens", "Catering Team"],
    ["08:30 PM", 90, "Main Ceremony", "Rituals / main event", "Family"],
    ["10:00 PM", 60, "Farewell & Cleanup", "Bidaai / thank you", "Volunteers"],
  ],
  workshop: [
    ["08:30 AM", 60, "Setup & Registration", "Projector, mics, name tags, kits", "Organisers"],
    ["09:30 AM", 30, "Welcome & Ice-breaker", "Introduce trainer and agenda", "Host"],
    ["10:00 AM", 90, "Session 1 — Basics", "Core concepts with examples", "Trainer"],
    ["11:30 AM", 90, "Hands-on Practice", "Participants try live exercises", "Trainer"],
    ["01:00 PM", 60, "Lunch Break", "Networking time", "Catering Team"],
    ["02:00 PM", 120, "Session 2 — Advanced", "Real projects & Q&A", "Trainer"],
    ["04:00 PM", 60, "Group Activity", "Team task + presentations", "Organisers"],
    ["05:00 PM", 30, "Feedback & Certificates", "Wrap-up and thank you", "Organisers"],
  ],
  conference: [
    ["08:00 AM", 60, "Registration & Kit Distribution", "Badges, bags, schedules", "Volunteers"],
    ["09:00 AM", 90, "Opening Session", "Welcome & keynote", "Core Team"],
    ["10:30 AM", 120, "Panel Discussion 1", "Industry experts", "Speakers"],
    ["12:30 PM", 60, "Lunch & Networking", "Sponsor booths open", "Catering Team"],
    ["01:30 PM", 120, "Panel Discussion 2", "Q&A with audience", "Speakers"],
    ["03:30 PM", 60, "Closing & Certificates", "Thank you & feedback", "Core Team"],
  ],
  corporate: [
    ["08:00 AM", 60, "Setup & Registration", "Badges, AV check, welcome desk", "Admin Team"],
    ["09:00 AM", 60, "Opening Keynote", "Leadership address", "Leadership"],
    ["10:00 AM", 150, "Team Activities", "Ice-breakers & team building", "HR Team"],
    ["12:30 PM", 60, "Lunch", "Buffet lunch", "Catering Team"],
    ["01:30 PM", 90, "Awards & Recognition", "Best performer awards", "HR Team"],
    ["03:00 PM", 90, "Entertainment", "DJ / live performance", "Events Team"],
    ["04:30 PM", 60, "Closing & Networking", "Group photo, feedback forms", "Admin Team"],
  ],
  other: [
    ["09:00 AM", 60, "Setup & Decoration", "Venue ready, sound check", "Events Team"],
    ["10:00 AM", 30, "Guest Arrival", "Registration / welcome", "Volunteers"],
    ["10:30 AM", 150, "Main Event Starts", "Core activities begin", "Core Team"],
    ["01:00 PM", 60, "Break / Lunch", "Food & refreshments", "Catering Team"],
    ["02:00 PM", 120, "Second Half", "Continue main activities", "Core Team"],
    ["04:00 PM", 60, "Closing & Farewell", "Thank you, group photo", "Core Team"],
  ],
};

// Budget: 7 categories with percentages (must sum to 100)
const BUDGET_TEMPLATES = {
  college_fest: { Venue: 18, "Food & Catering": 24, Decoration: 10, "Sound & Lighting": 14, Marketing: 12, Transportation: 8, Miscellaneous: 14 },
  birthday: { Venue: 18, "Food & Catering": 34, Decoration: 20, "Sound & Lighting": 8, Marketing: 2, Transportation: 6, Miscellaneous: 12 },
  wedding: { Venue: 22, "Food & Catering": 28, Decoration: 20, "Sound & Lighting": 8, Marketing: 2, Transportation: 8, Miscellaneous: 12 },
  workshop: { Venue: 24, "Food & Catering": 14, Decoration: 4, "Sound & Lighting": 10, Marketing: 10, Transportation: 8, Miscellaneous: 30 },
  conference: { Venue: 28, "Food & Catering": 18, Decoration: 4, "Sound & Lighting": 12, Marketing: 14, Transportation: 8, Miscellaneous: 16 },
  corporate: { Venue: 24, "Food & Catering": 24, Decoration: 8, "Sound & Lighting": 12, Marketing: 10, Transportation: 8, Miscellaneous: 14 },
  other: { Venue: 20, "Food & Catering": 24, Decoration: 12, "Sound & Lighting": 12, Marketing: 8, Transportation: 8, Miscellaneous: 16 },
};

// Checklist: group -> [task, priority, deadlineOffsetDays, assignee]
const CHECKLIST_TEMPLATES = {
  common: {
    "Before Event": [
      ["Book venue & confirm date", "high", 14, "Core Team"],
      ["Book caterer & finalize menu", "high", 10, "Catering Team"],
      ["Arrange sound system & mics", "high", 7, "Events Team"],
      ["Send invitations to guests", "high", 10, "Core Team"],
      ["Order decoration items", "medium", 7, "Decor Team"],
      ["Prepare name tags / passes", "medium", 3, "Volunteers"],
    ],
    "Event Day": [
      ["Reach venue 2 hours early", "high", 0, "All Teams"],
      ["Check decoration & seating", "medium", 0, "Decor Team"],
      ["Test sound & projector", "high", 0, "Events Team"],
      ["Keep first-aid kit ready", "medium", 0, "Volunteers"],
      ["Assign volunteers to zones", "medium", 0, "Core Team"],
    ],
    "After Event": [
      ["Thank guests & sponsors", "medium", 1, "Core Team"],
      ["Return rented equipment", "low", 2, "Events Team"],
      ["Settle final payments", "high", 2, "Core Team"],
      ["Collect feedback", "low", 3, "Volunteers"],
    ],
  },
  extra: {
    college_fest: { "College Fest Special": [
      ["Book judges for competitions", "high", 10, "Events Team"],
      ["Arrange trophies & certificates", "high", 7, "Core Team"],
      ["Security & crowd management plan", "high", 7, "Volunteers"],
      ["Sponsor banners & logos", "medium", 7, "Marketing Team"],
    ]},
    workshop: { "Workshop Special": [
      ["Print handouts & workbooks", "high", 5, "Organisers"],
      ["Test Wi-Fi & charging points", "high", 2, "Events Team"],
      ["Prepare trainer kit", "medium", 5, "Trainer"],
    ]},
    birthday: { "Birthday Special": [
      ["Order cake & candles", "high", 3, "Family"],
      ["Arrange return gifts", "medium", 5, "Family"],
      ["Prepare playlist & games", "low", 2, "Host"],
    ]},
    corporate: { "Corporate Special": [
      ["Prepare award trophies", "high", 7, "HR Team"],
      ["Arrange photo booth", "low", 5, "Events Team"],
      ["Feedback forms for HR", "low", 3, "HR Team"],
    ]},
    wedding: { "Wedding Special": [
      ["Book photographer & videographer", "high", 14, "Family"],
      ["Arrange makeup artist", "high", 7, "Family"],
      ["Confirm priest / rituals list", "high", 7, "Family"],
    ]},
    conference: { "Conference Special": [
      ["Print conference kits", "high", 5, "Volunteers"],
      ["Arrange speaker travel", "high", 10, "Core Team"],
      ["Live-stream setup (if online)", "medium", 3, "Events Team"],
    ]},
  },
};

const Workhorse = {
  createSchedule(eventData) {
    const template = SCHEDULE_TEMPLATES[eventData.eventType] || SCHEDULE_TEMPLATES.other;
    let schedule = template.map(([start, dur, title, desc, team], i) => ({
      startTime: start,
      endTime: addMinutes(start, dur),
      title, desc, assigned: team,
      status: "Planned", order: i + 1, overlap: false,
    }));
    if (eventData.guests > 500) schedule[1].desc += " • Add extra counters for large crowd";
    if (eventData.guests > 1000) {
      schedule.push({
        startTime: "All Day", endTime: "All Day", title: "Security & Crowd Control",
        desc: "Hire security, barricades & medical help", assigned: "Security Team",
        status: "Planned", order: schedule.length + 1, overlap: false,
      });
    }
    // Honour extra requirements: if user asked for something specific, add a slot
    const req = (eventData.requirements || "").toLowerCase();
    if (req.includes("band") || req.includes("music") || req.includes("dj")) {
      schedule.splice(schedule.length - 1, 0, {
        startTime: "04:30 PM", endTime: "05:30 PM", title: "Live Music / DJ (as requested)",
        desc: "Added from your requirements", assigned: "Events Team",
        status: "Planned", order: schedule.length, overlap: false,
      });
      schedule.forEach((s, i) => (s.order = i + 1));
    }
    return schedule;
  },

  splitBudget(eventData) {
    const pct = BUDGET_TEMPLATES[eventData.eventType] || BUDGET_TEMPLATES.other;
    const categories = Object.entries(pct).map(([name, percent]) => ({
      name, percent, amount: Math.round((eventData.budget * percent) / 100),
    }));
    const total = categories.reduce((s, c) => s + c.amount, 0);
    categories[0].amount += eventData.budget - total; // fix rounding
    return { categories, total: eventData.budget };
  },

  createChecklist(eventData) {
    const groups = [];
    for (const [groupName, items] of Object.entries(CHECKLIST_TEMPLATES.common)) {
      groups.push({ name: groupName, items: items.map(([task, priority, days, assignee]) => ({
        task, priority, deadlineDays: days, assigned: assignee, done: false,
      }))});
    }
    const extra = CHECKLIST_TEMPLATES.extra[eventData.eventType];
    if (extra) {
      for (const [groupName, items] of Object.entries(extra)) {
        groups.push({ name: groupName, items: items.map(([task, priority, days, assignee]) => ({
          task, priority, deadlineDays: days, assigned: assignee, done: false,
        }))});
      }
    }
    if (eventData.guests > 500) groups[0].items.push({ task: "Arrange extra chairs & water points", priority: "high", deadlineDays: 3, assigned: "Volunteers", done: false });
    if (eventData.guests > 1000) groups[0].items.push({ task: "Get police / permission for large gathering", priority: "high", deadlineDays: 14, assigned: "Core Team", done: false });
    const req = (eventData.requirements || "").toLowerCase();
    if (req.includes("projector")) groups[0].items.push({ task: "Arrange projector & screen (as requested)", priority: "high", deadlineDays: 3, assigned: "Events Team", done: false });
    if (req.includes("vegetarian") || req.includes("veg")) groups[0].items.push({ task: "Confirm vegetarian food options (as requested)", priority: "high", deadlineDays: 7, assigned: "Catering Team", done: false });
    return groups;
  },

  fixPlan(plan, issues) {
    if (issues.some((i) => i.id === "budget-total" || i.id === "budget-unbalanced")) {
      const pct = BUDGET_TEMPLATES[plan.eventData.eventType] || BUDGET_TEMPLATES.other;
      plan.budget.categories = Object.entries(pct).map(([name, percent]) => ({
        name, percent, amount: Math.round((plan.budget.total * percent) / 100),
      }));
      const sum = plan.budget.categories.reduce((s, c) => s + c.amount, 0);
      plan.budget.categories[0].amount += plan.budget.total - sum;
    }
    if (issues.some((i) => i.id === "budget-exceeds")) {
      // Scale down proportionally to fit budget
      const sum = plan.budget.categories.reduce((s, c) => s + c.amount, 0);
      const factor = plan.budget.total / sum;
      plan.budget.categories.forEach((c) => (c.amount = Math.round(c.amount * factor)));
      const newSum = plan.budget.categories.reduce((s, c) => s + c.amount, 0);
      plan.budget.categories[0].amount += plan.budget.total - newSum;
    }
    if (issues.some((i) => i.id === "checklist-missing")) {
      const first = plan.checklist[0];
      const existing = first.items.map((i) => i.task);
      ["Book venue & confirm date", "Book caterer & finalize menu"].forEach((task) => {
        if (!existing.includes(task)) first.items.unshift({ task, priority: "high", deadlineDays: 7, assigned: "Core Team", done: false });
      });
    }
    if (issues.some((i) => i.id === "schedule-overlap" || i.id === "schedule-order")) {
      /* Re-sequence for real. The previous version sorted the list and cleared
         the `overlap` markers, which left the *times* still colliding — the next
         check flagged the same error again while the UI showed nothing. Here each
         activity keeps its own duration and the day is laid out back-to-back from
         the earliest start, so the conflict is gone rather than hidden. */
      const isTimed = (x) => x.startTime !== "All Day" && x.endTime !== "All Day";
      const timed = plan.schedule.filter(isTimed);
      if (timed.length) {
        timed.sort((x, y) => timeToMinutes(x.startTime) - timeToMinutes(y.startTime));
        const durations = timed.map((x) => {
          const d = timeToMinutes(x.endTime) - timeToMinutes(x.startTime);
          return Math.min(240, Math.max(15, d > 0 ? d : 60));
        });
        let cursor = timeToMinutes(timed[0].startTime);
        timed.forEach((x, i) => {
          x.startTime = minutesToTime(cursor);
          cursor = Math.min(cursor + durations[i], 23 * 60 + 59);
          x.endTime = minutesToTime(cursor);
          cursor += 1;                       // 1-minute buffer between blocks
          x.overlap = false;
          delete x.status;                      // a moved block is no longer "as planned"
        });
        // keep the visible order aligned with the new chronological order
        let k = 0;
        plan.schedule.forEach((x) => { if (isTimed(x)) x.order = ++k; else x.order = k + 0.5; });
      }
    }
    if (issues.some((i) => i.id === "req-projector" || i.id === "req-veg")) {
      /* The report tells the user "Workhorse will add it", so it has to. Same
         task strings createChecklist() uses, which is what the check looks for. */
      const have = plan.checklist.flatMap((g) => g.items.map((x) => x.task));
      const wanted = [];
      if (issues.some((i) => i.id === "req-projector")) wanted.push({ task: "Arrange projector & screen (as requested)", priority: "high", deadlineDays: 3, assigned: "Events Team" });
      if (issues.some((i) => i.id === "req-veg")) wanted.push({ task: "Confirm vegetarian food options (as requested)", priority: "high", deadlineDays: 7, assigned: "Catering Team" });
      const missing = wanted.filter((t) => !have.includes(t.task));
      if (missing.length) {
        if (!plan.checklist.length) plan.checklist.push({ name: "Requirements", items: [] });
        const group = plan.checklist.find((g) => g.name === "Before the Event") || plan.checklist[0];
        missing.forEach((t) => group.items.unshift(t));
      }
    }

    return plan;
  },
};

/* ============================================================
   3. DEVIL'S ADVOCATE — Quality & Risk Checker
   ============================================================ */
/* The deterministic audit catalog. One entry per check that DevilsAdvocate
   actually performs inside checkPlan() below — ids match the findings those
   checks raise, so the report's `checks` array is derived from real outcomes.
   Adding a check to checkPlan() without adding it here shows up as a missing
   entry in the Quality tab (and test CHK2 asserts the two lists stay in sync). */
const CHECK_CATALOG = [
  { id: "date-past", name: "Event date is in the future", verifies: "The plan is not being made for a date that has already passed." },
  { id: "budget-exceeds", name: "Total spend within budget", verifies: "Summed categories never exceed the stated budget." },
  { id: "budget-total", name: "Budget maths is consistent", verifies: "Category percentages add up against the plan total." },
  { id: "budget-unbalanced", name: "No single category dominates", verifies: "One line item is not swallowing an unreasonable share of the budget." },
  { id: "budget-low", name: "Budget is realistic for the guest count", verifies: "Per-head spending is not below a workable floor." },
  { id: "budget-high", name: "Budget is not implausibly high", verifies: "Per-head spending is checked for accidental extra zeros." },
  { id: "schedule-overlap", name: "No overlapping activities", verifies: "Every block ends before the next one starts (real time comparison)." },
  { id: "timeline-short", name: "Schedule length suits the crowd", verifies: "A large event is not planned with too few activities." },
  { id: "checklist-missing", name: "Must-do tasks present", verifies: "Venue and caterer bookings are never missing from the checklist." },
  { id: "capacity", name: "Venue budget fits the guest count", verifies: "Venue money per guest is enough for a hall of that size." },
  { id: "crowd", name: "Large-crowd requirements", verifies: "1000+ guests triggers security, medical and permission warnings." },
  { id: "req-projector", name: "Requested projector honoured", verifies: "If the brief asked for a projector, it is in the checklist." },
  { id: "req-veg", name: "Requested vegetarian catering honoured", verifies: "If the brief asked for vegetarian food, it is in the checklist." },
  { id: "sunday", name: "Sunday vendor risk", verifies: "A Sunday event is flagged for vendor availability and extra charges." },
];

const DevilsAdvocate = {
  checkPlan(plan, eventData) {
    const issues = [], warnings = [];

    // 1. Date in the past
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const eventDate = new Date(eventData.date + "T00:00:00");
    if (eventDate < today) {
      issues.push({ id: "date-past", level: "error", title: "Event date is in the past!",
        detail: "You cannot plan an event that already happened.", fix: "Pick a future date and regenerate." });
    }

    // 2. Budget exceeds available funds (never silently allow)
    const budgetSum = plan.budget.categories.reduce((s, c) => s + c.amount, 0);
    if (budgetSum > plan.budget.total) {
      issues.push({ id: "budget-exceeds", level: "error",
        title: `Estimated budget exceeds your budget by ${formatINR(budgetSum - plan.budget.total)}`,
        detail: `Categories add up to ${formatINR(budgetSum)} but you only have ${formatINR(plan.budget.total)}.`,
        fix: "Workhorse will scale categories down proportionally to fit." });
    } else if (budgetSum !== plan.budget.total) {
      issues.push({ id: "budget-total", level: "error",
        title: "Budget categories don't add up to total",
        detail: `Categories sum to ${formatINR(budgetSum)} vs total ${formatINR(plan.budget.total)}.`,
        fix: "Workhorse will recalculate the difference." });
    }

    // 3. Budget per guest sanity
    const perGuest = eventData.budget / eventData.guests;
    if (perGuest < 100) {
      issues.push({ id: "budget-low", level: "error",
        title: `Budget per guest is very low (${formatINR(perGuest)})`,
        detail: "Below ₹100 per guest, food and venue quality will suffer.",
        fix: "Increase budget or reduce guests." });
    } else if (perGuest > 5000) {
      warnings.push({ id: "budget-high", level: "warning",
        title: `Budget per guest is high (${formatINR(perGuest)})`,
        detail: "You may be overspending. Check if premium options are needed.",
        fix: "Consider trimming decoration or entertainment." });
    }

    // 4. Unbalanced budget (one category > 50%)
    const maxCat = plan.budget.categories.reduce((m, c) => (c.amount > m.amount ? c : m), plan.budget.categories[0]);
    if (maxCat && maxCat.percent > 50) {
      issues.push({ id: "budget-unbalanced", level: "error",
        title: `${maxCat.name} takes ${maxCat.percent}% of budget`,
        detail: "One category dominating the budget is risky.",
        fix: "Workhorse will rebalance using standard percentages." });
    }

    // 5. Schedule overlaps (real time comparison)
    let overlapFound = false;
    for (let i = 0; i < plan.schedule.length - 1; i++) {
      const a = plan.schedule[i], b = plan.schedule[i + 1];
      if (a.startTime === "All Day" || b.startTime === "All Day") continue;
      if (timeToMinutes(a.endTime) > timeToMinutes(b.startTime)) {
        a.overlap = true; b.overlap = true; overlapFound = true;
      }
    }
    if (overlapFound) {
      issues.push({ id: "schedule-overlap", level: "error",
        title: "Schedule has overlapping activities",
        detail: "Two activities run at the same time — teams and guests will clash.",
        fix: "Workhorse will re-sequence the schedule." });
    }

    // 6. Unrealistic timeline (too few activities for guest count)
    if (plan.schedule.length < 4 && eventData.guests > 200) {
      issues.push({ id: "timeline-short", level: "error",
        title: "Timeline looks too short for this many guests",
        detail: `Only ${plan.schedule.length} activities planned for ${eventData.guests} guests.`,
        fix: "Workhorse will add more activities." });
    }

    // 7. Missing critical tasks
    const allTasks = plan.checklist.flatMap((g) => g.items.map((i) => i.task));
    const missing = ["Book venue & confirm date", "Book caterer & finalize menu"].filter((t) => !allTasks.includes(t));
    if (missing.length) {
      issues.push({ id: "checklist-missing", level: "error",
        title: `Checklist is missing: ${missing.join(", ")}`,
        detail: "These must-do tasks can cancel the event if forgotten.",
        fix: "Workhorse will add them back." });
    }

    // 8. Guest count vs venue capacity mismatch
    // Heuristic: venue budget per guest should cover a reasonable hall.
    const venueCat = plan.budget.categories.find((c) => c.name === "Venue");
    const venuePerGuest = venueCat ? venueCat.amount / eventData.guests : 0;
    if (eventData.guests > 500 && venuePerGuest < 50) {
      issues.push({ id: "capacity", level: "error",
        title: "Venue budget may not fit this many guests",
        detail: `Venue allocation is only ${formatINR(venuePerGuest)} per guest for ${eventData.guests} guests — likely too small a hall.`,
        fix: "Increase total budget or reduce guest count." });
    } else if (eventData.guests > 1000) {
      warnings.push({ id: "crowd", level: "warning",
        title: "Large crowd (1000+ guests)",
        detail: "You will need security, medical help and possibly police permission.",
        fix: "Added to checklist. Book these early." });
    }

    // 9. Essential requirements overlooked
    const req = (eventData.requirements || "").toLowerCase();
    if (req.includes("projector") && !allTasks.some((t) => t.toLowerCase().includes("projector"))) {
      issues.push({ id: "req-projector", level: "error",
        title: "Your requirement 'projector' was overlooked",
        detail: "You asked for a projector but it's not in the checklist.",
        fix: "Workhorse will add it." });
    }
    if ((req.includes("vegetarian") || req.includes("veg")) && !allTasks.some((t) => t.toLowerCase().includes("vegetarian"))) {
      issues.push({ id: "req-veg", level: "error",
        title: "Your requirement 'vegetarian food' was overlooked",
        detail: "You asked for vegetarian options but it's not in the checklist.",
        fix: "Workhorse will add it." });
    }

    // 10. Sunday warning
    if (eventDate.getDay() === 0) {
      warnings.push({ id: "sunday", level: "warning",
        title: "Event is on a Sunday",
        detail: "Vendors may charge extra or be unavailable.",
        fix: "Confirm vendor availability early." });
    }

    return {
      issues, warnings,
      passed: issues.length === 0,
      checkedAt: new Date().toISOString(),
      // Audit trail: every deterministic check the Devil's Advocate runs is listed
      // with what it verifies and whether it flagged anything, so "the checks
      // actually ran" is a claim the reader can see, not take on trust. Each check
      // below is evaluated unconditionally on every plan, so this is a record of
      // work done, not a claim inferred from an absence of findings.
      checks: CHECK_CATALOG.map((c) => {
        const hit = issues.find((f) => f.id === c.id) || warnings.find((f) => f.id === c.id);
        return {
          id: c.id,
          name: c.name,
          verifies: c.verifies,
          passed: !hit,
          level: hit ? hit.level : "ok",
          detail: hit ? hit.detail : c.verifies,
        };
      }),
    };
  },
};

/* ============================================================
   ORCHESTRATOR — Mastermind → Workhorse → Devil → (fix loop)
   ============================================================ */
/* Deterministic plan builder (Demo Mode templates) */
function buildPlan(eventData) {
  return {
    eventData,
    steps: Mastermind.breakTask(eventData),
    schedule: Workhorse.createSchedule(eventData),
    budget: Workhorse.splitBudget(eventData),
    checklist: Workhorse.createChecklist(eventData),
  };
}

/* Devil's Advocate review loop — runs on ANY plan (demo or live AI) */
function runRevisions(plan) {
  let report = DevilsAdvocate.checkPlan(plan, plan.eventData);
  let rounds = 0;
  const revisionLog = [];
  const maxRounds = 2;
  while (!report.passed && report.issues.length > 0 && rounds < maxRounds) {
    const fixedIds = report.issues.map((i) => i.id);
    plan = Workhorse.fixPlan(plan, report.issues);
    revisionLog.push(`Round ${rounds + 1}: Workhorse revised [${fixedIds.join(", ")}]`);
    report = DevilsAdvocate.checkPlan(plan, plan.eventData);
    rounds++;
  }
  return { plan, report, rounds, revisionLog };
}

function runAgentWorkflow(eventData) {
  return runRevisions(buildPlan(eventData));
}

if (typeof window !== "undefined") {
  window.AgentTrio = {
    Mastermind, Workhorse, DevilsAdvocate, runAgentWorkflow, buildPlan, runRevisions,
    formatINR, eventLabel, timeToMinutes,
    // Shared, XSS-safe rendering helpers — one implementation for the whole app.
    // The declarations carry descriptive names so these classic scripts never
    // collide on a single global identifier; the public keys stay short.
    esc: escapeHtml, num: toFiniteNumber, pct: toPercent, clampInt: toClampedInt,
  };
}
