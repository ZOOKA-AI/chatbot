# ZOOKA unified master registry

`acceptance.json` is the single, permanent list of every owner order and every acceptance requirement. Issue **#344** is the live log of checkpoints and evidence. Together they replace conversation memory.

## Start of every session or automated run (every agent)

1. Read `docs/registry/acceptance.json`, then the latest comments on #344.
2. Pick only a requirement whose `owner` is you and whose `status` is not `DONE`. Do not redo `DONE` work.
3. If you need a requirement owned by another agent, comment on #344 first. Never run it in parallel.
4. When you finish a step, add the evidence (PR, commit, deployment, test run, #344 comment) to `evidence` and change `status` in the same PR. Post a checkpoint on #344.

## Rules

- **Statuses:**
  - `DONE` needs at least one evidence link and a named test.
  - `BLOCKED` names its blocker.
  - `NEEDS_VERIFICATION` means it was claimed earlier and has to be re-proven before it counts.
  - `ONGOING` is a standing rule that never closes.
- **Orders are additive:** a new owner order gets a new `ORD-…` id and new or updated `REQ-…` items. It cancels an earlier order only when the owner says so explicitly, and that is recorded on the order.
- **Repeated requirements are merged** into one `REQ` that lists every order it came from. No capability is dropped.
- **Constraints apply to every requirement:** budget, no purchases, no secrets, no fake evidence, isolation and the rest of the `constraints` list.
- The automation keeps running until every requirement is `DONE` (or `ONGOING`) with evidence, and control has been handed to ZOOKA's own engines (REQ-018, REQ-019).

`tests/unit/master-registry.test.ts` fails the gate if the file breaks these rules.
