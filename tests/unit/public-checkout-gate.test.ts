import { describe, expect, it, vi } from "vitest";
import { launchAllowlist, launchDecision, publicCheckoutEnabled } from "../../lib/saas/commercial-launch";

/** Money is taken only after an explicit opt-in (owner orders 2026-12-03). */
describe("commercial launch gate", () => {
  it("is closed when the switch is not set", () => {
    vi.stubEnv("PUBLIC_PAID_SUBSCRIPTIONS_ENABLED", undefined);
    try {
      expect(publicCheckoutEnabled()).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it.each(["", "1", "TRUE", "yes", "false", "on"])("stays closed for %j", (value) =>
    expect(publicCheckoutEnabled(value)).toBe(false)
  );
  it("opens only on exactly true", () => {
    expect(publicCheckoutEnabled("true")).toBe(true);
  });
});

/**
 * Controlled rollout (owner order 2026-12-03): a named list first, the public expansion after
 * the acceptance runs. The switch still wins: with it off nobody is allowed, listed or not.
 */
describe("launch allowlist", () => {
  const listed = new Set(["owner@zooka-ai.com", "13c70401-c383-4be4-91f2-116065d26e56"]);

  it("refuses everyone while the switch is off", () => {
    expect(
      launchDecision({ email: "owner@zooka-ai.com" }, { enabled: false, allowlist: listed })
    ).toEqual({ allowed: false, mode: "closed", reason: "switch_off" });
  });

  it("allows a listed email", () => {
    expect(
      launchDecision({ email: "Owner@ZOOKA-AI.com" }, { enabled: true, allowlist: listed })
    ).toEqual({ allowed: true, mode: "allowlist" });
  });

  it("allows a listed organization", () => {
    expect(
      launchDecision(
        { email: "someone@else.com", organizationId: "13c70401-c383-4be4-91f2-116065d26e56" },
        { enabled: true, allowlist: listed }
      )
    ).toEqual({ allowed: true, mode: "allowlist" });
  });

  it("refuses an unlisted identity without leaking the list", () => {
    expect(
      launchDecision({ email: "stranger@example.com" }, { enabled: true, allowlist: listed })
    ).toEqual({ allowed: false, mode: "allowlist", reason: "not_listed" });
  });

  it("opens to everyone when the switch is on and the list is empty", () => {
    expect(launchDecision({ email: "anyone@example.com" }, { enabled: true, allowlist: new Set() })).toEqual(
      { allowed: true, mode: "open" }
    );
  });

  it("parses a comma or space separated variable", () => {
    expect([...launchAllowlist("a@x.com, b@y.com  c@z.com")]).toEqual(["a@x.com", "b@y.com", "c@z.com"]);
    expect(launchAllowlist(undefined).size).toBe(0);
  });
});
