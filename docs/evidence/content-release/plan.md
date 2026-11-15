# Content release plan

- [x] Read the Principles section of the pstack-poteto-mode skill.
- [x] Phase A: Frame
- [ ] Phase B: Design the workflow
- [ ] Phase C: Run the loop
- [ ] Phase D: Keep the audit trail
- [ ] Phase E: Verify and hand back

## Architecture exploration

- [x] Ground
- [x] Sketch
- [x] Agree. No optional human design checkpoint requested.
- [ ] Implement
- [ ] Scrap. Only if the chosen design fails its invariants.

## Arena

- [x] Frame
- [x] Fan out
- [ ] Cross-judge
- [ ] Pick
- [ ] Graft
- [ ] Verify

## Swarm

- [x] Frame
- [ ] Fan out
- [ ] Aggregate
- [ ] Report

## Throughput checkpoint

- [x] Blocking first steps. Read authoritative architecture and product handoff. Install pinned dependencies. Verify pre-change generation, typechecks, lint and unit tests. Compare two domain designs. Freeze coordinator-owned schemas before writers start.
- [ ] Independent workstreams. Main domain owner and behavioral tests; Renderer studio and session; provider/account adapters and acceptance checks. Workers get disjoint worktrees and assigned paths.
- [ ] Shared mutable state. Coordinator owns schemas/contracts/configuration/dependencies/generation. No worker edits those artifacts. Integrate sequentially and regenerate once.
- [ ] Smallest safe decomposition. One Content feature and one aggregate owner keep editorial transactions atomic. Split work by process and UI responsibility, not separate writers for related entities.

## Done predicate

F01–F34 meet the handoff and all fourteen acceptance scenarios pass on real artifacts. Milestones 1–3 pass, all prior architecture/security guarantees remain mechanically enforced, and any unavailable live service is reported as UNAVAILABLE rather than simulated PASS.

## Current gates

Product handoff retrieved from the exact user-supplied Page and saved locally. Baseline generation, typechecks, lint, 57 unit tests and six generator checks PASS. API key target chosen, local destination declined, no key created. Cloud account backend not yet provisioned. Local manual work proceeds without claiming F01 or live AI acceptance.
