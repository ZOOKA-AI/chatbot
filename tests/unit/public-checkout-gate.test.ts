import { describe, expect, it } from "vitest";
import { publicCheckoutEnabled } from "../../lib/saas/commercial-launch";

describe("commercial launch gate", () => {
  it("is open when no kill switch is set", () => {
    expect(publicCheckoutEnabled()).toBe(true);
  });
  it.each([undefined, "", "false", "1", "TRUE", "yes"])("stays open for %j", value =>
    expect(publicCheckoutEnabled(value as string | undefined)).toBe(true)
  );
  it("closes only on an explicit true", () => {
    expect(publicCheckoutEnabled("true")).toBe(false);
  });
});
