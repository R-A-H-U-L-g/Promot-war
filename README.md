# 🤖 The Agent Trio — AI Event Planner

A simple web app where **three AI agents work as a team** to create a practical, checked and ready-to-use event plan.

> **Problem:** Organising an event by hand takes time, and problems like overspending, clashing timings or forgotten items show up too late. A single AI can draft a plan quickly, but it may not catch its own mistakes.

> **Solution:** Three agents — one plans, one builds, one double-checks.

---

## 👥 The 3 Agents

| Agent | Role | What it does |
|-------|------|--------------|
| 🧠 **Mastermind** | The Planner | Breaks the task into steps and assigns them |
| 🛠️ **Workhorse** | The Builder | Completes each step — schedule, budget split, checklist |
| 😈 **Devil's Advocate** | The Checker | Finds mistakes & risks, sends work back to be fixed |

**How they work together:**
1. **Mastermind** breaks the event into 4 steps: Schedule → Budget → Checklist → Review
2. **Workhorse** completes each step using event-type templates
3. **Devil's Advocate** checks for overspending, wrong dates, missing items, unbalanced budget, etc.
4. If issues are found, work goes **back to Workhorse to fix** — then it's checked again (max 2 rounds)
5. Final plan is shown only after passing checks ✅

---

## 🚀 How to Use

1. Open `index.html` in your browser (or run the live preview)
2. Enter:
   - **Event Type** — College Fest, Workshop, Birthday, Corporate, Wedding, Conference, Other
   - **Event Date**
   - **Total Budget (₹)**
   - **Number of Guests**
3. Click **"Generate My Event Plan"**
4. Watch the agents work step-by-step in the live log
5. Get your final plan:
   - 🕒 **Schedule** — time-by-time timeline
   - 💰 **Budget Split** — category-wise amounts (always adds up to your budget)
   - ✅ **Checklist** — tick items off as you complete them
   - 😈 **Risk Report** — what Devil's Advocate found and fixed
6. **Print / Download / Copy** your plan

---

## 📁 Project Structure

```
Promot-war/
├── index.html          ← Main page (form + plan display)
├── css/
│   └── style.css       ← All styles (simple, no frameworks)
├── js/
│   ├── agents.js       ← The 3 agents' brain (Mastermind, Workhorse, Devil's Advocate)
│   └── app.js          ← UI logic (connects form → agents → animated workflow)
└── README.md           ← This file
```

**Why this structure?** Simple and easy to understand:
- `agents.js` = pure logic (can be tested separately, no UI code mixed in)
- `app.js` = only handles clicks, animations and showing results
- No build step, no npm, no API key — works 100% in the browser

---

## 🌐 Deploy Free (2 minutes)

This is a static website — deploy anywhere for free:

**GitHub Pages:**
1. Push this repo to GitHub
2. Settings → Pages → Source: `main` branch, `/ (root)`
3. Your app is live at `https://<username>.github.io/Promot-war/`

**Netlify / Vercel:**
1. Drag the project folder onto [netlify.com/drop](https://app.netlify.com/drop) or import the repo on Vercel
2. No build command needed — just deploy!

---

## 🧪 Examples to Try

| Try this | What Devil's Advocate catches |
|----------|-------------------------------|
| Budget ₹5,000 for 500 guests | 🚨 Budget per guest too low |
| Past date | 🚨 Event date in the past |
| Budget ₹5,00,000 for 50 guests | ⚠️ Budget per guest very high (overspending risk) |
| 2,000 guests | ⚠️ Large crowd — needs security & permission |
| Sunday date | ⚠️ Vendors may charge extra |

---

## 💡 Why 3 Agents (not 1)?

A single AI drafts fast but can't reliably catch its own mistakes. By giving the **checker role to a separate agent** (Devil's Advocate), the system:
- Catches overspending before it happens
- Ensures budget totals always add up
- Makes sure critical tasks (venue, food) are never forgotten
- Produces a plan that's **practical, checked and ready to use**

---

Built as a simple multi-agent demo. No data leaves your browser. ❤️
