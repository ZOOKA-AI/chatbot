import { describe, expect, it, vi } from "vitest";
import { publicCheckoutEnabled } from "../../lib/saas/commercial-launch";

describe("commercial launch gate", () => {
  it("is open when the switch is not set", () => {
    vi.stubEnv("PUBLIC_PAID_SUBSCRIPTIONS_ENABLED", undefined);
    try { expect(publicCheckoutEnabled()).toBe(true); } finally { vi.unstubAllEnvs(); }
  });
  it.each(["", "1", "TRUE", "true", "yes"])("stays open for %j", value =>
    expect(publicCheckoutEnabled(value)).toBe(true)
  );
  it("closes only on an explicit false", () => {
    expect(publicCheckoutEnabled("false")).toBe(false);
    expect(publicCheckoutEnabled("FALSE")).toBe(true);
  });
});
