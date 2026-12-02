import "server-only";

import registryFile from "@/data/credential-registry.json";

/**
 * The credential control center reads this registry, and this registry holds no secrets.
 *
 * Every entry says where a credential lives, what it may do, when it was last proven and what is
 * still missing. A value is never part of this file: the vault, the environment and the providers
 * themselves hold the values, and the admin page must not be able to print one.
 */
export type CredentialStatus =
  | "live"
  | "dead"
  | "blocked"
  | "missing"
  | "not_a_secret"
  | "unused";

export type CredentialEntry = {
  id: string;
  service: string;
  account: string;
  email: string;
  type: string;
  storage: string;
  scopes: string[];
  created: string;
  expiry: string;
  last_verified: string;
  evidence: string;
  renewable: string;
  status: CredentialStatus;
  agent: string;
  gap: string;
};

type RegistryFile = {
  name: string;
  scope: string;
  generated_at: string;
  owner: string;
  steward_agent: string;
  rules: string[];
  entries: CredentialEntry[];
};

const registry = registryFile as RegistryFile;

export const credentialRegistry = registry;

export type CredentialSummary = {
  total: number;
  live: number;
  dead: number;
  blocked: number;
  missing: number;
  notASecret: number;
  unused: number;
  /** Entries whose stored value is a description rather than a credential. */
  needsRecording: CredentialEntry[];
  /** Entries that cannot work until the owner signs in somewhere. */
  ownerOnly: CredentialEntry[];
};

const OWNER_ONLY_MARKERS = [
  "owner tap required",
  "owner signs in",
  "owner-only rotation",
  "one-time sign-in",
  "needs a key from the owner",
  "cannot be created without the owner",
];

export function summarizeCredentials(
  entries: CredentialEntry[] = registry.entries
): CredentialSummary {
  const count = (status: CredentialStatus) =>
    entries.filter((entry) => entry.status === status).length;
  return {
    total: entries.length,
    live: count("live"),
    dead: count("dead"),
    blocked: count("blocked"),
    missing: count("missing"),
    notASecret: count("not_a_secret"),
    unused: count("unused"),
    needsRecording: entries.filter((entry) => entry.status === "not_a_secret"),
    ownerOnly: entries.filter((entry) =>
      OWNER_ONLY_MARKERS.some((marker) => entry.gap.toLowerCase().includes(marker))
    ),
  };
}

export const STATUS_LABELS: Record<CredentialStatus, { ar: string; en: string }> = {
  live: { ar: "يعمل", en: "Live" },
  dead: { ar: "منتهٍ", en: "Dead" },
  blocked: { ar: "محجوب", en: "Blocked" },
  missing: { ar: "غير موجود", en: "Missing" },
  not_a_secret: { ar: "ليس قيمة سرية", en: "Not a secret value" },
  unused: { ar: "غير مستخدم", en: "Unused" },
};
