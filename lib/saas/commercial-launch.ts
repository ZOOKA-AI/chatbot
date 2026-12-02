/**
 * Public paid subscriptions switch.
 *
 * Owner decision (2026-12-03): the paid plans on zooka-ai.com must be
 * purchasable by the public. Production had PUBLIC_PAID_SUBSCRIPTIONS_ENABLED
 * explicitly set to "false", which kept checkout closed for every visitor and
 * made /pricing show "paid subscriptions are not open yet".
 *
 * Checkout is therefore OPEN by default and closes only when the operator sets
 * PAID_SUBSCRIPTIONS_DISABLED="true" — a kill switch that needs no code change.
 */
export function publicCheckoutEnabled(value = process.env.PAID_SUBSCRIPTIONS_DISABLED) {
  return value !== "true";
}
