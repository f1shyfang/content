# Candidate B. Dedicated ideas inside the Content workspace

Implement all E03 milestones while preserving F01–F34. Keep dedicated idea records and conversation types inside the existing Content workspace. Production files remain unchanged. Implementation and runtime acceptance are UNAVAILABLE for this design.

Model the Domain determines separate idea types. Make Operations Idempotent determines capture identity and conversion replay. Boundary Discipline keeps pure idea operations outside persistence. Their leaf skills, architecture handoff, interfaces, baseline status, and E03 handoff were read.

## Grounded constraints

`store.ts` already serializes aggregate writes and cloud compare-and-set. Its mutation helper supports idempotent lookup before revision rejection. `content.ts` project requests require project IDs, brief context, and channels. Widening them for ideas would spread target branches through established consumers.

`editorial.ts` always resolves project source IDs to current source revisions. Directly linking an older idea reference would substitute current material. `services.ts` owns network access and strict grounding review. `session.ts` guards account epochs and uncertain mutations. `entrypoint.tsx` remounts private state on account change.

The checked-in cloud RPC requires exactly 17 top-level keys. New workspace arrays require a backend validation migration. Remote equivalence was not inspected here.

## Shared field sketch

Retain schema version 1. Add optional bounded arrays `ideas`, `ideaRequests`, `ideaMessages`, and `ideaProposals`. Normalize absent collections at owner loading. Do not introduce defaults into strict IPC input schemas.

- Idea contains `id`, `captureId`, `captureTitle`, immutable `originalThought`, editable `title`, `notes`, `development`, `triage`, `starred`, `tags`, `archived`, `version`, `sources`, nullable `projectId`, and timestamps.
- Development contains audience, angle, benefit, takeaway, and nullable preferred format.
- Source reference contains its own ID, source ID, immutable revision ID, captured title/reference/date, and either whole-source selection or `{start,end,text}` excerpt selection.
- Idea request contains idea ID, captured idea version and wording, selected immutable references, include-history choice, purpose, prompt, retry identity, status, error, and timestamp.
- Idea message contains idea ID, request ID, role, text, and timestamp.
- Idea proposal contains idea/request IDs, base idea version, change, accepted change, explanation, status, applied version, and timestamp.
- Change permits discussion, angles, append-note, and development-field updates. It cannot change triage, priority, archive, conversion, or project state.

Triage, star, archive, and project linkage are independent. Idea version increases on saved idea edits, not request completion. Capture payload remains available after renaming so replay can reject a reused capture ID with different input. Similar thoughts with different IDs remain valid.

Main verifies excerpt offsets against the selected immutable revision. Changed heads never replace references automatically. Missing references remain visible without invalidating the entire workspace. They cannot silently become AI evidence or conversion material.

## Command sketch

Mutations use existing `{revision,id}` results and strict inputs containing expected aggregate revision and account epoch.

`captureIdea` accepts capture ID, thought, and optional title. `saveIdea` accepts idea ID, expected idea version, and editable fields. `setIdeaArchived`, `linkIdeaSource`, and `removeIdeaSource` perform narrow changes. `startIdeaAssistance`, stop/retry, apply, and dismiss use dedicated records.

`previewIdeaConversion` is a queued read. Return account epoch, idea version, selected reference identities, observed source heads, proposed name, selected development fields, and computed brief. `convertIdea` validates these values inside the owner queue. Passing a fresh aggregate revision must never legitimize an old preview.

## Conversion and recovery

Check authority first. If the idea already links a project, return it before revision rejection. Otherwise validate preview context, clone the aggregate, create project and brief, set the idea link, and commit once. A lost reply reconciles through the durable link. Cloud conflicts cannot leave partial linkage.

Materialize each selected whole revision or excerpt as an ordinary source snapshot with explicit original-source/revision/excerpt provenance. Link these snapshots to the project. This preserves exact selected context without changing every project context, review, approval, and provider consumer. Explain snapshots in preview. Replays create none twice. Later idea or original-source edits cannot modify project approval.

Only explicitly selected development fields enter the brief. Map benefit to payoff. Notes and unaccepted discussion stay accessible through the idea. Leave incomplete fields blank. Create no piece or approval. Derive the reverse project link by finding its originating idea.

## Assistance and Renderer

Add private `generateIdea` alongside project generation. Keep fetch in `services.ts`; reuse bounded correction and independent field/claim grounding. Idea wording guides intent but proves no external facts. Selected sources alone support assertions. Unsourced assistance can offer questions and explicit hypotheses.

Extend existing request cancellation, account-epoch checks, and shutdown recovery to idea requests. Apply compares captured idea/source context. Stale proposals remain readable and require refreshed review.

Add Ideas navigation and global quick capture. Keep drafts keyed by idea within the account-keyed subtree. Preserve dirty text during refresh, failure, and navigation. Retain capture ID until uncertain outcome resolves. Reuse source capture with a saved-source callback. Failed subsequent linking retains the source and offers retry. Provide independent filters, current/missing source labels, visible chat context, keyboard forms, and narrow-screen layout.

## Ownership and verification

Coordinator owns shared schemas/contracts, generated files, integration docs, and SQL. One Main implementer owns pure `ideas.ts` plus narrow `store.ts` edits. Another owns provider helpers and tests. Renderer owns idea files and scoped navigation/library integration. No helper receives the storage handle.

Reject a separate feature/store. Cross-feature edges are prohibited and two file writes cannot provide atomic conversion without a new transaction protocol.

SQL must accept exact legacy and expanded shapes while retaining quotas, RLS, and compare-and-set. Read back deployment and test two-account isolation. Old clients must fail closed on new keys.

Required evidence includes capture replay, restart, source changes/missing references, delayed AI, stale apply/preview, conversion fault/race/replay, archive preservation, account switching, legacy fixtures, all 16 E03 scenarios, converted-project approval/export, keyboard/mobile flows, grounding replays/live provider, and existing architecture/type/unit/Electron/package gates. No such checks ran here. E01/E04 combined journeys remain explicitly UNAVAILABLE when absent.
