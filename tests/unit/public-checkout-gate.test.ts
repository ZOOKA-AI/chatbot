import registry from "../../policy/owner-policy.json";
import { checkoutDecision, parseOwnerPolicy } from "../../lib/policy/owner-registry";
import { describe, expect, it, vi } from "vitest";
import { ownerCheckoutDecision, publicCheckoutEnabled } from "../../lib/saas/commercial-launch";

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
  it("requires both a valid owner decision and an exact deployment opt-in", () => {
    expect(publicCheckoutEnabled("true")).toBe(ownerCheckoutDecision() === "open");
  });
});

describe("owner policy registry validation", () => {
  const invalid = [
    { ...registry, version: 2 },
    { ...registry, policies: [] },
    { ...registry, policies: registry.policies.slice(1) },
    { ...registry, policies: [registry.policies[0], registry.policies[0]] },
    { ...registry, policies: [{ ...registry.policies[0], value: "yes" }, registry.policies[1]] },
  ];
  it.each(invalid)("rejects malformed registries and defaults to closed", (input) => {
    const parsed = parseOwnerPolicy(input);
    expect(parsed.success).toBe(false);
    expect(checkoutDecision(parsed)).toBe("closed");
  });

  it("accepts the checked-in registry", () => {
    expect(parseOwnerPolicy(registry).success).toBe(true);
  });
});
