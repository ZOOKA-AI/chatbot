import { describe, expect, it, vi } from "vitest";
import { publicCheckoutEnabled } from "../../lib/saas/commercial-launch";

describe("commercial launch gate", () => {
  it("closes new checkout by default", () => {
    vi.stubEnv("PUBLIC_PAID_SUBSCRIPTIONS_ENABLED", undefined);
    try { expect(publicCheckoutEnabled()).toBe(false); } finally { vi.unstubAllEnvs(); }
  });
  it.each(["", "false", "1", "TRUE"])("rejects %j", value => expect(publicCheckoutEnabled(value)).toBe(false));
  it("requires explicit opt-in", () => expect(publicCheckoutEnabled("true")).toBe(true));
});
