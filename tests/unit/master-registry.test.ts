import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

type Requirement = {
  id: string;
  title: string;
  orders: string[];
  status: string;
  owner: string;
  test: string;
  evidence: string[];
  blocker?: string;
};
type Registry = {
  statuses: string[];
  owners: string[];
  constraints: string[];
  orders: { id: string; title: string; date: string; source: string }[];
  requirements: Requirement[];
};

const registry = JSON.parse(
  readFileSync(join(process.cwd(), "docs/registry/acceptance.json"), "utf8")
) as Registry;

describe("unified master registry", () => {
  it("gives every order and requirement a unique id", () => {
    const orderIds = registry.orders.map((order) => order.id);
    const requirementIds = registry.requirements.map((req) => req.id);
    expect(new Set(orderIds).size).toBe(orderIds.length);
    expect(new Set(requirementIds).size).toBe(requirementIds.length);
    for (const id of orderIds) expect(id).toMatch(/^ORD-\d{3}$/);
    for (const id of requirementIds) expect(id).toMatch(/^REQ-\d{3}$/);
  });

  it("keeps every order: each one is covered by at least one requirement", () => {
    const covered = new Set(registry.requirements.flatMap((req) => req.orders));
    for (const order of registry.orders) {
      expect(covered.has(order.id), `${order.id} has no requirement`).toBe(true);
      expect(order.source.length).toBeGreaterThan(0);
    }
  });

  it("links every requirement to a known order, owner, status and test", () => {
    const orderIds = new Set(registry.orders.map((order) => order.id));
    for (const req of registry.requirements) {
      expect(req.orders.length, req.id).toBeGreaterThan(0);
      for (const order of req.orders) expect(orderIds.has(order), `${req.id} → ${order}`).toBe(true);
      expect(registry.statuses).toContain(req.status);
      expect(registry.owners).toContain(req.owner);
      expect(req.test.length, `${req.id} needs a test`).toBeGreaterThan(0);
    }
  });

  it("never declares DONE without evidence, and never BLOCKED without a blocker", () => {
    for (const req of registry.requirements) {
      if (req.status === "DONE") expect(req.evidence.length, `${req.id} DONE without evidence`).toBeGreaterThan(0);
      if (req.status === "BLOCKED") expect(req.blocker, `${req.id} BLOCKED without blocker`).toBeTruthy();
    }
  });

  it("keeps the binding constraints and holds no secret", () => {
    const text = JSON.stringify(registry);
    expect(text).toMatch(/50 USD per month/);
    expect(text).not.toMatch(/shpat_|xox[bp]-|sk_live|ghp_|eyJhbGci|-----BEGIN/);
  });
});
