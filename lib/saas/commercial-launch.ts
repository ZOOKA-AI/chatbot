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

/**
 * Controlled rollout: who may start a paid subscription while the launch is limited.
 *
 * Owner order 2026-12-03 (COMMERCIAL_LAUNCH v1.0): the first customers come from a named
 * allowlist, and the public expansion follows only after the financial and security acceptance
 * runs pass. The list lives in PUBLIC_PAID_ALLOWLIST as comma-separated emails and/or
 * organization ids, so opening to everyone is deleting the variable, never editing code.
 *
 * Three states, in this order:
 *  - closed:    PUBLIC_PAID_SUBSCRIPTIONS_ENABLED is not exactly "true" (the kill switch);
 *  - allowlist: the switch is on and the list is not empty -> only listed identities;
 *  - open:      the switch is on and the list is empty -> everyone, the public expansion.
 */
export type LaunchMode = "closed" | "allowlist" | "open";

export type LaunchDecision = {
  allowed: boolean;
  mode: LaunchMode;
  /** Why a request was refused: the switch, or an identity that is not on the list. */
  reason?: "switch_off" | "not_listed";
};

const SEPARATOR = /[,\s]+/;

/** Reads the allowlist from one comma/space separated variable, lower-cased and trimmed. */
export function launchAllowlist(value = process.env.PUBLIC_PAID_ALLOWLIST): Set<string> {
  const entries = (value ?? "")
    .split(SEPARATOR)
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return new Set(entries);
}

/**
 * Decides whether this identity may open a checkout.
 *
 * A listed email or organization id is enough. An empty list with the switch on means the public
 * expansion, which is the only state where the list is not consulted at all.
 */
export function launchDecision(
  identity: { email?: string | null; organizationId?: string | null },
  options: { enabled?: boolean; allowlist?: Set<string> } = {}
): LaunchDecision {
  const enabled = options.enabled ?? publicCheckoutEnabled();
  if (!enabled) {
    return { allowed: false, mode: "closed", reason: "switch_off" };
  }
  const allowlist = options.allowlist ?? launchAllowlist();
  if (allowlist.size === 0) {
    return { allowed: true, mode: "open" };
  }
  const candidates = [identity.email, identity.organizationId]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .map((value) => value.trim().toLowerCase());
  const allowed = candidates.some((candidate) => allowlist.has(candidate));
  return allowed
    ? { allowed: true, mode: "allowlist" }
    : { allowed: false, mode: "allowlist", reason: "not_listed" };
}
