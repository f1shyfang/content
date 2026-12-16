# Frozen G0 interfaces

Authoritative requirements: electron-architecture-handoff.md sections 4–7.

Process roots and four independent compiler programs are fixed. Neutral contracts use Zod 3 strict schemas; defineContract({version:1,commands:{name:{input,output}},events:{name:schema}}). Public DTOs derive from schemas. Result and ErrorCode live in shared/types/ipc.ts. All adapters must bound JSON before parsing schemas.

Main features export createFeature(deps) returning {handlers,dispose}; generated Main composition owns instantiation. Status-only deps are {publish:(event:string,value:unknown)=>void}. Resources will be concrete named handles after G1, never a path-taking service.

Main ipc/public.ts exports registerFeature(id,contract,handlers), publishFeature(id,event,schema,value), initializeIpc(registry), disposeIpc(). Main generated/features.generated.ts exports registerFeatures(), returning disposers; it imports these public adapters, feature contracts and createFeature. Window/session registry belongs to A. Bootstrap calls generated registration once before creating windows.

Preload transport exports invoke(channel,inputSchema,outputSchema,value) => Promise<Result<Output>> and subscribe(channel,eventSchema,listener) => idempotent unsubscribe. Generated capabilities.generated.ts exports desktop, with literal named wrappers and channels feature:<id>:v1:command:<method>, feature:<id>:v1:event:<event>. Zero-input methods transport null. onChanged subscribes changed. bridge.ts only exposes generated desktop.

Renderer generated/features.generated.tsx exports FeatureRouter. It discovers metadata at generation time, uses lazy entrypoint components with api prop restricted to that feature, and reads Desktop only through client/desktop.ts. Default feature is lexicographically first; zero features renders an empty shell. Generated shared Desktop derives only from contracts. Generated owners aggregate path is architecture/owners.yaml.

No feature is shipped until generated. The temporary G0 foundation method is removed at integration. Coordinator alone edits package/lock, global configs, shared contracts, generated aggregates and integration documentation. Agents supply executable evidence and disclose incomplete tests; no architectural waivers.

## Scratchpad contract freeze (after G1)

Schemas: src/shared/schemas/scratchpad.ts; commands: shared/contracts/scratchpad/contract.ts. list(null) -> snapshot; create/update -> {revision,entry}; remove -> {revision,id}; changed -> {revision}. Strict schemas and bounded UTF8 text/revision/UUID/collection constraints. No public status command on scratchpad. E/F must not hand-edit shared contracts or generated aggregates.

Main persistence/public.ts exports ResourceHandle<Resource extends string> {read():Promise<string|null>;replace(contents:string):Promise<void>} with a private invariant resource identity; createResourceHandle(dataDirectory,resource) called only by generated composition. Factory derives resources/<feature>/<suffix>.json; no Renderer paths. Scratchpad createFeature({entries:ResourceHandle<'scratchpad.entries'>,publish:(event:string,value:unknown)=>void}) is async and returns {handlers,dispose}; disposal drains queue. Owner handler checks context.isAuthorized() inside serial queue. Result errors use safe known code/message/requestId; Main transport replaces safe messages/IDs. Store state initialization precedes handlers/window. Handle replace faults distinguish before rename versus after rename; after-rename uncertainty faults store unavailable. Owner publishes only after durable acknowledgement.

Renderer api prop is Desktop['scratchpad']; client reads global once, router injects only this namespace. Snapshot and draft stay distinct. subscribe before list, revision watermark, at most one refresh plus dirty flag, focus reconciliation; on CONFLICT preserve draft and require explicit resubmission; uncertain mutation blocks further writes until a successful serialized list. No retry of writes.


## Audit remediation capability and source contracts

The wire contract, persistence format and revision semantics are unchanged. ResourceHandle is Main-private and invariant in its literal resource ID; generated factory inference uses the existing literal calls. A brand prevents interchange and creation through ordinary structural assignment, while a separate bound-source audit rejects widening and delegation before their type identity can be erased. Generated composition passes a literal factory result as the exact feature property; the feature entry passes that property directly to its declared owner exactly once. The owner alone reads/replaces it, may keep a private local method alias, and may use its private identity guard. Structural helpers, retained wiring aliases, wrappers, unrelated consumers, factory exports and cross-feature delegation fail ARCH-OWNER-001. Arbitrary malicious casts, hostile Main code and replacement of trusted checks remain outside this source-code threat model.

