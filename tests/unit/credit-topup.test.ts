import { describe, expect, it } from "vitest";

import {
  TOPUP_METADATA_KIND,
  creditsTopupEnabled,
  planTopup,
  topupDescription,
  topupFromSession,
  topupLedgerKey,
} from "../../lib/saas/credit-topup";

/** Buying credits runs in Stripe TEST mode only, behind its own switch (owner order 2026-12-03). */
describe("credit top-up switch", () => {
  it("is off unless the variable is exactly true", () => {
    expect(creditsTopupEnabled(undefined)).toBe(false);
    for (const value of ["", "1", "TRUE", "yes", "on", "false"]) {
      expect(creditsTopupEnabled(value)).toBe(false);
    }
    expect(creditsTopupEnabled("true")).toBe(true);
  });
});

describe("planTopup", () => {
  it("prices every published pack at 100 credits per USD", () => {
    expect(planTopup("mini")).toEqual({ packId: "mini", usd: 5, credits: 500, amount: 500 });
    expect(planTopup("basic")?.credits).toBe(1000);
    expect(planTopup("plus")?.credits).toBe(1500);
    expect(planTopup("boost")?.credits).toBe(2000);
    expect(planTopup("power")?.credits).toBe(3000);
    expect(planTopup("max")?.credits).toBe(5000);
    expect(planTopup("ultra")?.credits).toBe(10_000);
  });

  it("refuses anything that is not a published pack", () => {
    expect(planTopup("free")).toBeNull();
    expect(planTopup("MINI")).toBeNull();
    expect(planTopup("")).toBeNull();
    expect(planTopup(undefined)).toBeNull();
    expect(planTopup(20)).toBeNull();
    expect(planTopup({ id: "mini" })).toBeNull();
  });

  it("shows the buyer the credits, not a number to interpret", () => {
    const plan = planTopup("boost");
    expect(plan && topupDescription(plan)).toBe("2,000 ZOOKA Credits (100 credits per USD)");
  });
});

describe("topupFromSession", () => {
  const paid = {
    id: "cs_test_123",
    payment_status: "paid",
    amount_total: 2000,
    currency: "usd",
    metadata: {
      kind: TOPUP_METADATA_KIND,
      organizationId: "13c70401-c383-4be4-91f2-116065d26e56",
      pack: "boost",
      credits: "2000",
    },
  };

  it("turns a paid credit session into a grant with a stable ledger key", () => {
    expect(topupFromSession(paid)).toEqual({
      organizationId: "13c70401-c383-4be4-91f2-116065d26e56",
      credits: 2000,
      key: topupLedgerKey("cs_test_123"),
      reference: "cs_test_123",
      packId: "boost",
      amountTotal: 2000,
      currency: "usd",
    });
    expect(topupLedgerKey("cs_test_123")).toBe("stripe:topup:cs_test_123");
  });

  it("ignores a subscription checkout or any other event", () => {
    expect(topupFromSession({ ...paid, metadata: { kind: "plan", organizationId: "o", credits: "1" } })).toBeNull();
    expect(topupFromSession({ ...paid, metadata: null })).toBeNull();
  });

  it("never grants before the money is actually paid", () => {
    expect(topupFromSession({ ...paid, payment_status: "unpaid" })).toBeNull();
    expect(topupFromSession({ ...paid, payment_status: null })).toBeNull();
  });

  it("refuses a session that does not say who gets the credits or how many", () => {
    expect(topupFromSession({ ...paid, id: null })).toBeNull();
    expect(topupFromSession({ ...paid, metadata: { ...paid.metadata, organizationId: "" } })).toBeNull();
    expect(topupFromSession({ ...paid, metadata: { ...paid.metadata, credits: "0" } })).toBeNull();
    expect(topupFromSession({ ...paid, metadata: { ...paid.metadata, credits: "-500" } })).toBeNull();
    expect(topupFromSession({ ...paid, metadata: { ...paid.metadata, credits: "lots" } })).toBeNull();
  });
});
