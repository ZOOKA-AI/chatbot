import { describe, expect, it, vi, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  createMediaJob: vi.fn(),
  getMediaJob: vi.fn(),
  finishMediaJob: vi.fn(),
  paid: { value: false },
}));

vi.mock("@/lib/db/queries", () => ({
  createMediaJob: db.createMediaJob,
  getMediaJob: db.getMediaJob,
  finishMediaJob: db.finishMediaJob,
}));

vi.mock("@/lib/studio/paid-switch", () => ({
  paidGenerationEnabled: () => db.paid.value,
}));

import {
  CANCELLED_ERROR,
  cancelMediaJobForAgent,
  generateVideoForAgent,
  mapJobState,
  readMediaJobForAgent,
  videoProviderReadiness,
} from "@/lib/ai/tools/generate-video";

const ORG = "11111111-1111-1111-1111-111111111111";
const JOB = "22222222-2222-2222-2222-222222222222";

const job = (over: Record<string, unknown> = {}) => ({
  id: JOB,
  actionType: "video",
  prompt: "a villa",
  status: "queued",
  assetUrl: null,
  error: null,
  updatedAt: new Date("2026-11-30T00:00:00Z"),
  ...over,
});

beforeEach(() => {
  db.createMediaJob.mockReset();
  db.getMediaJob.mockReset();
  db.finishMediaJob.mockReset();
  db.paid.value = false;
});

describe("mapJobState", () => {
  it("maps the four stored statuses to the public states", () => {
    expect(mapJobState("queued", null)).toBe("QUEUED");
    expect(mapJobState("running", null)).toBe("PROCESSING");
    expect(mapJobState("succeeded", null)).toBe("COMPLETED");
    expect(mapJobState("failed", "boom")).toBe("FAILED");
  });

  it("reports a user cancellation as CANCELLED, not FAILED", () => {
    expect(mapJobState("failed", CANCELLED_ERROR)).toBe("CANCELLED");
  });

  it("treats an unknown status as FAILED rather than inventing success", () => {
    expect(mapJobState("weird", null)).toBe("FAILED");
  });
});

describe("videoProviderReadiness", () => {
  it("is not ready on an empty environment and names what is missing", () => {
    const readiness = videoProviderReadiness({});
    expect(readiness.ready).toBe(false);
    expect(readiness.missingEnv).toContain("COMFYUI_ENDPOINT");
    expect(readiness.missingEnv).toContain("RUNCOMFY_API_TOKEN");
    expect(readiness.missingEnv).toContain("FAL_KEY");
  });

  it("needs a video workflow before a ComfyUI endpoint counts as ready", () => {
    const endpointOnly = videoProviderReadiness({
      COMFYUI_ENDPOINT: "http://gpu.local:8188",
    });
    expect(endpointOnly.ready).toBe(false);
    expect(endpointOnly.missingEnv).toContain("COMFYUI_VIDEO_WORKFLOW");

    const both = videoProviderReadiness({
      COMFYUI_ENDPOINT: "http://gpu.local:8188",
      COMFYUI_VIDEO_WORKFLOW: "/workflows/video.json",
    });
    expect(both.ready).toBe(true);
  });

  it("accepts a RunComfy token as a ready external provider", () => {
    const readiness = videoProviderReadiness({ RUNCOMFY_API_TOKEN: "token" });
    expect(readiness.ready).toBe(true);
    expect(
      readiness.providers.find((p) => p.provider === "runcomfy-cloud")?.ready
    ).toBe(true);
  });
});

describe("generateVideoForAgent", () => {
  it("says NOT_CONFIGURED and queues nothing when no provider exists", async () => {
    const result = await generateVideoForAgent({ organizationId: ORG, prompt: "a villa" });
    expect(result.state).toBe("NOT_CONFIGURED");
    expect(db.createMediaJob).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).toContain("COMFYUI_ENDPOINT");
  });

  it("does not bill and does not queue when paid generation is off", async () => {
    const env = { RUNCOMFY_API_TOKEN: "token" };
    const original = process.env.RUNCOMFY_API_TOKEN;
    process.env.RUNCOMFY_API_TOKEN = env.RUNCOMFY_API_TOKEN;
    try {
      const result = await generateVideoForAgent({ organizationId: ORG, prompt: "a villa" });
      expect(result.state).toBe("BLOCKED");
      expect(db.createMediaJob).not.toHaveBeenCalled();
    } finally {
      if (original === undefined) delete process.env.RUNCOMFY_API_TOKEN;
      else process.env.RUNCOMFY_API_TOKEN = original;
    }
  });

  it("queues a job and still refuses to call it finished", async () => {
    db.paid.value = true;
    const original = process.env.RUNCOMFY_API_TOKEN;
    process.env.RUNCOMFY_API_TOKEN = "token";
    db.createMediaJob.mockResolvedValue(job());
    try {
      const result = await generateVideoForAgent({ organizationId: ORG, prompt: "a villa" });
      expect(result.state).toBe("QUEUED");
      expect(result.jobId).toBe(JOB);
      expect(result.modelNote).toContain("not a finished video");
      expect(db.createMediaJob).toHaveBeenCalledWith(
        expect.objectContaining({ organizationId: ORG, actionType: "video" })
      );
    } finally {
      if (original === undefined) delete process.env.RUNCOMFY_API_TOKEN;
      else process.env.RUNCOMFY_API_TOKEN = original;
    }
  });
});

describe("readMediaJobForAgent", () => {
  it("is scoped to the workspace and reports NOT_FOUND across tenants", async () => {
    db.getMediaJob.mockResolvedValue(null);
    const result = await readMediaJobForAgent({ organizationId: ORG, jobId: JOB });
    expect(result.state).toBe("NOT_FOUND");
    expect(db.getMediaJob).toHaveBeenCalledWith(JOB, ORG);
  });

  it("only exposes an asset url when the row says succeeded", async () => {
    db.getMediaJob.mockResolvedValueOnce(job({ status: "running", assetUrl: null }));
    const running = await readMediaJobForAgent({ organizationId: ORG, jobId: JOB });
    expect(running.state).toBe("PROCESSING");
    expect(running.assetUrl).toBeNull();

    db.getMediaJob.mockResolvedValueOnce(
      job({ status: "succeeded", assetUrl: "/api/studio/assets/x/file" })
    );
    const done = await readMediaJobForAgent({ organizationId: ORG, jobId: JOB });
    expect(done.state).toBe("COMPLETED");
    expect(done.assetUrl).toBe("/api/studio/assets/x/file");
  });
});

describe("cancelMediaJobForAgent", () => {
  it("cancels a queued job and records why", async () => {
    db.getMediaJob.mockResolvedValue(job({ status: "queued" }));
    const result = await cancelMediaJobForAgent({ organizationId: ORG, jobId: JOB });
    expect(result.state).toBe("CANCELLED");
    expect(result.cancelled).toBe(true);
    expect(db.finishMediaJob).toHaveBeenCalledWith({
      id: JOB,
      status: "failed",
      error: CANCELLED_ERROR,
    });
  });

  it("refuses to claim a cancellation on a finished job", async () => {
    db.getMediaJob.mockResolvedValue(job({ status: "succeeded", assetUrl: "/x" }));
    const result = await cancelMediaJobForAgent({ organizationId: ORG, jobId: JOB });
    expect(result.cancelled).toBe(false);
    expect(result.state).toBe("COMPLETED");
    expect(db.finishMediaJob).not.toHaveBeenCalled();
  });
});
