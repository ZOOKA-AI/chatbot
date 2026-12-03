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
  it("stays closed even for exactly true while the owner decision is closed", () => {
    expect(ownerCheckoutDecision()).toBe("closed");
    expect(publicCheckoutEnabled("true")).toBe(false);
  });
});