Build admission permits the fixed production HTML and process entries, source/declaration roots plus classified runtime dependencies/virtual modules. A new executable location requires an explicit protected classification change. Source/type edges are checked before emit; complete graph/output admission and ASAR byte provenance supplement them. Development optimizer modules require audited dependency provenance. Shared retained data cannot mutate or escape as mutable state; function-local validation collections and immutable declarative schemas/constants remain supported. Every resolved shared edge preserves contract/schema direction and feature ID; feature Desktop types use the literal own namespace directly, including supported import aliases.

## Single-maintainer review workflow

The sole human maintainer reviews architecture changes. AC15 requires local exception validation, without CODEOWNERS, independent approval or hosted merge protection. Doctor performs local and Electron checks without GitHub settings queries. This changes no product adapter, process boundary, shared contract or ownership interface. Exception metadata cannot activate suppressions; active entries continue to fail closed pending an explicit owner-reviewed checker change. See [authorization](hosted-protection.md).

## Content first-release extension

`shared/schemas/content.ts` defines the strict normalized workspace and immutable source, brief and piece revisions. `shared/contracts/content/contract.ts` declares literal business commands for workspace reads, editorial mutations, exact delivery, proposals and account access. Editorial mutations supply the expected aggregate revision. Delivery captures the current approved selection in Main. The changed event includes revision and account epoch. No public path, SQL, arbitrary channel or generic command dispatcher is added.

Generated composition injects `ResourceHandle<'content.workspace'>` directly into the Content entrypoint and then its sole owner. `features/content/store.ts` serializes edits, approves exact revision/context/review identities, rejects stale proposals and reconciles uncertain writes. `services.ts` owns the only feature network capability. Authentication never falls back to a device write after an account session expires. Renderer clears private state on account epoch changes.

The exact public Main delivery edge is `features/content/store.ts` to `startup/delivery.ts`. That adapter obtains a native save destination and calls `persistence/export.ts`; only approved public text is copied or exported. The Renderer cannot supply a filesystem path. Network, clipboard and delivery authority have explicit negative architecture fixtures. See [Content architecture](content-architecture.md) and [service setup](content-service-setup.md).

`exportDelivery({exportId,projectId,pieceId})` accepts a UUID and exactly one non-null selector. It starts a Content-owned operation and returns `pending`, `completed` with a delivery receipt, or `failed` with a safe code and `fileSaved` flag. `getExportStatus({exportId})` reads the same status. Every invoke retains its ten-second deadline; Renderer retries only status reads after transient failures. Main retains the latest 32 operation IDs within the current account epoch and admits one native export dialog at a time. Reusing a retained ID with the same selector returns its status; a different selector conflicts. Account changes clear retained statuses. Dialog waiting occurs outside the workspace queue; accepted file writing and history recording drain through the owner queue. See [export verification and limits](content-export.md).

Content assistance requests include optional `includeHistory` and `includeReview` flags. Main interprets an omitted flag as true for existing persisted requests. An explicit false removes prior messages/proposals or review state from the provider payload. Explicit retry retains the context flags and captures current target and source revisions. Renderer exposes both choices before sending. The provider response schema permits only change kinds valid for the captured target and selection. Body variants distinguish one LinkedIn segment from an ordered X thread. Runtime schema and owner validation remain authoritative before any proposal is saved or applied.

Applied proposals retain their original `change` and optionally record `appliedChange`, the actual accepted edit. New applications populate it atomically with the resulting revision and status. Older workspace records remain readable. History and provider context distinguish the original proposal from the accepted result; the saved brief remains authoritative.

Content generation now performs a separate source-grounding review before returning a candidate to the owner. Every generated text field, including explanations, has a required entry in the reviewer response schema and must receive one validated verdict. Citations reference indexed, unchanged chunks of selected immutable source revisions; the reviewer cannot invent excerpt text. Deterministic app facts can support app-status discussion only. Brief, brand, history and proposals never become factual evidence. Field roles distinguish editorial labels and intent from external factual assertions. One rejected candidate may be corrected and reviewed again while preserving the change kind and output channel; malformed or inconclusive review fails closed. At most four provider calls share one 60-second deadline and cancellation signal. Rejected candidates are not persisted as proposals. This model-assisted filter does not prove semantic entailment or independently verify the supplied sources. No shared wire contract or process boundary changes.

