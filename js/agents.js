/* ============================================================
   THE AGENT TRIO — Core Agent Logic
   ------------------------------------------------------------
   Simple idea:
   1. Mastermind  → breaks the task into steps
   2. Workhorse   → completes each step (schedule, budget, checklist)
   3. Devil's Advocate → checks for mistakes & risks, sends back to fix

   Everything is plain JavaScript — no API key, no server needed.
   ============================================================ */

/* ---------- Helpers ---------- */

// Format number as Indian Rupees: 50000 -> "₹50,000"
function formatINR(amount) {
  return "₹" + Math.round(amount).toLocaleString("en-IN");
}

// Get a friendly name for event type
function eventLabel(type) {
  const labels = {
    college_fest: "College Fest",
    workshop: "Workshop / Seminar",
    birthday: "Birthday Party",
    corporate: "Corporate Event",
    wedding: "Wedding / Sangeet",
    conference: "Conference",
    other: "Event",
  };
  return labels[type] || "Event";
}

/* ============================================================
   1. MASTERMIND — breaks task into steps & assigns them
   ============================================================ */
const Mastermind = {
  // Input: { eventType, date, budget, guests }
  // Output: array of steps with assignee
  breakTask(eventData) {
    return [
      {
        id: 1,
        title: "Create Event Schedule",
        assignee: "Workhorse",
        reason: `Timeline for ${eventLabel(eventData.eventType)} with ${eventData.guests} guests`,
      },
      {
        id: 2,
        title: "Split Budget",
        assignee: "Workhorse",
        reason: `Divide ${formatINR(eventData.budget)} across categories`,
      },
      {
        id: 3,
        title: "Prepare Checklist",
        assignee: "Workhorse",
        reason: "All small tasks so nothing is forgotten",
      },
      {
        id: 4,
        title: "Review & Risk Check",
        assignee: "Devil's Advocate",
        reason: "Catch overspending, clashing timings & missing items",
      },
    ];
  },
};

/* ============================================================
   2. WORKHORSE — completes each step
   ============================================================ */

// Schedule templates: [time, title, description]
const SCHEDULE_TEMPLATES = {
  college_fest: [
    ["08:00 AM", "Venue Setup & Decoration", "Stage, sound, lights, banners, seating"],
    ["09:00 AM", "Registration & Entry", "Wristbands / passes, welcome desk"],
    ["10:00 AM", "Inauguration", "Chief guest welcome, lamp lighting"],
    ["10:30 AM", "Competitions Round 1", "Dance / music / gaming events"],
    ["01:00 PM", "Lunch Break", "Food stalls open for all guests"],
    ["02:00 PM", "Competitions Round 2", "Fashion show / DJ / fun games"],
    ["05:00 PM", "Prize Distribution", "Certificates & trophies"],
    ["06:00 PM", "Closing & Cleanup", "Thank-you note, venue handover"],
  ],
  workshop: [
    ["08:30 AM", "Setup & Registration", "Projector, mics, name tags, kits"],
    ["09:30 AM", "Welcome & Ice-breaker", "Introduce trainer and agenda"],
    ["10:00 AM", "Session 1 — Basics", "Core concepts with examples"],
    ["11:30 AM", "Hands-on Practice", "Participants try live exercises"],
    ["01:00 PM", "Lunch Break", "Networking time"],
    ["02:00 PM", "Session 2 — Advanced", "Real projects & Q&A"],
    ["04:00 PM", "Group Activity", "Team task + presentations"],
    ["05:00 PM", "Feedback & Certificates", "Wrap-up and thank you"],
  ],
  birthday: [
    ["03:00 PM", "Venue Setup", "Decoration, cake table, music system"],
    ["04:00 PM", "Guest Arrival", "Welcome drinks & snacks"],
    ["04:30 PM", "Games & Fun Activities", "Host-led games for all ages"],
    ["05:30 PM", "Cake Cutting", "Photos & celebration moment"],
    ["06:00 PM", "Dinner / Snacks", "Main food counter opens"],
    ["07:00 PM", "Return Gifts & Farewell", "Thank guests, group photo"],
  ],
  corporate: [
    ["08:00 AM", "Setup & Registration", "Badges, AV check, welcome desk"],
    ["09:00 AM", "Opening Keynote", "Leadership address"],
    ["10:00 AM", "Team Activities", "Ice-breakers & team building"],
    ["12:30 PM", "Lunch", "Buffet lunch"],
    ["01:30 PM", "Awards & Recognition", "Best performer awards"],
    ["03:00 PM", "Entertainment", "DJ / live performance"],
    ["04:30 PM", "Closing & Networking", "Group photo, feedback forms"],
  ],
  wedding: [
    ["04:00 PM", "Venue & Mandap Setup", "Flowers, lights, seating"],
    ["05:00 PM", "Guest Arrival & Welcome", "Tilak / welcome drinks"],
    ["06:00 PM", "Sangeet / Performances", "Family dances & music"],
    ["07:30 PM", "Dinner", "Main buffet opens"],
    ["08:30 PM", "Main Ceremony", "Rituals / main event"],
    ["10:00 PM", "Farewell & Cleanup", "Bidaai / thank you"],
  ],
  conference: [
    ["08:00 AM", "Registration & Kit Distribution", "Badges, bags, schedules"],
    ["09:00 AM", "Opening Session", "Welcome & keynote"],
    ["10:30 AM", "Panel Discussion 1", "Industry experts"],
    ["12:30 PM", "Lunch & Networking", "Sponsor booths open"],
    ["01:30 PM", "Panel Discussion 2", "Q&A with audience"],
    ["03:30 PM", "Closing & Certificates", "Thank you & feedback"],
  ],
  other: [
    ["09:00 AM", "Setup & Decoration", "Venue ready, sound check"],
    ["10:00 AM", "Guest Arrival", "Registration / welcome"],
    ["10:30 AM", "Main Event Starts", "Core activities begin"],
    ["01:00 PM", "Break / Lunch", "Food & refreshments"],
    ["02:00 PM", "Second Half", "Continue main activities"],
    ["04:00 PM", "Closing & Farewell", "Thank you, group photo"],
  ],
};

