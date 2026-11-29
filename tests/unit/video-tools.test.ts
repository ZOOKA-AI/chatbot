import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ paid: false }));

vi.mock("@/lib/studio/paid-switch", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, paidGenerationEnabled: () => state.paid };
});

const db = vi.hoisted(() => ({
  createMediaJob: vi.fn(),
  getMediaJob: vi.fn(),
  finishMediaJob: vi.fn(),
}));

vi.mock("@/lib/db/queries", () => db);

import {
  CANCELLED_ERROR,
  cancelMediaJobForAgent,
  generateVideoForAgent,
  mapJobState,
  readMediaJobForAgent,
  videoProviderReadiness,
} from "@/lib/ai/tools/generate-video";

const ORG_A = "11111111-1111-4111-8111-111111111111";
const ORG_B = "22222222-2222-4222-8222-222222222222";
const JOB = "33333333-3333-4333-8333-333333333333";

function clearProviderEnv() {
  vi.stubEnv("COMFYUI_ENDPOINT", "");
  vi.stubEnv("COMFYUI_VIDEO_WORKFLOW", "");
  vi.stubEnv("RUNCOMFY_API_TOKEN", "");
  vi.stubEnv("FAL_KEY", "");
}

function row(over: Record<string, unknown> = {}) {
  return {
    id: JOB,
    organizationId: ORG_A,
    actionType: "video",
    prompt: "a reel",
    status: "queued",
    assetUrl: null,
    error: null,
    updatedAt: new Date("2026-11-30T00:00:00Z"),
    ...over,
  };
}

beforeEach(() => {
  vi.unstubAllEnvs();
  state.paid = false;
  db.createMediaJob.mockReset();
  db.getMediaJob.mockReset();
  db.finishMediaJob.mockReset();
});

describe("mapJobState", () => {
  it("maps the stored states to the agent states", () => {
    expect(mapJobState("queued", null)).toBe("QUEUED");
    expect(mapJobState("running", null)).toBe("PROCESSING");
    expect(mapJobState("succeeded", null)).toBe("COMPLETED");
    expect(mapJobState("failed", null)).toBe("FAILED");
  });

  it("tells a cancellation apart from a failure", () => {
    expect(mapJobState("failed", CANCELLED_ERROR)).toBe("CANCELLED");
  });
});

describe("videoProviderReadiness", () => {
  it("reports every missing variable when nothing is configured", () => {
    const readiness = videoProviderReadiness({});
    expect(readiness.ready).toBe(false);
    expect(readiness.missingEnv).toEqual(
      expect.arrayContaining([
        "COMFYUI_ENDPOINT",
        "RUNCOMFY_API_TOKEN",
        "FAL_KEY",
      ])
    );
    expect(readiness.providers[0].blocked).toBe("endpoint_missing");
  });

  it("accepts a self-hosted ComfyUI endpoint only with a video workflow", () => {
    const withoutWorkflow = videoProviderReadiness({
      COMFYUI_ENDPOINT: "https://gpu.example.com",
    });
    expect(withoutWorkflow.ready).toBe(false);
    expect(withoutWorkflow.providers[0].blocked).toBe("workflow_missing");
    expect(withoutWorkflow.missingEnv).toContain("COMFYUI_VIDEO_WORKFLOW");

    const ready = videoProviderReadiness({
      COMFYUI_ENDPOINT: "https://gpu.example.com",
      COMFYUI_VIDEO_WORKFLOW: "zooka-video.json",
    });
    expect(ready.ready).toBe(true);
    expect(ready.providers[0].ready).toBe(true);
  });

  it("accepts a RunComfy token as a ready external provider when spending is on", () => {
    state.paid = true;
    const readiness = videoProviderReadiness({ RUNCOMFY_API_TOKEN: "token" });
    expect(readiness.ready).toBe(true);
    expect(readiness.providers.some((p) => p.provider === "runcomfy-cloud" && p.ready)).toBe(true);
  });
});

