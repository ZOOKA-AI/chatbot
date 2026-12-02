/**
 * Public paid subscriptions switch: CLOSED unless a person sets it to exactly "true".
 *
 * Owner orders 2026-12-03 (00:30 and 01:44 UAE, #344): real payment collection stays closed until
 * legal and commercial readiness and final price approval; Stripe work in TEST only. #439 made
 * checkout open-by-default; that is reverted here. A switch that takes money must be an explicit
 * opt-in, never the absence of a variable. Before setting "true": run the live Stripe setup on
 * /admin/billing, confirm a signed Stripe event returns 200, then set the variable.
 */
export function publicCheckoutEnabled(value = process.env.PUBLIC_PAID_SUBSCRIPTIONS_ENABLED) {
  return value === "true";
}
