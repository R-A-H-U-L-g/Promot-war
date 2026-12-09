/**
 * Dev-only ambient declarations for the browser build of Planora.
 *
 * The app is three classic <script> files with no bundler and no module
 * system: agents.js publishes `window.AgentTrio`, ai.js publishes
 * `window.LiveAI`, and app.js consumes both. `tsc --checkJs` cannot see across
 * those script boundaries, so this file describes the published surface.
 * Nothing here ships to the browser — see tsconfig.json.
 */

type AgentId = "mastermind" | "workhorse" | "devil";
type Priority = "high" | "medium" | "low";
type FindingLevel = "error" | "warning" | "info";
type PlanSource = "demo" | "live-pollinations" | "live-gemini" | "demo-fallback";

interface EventInput {
  eventName: string;
  eventType: string;
  date: string;
  location: string;
  budget: number;
  guests: number;
  requirements: string;
}

/** Local Mastermind steps carry `order`; the live model returns `id` instead,
 *  and ai.js normalises both — so either key is optional here. */
interface PlanStep { order?: number; id?: number; title: string; reason: string; assignee: string; }
interface ScheduleItem {
  order?: number;
  startTime: string;
  endTime: string;
  title: string;
  desc: string;
  assigned: string;
  /** set by Workhorse.fixPlan when a slot was moved */
  status?: string;
  /** set by the quality gate when two blocks collide */
  overlap?: boolean;
}
interface BudgetCategory { name: string; amount: number; percent: number; }
interface BudgetPlan { total: number; categories: BudgetCategory[]; }
interface ChecklistItem { task: string; priority: Priority; deadlineDays: number; assigned: string; done?: boolean; }
interface ChecklistGroup { name: string; items: ChecklistItem[]; }
interface Finding {
  id: string;
  /** "error" | "warning" | "info" by convention; live-audit findings arrive as free-form
   *  severity strings from the model, so the type stays deliberately open. */
  level: FindingLevel | string;
  title: string;
  detail: string;
  fix?: string;
}

interface Plan {
  eventData: EventInput;
  /** assigned by the pipeline, not by AgentTrio.buildPlan() */
  steps: PlanStep[];
  schedule: ScheduleItem[];
  budget: BudgetPlan;
  checklist: ChecklistGroup[];
  source?: PlanSource;
  fallbackReason?: string;
  fallbackMode?: string;
  aiStats?: { model?: string; tokens?: number | null };
  liveCalls?: Record<AgentId, boolean>;
}

interface PlanReport {
  passed: boolean;
  issues: Finding[];
  warnings: Finding[];
  checks?: { name: string; passed: boolean; detail: string }[];
  liveFindings?: Finding[] | null;
  liveModel?: string;
  liveError?: string;
}

interface RevisionRound { plan: Plan; report: PlanReport; rounds: number; revisionLog: string[]; }

/** Anything the agents produce is JSON-shaped data from a model or a local
 *  template; the pipeline narrows it through ai.js normalisers before render. */
type AgentValue = any;

interface LiveAiOpts { provider: "pollinations" | "gemini"; geminiKey: string; }

interface AgentTrioApi {
  Mastermind: { breakTask(e: EventInput): PlanStep[] };
  Workhorse: {
    createSchedule(e: EventInput): ScheduleItem[];
    splitBudget(e: EventInput): BudgetPlan;
    createChecklist(e: EventInput): ChecklistGroup[];
    fixPlan(p: Plan, r: PlanReport): Plan;
  };
  DevilsAdvocate: { checkPlan(p: Plan, e: EventInput): PlanReport };
  runAgentWorkflow(e: EventInput): RevisionRound;
  buildPlan(e: EventInput): Plan;
  /** revision loop: check -> fix -> re-check, max 2 rounds */
  runRevisions(p: Plan): RevisionRound;
  /** scripted 3-agent run used by tests/demo; resolves the revised plan */
  formatINR(amount: number | string): string;
  eventLabel(type: string): string;
  timeToMinutes(time: string): number;
  /** escape for HTML text *and* attribute contexts */
  esc(value: unknown): string;
  /** finite-number coercion with fallback; never NaN/Infinity */
  num(value: unknown, fallback?: number): number;
  /** clamp to a 0-100 percentage */
  pct(value: unknown): number;
  /** clamp an integer into [min, max] */
  clampInt(value: unknown, min: number, max: number): number;
}

interface LiveAIApi {
  mastermindDraft(e: EventInput, opts?: LiveAiOpts | Record<string, unknown> | null): Promise<{ steps: PlanStep[]; model: string }>;
  /** Workhorse call: the model drafts schedule + budget + checklist in one shot.
   *  (No `steps` here — the Mastermind step list comes from mastermindDraft.) */
  draftPlan(e: EventInput, opts?: LiveAiOpts | Record<string, unknown> | null): Promise<{
    eventData: EventInput;
    schedule: ScheduleItem[];
    budget: BudgetPlan;
    checklist: ChecklistGroup[];
    provider: string;
    aiStats: { model: string; tokens: number | null };
  }>;
  devilReview(e: EventInput, p: Plan, r: PlanReport, opts?: LiveAiOpts | Record<string, unknown> | null): Promise<{ findings: Finding[]; model: string }>;
  ping(provider: string, geminiKey: string): Promise<{ ok: boolean; reachable: boolean; ms: number; model?: string; sample?: string }>;
  extractJSON(text: string): unknown;
  normSteps(v: unknown): PlanStep[] | null;
  normSchedule(v: unknown): ScheduleItem[] | null;
  normBudget(v: unknown, total: number): BudgetPlan | null;
  normChecklist(v: unknown): ChecklistGroup[] | null;
  normFindings(v: unknown): Finding[] | null;
  normTime(v: unknown): string | null;
  VALID_CATS: string[];
  GEMINI_KEY_HINT: RegExp;
  readonly geminiKeyTransport: string;
}

declare const AgentTrio: AgentTrioApi;

interface Window {
  AgentTrio?: AgentTrioApi;
  LiveAI?: LiveAIApi;
  clipboardData?: { getData(format: string): string };
}

/** ApiError thrown by the shared fetch helper: status + optional quota violation. */
interface ApiError extends Error {
  name: "ApiError" | "TimeoutError" | "SyntaxError" | string;
  status?: number;
  quota?: { quotaId: string; quotaValue: string } | null;
}