// Budget split templates: category -> percentage (must add up to 100)
const BUDGET_TEMPLATES = {
  college_fest: { Venue: 20, Food: 25, Decoration: 12, Entertainment: 18, Equipment: 15, Misc: 10 },
  workshop: { Venue: 25, Food: 15, Decoration: 5, Entertainment: 5, Equipment: 35, Misc: 15 },
  birthday: { Venue: 20, Food: 35, Decoration: 20, Entertainment: 10, Equipment: 5, Misc: 10 },
  corporate: { Venue: 25, Food: 25, Decoration: 10, Entertainment: 15, Equipment: 15, Misc: 10 },
  wedding: { Venue: 25, Food: 30, Decoration: 20, Entertainment: 10, Equipment: 5, Misc: 10 },
  conference: { Venue: 30, Food: 20, Decoration: 5, Entertainment: 10, Equipment: 25, Misc: 10 },
  other: { Venue: 22, Food: 25, Decoration: 12, Entertainment: 13, Equipment: 15, Misc: 13 },
};

// Checklist templates: group -> [task, priority]
const CHECKLIST_TEMPLATES = {
  common: {
    "Before Event (1 week before)": [
      ["Book venue & confirm date", "high"],
      ["Book caterer & finalize menu", "high"],
      ["Order decoration items", "medium"],
      ["Arrange sound system & mics", "high"],
      ["Send invitations to guests", "high"],
      ["Prepare name tags / passes", "medium"],
    ],
    "Event Day": [
      ["Reach venue 2 hours early", "high"],
      ["Check decoration & seating", "medium"],
      ["Test sound & projector", "high"],
      ["Keep first-aid kit ready", "medium"],
      ["Assign volunteers to zones", "medium"],
    ],
    "After Event": [
      ["Thank guests & sponsors", "medium"],
      ["Return rented equipment", "low"],
      ["Settle final payments", "high"],
      ["Collect feedback", "low"],
    ],
  },
  extra: {
    college_fest: {
      "College Fest Special": [
        ["Book judges for competitions", "high"],
        ["Arrange trophies & certificates", "high"],
        ["Security & crowd management plan", "high"],
        ["Sponsor banners & logos", "medium"],
      ],
    },
    workshop: {
      "Workshop Special": [
        ["Print handouts & workbooks", "high"],
        ["Test Wi-Fi & charging points", "high"],
        ["Prepare trainer kit", "medium"],
      ],
    },
    birthday: {
      "Birthday Special": [
        ["Order cake & candles", "high"],
        ["Arrange return gifts", "medium"],
        ["Prepare playlist & games", "low"],
      ],
    },
    corporate: {
      "Corporate Special": [
        ["Prepare award trophies", "high"],
        ["Arrange photo booth", "low"],
        ["Feedback forms for HR", "low"],
      ],
    },
    wedding: {
      "Wedding Special": [
        ["Book photographer & videographer", "high"],
        ["Arrange makeup artist", "high"],
        ["Confirm priest / rituals list", "high"],
      ],
    },
    conference: {
      "Conference Special": [
        ["Print conference kits", "high"],
        ["Arrange speaker travel", "high"],
        ["Live-stream setup (if online)", "medium"],
      ],
    },
  },
};

