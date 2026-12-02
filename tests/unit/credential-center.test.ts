import { describe, expect, test } from "vitest";

import {
  credentialRegistry,
  STATUS_LABELS,
  summarizeCredentials,
} from "@/lib/admin/credentials";

/**
 * The credential control center is only safe if the registry it renders cannot carry a value.
 * These tests fail the build if someone later adds one, or if a summary number stops matching
 * the entries it claims to count.
 */
const SECRET_FIELDS = ["value", "secret", "token", "password", "passphrase", "apiKey", "clientSecret"];
const SECRET_SHAPES = [
  /^sk_live_/, /^sk_test_/, /^rk_live_/, /^ghp_/, /^github_pat_/, /^xoxb-/,
  /^eyJ[A-Za-z0-9_-]{10,}\./, /^[A-Za-z0-9_-]{40,}$/, /^\d{8,10}:[A-Za-z0-9_-]{30,}$/,
];

describe("credential registry", () => {
  test("no entry carries a secret field", () => {
    for (const entry of credentialRegistry.entries) {
      for (const field of SECRET_FIELDS) {
        expect(Object.keys(entry)).not.toContain(field);
      }
    }
  });

  test("no string in the registry looks like a live token", () => {
    const flat = JSON.stringify(credentialRegistry);
    for (const shape of SECRET_SHAPES) {
      expect(flat).not.toMatch(shape);
    }
  });

  test("every entry is complete and its status has a label", () => {
    for (const entry of credentialRegistry.entries) {
      expect(entry.id).toBeTruthy();
      expect(entry.service).toBeTruthy();
      expect(entry.storage).toBeTruthy();
      expect(entry.last_verified).toBeTruthy();
      expect(STATUS_LABELS[entry.status]).toBeTruthy();
    }
  });

  test("ids are unique", () => {
    const ids = credentialRegistry.entries.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("the summary counts what it says it counts", () => {
    const summary = summarizeCredentials();
    const entries = credentialRegistry.entries;
    expect(summary.total).toBe(entries.length);
    expect(summary.live).toBe(entries.filter((entry) => entry.status === "live").length);
    expect(summary.dead).toBe(entries.filter((entry) => entry.status === "dead").length);
    expect(summary.missing).toBe(entries.filter((entry) => entry.status === "missing").length);
    expect(
      summary.live + summary.dead + summary.blocked + summary.missing +
        summary.notASecret + summary.unused
    ).toBe(summary.total);
  });

  test("Royal Haroon credentials stay out of this registry", () => {
    // The rules text names Royal Haroon to state the exclusion, so the check is on the entries:
    // no Royal-owned account and no Royal vault key may be listed as a ZOOKA credential.
    const royalKeys = ["snapchat_oauth_royal", "snapchat_profile_oauth_royal", "snap_capi_royal"];
    for (const entry of credentialRegistry.entries) {
      expect(entry.id.startsWith("royal")).toBe(false);
      for (const key of royalKeys) {
        expect(entry.storage).not.toContain(key);
      }
      expect(entry.account.toLowerCase()).not.toContain("royal_cleaning");
    }
  });
});
