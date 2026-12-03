import ownerPolicy from "../../policy/owner-policy.json";

/**
 * Public paid subscriptions: two keys, both required.
 *
 * 1. The owner's decision in policy/owner-policy.json (OP-2026-12-03-01 paid_checkout) must be
 *    "open". While it says "closed", nothing opens checkout, not even the deployment switch.
 * 2. The deployment switch PUBLIC_PAID_SUBSCRIPTIONS_ENABLED must be exactly "true".
 *
 * Owner orders 2026-12-03 (00:30 and 01:44 UAE, #344): real payment collection stays closed until
 * legal and commercial approval and final prices; Stripe work in TEST only. #439 (and #447 after
 * it) tried to open checkout by default; a switch that takes money must be an explicit opt-in,
 * never the absence of a variable. The two-key idea comes from #445.
 */
export function publicCheckoutEnabled(value = process.env.PUBLIC_PAID_SUBSCRIPTIONS_ENABLED) {
  return ownerCheckoutDecision() === "open" && value === "true";
}

export function ownerCheckoutDecision(): string {
  return ownerPolicy.policies.find((p) => p.key === "paid_checkout")?.value ?? "closed";
}