const Workhorse = {
  // --- Step 1: Schedule ---
  createSchedule(eventData) {
    const template = SCHEDULE_TEMPLATES[eventData.eventType] || SCHEDULE_TEMPLATES.other;
    let schedule = template.map(([time, title, desc], i) => ({
      time, title, desc, order: i + 1,
    }));

    // If many guests, add extra registration counter note
    if (eventData.guests > 500) {
      schedule[1].desc += " • Add 2 extra counters for large crowd";
    }
    if (eventData.guests > 1000) {
      schedule.push({
        time: "All Day", title: "Security & Crowd Control",
        desc: "Hire security, barricades & medical help", order: schedule.length + 1,
      });
    }
    return schedule;
  },

  // --- Step 2: Budget split ---
  splitBudget(eventData) {
    const pct = BUDGET_TEMPLATES[eventData.eventType] || BUDGET_TEMPLATES.other;
    const categories = Object.entries(pct).map(([name, percent]) => ({
      name, percent, amount: Math.round((eventData.budget * percent) / 100),
    }));

    // Fix rounding error so total exactly equals budget
    const total = categories.reduce((s, c) => s + c.amount, 0);
    const diff = eventData.budget - total;
    if (diff !== 0) categories[0].amount += diff;

    return { categories, total: eventData.budget };
  },

  // --- Step 3: Checklist ---
  createChecklist(eventData) {
    const groups = [];

    // Common groups
    for (const [groupName, items] of Object.entries(CHECKLIST_TEMPLATES.common)) {
      groups.push({
        name: groupName,
        items: items.map(([task, priority]) => ({ task, priority, done: false })),
      });
    }

    // Event-specific extras
    const extra = CHECKLIST_TEMPLATES.extra[eventData.eventType];
    if (extra) {
      for (const [groupName, items] of Object.entries(extra)) {
        groups.push({
          name: groupName,
          items: items.map(([task, priority]) => ({ task, priority, done: false })),
        });
      }
    }

    // Large crowd extras
    if (eventData.guests > 500) {
      groups[0].items.push({ task: "Arrange extra chairs & water points", priority: "high", done: false });
    }
    if (eventData.guests > 1000) {
      groups[0].items.push({ task: "Get police / permission for large gathering", priority: "high", done: false });
    }

    return groups;
  },

  // --- Fix method: Devil's Advocate sends work back here ---
  fixPlan(plan, issues) {
    // Fix 1: Budget total mismatch → recalculate
    if (issues.some((i) => i.id === "budget-total")) {
      const sum = plan.budget.categories.reduce((s, c) => s + c.amount, 0);
      const diff = plan.budget.total - sum;
      plan.budget.categories[0].amount += diff;
    }

    // Fix 2: Unbalanced budget (one category > 50%) → rebalance
    if (issues.some((i) => i.id === "budget-unbalanced")) {
      const total = plan.budget.total;
      const pct = BUDGET_TEMPLATES[plan.eventData.eventType] || BUDGET_TEMPLATES.other;
      plan.budget.categories = Object.entries(pct).map(([name, percent]) => ({
        name, percent, amount: Math.round((total * percent) / 100),
      }));
      const sum = plan.budget.categories.reduce((s, c) => s + c.amount, 0);
      plan.budget.categories[0].amount += total - sum;
    }

    // Fix 3: Missing critical checklist items → add them
    if (issues.some((i) => i.id === "checklist-missing")) {
      const firstGroup = plan.checklist[0];
      const existing = firstGroup.items.map((i) => i.task);
      const mustHave = ["Book venue & confirm date", "Book caterer & finalize menu"];
      mustHave.forEach((task) => {
        if (!existing.includes(task)) {
          firstGroup.items.unshift({ task, priority: "high", done: false });
        }
      });
    }

    // Fix 4: Schedule overlap → re-sort by order (already sequential)
    if (issues.some((i) => i.id === "schedule-order")) {
      plan.schedule.sort((a, b) => a.order - b.order);
    }

    return plan;
  },
};

/* ============================================================
   3. DEVIL'S ADVOCATE — checks for mistakes & risks
   ============================================================ */
