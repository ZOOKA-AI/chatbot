import { timingSafeEqual } from "node:crypto";

import { runScheduler } from "@/lib/agents/scheduler";
import { enqueueDailyEvolution } from "@/lib/evolution/daily-trigger";

export const maxDuration = 300;

/** Constant-time compare, so a wrong token cannot be discovered byte by byte. */
function matches(candidate: string, expected: string) {
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function authorize(request: Request) {
  const scheduler = process.env.SCHEDULER_TOKEN;
  const cron = process.env.CRON_SECRET;
  // No secret configured means the endpoint is closed, never open.
  if (!scheduler && !cron) return false;
  const direct = request.headers.get("x-scheduler-token") ?? "";
  const bearer = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  // Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`; n8n and humans use SCHEDULER_TOKEN.
  return Boolean(
    (scheduler && (matches(direct, scheduler) || matches(bearer, scheduler))) ||
      (cron && matches(bearer, cron))
  );
}

/**
 * One bounded scheduling pass. Called by a cron, a queue trigger, or a human
 * with the scheduler token. The work is capped by three numbers from the
 * environment (per organisation, global, batch) so an invocation always finishes.
 */
async function POSTHandler(request: Request) {
  if (!authorize(request)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    // The platform's own clock: queue today's evolution cycle for enrolled workspaces (once per
    // Dubai date), then dispatch. No chat session is involved in either step.
    const evolution = await enqueueDailyEvolution();
    const result = await runScheduler();
    return Response.json({ ...result, evolution }, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "platform_connection_required") {
      return Response.json(
        { error: "platform_connection_required", detail: "DATABASE_URL_PLATFORM is not configured." },
        { status: 503 }
      );
    }
    return Response.json({ error: "scheduler_failed", detail: message.slice(0, 300) }, { status: 500 });
  }
}

export const POST = POSTHandler;
export const GET = POSTHandler;
