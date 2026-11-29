import { tool } from "ai";
import { z } from "zod";

/**
 * The visible plan of a multi-step task.
 *
 * Since working notes are dropped from the reply (hold-tool-step-text), the plan needs a structured
 * channel: the model states the goal and its steps here and updates their status as it goes. The
 * call is stored as a tool part of the assistant message, so the plan stays in the conversation's
 * context across steps and across the approval round trip, and the chat renders it as a progress
 * card. It has no side effect and reaches no provider: it cannot mark real work as done, because a
 * step's status is only text the user can check against the execution ids it cites.
 */
export const TASK_STEP_STATUSES = ["pending", "running", "done", "failed", "blocked", "needs_approval", "skipped"] as const;
export type TaskStepStatus = (typeof TASK_STEP_STATUSES)[number];

export const taskPlanInput = z.object({
  goal: z.string().trim().min(3).max(300).describe("The user's goal in one sentence."),
  steps: z
    .array(
      z.object({
        title: z.string().trim().min(2).max(160).describe("One step, e.g. 'List Vercel projects'."),
        status: z.enum(TASK_STEP_STATUSES),
        tool: z.string().trim().max(64).optional().describe("The real tool this step uses."),
        executionId: z
          .string()
          .regex(/^exe_[a-z0-9_]{6,60}$/)
          .optional()
          .describe("The executionId a tool result returned for this step. Never invent one."),
        note: z.string().trim().max(200).optional(),
      })
    )
    .min(1)
    .max(12),
});
export type TaskPlan = z.infer<typeof taskPlanInput>;

export function summarizePlan(plan: TaskPlan) {
  const count = (status: TaskStepStatus) => plan.steps.filter((s) => s.status === status).length;
  const done = count("done") + count("skipped");
  const total = plan.steps.length;
  const state =
    count("failed") > 0
      ? "attention"
      : count("needs_approval") > 0
        ? "waiting_for_approval"
        : count("blocked") > 0
          ? "blocked"
          : done === total
            ? "complete"
            : "in_progress";
  return { done, total, state } as const;
}

export function createTaskPlanTools() {
  return {
    showTaskProgress: tool({
      description:
        "Show the plan of a task that needs two or more tool steps, then call it again with updated statuses as steps finish. Call it first with all steps 'pending', then run the steps (reads without asking; writes through their own tools, which show the user Approve/Deny), and update: 'done' with the step's executionId, 'failed' with the reason, 'needs_approval' while a write waits. It changes nothing and is not proof of work: only the cited executionIds are.",
      inputSchema: taskPlanInput,
      execute: async (plan: TaskPlan) => ({ ok: true, ...plan, progress: summarizePlan(plan) }),
    }),
  };
}
