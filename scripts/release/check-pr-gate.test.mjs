import assert from "node:assert/strict";
import test from "node:test";
import { gateState } from "./check-pr-gate.mjs";

const run = { head_sha: "candidate", event: "pull_request", status: "completed", conclusion: "success" };
const jobs = [{ name: "gate", conclusion: "success", steps: [{ conclusion: "success" }] }];

test("only the current PR head with an executed gate supplies gate evidence", () => {
  assert.equal(gateState("candidate", run, jobs), "TEST VERIFIED");
  assert.equal(gateState("newer", run, jobs), "NOT VERIFIED");
  assert.equal(gateState("candidate", { ...run, event: "workflow_dispatch" }, jobs), "NOT VERIFIED");
  assert.equal(gateState("candidate", run, []), "NOT VERIFIED");
});
test("approval with zero jobs and failed steps do not count as passing", () => {
  assert.equal(gateState("candidate", { ...run, conclusion: "action_required" }, []), "BLOCKED");
  assert.equal(gateState("candidate", run, [{ ...jobs[0], steps: [{ conclusion: "failure" }] }]), "BLOCKED");
});
