import { tool } from "ai";
import { z } from "zod";
import { createMediaJob, finishMediaJob, getMediaJob } from "@/lib/db/queries";
import { paidGenerationEnabled } from "@/lib/studio/paid-switch";
import { comfyEndpoint, falStatus, runcomfyStatus } from "@/lib/studio/providers";

/**
 * Media generation tools for the chat agent: video submission plus the shared job
 * status and cancellation surface.
 *
 * Why this file exists: the Studio already owns the provider registry, the async
 * MediaJob store and the paid switch, but the chat agent had no way to reach any of
 * them for video. Asking for a video therefore either failed silently or invited the
 * model to describe a film that was never made.
 *
 * The rules kept here, in order of importance:
 *   1. A job id is never a finished video. Nothing in this file reports completion
 *      unless the MediaJob row itself says so.
 *   2. When no provider is configured the tool says NOT_CONFIGURED and names the
 *      exact variable that is missing. It does not queue a job that can never run.
 *   3. External video providers bill per run, so they stay behind the existing paid
 *      switch. Nothing here turns spending on.
 *   4. Every lookup is scoped by organizationId, so one workspace cannot read or
 *      cancel another workspace's job.
 */

export type MediaJobState =
  | "QUEUED"
  | "PROCESSING"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

/** Marks a failure that the user asked for, so status can say CANCELLED not FAILED. */
export const CANCELLED_ERROR = "cancelled_by_user";

export function mapJobState(
  status: string,
  error: string | null | undefined
): MediaJobState {
  if (status === "succeeded") return "COMPLETED";
  if (status === "queued") return "QUEUED";
  if (status === "running") return "PROCESSING";
  if (status === "failed") {
    return error === CANCELLED_ERROR ? "CANCELLED" : "FAILED";
  }
  return "FAILED";
}

export type VideoProviderReadiness = {
  ready: boolean;
  providers: {
    provider: string;
    ready: boolean;
    blocked: string | null;
  }[];
  missingEnv: string[];
};

/**
 * Reads the provider registry's own status functions instead of re-deriving
 * readiness, so the agent and the Studio can never disagree about a provider.
 */
export function videoProviderReadiness(
  env: Record<string, string | undefined> = process.env
): VideoProviderReadiness {
  const comfy = comfyEndpoint(env);
  const videoWorkflow = env.COMFYUI_VIDEO_WORKFLOW?.trim();
  const selfHostedReady = Boolean(comfy) && Boolean(videoWorkflow);
  const runcomfy = runcomfyStatus(env);
  const fal = falStatus(env);

  const providers = [
    {
      provider: "comfyui-self-hosted",
      ready: selfHostedReady,
      blocked: selfHostedReady
        ? null
        : comfy
          ? "workflow_missing"
          : "endpoint_missing",
    },
    {
      provider: runcomfy.provider,
      ready: runcomfy.ready,
      blocked: runcomfy.ready ? null : runcomfy.blocked,
    },
    {
      provider: fal.provider,
      ready: fal.ready,
      blocked: fal.ready ? null : fal.blocked,
    },
  ];

  const missingEnv: string[] = [];
  if (!comfy) missingEnv.push("COMFYUI_ENDPOINT");
  else if (!videoWorkflow) missingEnv.push("COMFYUI_VIDEO_WORKFLOW");
  if (!runcomfy.ready) missingEnv.push("RUNCOMFY_API_TOKEN");
  if (!fal.ready) missingEnv.push("FAL_KEY");

  return { ready: providers.some((p) => p.ready), providers, missingEnv };
}

const NOT_CONFIGURED_NOTE =
  "No video provider is configured on this deployment. Tell the user plainly that video generation is not enabled yet and name what is missing. Never describe or invent a video.";

export async function generateVideoForAgent(input: {
  organizationId: string;
  prompt: string;
  aspectRatio?: string;
  seconds?: number;
  provider?: string;
}) {
  const readiness = videoProviderReadiness();

  if (!readiness.ready) {
    return {
      state: "NOT_CONFIGURED" as const,
      error: "توليد الفيديو غير مُفعّل بعد على هذه المنصة.",
      missingEnv: readiness.missingEnv,
      providers: readiness.providers,
      modelNote: NOT_CONFIGURED_NOTE,
    };
  }

  if (!paidGenerationEnabled()) {
    return {
      state: "BLOCKED" as const,
      error:
        "مزوّد الفيديو الخارجي مدفوع، والتوليد المدفوع مُطفأ على هذه البيئة. لم تُنشأ أي مهمة ولم يُخصم أي مبلغ.",
      providers: readiness.providers,
      modelNote:
        "A video provider is configured but paid generation is switched off. No job was created and nothing was billed. Tell the user; do not invent a video.",
    };
  }

  const job = await createMediaJob({
    organizationId: input.organizationId,
    actionType: "video",
    prompt: input.prompt,
  });

  return {
    jobId: job.id,
    state: "QUEUED" as const,
    aspectRatio: input.aspectRatio ?? "9:16",
    seconds: input.seconds ?? null,
    modelNote:
      "The job is queued only. A job id is not a finished video: never say the video is ready. Tell the user the job id and that you can check its progress with getVideoGenerationStatus.",
  };
}