The precision follow-up adds required per-field atomic claim checks inside the private provider review response. Each check classifies source entailment and records any counterexample or uncertainty. Unsupported or uncertain claim checks trigger correction regardless of a positive field verdict; missing or contradictory checks fail closed. Selected source labels and the names of changed brief fields are comparison metadata only. They never support external factual assertions or expose excluded context. The public wire contract and owner persistence path remain unchanged. See [precision verification](content-precision.md).

Content request ownership is local to each Main store instance. Accepted start and retry operations register their IDs until a terminal state is acknowledged. Graceful account shutdown drains accepted writes, reloads and validates the latest cloud workspace, and performs one revision-checked update for only its unfinished requests. Account identity checks remain active and no device fallback is allowed. Cleanup failure propagates through shutdown while services are disposed. No wire or persisted-schema field changes.

The recovery scope change removes `resetPassword` and its numeric-code input schema from the shared contract, generated bridge and Main handlers. `recoverAccount({email})` remains the only recovery command and delegates the standard email request to Supabase without a redirect override. No callback parser, password mutation or custom protocol is introduced. See [default Supabase recovery](content-recovery.md).

The hosted recovery destination is a separate static browser artifact in `web/recovery`, admitted by an exact source and header audit. It imports only its literal public configuration and cannot enter any Electron bundle. The default email redirects to that page. It validates the recovery bearer, updates the password through the fixed Supabase Auth endpoint and closes its session without browser persistence. No Electron contract, process root or navigation grant changes.

## Remembered account and resume contract

Generated composition injects `ResourceHandle<'content.account'>` directly into the Content entrypoint and its sole `account.ts` owner. Its business port is defined in private `account-types.ts`; other feature modules cannot import the owner, including type-only imports. Networking stays in `services.ts`. The exact OS-cryptography edge is `account.ts` to `security/credentials.ts`. The adapter writes no files and rejects unprotected storage.

`signIn` and `signUp` accept optional `rememberDevice`. `getAccount` adds optional `secureStorage`, `remembered` and `sessionState` fields. No access token, refresh token, principal ID or cryptography capability crosses the bridge. `getResume` returns `{accountEpoch,cursor}` and `saveResume` accepts that same shape. A non-null cursor contains only a project UUID and one of `Brief`, `Sources`, `Write`, `Review`, or `Delivery`. Main verifies the epoch and an active project in the current workspace. Renderer never supplies the account identity. Leaving the project view clears its saved cursor. No workspace revision is consumed by navigation.

Normal refresh preserves account epoch and open work. Authority changes clear private UI. Sign-out clears credentials and cursor in one atomic resource replacement. See [session lifecycle and evidence](content-sessions.md). The ten-second IPC deadline and workspace compare-and-set behavior remain unchanged.

## Idea Backlog extension

The Content owner also owns `ideas`, `ideaRequests`, `ideaMessages`, and `ideaProposals` within `content.workspace`. Schema version 1 accepts all four collections absent or all four present. Legacy records remain readable. No new storage handle, process root, network adapter, or feature namespace is added.

The literal commands are `captureIdea`, `saveIdea`, `setIdeaArchived`, `linkIdeaSource`, `removeIdeaSource`, `convertIdea`, `startIdeaAssistance`, `stopIdeaAssistance`, `retryIdeaAssistance`, `applyIdeaProposal`, and `dismissIdeaProposal`. Each mutation includes `expectedRevision` and `expectedAccountEpoch`. Idea content/reference edits also compare `expectedIdeaVersion`. Capture replay compares its durable capture ID and immutable original text/title. Conversion replay opens the existing project before rejecting an old revision, after account validation.

An idea keeps immutable original thought, editable notes/development, independent triage/star/archive state, versioned source selections, and one project link. Conversion validates the preview's idea version and observed source heads. The owner atomically creates the project, selected snapshot sources, blank initial brief populated only by selected saved fields, and idea link. Source revision provenance identifies the original idea/reference/source/revision and selected excerpt. Preferred format is optional advisory project data. Subsequent idea or original-source edits cannot change the converted project.

Idea requests use dedicated records and the existing bounded, grounded provider capability. Only explicit source references become evidence. Proposal application validates idea/source context and records the accepted edit. Notes append; development proposals replace the explicitly reviewed development fields. AI cannot change triage, stars, archive, conversion, or approval. Request activity updates recency without changing the proposal's idea version.

