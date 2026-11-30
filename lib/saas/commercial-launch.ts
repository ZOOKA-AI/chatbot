/** Separate commercial authorization is required before accepting new subscriptions. */
export function publicCheckoutEnabled(value = process.env.PUBLIC_PAID_SUBSCRIPTIONS_ENABLED) {
  return value === "true";
}