export async function readMediaJobForAgent(input: {
  organizationId: string;
  jobId: string;
}) {
  const job = await getMediaJob(input.jobId, input.organizationId);
  if (!job) {
    return {
      state: "NOT_FOUND" as const,
      error: "لا توجد مهمة بهذا المعرّف في مساحة العمل هذه.",
      modelNote:
        "No such job in this workspace. Say so; do not guess a state or invent a result.",
    };
  }
  const state = mapJobState(job.status, job.error);
  return {
    jobId: job.id,
    kind: job.actionType,
    state,
    assetUrl: state === "COMPLETED" ? job.assetUrl : null,
    error: state === "FAILED" ? job.error : null,
    updatedAt: job.updatedAt,
    modelNote:
      state === "COMPLETED"
        ? "The asset is real and already shown. Do not repeat the url."
        : "Report this state as it is. Do not describe a result that does not exist yet.",
  };
}

export async function cancelMediaJobForAgent(input: {
  organizationId: string;
  jobId: string;
}) {
  const job = await getMediaJob(input.jobId, input.organizationId);
  if (!job) {
    return {
      state: "NOT_FOUND" as const,
      error: "لا توجد مهمة بهذا المعرّف في مساحة العمل هذه.",
      modelNote: "No such job in this workspace. Say so plainly.",
    };
  }
  const current = mapJobState(job.status, job.error);
  if (current === "COMPLETED" || current === "FAILED" || current === "CANCELLED") {
    return {
      jobId: job.id,
      state: current,
      cancelled: false,
      modelNote:
        "The job already reached a final state, so nothing was cancelled. Report that state; do not claim a cancellation.",
    };
  }
  await finishMediaJob({
    id: job.id,
    status: "failed",
    error: CANCELLED_ERROR,
  });
  return {
    jobId: job.id,
    state: "CANCELLED" as const,
    cancelled: true,
    providerCancelled: false,
    modelNote:
      "The job is cancelled in our records. Provider-side cancellation is not sent from here, so do not promise a refund of provider time.",
  };
}

export function createGenerateVideo({ organizationId }: { organizationId: string }) {
  return tool({
    description:
      "Generate one short video from a text prompt. Asynchronous: returns a job id and a state, never a finished video. Use when the user asks for a video, a reel or an animated ad. If the result is NOT_CONFIGURED or BLOCKED, tell the user exactly that and never describe a video you did not receive.",
    inputSchema: z.object({
      prompt: z.string().min(3).max(1500).describe("Detailed English description of the video"),
      aspectRatio: z.enum(["9:16", "16:9", "1:1"]).optional().describe("Output aspect ratio"),
      seconds: z.number().int().min(2).max(30).optional().describe("Requested duration in seconds"),
    }),
    execute: async ({ prompt, aspectRatio, seconds }) =>
      generateVideoForAgent({ organizationId, prompt, aspectRatio, seconds }),
  });
}

export function createGetVideoGenerationStatus({ organizationId }: { organizationId: string }) {
  return tool({
    description:
      "Check the real state of a media job by its id: QUEUED, PROCESSING, COMPLETED, FAILED, CANCELLED or NOT_FOUND. Use when the user asks where their video is. Report the returned state verbatim.",
    inputSchema: z.object({
      jobId: z.string().uuid().describe("The job id returned when the generation started"),
    }),
    execute: async ({ jobId }) => readMediaJobForAgent({ organizationId, jobId }),
  });
}

export function createGetImageGenerationStatus({ organizationId }: { organizationId: string }) {
  return tool({
    description:
      "Check the real state of an image generation job by its id. Same states as video. Use when the user asks about a picture that is still being generated.",
    inputSchema: z.object({
      jobId: z.string().uuid().describe("The job id of the image generation"),
    }),
    execute: async ({ jobId }) => readMediaJobForAgent({ organizationId, jobId }),
  });
}

export function createCancelVideoGeneration({ organizationId }: { organizationId: string }) {
  return tool({
    description:
      "Cancel a queued or running media job in this workspace. Only call it when the user asks to cancel or stop the generation. Never claim a cancellation unless cancelled is true.",
    inputSchema: z.object({
      jobId: z.string().uuid().describe("The job id to cancel"),
    }),
    execute: async ({ jobId }) => cancelMediaJobForAgent({ organizationId, jobId }),
  });
}