User mutations and uncertain outcomes are never automatically retried. Internal request failure cleanup can reconcile once after a known cloud compare-and-set noncommit. It reloads and validates the latest workspace and account before changing only its own still-active request. See [Idea Backlog behavior and acceptance](content-ideas.md).

Imported idea references optionally retain an exact UTF-16 `selection` range in the saved source text. A unique legacy imported excerpt can infer its range; repeated text requires an explicit location. Conversion stores clipped `imported` passage metadata beside the snapshot's existing `provenance` and selection. It retains enclosing page/time locators, uncertainty, origin, coverage and limitations, and stores no second `source.import` or original bytes. The snapshot keeps the existing passage review and correction requirements. Materialized evidence remains usable if the historical original is unavailable; original controls alone become unavailable. Metadata edits and restore preserve both metadata sets. Reprocessing remains canonical-only.

Idea references keep their existing text snapshot and optional range within the fixed wire-depth bound. Assistance and conversion read imported metadata from the exact immutable source revision. The same Main selection helper clips generation, grounding, repair and conversion data. Unselected passage text and retained original bytes never enter provider input. Original controls resolve the canonical source within the current workspace and use the existing account-checked named commands.

## E01 imports

Content retains originals once on optional `source.import` records inside its existing workspace. Pending sources have `revisionId:null` and cannot enter project context or assistance. Usable immutable revisions include optional `imported` provenance, coverage, and passages. Earlier workspace records remain valid without these optional fields. E01 adds no top-level workspace fields and keeps schema version one. The existing optional calendar remains intact.

`beginImport` fixes the caller-generated attempt identity, destination, filename, format, byte count, and title. `uploadImportChunk` accepts canonical base64 for at most 49,152 decoded bytes at an exact offset. Replaying identical retained bytes is idempotent. `processImport`, `retryImport`, and `cancelImport` operate on that identity. Status and attempt history are read through the ordinary workspace snapshot. Main owns SHA-256, retained-original state, processing, queue admission, and terminal transitions.

`reprocessImport` creates a candidate revision. `adoptImportResult` requires that candidate and the expected current source revision. `correctImportPassage` creates a creator revision while preserving its passage identity and time or page range. The owner computes source text from ordered passages. Ordinary imported-source metadata edits preserve this evidence, and unrestricted whole-text replacement is rejected.

`readOriginalChunk` returns at most 49,152 original bytes as base64 after current account and digest checks. `readImportAudioChunk` returns the same bounded shape for normalized audio with its MIME type and digest. Playback has one transient Main cache cleared on authority changes. `saveOriginal` starts a native save operation and uses existing `getExportStatus` polling. Its ID cannot be reused for a different selector. Dialog waiting stays outside the workspace queue; writing rechecks account, digest, and sender authority. No path or account identity is accepted through these commands.

Piece reviews may include `supportingPassages` with source revision and passage IDs plus separate fidelity and suitability checks. Approval and delivery require current reviewed support for each linked imported source. Source changes invalidate that support through revision identity. The Renderer retains unrelated unsaved passage and review drafts while reconciling changed references. Publication bodies and historical source revisions remain immutable.

The exact parser dependency imports are admitted only in `features/content/import-processing.ts`. Dependency namespaces, filesystem adapters, dynamic imports, and re-exports fail `ARCH-EXTERNAL-001`. Only ephemeral `media-src blob:` is added to CSP. The asset protocol, network restrictions, sandbox, process roots, and generated transport stay intact. See [limits and recovery](e01-uploads.md).

## Editorial calendar extension

Content adds named `savePlan`, `removePlan`, `saveCalendarPreferences`, `askCalendar`, `applyCalendarProposal`, and `dismissCalendarProposal` commands. All mutations retain `expectedRevision`. Planning writes also capture the latest piece planning-version UUID, including terminal versions. A null version means the piece has never been planned. Save and remove return the new version UUID in the ordinary mutation result.

The optional workspace `calendar` contains display timezone, plans with append-only versions, and scoped conversations. Plan details distinguish date-only values from timed values with local components, IANA timezone, and explicit instant. Preparation remains a separate nullable date. Main validates local-time correspondence. The flattened details remain within the existing wire depth limit.

`recordPublication` accepts an optional explicit `plan` association containing `planId` and `expectedPlanVersionId`. Main validates the current active plan and selected piece, then appends the publication snapshot and fulfilled version atomically. Other records and export never fulfill a plan.

