import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  run: vi.fn(),
  values: vi.fn(),
  persistFile: vi.fn(),
}));

vi.mock("node:child_process", async () => {
  const { promisify } = await import("node:util");
  const execFile = Object.assign(() => {}, { [promisify.custom]: mocks.run });
  return { execFile };
});

vi.mock("node:fs/promises", async (importOriginal) => ({
  ...await importOriginal<typeof import("node:fs/promises")>(),
  access: vi.fn().mockResolvedValue(undefined),
  unlink: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/db/queries", () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [
      { id: "asset", kind: "image", storagePath: "blob:source", projectId: null },
    ] }) }) }),
    insert: () => ({ values: mocks.values }),
  },
}));

vi.mock("@/lib/studio/storage", () => ({
  assertDurableStorageConfigured: vi.fn(),
  assertDurableStoragePath: (path: string) => path,
  deleteStoredBytes: vi.fn(),
  materialize: vi.fn().mockResolvedValue("/tmp/source"),
  persistBytes: vi.fn(),
  persistFile: mocks.persistFile,
  readStoredBytes: vi.fn(),
  withScratch: (fn: (directory: string) => Promise<unknown>) => fn("/tmp"),
}));

import { editImage } from "@/lib/studio/media";
import { synthesizeArabic } from "@/lib/studio/tts";
import { jobDiagnostic, readJobDiagnostic } from "@/lib/studio/job-diagnostics";
import { StudioError } from "@/lib/studio/errors";

function stored() {
  const row = mocks.values.mock.calls.at(-1)?.[0];
  return { row, diagnostic: JSON.parse(row.error) };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("STUDIO_PIPER_VOICE", "/voice.onnx");
  mocks.values.mockReturnValue({ returning: async () => [{ id: "job-1" }] });
});

describe("studio job diagnostics", () => {
  it.each([
    ["engine_missing", Object.assign(new Error("spawn failed"), { code: "ENOENT" })],
    ["ffmpeg_failed", new Error("https://example.test/a?token=abc Authorization: ******")],
    ["timeout", Object.assign(new Error("timed out"), { killed: true })],
  ])("records %s from ffmpeg without command output", async (code, failure) => {
    mocks.run.mockRejectedValue(failure);
    await expect(editImage({
      organizationId: "org-a",
      assetId: "asset",
      operation: { op: "resize", width: 100, height: 100 },
    })).rejects.toMatchObject({ code, jobId: "job-1" });
    expect(stored()).toMatchObject({
      row: { organizationId: "org-a", status: "failed", prompt: "" },
      diagnostic: { code },
    });
    expect(stored().row.error).not.toMatch(/token|Bearer|example/);
  });

  it("records ffprobe failure after encoding", async () => {
    mocks.run.mockResolvedValueOnce({ stdout: "" }).mockRejectedValueOnce(new Error("bad media"));
    await expect(editImage({
      organizationId: "org-a",
      assetId: "asset",
      operation: { op: "resize", width: 100, height: 100 },
    })).rejects.toMatchObject({ code: "unreadable_media" });
    expect(stored().diagnostic.code).toBe("unreadable_media");
  });

  it("distinguishes storage failure from an encoder failure", async () => {
    mocks.run.mockResolvedValueOnce({ stdout: "" }).mockResolvedValueOnce({ stdout: '{"streams":[]}' });
    mocks.persistFile.mockRejectedValue(new StudioError("storage_failed", "upload failed ?token=abc"));
    await expect(editImage({
      organizationId: "org-a",
      assetId: "asset",
      operation: { op: "resize", width: 100, height: 100 },
    })).rejects.toThrow();
    expect(stored().diagnostic.code).toBe("storage_failed");
    expect(stored().row.error).not.toContain("abc");
  });

  it("records a Piper failure without the script or subprocess output", async () => {
    mocks.run.mockResolvedValueOnce({ stdout: "ok" });
    const failed = Promise.reject(new Error("Authorization: ****** ?token=abc"));
    Object.assign(failed, { child: { stdin: { end: vi.fn() } } });
    mocks.run.mockReturnValueOnce(failed);
    await expect(synthesizeArabic({ organizationId: "org-a", text: "مرحبا" }))
      .rejects.toMatchObject({ code: "tts_failed", jobId: "job-1" });
    expect(stored().diagnostic.code).toBe("tts_failed");
    expect(stored().row.error).not.toMatch(/مرحبا|Bearer|token/);

    const success = Promise.resolve({ stdout: "" });
    Object.assign(success, { child: { stdin: { end: vi.fn() } } });
    mocks.run.mockReturnValueOnce(success).mockRejectedValueOnce(new Error("encoder failed"));
    await expect(synthesizeArabic({ organizationId: "org-a", text: "مرحبا" }))
      .rejects.toMatchObject({ code: "encode_failed", jobId: "job-1" });
    expect(stored().diagnostic.code).toBe("encode_failed");
  });

  it("reads only allowlisted diagnostics and never trusts stored detail", () => {
    expect(readJobDiagnostic(jobDiagnostic("ffmpeg_failed"))).toEqual({
      code: "ffmpeg_failed", detail: "The media encoder failed.",
    });
    expect(readJobDiagnostic('{"code":"ffmpeg_failed","detail":"?token=abc"}')?.detail)
      .not.toContain("token");
    expect(readJobDiagnostic('{"code":"other","detail":"secret"}')).toBeNull();
  });
});
