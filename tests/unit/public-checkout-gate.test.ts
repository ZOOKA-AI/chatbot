import { describe, expect, it, vi } from "vitest";
import { ownerPolicy } from "../../lib/policy/owner-policy";
import { publicCheckoutEnabled } from "../../lib/saas/commercial-launch";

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
  it("rejects even an explicit deployment opt-in while the owner order is closed", () => {
    expect(ownerPolicy.publicPaidSubscriptions.decision).toBe("closed");
    vi.stubEnv("PUBLIC_PAID_SUBSCRIPTIONS_ENABLED", "true");
    try {
      expect(publicCheckoutEnabled()).toBe(false);
      expect(publicCheckoutEnabled("true")).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
