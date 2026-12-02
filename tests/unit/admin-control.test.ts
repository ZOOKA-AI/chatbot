import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/**
 * Every read the control surface makes is a chain of drizzle calls, so the fake is one chainable
 * proxy that resolves to an empty list. The point of these cases is not the SQL — it is what the
 * panel is told when a source cannot be read, which is the difference between "unavailable, here is
 * why" and an invented green light.
 */
const chain: unknown = new Proxy(function () {} as unknown as object, {
  get: (_target, property) => {
    if (property === "then") {
      return (resolve: (value: unknown) => void) => resolve([]);
    }
    return () => chain;
  },
  apply: () => chain,
});

vi.mock("@/lib/db/queries", () => ({
  adminDb: () => chain,
}));

const { getControlSurface } = await import("@/lib/admin/control");

const savedEnv = { ...process.env };

function deployment(overrides: Record<string, unknown>) {
  return {
    uid: "dpl_test",
    name: "chatbot",
    url: "chatbot-test.vercel.app",
    state: "READY",
    target: "production",
    created: Date.parse("2026-12-02T15:29:00.000Z"),
    meta: {
      githubCommitSha: "86c44cd1d3aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      githubCommitMessage: "Merge pull request #424",
    },
    ...overrides,
  };
}

beforeEach(() => {
  delete process.env.VERCEL_TOKEN;
  delete process.env.VERCEL_TEAM_ID;
  delete process.env.WORKER_GITHUB_TOKEN;
});

afterEach(() => {
  process.env = { ...savedEnv };
  vi.unstubAllGlobals();
});

describe("control surface sources", () => {
  it("says why Vercel and GitHub cannot be read instead of guessing a state", async () => {
    const surface = await getControlSurface();

    const vercel = surface.sources.find((source) => source.key === "vercel");
    const github = surface.sources.find((source) => source.key === "github");
    expect(vercel?.state).toBe("unavailable");
    expect(vercel?.detail).toContain("VERCEL_TOKEN");
    expect(github?.state).toBe("unavailable");
    expect(github?.detail).toContain("WORKER_GITHUB_TOKEN");

    // n8n has no key in the app environment, so its row is unavailable with that reason rather
    // than a fabricated "operational".
    const n8n = surface.infra.find((row) => row.service === "n8n");
    expect(n8n?.state).toBe("unavailable");
    expect(n8n?.detail).toContain("n8n API key");
  });

  it("reports production and preview as separate rows from the deployment list", async () => {
    process.env.VERCEL_TOKEN = "test-token";
    process.env.VERCEL_TEAM_ID = "team_test";
    process.env.WORKER_GITHUB_TOKEN = "github-token";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/v6/deployments")) {
          return new Response(
            JSON.stringify({
              deployments: [
                deployment({ target: "preview", state: "ERROR", uid: "dpl_prev" }),
                deployment({ target: "production", state: "READY" }),
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            sha: "86c44cd1d3bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
            commit: { message: "Merge pull request #424\n\nbody", author: { date: "2026-12-02T15:29:00.000Z" } },
          }),
          { status: 200 }
        );
      })
    );

    const surface = await getControlSurface();
    const production = surface.infra.find((row) => row.service === "Vercel" && row.environment === "production");
    const preview = surface.infra.find((row) => row.service === "Vercel" && row.environment === "preview");

    expect(production?.state).toBe("operational");
    expect(production?.detail).toContain("86c44cd1d");
    expect(production?.observedAt).toBe("2026-12-02T15:29:00.000Z");
    expect(preview?.state).toBe("degraded");
  });

  it("does not throw when a provider answers with an error", async () => {
    process.env.VERCEL_TOKEN = "test-token";
    process.env.VERCEL_TEAM_ID = "team_test";
    process.env.WORKER_GITHUB_TOKEN = "github-token";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));

    const surface = await getControlSurface();
    const vercel = surface.sources.find((source) => source.key === "vercel");
    expect(vercel?.state).toBe("unavailable");
    expect(vercel?.detail).toContain("500");
    expect(surface.infra.some((row) => row.service === "n8n")).toBe(true);
  });

  it("returns the read timestamp and the runtime environment with every surface", async () => {
    process.env.VERCEL_ENV = "preview";
    const surface = await getControlSurface();
    expect(surface.environment).toBe("preview");
    expect(Number.isNaN(Date.parse(surface.readAt))).toBe(false);
    expect(surface.approvals).toEqual([]);
    expect(surface.events).toEqual([]);
  });
});
