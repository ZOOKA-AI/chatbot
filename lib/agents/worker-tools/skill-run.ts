import {
  OPS_SKILLS,
  type SkillMode,
  skillReadiness,
} from "@/lib/skills/ops-catalog";
import type { WorkerTool, WorkerToolResult } from "../worker-types";
import { redact } from "../worker-types";

/**
 * Runs an operational skill by executing the real worker tools it declares, in order.
 *
 * This is the execution path the Skills Center points at: a skill is not a prompt, it is a
 * sequence of registered tools. Only read-only modes run here (the worker refuses any tool
 * that is not read-only), so a skill can inspect and report but never change anything; write
 * modes go through the approval system instead. Every step reports its own outcome: the run
 * is ok only when every step is ok, and a failed step is never hidden behind a summary.
 */
const RUNNABLE_MODES: SkillMode[] = ["read_only", "dry_run", "test", "monitor"];

type StepResult = {
  tool: string;
  ok: boolean;
  summary: string;
  error?: string;
  evidence?: unknown;
};

export const skillRun: WorkerTool = {
  name: "skill_run",
  readOnly: true,
  timeoutMs: 110_000,
  maxAttempts: 1,
  description:
    "Runs a ZOOKA operational skill (from the skills catalog) in a read-only mode by executing the real tools it declares, and reports each step. Use skillId 'platform-audit' to inspect the platform.",
  async run(context): Promise<WorkerToolResult> {
    const { payload, signal } = context;
    const skillId =
      typeof payload.skillId === "string" ? payload.skillId.trim() : "";
    const mode = (
      typeof payload.mode === "string" ? payload.mode : "read_only"
    ) as SkillMode;
    const skill = OPS_SKILLS.find((s) => s.id === skillId);
    if (!skill) {
      return {
        ok: false,
        summary: `Unknown skill "${skillId}".`,
        error: "unknown_skill",
      };
    }
    if (!RUNNABLE_MODES.includes(mode) || !skill.modes.includes(mode)) {
      return {
        ok: false,
        summary: `Mode "${mode}" is not available for ${skill.id} here. Read-only modes run directly; changes need an approval.`,
        error: "mode_not_allowed",
      };
    }
    // Imported lazily: the registry imports this tool, so a static import would be a cycle.
    const { WORKER_TOOLS } = await import("../worker");
    const registered = new Set(Object.keys(WORKER_TOOLS));
    const readiness = skillReadiness(skill, registered);
    if (readiness.status === "NOT_READY") {
      return {
        ok: false,
        summary: `${skill.nameEn} is not ready: missing ${readiness.missingTools.join(", ")}.`,
        error: "skill_not_ready",
      };
    }

    const perTool = (payload.toolPayloads ?? {}) as Record<
      string,
      Record<string, unknown>
    >;
    const steps: StepResult[] = [];
    for (const toolName of skill.requiredTools) {
      if (signal.aborted) {
        steps.push({
          tool: toolName,
          ok: false,
          summary: "Cancelled before this step.",
          error: "aborted",
        });
        break;
      }
      const tool = WORKER_TOOLS[toolName];
      if (!tool || toolName === "skill_run" || !tool.readOnly) {
        steps.push({
          tool: toolName,
          ok: false,
          summary: "Not runnable from a skill.",
          error: "tool_refused",
        });
        continue;
      }
      try {
        const result = await tool.run({
          ...context,
          payload: { ...(perTool[toolName] ?? {}) },
        });
        steps.push(
          result.ok
            ? {
                tool: toolName,
                ok: true,
                summary: result.summary,
                evidence: result.evidence,
              }
            : {
                tool: toolName,
                ok: false,
                summary: result.summary,
                error: result.error,
              }
        );
      } catch (error) {
        steps.push({
          tool: toolName,
          ok: false,
          summary: "The step threw an error.",
          error: redact(
            error instanceof Error ? error.message : String(error)
          ).slice(0, 300),
        });
      }
    }

    const passed = steps.filter((s) => s.ok).length;
    const allOk = passed === steps.length && steps.length > 0;
    const evidence = {
      skillId: skill.id,
      version: skill.version,
      mode,
      passed,
      total: steps.length,
      steps,
    };
    return allOk
      ? {
          ok: true,
          summary: `[${skill.id}] ${skill.nameEn}: ${passed}/${steps.length} steps passed.`,
          evidence,
        }
      : {
          ok: false,
          summary: `[${skill.id}] ${skill.nameEn}: ${passed}/${steps.length} steps passed. ${steps
            .filter((s) => !s.ok)
            .map((s) => `${s.tool}: ${s.error ?? "failed"}`)
            .join("; ")}`,
          error: "skill_steps_failed",
        };
  },
};