describe("generateVideoForAgent", () => {
  it("never queues a job when no video provider exists", async () => {
    clearProviderEnv();
    const result = await generateVideoForAgent({
      organizationId: ORG_A,
      prompt: "a cleaning reel",
    });
    expect(result.state).toBe("NOT_CONFIGURED");
    expect(result).not.toHaveProperty("jobId");
    expect(db.createMediaJob).not.toHaveBeenCalled();
    expect(String(result.modelNote)).toMatch(/never describe or invent/i);
  });

  it("does not bill and does not queue when paid generation is off", async () => {
    vi.stubEnv("COMFYUI_ENDPOINT", "https://gpu.example.com");
    vi.stubEnv("COMFYUI_VIDEO_WORKFLOW", "zooka-video.json");
    state.paid = false;
    const result = await generateVideoForAgent({
      organizationId: ORG_A,
      prompt: "a cleaning reel",
    });
    expect(result.state).toBe("BLOCKED");
    expect(db.createMediaJob).not.toHaveBeenCalled();
  });

  it("queues a job and still refuses to call it finished", async () => {
    vi.stubEnv("COMFYUI_ENDPOINT", "https://gpu.example.com");
    vi.stubEnv("COMFYUI_VIDEO_WORKFLOW", "zooka-video.json");
    state.paid = true;
    db.createMediaJob.mockResolvedValue({ id: JOB });

    const result = await generateVideoForAgent({
      organizationId: ORG_A,
      prompt: "a cleaning reel",
    });

    expect(db.createMediaJob).toHaveBeenCalledTimes(1);
    expect(db.createMediaJob).toHaveBeenCalledWith({
      organizationId: ORG_A,
      actionType: "video",
      prompt: "a cleaning reel",
    });
    expect(result.state).toBe("QUEUED");
    expect(result).not.toHaveProperty("assetUrl");
    expect(String(result.modelNote)).toMatch(/not a finished video/i);
  });
});

describe("readMediaJobForAgent", () => {
  it("scopes the lookup to the caller's organization", async () => {
    db.getMediaJob.mockResolvedValue(row({ status: "succeeded", assetUrl: "https://blob/x.png" }));
    const result = await readMediaJobForAgent({ organizationId: ORG_A, jobId: JOB });
    expect(db.getMediaJob).toHaveBeenCalledWith(JOB, ORG_A);
    expect(result.state).toBe("COMPLETED");
  });

  it("refuses another organization's job", async () => {
    db.getMediaJob.mockImplementation(async (_id: string, org: string) =>
      org === ORG_A ? row() : null
    );
    const result = await readMediaJobForAgent({ organizationId: ORG_B, jobId: JOB });
    expect(result.state).toBe("NOT_FOUND");
    expect(result).not.toHaveProperty("assetUrl");
  });

  it("never reports an asset for a job that has not finished", async () => {
    db.getMediaJob.mockResolvedValue(row({ status: "running", assetUrl: "https://blob/stale.png" }));
    const result = await readMediaJobForAgent({ organizationId: ORG_A, jobId: JOB });
    expect(result.state).toBe("PROCESSING");
    expect(result.assetUrl).toBeNull();
  });
});

describe("cancelMediaJobForAgent", () => {
  it("cancels a queued job and marks it as user-cancelled", async () => {
    db.getMediaJob.mockResolvedValue(row({ status: "queued" }));
    const result = await cancelMediaJobForAgent({ organizationId: ORG_A, jobId: JOB });
    expect(db.finishMediaJob).toHaveBeenCalledWith({
      id: JOB,
      status: "failed",
      error: CANCELLED_ERROR,
    });
    expect(result.state).toBe("CANCELLED");
    expect(result.cancelled).toBe(true);
    expect(result.providerCancelled).toBe(false);
  });

  it("does not cancel a job that already finished", async () => {
    db.getMediaJob.mockResolvedValue(row({ status: "succeeded", assetUrl: "https://blob/x.mp4" }));
    const result = await cancelMediaJobForAgent({ organizationId: ORG_A, jobId: JOB });
    expect(db.finishMediaJob).not.toHaveBeenCalled();
    expect(result.state).toBe("COMPLETED");
    expect(result.cancelled).toBe(false);
  });

  it("cannot cancel another organization's job", async () => {
    db.getMediaJob.mockImplementation(async (_id: string, org: string) =>
      org === ORG_A ? row() : null
    );
    const result = await cancelMediaJobForAgent({ organizationId: ORG_B, jobId: JOB });
    expect(result.state).toBe("NOT_FOUND");
    expect(db.finishMediaJob).not.toHaveBeenCalled();
  });
});