Calendar proposals capture every targeted piece and previous planning version. Apply checks all versions and saves every accepted date in one owner commit. Edited values cannot change the target set. Conversations and plans retain the existing workspace account boundary. Calendar conversation uses deterministic saved-data queries and reviewable date proposals. The existing writing assistant is unchanged. See [calendar behavior and acceptance](editorial-calendar.md).

## Project Chat

Content's full-page Chat and editor Assistant share a project thread. `createChatFolder`, `createChatThread`, `updateChatThread`, and `saveProjectBrand` are named Content workspace mutations with the existing expected aggregate revision. The Main workspace owner validates thread, folder, and project relationships. An archived thread keeps its transcript and any in-flight request. Restore it before sending, retrying, or acting on a proposal.

Workspace format one accepts the optional `chat` object, per-project brand profiles, and optional request thread and draft revision IDs. Existing conversations appear under **Previous conversation**. The first thread-aware mutation assigns their existing requests to that stable project thread and saves the migration with the mutation. Messages and proposals keep their existing request links. A Chat-created project starts with an independent brand profile. Projects without one use the existing workspace brand.

A start request selects a thread and optionally includes all saved project drafts. Main resolves and bounds the draft set to 100 revisions and 48 KiB of serialized draft context before saving the request. It checks the explicit edit target's revision. Retry preserves thread and context flags, reuses the originally included draft revisions, and rejects a changed selected-text target. Prior messages and proposals are scoped to the selected thread. Draft text guides writing, while selected source revisions ground factual claims. The existing background request lifecycle publishes replies after review.

The [cloud validator change](content-chat-cloud.sql) accepts the optional Chat object alongside optional calendar and Ideas data. Apply it before enabling Chat writes on a hosted workspace and coordinate the client upgrade. Older clients use a strict workspace reader and cannot open a workspace after it has been saved with the new fields.

## E02-A desktop capture

The Content owner accepts five named operations. The public sender guard supplies the window identity. All five require the current account epoch. The existing queue serializes state transitions, while the services adapter performs retrieval outside the queue.

* `startWebPreview` takes a preview UUID and either a normalized public HTTPS article URL or an original retrieved source ID and observed head. Main resolves refresh addresses. Repeating the same selector in the same window returns the retained status.
* `getWebPreview` returns pending, a safe failure code, or a plain-text preview with metadata, passages, digest and expiry. `discardWebPreview` releases or aborts one preview. A window cannot use another window's preview. Two retrievals and eight previews can coexist per epoch. Completion starts ten minutes of retention. Reads never extend it.
* `saveWebCapture` takes a capture UUID, workspace revision, title, tags, optional project and either a preview ID with digest, optional range and partial consent, or supplied text with a reference and optional attribution. Source, revision, project link and updated brief commit together.
* `adoptWebUpdate` binds a refresh preview to the observed source head and workspace revision. Saved excerpts need a fresh range. A change in retrieval time alone produces no write. A changed edition appends a revision.

Format one allows optional `sourceRevision.web` on research material. Pasted selections carry creator attribution. Retrieved material records the requested and final addresses, publisher metadata, retrieval and save times, extractor version, coverage and limitations. Passage offsets are half-open UTF-16 ranges. Excerpts retain the parent digest, original offsets and ordinals. Only retained text persists. Main verifies SHA-256, passage partitions, origins and receipt uniqueness on load and commit. The originating revision alone carries the submission receipt. Replay checks the immutable choices before revision or expiry checks. After uncertain delivery, read back the workspace and reconcile the capture ID before resubmitting.

Captured text is immutable. Metadata edits and restores preserve capture facts. A separate editable notes copy has no capture status. Linked web revisions require current fidelity and suitability review for at least one supporting passage each. Existing review, proposal and publication rules continue to apply. See [operation and verification](e02-desktop.md).

## E02-B Research and reuse

Research reads the current library through the existing Content workspace snapshot. Queries, filters, selections, question evidence and Chat context choices are scoped to the renderer's current account epoch. Main owns the optional collections, highlights, excerpt provenance and assistant citations in the version-one aggregate. Old snapshots may omit these fields.

