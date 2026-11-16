# E01 implementation plan

Goal. Import recordings and documents into the existing source workflow, retaining originals, correction history, passage review, and account isolation.

## Workflow

- [x] Read the Principles section of the pstack-poteto-mode skill.
- [x] Phase A: Frame.
- [x] Phase B: Design the workflow.
- [x] Phase C: Run the loop.
- [x] Phase D: Keep the audit trail.
- [x] Phase E: Verify and hand back.

## Architecture exploration

- [x] Ground.
- [x] Sketch.
- [x] Agree.
- [x] Implement.
- [x] Scrap. skip: The bounded parser and owner interfaces held through implementation.

## Parallel coverage

- [x] Frame.
- [x] Fan out.
- [x] Aggregate.
- [x] Report.

## Design comparison

- [x] Frame.
- [x] Fan out.
- [x] Cross-judge.
- [x] Pick.
- [x] Graft.
- [x] Verify.

## Delivery units

1. Capture the existing source, account, storage, delivery, and approval boundaries. Compare two import designs.
2. Freeze schemas and named commands. Add an import state model with account-bound attempts and immutable original identity.
3. Implement extraction, transcription, original inspection, recovery, and protected reprocessing.
4. Add library and project import controls, passage inspection, corrections, and passage review.
5. Verify existing and imported source journeys through real Electron. Run architecture, generation, type, lint, unit, and package checks.
6. Record E01-01 through E01-13 and acceptance outcomes with PASS, FAIL, or UNAVAILABLE.

## Throughput checkpoint

The critical path is original retention and processing under existing private cloud accounts. Exploration and design candidates may run in parallel. Shared contracts, policy, dependencies, generated aggregates, and integration remain coordinator-owned. Writers receive separate files or worktrees. No deployment, destructive cleanup, or messages to other people are part of this run. Verification creates isolated synthetic cloud accounts only when automatic confirmation prevents email delivery.

Done requires usable imports for every promised format and limit, inspectable originals, no duplicate completed source after retry, protected corrections, passage review before approval, unchanged historical publications, and executable account-isolation evidence. A missing live service or runtime remains UNAVAILABLE.

## PR preparation

- [x] Declare drive mode and resolve the forge. GitHub is the forge; Origin is unavailable.
- [x] Preserve E01 on its own branch and integrate current main.
- [x] Resolve conflicts and regenerate shared transport aggregates.
- [x] Review imported-source and calendar semantics and add a regression.
- [x] Open a ready pull request.
- [x] Verify the merged application and inspect hosted checks and review threads.
- [x] Report the forge verdict and any external blocker without merging. Hosted CI is UNAVAILABLE because the account billing/spending limit blocks startup.
