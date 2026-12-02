/**
 * Public paid subscriptions switch.
 *
 * Owner decision (2026-12-03): the paid plans on zooka-ai.com must be
 * purchasable by the public, so checkout is OPEN unless it is explicitly
 * closed. Set PUBLIC_PAID_SUBSCRIPTIONS_ENABLED="false" to close checkout
 * again (kill switch) without a code change.
 */
export function publicCheckoutEnabled(value = process.env.PUBLIC_PAID_SUBSCRIPTIONS_ENABLED) {
  return value !== "false";
}