- `saveResearchCollection` and `removeResearchCollection` change a named group of source identities. They leave project context and source history unchanged.
- `saveWebHighlight` and `removeWebHighlight` operate on exact immutable source revisions. Main validates UTF-16 boundaries and derives text from the saved range. Editing changes only the private note.
- `captureIdeaWithSource` saves a new thought and reference atomically. Existing `linkIdeaSource` accepts an observed source head in addition to the Idea version. Conversion retains a clipped copy and its lineage.
- `addResearchToProject` takes the reviewed project, expected revision, account epoch and source selections with observed heads. It returns the project and linked source IDs. Reusing all links leaves the workspace revision unchanged. Any new links and brief context commit together. Sending a question remains a separate Chat action.
- Main sends selected source text with limited coverage metadata. The reviewer refers to indexed evidence. Main resolves the accepted indexes back to immutable passages, validates request membership and saves citations with the answer. History remains readable after unlinking.

See [Research and reuse](content-research.md) for account migration and recovery. The local database check does not enable hosted account writes.

## E02 browser selections

The [Chromium action](browser-capture.md) produces a compact, versioned plain-text capture. Content accepts it only through ordinary paste and explicit review. The existing `saveWebCapture` command adds a strict `material: { browserCapture: string }` alternative. Main validates the original envelope, normalizes the public address, computes a digest and one passage, and commits through the existing workspace owner. The receipt binds the supplied selection and reported metadata to the destination and library fields. Replay, account checks and revision checks follow the other web saves.

A browser revision has `method` and `metadataOrigin` set to `browser`, selection coverage, nullable page title and reported `capturedAt`, and Main's separate `savedAt`. It has no retrieval or publisher verification claim. The extension has no access to Desktop, accounts or storage. Its package is admitted separately and cannot enter an Electron bundle.

## E15-A manual adaptation

Content exposes three named commands. `createRepurposeSet` pins a project, immutable piece, publication or linked source revision, optional half-open UTF-16 range and one manual output. `saveRepurposeOutput` edits or dismisses the observed version. `acceptRepurposeOutputs` accepts that single version with its exact duplicate revision IDs and returns the new piece ID. Each command includes the account epoch and workspace revision. Creation and acceptance also carry operation UUIDs.

`readWorkspace` supplies the optional format-one `repurposeSets` array, including the first accepted revision, receipt and child mapping. Main resolves all references and commits through the existing Content owner. Device work requires no provider or account. The optional account flag `repurposeAccountEnabled` controls account writes after validator rollout. See [manual adaptation](e15-manual-adaptation.md) for limits and recovery.

## E15-B · Single assisted adaptation

`startRepurposeGeneration` commits one set and its first running attempt. It accepts a confirmed origin, a blank single-output definition, exact evidence selectors and independent brief and brand choices. `retryRepurposeOutput` requires a terminal predecessor, explicit confirmation, a fresh operation ID and the observed set version. Both acknowledge the set ID before the provider finishes. Read the workspace for attempt IDs, status, review history and receipt. Replaying the same operation never sends a second request.

`stopRepurposeGeneration` names one active attempt and observed version. `saveRepurposeOutput` adds a `choose` action naming a ready suggestion. A pending comparison blocks acceptance. The working name and wording can change independently of the reviewed suggestion. The existing acceptance command creates one independent unapproved piece and records the first revision. All writes retain the account epoch, project and aggregate checks. Account writes share the E15 rollout guard.

The provider receives only selected material resolved by Main. Reviews use the same clipped evidence. Stored support ranges are half-open UTF-16 offsets in the immutable evidence revisions. See [assisted adaptation](e15-assisted.md) for exclusions, recovery and verification.

## E15-C multiple outputs

A workspace can keep up to 250 repurposing sets. Each legacy single output counts once, as does each group in optional `repurposeBatches`. A group has one to four ordered IDs in `rowIds`. Each points to a `repurposeSets` record with the same project, immutable origin and captured context. Assisted rows also pin the group's evidence and opted-in brief and brand. The workspace permits at most 1,000 rows and 1,000 attempts, subject to the existing wire, byte, import reservation, piece and revision limits.

| Named Content method | Main owner behavior |
| --- | --- |
| `createRepurposeBatch` | Save one to four definitions, shared evidence and opt-ins. Return the group ID. Saving setup never contacts a provider. |
| `changeRepurposeBatch` | Append one output or reorder exactly the existing IDs. Advance the structural version without changing the saved wording or versions of the members. |
| `generateRepurposeBatch` | Require confirmation and a nonempty selection of assisted IDs and versions in displayed order. Commit all queued attempts together. Return ordered `attempts` with `setId` and `attemptId`. Only the owner of the acknowledged commit may dispatch them. |
| `acceptRepurposeBatch` | Validate the ordered selection, versions, exact duplicate IDs and capacity together. Commit all new drafts and receipts in one workspace revision. Return ordered `mappings` with `setId`, `pieceId` and the first `revisionId`. |

