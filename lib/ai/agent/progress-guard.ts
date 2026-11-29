/**
 * Keeps a multi-connector Agent run going until its plan is done, without blocking the plan.
 *
 * Production 2026-11-29 on deployment 5464985 (gemini-2.5-flash-lite, narrowed tool set):
 *   - 0dfc54f9: showTaskProgress, then the turn ended (plan only).
 *   - d0b6b386: plan, GitHub, plan, Vercel, plan, then the turn ended with n8n still pending.
 *   - 657401a0: the turn ended with no tool call at all.
 * The same three-connector request completed 3/3 on other runs, so the model is able to do the
 * work; it sometimes ends the turn early. #318 forced a real call whenever none had run yet, which
 * also fired before the first step and removed the plan card from exactly these runs.
 *
 * Rules, decided per step from what has already run (never from text):
 *   1. First step: require some tool call, the plan included (fixes "no tool at all" without
 *      hiding the plan).
 *   2. After a step whose only call was showTaskProgress, require a real tool (progress tool
 *      removed) when no real tool has run yet, or when the latest plan still has steps pending or
 *      running (fixes "plan only" and "stopped mid-plan").
 *   3. Otherwise leave the step to the model: a real call just ran, or the plan is complete,
 *      blocked, failed or waiting for approval.
 * Bounds: at most MAX_FORCED_STEPS forced steps per run, inside the run's own step cap; a forced
 * step is always a real call, so the plan/tool cycle cannot spin on the progress tool. Writes are
 * not made more likely to repeat: they keep their approval gate and the ledger never retries them.
 */
type StepLike = {
  toolCalls?: ReadonlyArray<{ toolName?: string }>;
  toolResults?: ReadonlyArray<{ toolName?: string; output?: unknown }>;
};

export const PROGRESS_TOOL = "showTaskProgress";
export const MAX_FORCED_STEPS = 6;
const OPEN_STATUSES = new Set(["pending", "running"]);

type Guard = { activeTools?: string[]; toolChoice: "required" } | null;

function names(step: StepLike): string[] {
  return (step.toolCalls ?? []).map((c) => c.toolName).filter((n): n is string => Boolean(n));
}

/** Open (pending/running) steps in the most recent plan the model declared. */
export function openPlanSteps(steps: ReadonlyArray<StepLike>): number {
  for (let i = steps.length - 1; i >= 0; i--) {
    const result = [...(steps[i].toolResults ?? [])].reverse().find((r) => r.toolName === PROGRESS_TOOL);
    if (result) {
      const planSteps = (result.output as { steps?: ReadonlyArray<{ status?: string }> } | undefined)?.steps;
      return (planSteps ?? []).filter((s) => OPEN_STATUSES.has(s.status ?? "")).length;
    }
  }
  return 0;
}

/** Forced steps so far: steps after a progress-only step whose calls were all real tools. */
function forcedSoFar(steps: ReadonlyArray<StepLike>): number {
  let count = 0;
  for (let i = 1; i < steps.length; i++) {
    const before = names(steps[i - 1]);
    const now = names(steps[i]);
    if (before.length > 0 && before.every((n) => n === PROGRESS_TOOL) && now.length > 0 && !now.includes(PROGRESS_TOOL)) {
      count++;
    }
  }
  return count;
}

export function progressGuard(steps: ReadonlyArray<StepLike> | undefined, focusedToolNames: readonly string[]): Guard {
  const done = steps ?? [];
  const realTools = focusedToolNames.filter((name) => name !== PROGRESS_TOOL);
  if (realTools.length === 0) return null;

  if (done.length === 0) {
    return { toolChoice: "required" }; // rule 1: some tool, the plan included
  }

  const last = names(done[done.length - 1]);
  const lastWasProgressOnly = last.length > 0 && last.every((n) => n === PROGRESS_TOOL);
  if (!lastWasProgressOnly) return null; // rule 3

  const anyRealTool = done.some((s) => names(s).some((n) => n !== PROGRESS_TOOL));
  const open = openPlanSteps(done);
  if (anyRealTool && open === 0) return null; // plan complete, blocked, failed or waiting
  if (forcedSoFar(done) >= MAX_FORCED_STEPS) return null;

  return { activeTools: realTools, toolChoice: "required" }; // rule 2
}
