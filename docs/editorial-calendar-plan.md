# Editorial calendar implementation

Goal. Implement E04-01 through E04-12 against the existing Content workspace. Keep planning, approval, and actual publication independent.

## Workflow

- [x] Read the Principles section of the pstack-poteto-mode skill.
- [x] Phase A: Frame.
- [x] Phase B: Design the workflow.
- [x] Phase C: Run the loop.
- [x] Phase D: Keep the audit trail.
- [x] Phase E: Verify and hand back.

The implementation units are shared planning contracts, owner lifecycle and conversation commands, calendar UI and existing-flow integration, then runtime acceptance and review. Each unit ends with its relevant checks. The final gate includes all existing architecture checks and a real Electron journey.

## Throughput checkpoint

- Blocking first steps. Read the authoritative architecture, baseline, and product handoff. Compare two designs before freezing contracts.
- Independent workstreams. Main owner, Renderer, and runtime acceptance have separate writable paths after the shared contract freeze.
- Shared mutable state. The coordinator alone changes contracts, configuration, dependencies, and generated files. Workers receive disjoint write scopes.
- Smallest safe decomposition. One Main worker owns atomic planning and publication changes. One Renderer worker owns the visible calendar and links into existing editor and publication flows.

## Acceptance predicate

Both supported formats can be independently planned, moved, removed, and published through existing controls. Plans survive restarts, content edits, source corrections, archive and restore. Timezone changes preserve dates or instants as appropriate. Proposals cannot overwrite newer plans. Failed saves retain drafts and cannot claim success. Account isolation and the existing approval and export gates remain enforced.

E03 and E01 are not present in the baseline. Their combined journeys remain unavailable. E04 must work independently.

## Design comparison

The independent candidates compared a normalized workspace plan collection with piece-owned planning heads. The design reviewer chose a normalized collection with append-only versions. This retains one owner and makes earlier intentions inspectable. A piece can have one active plan. Removed and fulfilled plans are terminal. Later planning starts a new plan.

Date-only intentions store a date. Timed intentions store local components, an explicit IANA timezone, and the chosen instant. Main checks the correspondence. An ambiguous time requires an explicit instant choice. Preparation remains a separate date.

Each mutation checks the aggregate revision and the piece's latest planning version, including terminal versions. A null version means the piece has never been planned. This prevents a stale unscheduled form from overwriting a plan that was added and removed elsewhere.

Publication fulfillment extends the existing manual record command. It atomically links the selected active plan and publication snapshot. Other publication records and exports never fulfill a plan.

Calendar conversation uses named commands and deterministic answers from the explicitly selected projects and date range. Date requests produce reviewable proposals. Applying checks every captured version and commits all changes together. Unsupported wording returns help without pretending to save. The existing writing assistant and source-grounding pipeline remain separate.

The review rubric covered ownership, E04 behavior, history and conflict safety, old device and cloud workspaces, and implementation scope. The independent reviewer accepted this synthesis with the conditions above. Model the Domain shaped the lifecycle and time unions. Boundary Discipline kept time resolution inside each process. Laziness Protocol avoided extending the writing assistant's grounding pipeline.

## Final verification checkpoint

Production implementation is frozen. The recovered final build, generated consistency, lint, bundle audit, tooling TypeScript, unit/preload/generator tests, six Electron groups, expanded calendar regression, and six Linux package checks pass. All 435 architecture rejection fixtures pass. Independent review has no open code blocker. E04 acceptance is complete for Linux x64.

The final verification added one Renderer correction. Terminal proposals now show recorded values rather than local edits. Its regression failed before the fix and passed after a fresh build. Additional Electron assertions cover draft/source corrections, later plans, approved export, and passed dates. The hosted migration is already applied and is not repeated.

The implementation is committed locally in da4d066 and 8811c8f. The acceptance evidence is a separate documentation commit. No PR, merge, or application deployment was requested by the continuation. The previously approved cloud migration is verified and retained.
