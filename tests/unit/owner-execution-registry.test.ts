import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

interface Requirement {
  id: string;
  source: string;
  requirement: string;
  owner: string;
  status: string;
  acceptance: string;
  evidence: string[];
}

type Checkpoint = Omit<Requirement, "source" | "requirement" | "acceptance"> & {
  detail: string;
  next: string;
  requirementIds: string[];
  sha?: string;
};

function load<T>(name: string): T {
  return JSON.parse(
    readFileSync(`docs/engineering/owner-execution/${name}.json`, "utf8")
  );
}

const architecture = load<{ requirements: Requirement[] }>("architecture");
const addenda = load<{ requirements: Requirement[] }>("addenda");
const skills = load<{ requirements: Requirement[] }>("skills");
const sovereign = load<{ requirements: Requirement[] }>("sovereign");
const history = load<{
  orders: { id: string; title: string; source: string }[];
  previousRequirements: {
    id: string;
    orders: string[];
    requirementIds: string[];
    originalTitle: string;
    originalAcceptance: string;
  }[];
  requirements: Requirement[];
}>("history");
const checkpoints = load<{
  issue: string;
  production: { url: string; sha: string; deployment: string };
  entries: Checkpoint[];
}>("checkpoints");

const states = [
  "OPEN",
  "IN_PROGRESS",
  "BLOCKED",
  "TESTED",
  "VERIFIED_PRODUCTION",
];
const requirements = [
  ...architecture.requirements,
  ...addenda.requirements,
  ...skills.requirements,
  ...sovereign.requirements,
  ...history.requirements,
];

describe("owner execution registry", () => {
  test("uses unique IDs, valid states and traceable acceptance", () => {
    const rows = [...requirements, ...checkpoints.entries];
    const ids = rows.map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const row of rows) {
      expect(row.id).toMatch(/^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+$/);
      expect(states).toContain(row.status);
      expect(row.owner.trim()).not.toBe("");
      expect(Array.isArray(row.evidence)).toBe(true);
      if (row.status === "TESTED" || row.status === "VERIFIED_PRODUCTION") {
        expect(row.evidence.length, row.id).toBeGreaterThan(0);
      }
    }
    for (const row of requirements) {
      expect(row.requirement.trim(), row.id).not.toBe("");
      expect(row.source.trim(), row.id).not.toBe("");
      expect(row.acceptance.trim(), row.id).not.toBe("");
    }
  });

  test("covers all architecture layers and both versioned skill packs", () => {
    const layers = new Set(
      architecture.requirements.flatMap(
        (row) => row.source.match(/layer_\d\d/g) ?? []
      )
    );
    expect([...layers].sort()).toEqual([
      "layer_01",
      "layer_02",
      "layer_03",
      "layer_04",
      "layer_05",
      "layer_06",
      "layer_07",
      "layer_08",
      "layer_09",
      "layer_10",
      "layer_11",
      "layer_12",
      "layer_13",
    ]);
    const packages = skills.requirements.map((row) => row.source);
    expect(packages).toContain("ZOOKA_GLOBAL_MASTER_SKILLS@1.0.0");
    expect(packages).toContain(
      "ZOOKA_ADVANCED_INTELLIGENCE_AND_CYBER_SHIELD@2.0.0"
    );
  });

  test("keeps the live registry and deployed identity explicit", () => {
    expect(checkpoints.issue).toBe(
      "https://github.com/ZOOKA-AI/platform/issues/344"
    );
    expect(checkpoints.production.url).toBe("https://zooka-ai.com");
    expect(checkpoints.production.sha).toMatch(/^[a-f0-9]{40}$/);
    expect(checkpoints.production.deployment).toMatch(/^dpl_[A-Za-z0-9]+$/);
    const knownRequirements = new Set(requirements.map((row) => row.id));
    for (const row of checkpoints.entries) {
      expect(row.detail.trim(), row.id).not.toBe("");
      expect(row.next.trim(), row.id).not.toBe("");
      expect(row.requirementIds.length, row.id).toBeGreaterThan(0);
      for (const id of row.requirementIds) {
        expect(knownRequirements.has(id), row.id).toBe(true);
      }
      if (row.sha !== undefined) {
        expect(row.sha).toMatch(/^[a-f0-9]{40}$/);
      }
    }
  });

  test("resolves all previously indexed orders to the single acceptance registry", () => {
    const orderIds = new Set(history.orders.map((order) => order.id));
    const ids = new Set(requirements.map((row) => row.id));
    expect(orderIds.size).toBe(history.orders.length);
    expect(orderIds.size).toBeGreaterThanOrEqual(28);
    expect(history.previousRequirements.length).toBeGreaterThanOrEqual(43);
    for (const row of history.previousRequirements) {
      expect(row.orders.length, row.id).toBeGreaterThan(0);
      expect(row.requirementIds.length, row.id).toBeGreaterThan(0);
      expect(row.originalTitle.trim(), row.id).not.toBe("");
      expect(row.originalAcceptance.trim(), row.id).not.toBe("");
      for (const order of row.orders) {
        expect(orderIds.has(order), row.id).toBe(true);
      }
      for (const id of row.requirementIds) {
        expect(ids.has(id), row.id).toBe(true);
      }
    }
  });
});
