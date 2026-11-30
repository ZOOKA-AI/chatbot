import { afterEach, describe, expect, it, vi } from "vitest";
import {
  localEngineReadiness,
  resetLocalEngineCache,
} from "@/lib/studio/local-engines";

afterEach(() => {
  resetLocalEngineCache();
  vi.restoreAllMocks();
  vi.resetModules();
  vi.doUnmock("@/lib/studio/local-engines");
});

describe("#340 local engine readiness is probed, not assumed", () => {
  it("reports not ready and names the missing binaries", () => {
    const r = localEngineReadiness(() => false);
    expect(r.ready).toBe(false);
    expect(r.missing).toEqual(["ffmpeg", "ffprobe"]);
    expect(r.detail).toContain("ffmpeg and ffprobe are not installed");
  });

  it("names only the binary that is actually missing", () => {
    const r = localEngineReadiness((bin) => bin === "ffmpeg");
    expect(r).toMatchObject({ ready: false, missing: ["ffprobe"] });
    expect(r.detail).toContain("ffprobe is not installed");
  });

  it("is ready only when both binaries answer", () => {
    expect(localEngineReadiness(() => true)).toMatchObject({ ready: true, missing: [] });
  });

  it("the real probe returns a boolean without throwing on a missing binary", () => {
    const r = localEngineReadiness();
    expect(typeof r.ready).toBe("boolean");
  });
});

describe("#340 both Studio endpoints consume the probe", () => {
  const missing = { ready: false as const, missing: ["ffmpeg" as const], detail: "ffmpeg is not installed on this server, so render and edit cannot run" };

  it("/api/studio/providers: local-ffmpeg is blocked with engine_missing", async () => {
    vi.doMock("@/lib/studio/local-engines", () => ({ localEngineReadiness: () => missing }));
    const { localProvider } = await import("@/lib/studio/providers");
    const status = await localProvider.status();
    expect(status).toMatchObject({ ready: false, provider: "local-ffmpeg", blocked: "engine_missing" });
    expect(status.detail).toContain("ffmpeg");
  });

  it("/api/studio/gateway: local-engines is not ready with code engine_missing", async () => {
    vi.doMock("@/lib/studio/local-engines", () => ({ localEngineReadiness: () => missing }));
    const { localGatewayProvider } = await import("@/lib/studio/gateway/providers");
    expect(localGatewayProvider.readiness()).toMatchObject({ ready: false, code: "engine_missing" });
  });

  it("both stay ready when the binaries answer", async () => {
    vi.doMock("@/lib/studio/local-engines", () => ({
      localEngineReadiness: () => ({ ready: true, missing: [], detail: "ok" }),
    }));
    const { localProvider } = await import("@/lib/studio/providers");
    const { localGatewayProvider } = await import("@/lib/studio/gateway/providers");
    expect((await localProvider.status()).ready).toBe(true);
    expect(localGatewayProvider.readiness()).toMatchObject({ ready: true, code: "ready" });
  });
});