const DevilsAdvocate = {
  // Input: full plan + eventData
  // Output: { issues: [...], warnings: [...], passed: bool }
  checkPlan(plan, eventData) {
    const issues = [];   // serious problems → must fix
    const warnings = []; // risks → inform user

    // --- Check 1: Date in the past? ---
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const eventDate = new Date(eventData.date + "T00:00:00");
    if (eventDate < today) {
      issues.push({
        id: "date-past", level: "error",
        title: "Event date is in the past!",
        detail: "You cannot plan an event that already happened.",
        fix: "Please pick a future date.",
      });
    }

    // --- Check 2: Budget per guest too low / too high ---
    const perGuest = eventData.budget / eventData.guests;
    if (perGuest < 100) {
      issues.push({
        id: "budget-low", level: "error",
        title: `Budget per guest is very low (${formatINR(perGuest)})`,
        detail: "With less than ₹100 per guest, food and venue quality will suffer.",
        fix: "Increase budget or reduce guests. Workhorse will note this risk.",
      });
    } else if (perGuest > 5000) {
      warnings.push({
        id: "budget-high", level: "warning",
        title: `Budget per guest is high (${formatINR(perGuest)})`,
        detail: "You may be overspending. Check if premium options are really needed.",
        fix: "Consider trimming decoration or entertainment.",
      });
    }

    // --- Check 3: Budget total mismatch ---
    const budgetSum = plan.budget.categories.reduce((s, c) => s + c.amount, 0);
    if (budgetSum !== plan.budget.total) {
      issues.push({
        id: "budget-total", level: "error",
        title: "Budget categories don't add up to total",
        detail: `Categories sum to ${formatINR(budgetSum)} but total is ${formatINR(plan.budget.total)}.`,
        fix: "Workhorse will recalculate the difference.",
      });
    }

    // --- Check 4: One category eats > 50% of budget ---
    const maxCategory = plan.budget.categories.reduce(
      (max, c) => (c.amount > max.amount ? c : max),
      plan.budget.categories[0]
    );
    if (maxCategory && maxCategory.percent > 50) {
      issues.push({
        id: "budget-unbalanced", level: "error",
        title: `${maxCategory.name} takes ${maxCategory.percent}% of budget`,
        detail: "One category dominating the budget is risky — if it overruns, the whole plan fails.",
        fix: "Workhorse will rebalance using standard percentages.",
      });
    }

    // --- Check 5: Checklist missing critical items ---
    const allTasks = plan.checklist.flatMap((g) => g.items.map((i) => i.task));
    const critical = ["Book venue & confirm date", "Book caterer & finalize menu"];
    const missing = critical.filter((t) => !allTasks.includes(t));
    if (missing.length > 0) {
      issues.push({
        id: "checklist-missing", level: "error",
        title: `Checklist is missing: ${missing.join(", ")}`,
        detail: "These are must-do tasks. Forgetting them can cancel the event.",
        fix: "Workhorse will add them back.",
      });
    }

    // --- Check 6: Schedule order / clashing timings ---
    const orders = plan.schedule.map((s) => s.order);
    const sorted = [...orders].sort((a, b) => a - b);
    if (JSON.stringify(orders) !== JSON.stringify(sorted)) {
      issues.push({
        id: "schedule-order", level: "error",
        title: "Schedule timings are out of order",
        detail: "Activities must run in sequence, not overlap randomly.",
        fix: "Workhorse will re-sort the schedule.",
      });
    }

    // --- Check 7: Very large crowd needs permission ---
    if (eventData.guests > 1000) {
      warnings.push({
        id: "crowd", level: "warning",
        title: "Large crowd (1000+ guests)",
        detail: "You will need security, medical help and possibly police permission.",
        fix: "Added to checklist. Book these early.",
      });
    }

    // --- Check 8: Weekend / holiday warning ---
    const day = eventDate.getDay();
    if (day === 0) {
      warnings.push({
        id: "sunday", level: "warning",
        title: "Event is on a Sunday",
        detail: "Vendors and staff may charge extra or be unavailable.",
        fix: "Confirm vendor availability early.",
      });
    }

    // Passed only if no serious errors
    const passed = issues.length === 0;
    return { issues, warnings, passed };
  },
};

/* ============================================================
   ORCHESTRATOR — runs the full agent workflow
   ============================================================ */
function runAgentWorkflow(eventData) {
  // Mastermind plans
  const steps = Mastermind.breakTask(eventData);

  // Workhorse builds
  let plan = {
    eventData,
    steps,
    schedule: Workhorse.createSchedule(eventData),
    budget: Workhorse.splitBudget(eventData),
    checklist: Workhorse.createChecklist(eventData),
  };

  // Devil's Advocate checks → Workhorse fixes → check again (max 2 rounds)
  let report = DevilsAdvocate.checkPlan(plan, eventData);
  let rounds = 0;
  const maxRounds = 2;

  while (!report.passed && report.issues.length > 0 && rounds < maxRounds) {
    plan = Workhorse.fixPlan(plan, report.issues);
    report = DevilsAdvocate.checkPlan(plan, eventData);
    rounds++;
  }

  return { plan, report, rounds };
}

// Export for browser (and for tests if needed)
if (typeof window !== "undefined") {
  window.AgentTrio = { Mastermind, Workhorse, DevilsAdvocate, runAgentWorkflow, formatINR, eventLabel };
}