Each method checks the account epoch and project. Changes require the current workspace revision. Existing groups require `expectedBatchVersion`, including on `saveRepurposeOutput`, `stopRepurposeGeneration` and `retryRepurposeOutput` for a member. The legacy acceptance command cannot accept a group member. Group creation, generation, retry and acceptance use operation UUIDs. Replaying the same acknowledged request returns its saved identity or mappings. A changed payload conflicts. A group operation records the original order and structural version, so later edits to a child or reordering the remaining outputs cannot alter a receipt.

Generation runs one row at a time per group. The adapter allows up to four calls and 60 seconds per output. Reading a workspace never dispatches generation. A stop or row-specific failure leaves eligible siblings in the queue. A provider outage ends the remaining locally owned queue. A device restart records unfinished work as interrupted. Account clients can inspect unresolved work and stop it before explicitly retrying. Account writes use the existing compatibility flag and require the final E15 validator after the Research migration.

## E16-A writing preferences

The Content Main owner manages optional format-one `writingSettings` and `writingPreferences` in the existing aggregate. Absence is off. Settings advance on every preference change and survive a clear. Limits are 30 preferences per project, 300 per workspace, one verified example pointer per preference, 240 trimmed UTF-16 code units per instruction and six ordered request references. An eligible application records `resultingRevisionId` alongside the existing applied ID. A later revision cannot substitute for that result.

Generated methods are `previewWritingMemory`, `saveWritingPreference`, `setWritingPreferenceState`, `setWritingMemoryEnabled`, `forgetWritingPreference` and `clearWritingMemory`. All bind the account epoch. Writes compare the aggregate revision and relevant setting or preference versions. Clear checks the reviewed count. Preview returns effective and overridden records and the ordered selection. Main validates the submitted subset for the exact project, writing task, target, channel and settings version. Missing and empty selections send nothing.

Assistance stores only IDs and versions in `writingRefs` and marks invalidated use with `writingRevoked`. Main rechecks authority and versions before provider calls and completion. Only generation and correction receive a dedicated list of instructions. Grounding reviews the candidate without a preference evidence source. Ordinary retry keeps its original valid selection. Explicit `withoutMemory` starts a separate request. Applying outdated suggestions needs acknowledgement. See [account deployment and recovery](e16-writing-preferences.md).

## E16-B pattern discovery

Five named Content methods use the existing account epoch and window authorization. `listWritingExamples` resolves a project and channel. `findWritingPatterns` checks the workspace revision, distinct current identities, confirmed voice and half-open UTF-16 exclusions. It returns local findings and a bounded preview without writing the workspace. `startWritingAnalysis` requires separate consent for that analysis ID. `getWritingAnalysis` reads status without dispatch. `discardWritingAnalysis` releases the originating window's analysis.

`saveWritingPreference` accepts an optional analysis ID, result kind and original finding index. Main verifies the selection again before the ordinary mutation. A pattern preference stores two to ten supporting piece and revision identities with exactly one approval or applied proposal per piece. The analysis ID, excerpts and findings stay transient. See [Find patterns](e16-pattern-discovery.md).

## E16-C writing preferences in Repurpose and project imports

`startRepurposeGeneration`, `retryRepurposeOutput` and each selected `generateRepurposeBatch` row accept an optional `writingSelection` for a draft in that output's channel. Omission sends no instructions. Main validates the preview against the owning project, account epoch, settings version and ordered winning preferences. A replay checks the stored version references before returning the original identity. Attempts keep only `writingRefs` and, for revoked unfinished work, a `writingRevoked` marker. The selected candidate identity determines which unchanged wording requires `acknowledgeWritingChange` on acceptance.

`importWritingPreference` takes the destination `projectId`, `sourceProjectId`, one `preference` ID and version, a new `scope`, `expectedAccountEpoch` and `expectedRevision`. The Content owner resolves both active projects and creates an independent paused record with a new UUID in one commit. It returns the ordinary mutation receipt. See [Writing preferences in Repurpose](e16-writing-reuse.md).
