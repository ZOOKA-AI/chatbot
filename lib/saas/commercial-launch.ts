import { ownerPolicy } from "../policy/owner-policy";

type CollectionDecision = "closed" | "approved";

/**
 * The owner's versioned decision and an explicit deployment opt-in are both required.
 * Preview billing tests can use Stripe TEST fixtures without opening public checkout.
 */
export function publicCheckoutEnabled(
  value = process.env.PUBLIC_PAID_SUBSCRIPTIONS_ENABLED
) {
  const decision: CollectionDecision = ownerPolicy.publicPaidSubscriptions.decision;
  return isCollectionApproved(decision) && value === "true";
}

function isCollectionApproved(decision: CollectionDecision) {
  return decision === "approved";
}
