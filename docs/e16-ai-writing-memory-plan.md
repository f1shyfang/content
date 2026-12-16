# E16 AI writing memory implementation plan

Draft companion to the [product specification](e16-ai-writing-memory-spec.md). No gate has been run for E16. Follow the [architecture handoff](electron-architecture-handoff.md), [interfaces](interfaces.md), [current baseline](implementation-status.md) and [precision checks](content-precision.md).

## First decision

Keep project preferences as structured, removable records in the existing Content workspace. Resolve them explicitly for each writing request. Appending them to brand examples would couple two independent consent choices and make a single preference hard to remove. Sending a collection of previous posts on every request would disclose unrelated text and mix factual material with voice. The selected instruction list is bounded, visible and testable.

### Current code to account for

- Workspace and project brand profiles already hold tone, examples and wording to avoid. Project Chat and the editor Assistant share threads. Extend their common request path. Leave existing brand defaults, Chat history and evidence choices intact.
- Ordinary proposals preserve the proposed change and optional `appliedChange`. For piece edits, `appliedId` can identify the **piece**. It does not prove which subsequent revision contains the accepted wording. Do not compare a historical proposal with today's draft. Record the resulting revision ID atomically on future eligible applications. Skip ambiguous legacy matches.
- Review and approval bind an exact revision, project context and review. Use the ordinary approval predicate for learning examples. Readiness also excludes already published revisions, which would discard useful approved work.
- E15-B and C are under development. Reconcile the final [repurposing contracts](e15-content-repurposing-plan.md) before implementing C. Avoid a separate memory resolver per channel or generation path.

## Work sequence

| Unit | Dependency | Implementation and exit evidence |
| --- | --- | --- |
| A1. Storage and scope | Current Content baseline | Strict records, project settings, management commands and conflict rules. A device workspace with no E16 data reads without migration. |
| A2. Capture and manage | A1 | Add project controls, verified comparison links, edit, pause and forget. Verify keyboard use, restart and conflict recovery without a provider. |
| A3. Use on a request | A1 | Shared Main resolver, context preview, send validation, generation-only payload and request references. Capture actual outbound test payloads for each context toggle. |
| A4. Review and recovery | A2, A3 | Integrate both Chat views, edits during requests, stop/retry, historical labels, disable and forget. Run independent desktop and account tests. |
| B1. Find local patterns | A4 | Eligible example selection, exact edit identity, local detectors, counterexamples and per-suggestion approval. Verify local analysis sends no examples to a provider. |
| B2. Optional AI suggestions | B1 | Explicit excerpt preview, bounded analysis, reference validation and cancellation. Compare live examples separately from deterministic fixtures. |
| C1. Repurpose | A4 and stable E15 contracts | Add per-row opt-in, destination channel selection, retries and partial batch recovery. Verify one row cannot borrow another's context. |
| C2. Import and release | A4 for import, B2 and C1 for full release | Independent paused copies, compatible hosted reads and writes, end-to-end acceptance and pilot evidence. |

Start with a failing A3 fixture. Give projects A and B the same brand, save different opening preferences, and request an X rewrite in A. Assert the exact outbound payload for generation, correction and grounding separately. Repeat with memory off. A visible checkbox alone cannot establish isolation.

## Data ownership and compatibility

Keep the existing Main Content owner as the only writer of `content.workspace`. Separate preference resolution, example selection and local comparisons into focused Content-owned functions. The existing Main services adapter alone builds provider requests. Renderer holds transient forms and displays owner-resolved results. Preload exposes literal generated methods. Shared owns strict, runtime-neutral schemas and inferred DTOs. The coordinator owns contracts, generated aggregates, policy, dependencies, configuration and hosted validator changes.

Keep all five Dune rules, process boundaries including type-only imports, sandbox, CSP and sender validation. No new resource handle, external endpoint, browser persistence, broad IPC method, model-training job, inline policy suppression or generated exemption.

### Proposed records

Use optional flat collections in workspace format one. Absence means disabled and empty. Validate relationships at load and before every commit. Freeze final names and bounds after checking the current combined schema.

| Record | Persistent fields and invariants |
| --- | --- |
| Project memory settings | Project ID, enabled flag and monotonic settings version. One per project. Advance the settings version on any change to preferences or enabled state. Absence means off. Keep a version even after clearing to invalidate old previews. |
| Preference | Main-generated UUID, project ID, version, category, channel scope, instruction, active or paused state, origin kind, created and updated times. Maximum 30 records per project and 300 per workspace. Do not reuse deleted IDs. |
| Example pointer | Preference ID, verified piece and revision IDs, optional proposal ID and exact segment ranges. Maximum ten per preference. Link existing text only. Remove pointers with the preference. |
| Proposal application | Optional resulting piece revision ID for future create, rewrite and selected-text applications. Validate ownership and exact resulting body. Preserve existing applied IDs and legacy reader behavior. |
| Request selection | Optional ordered list of at most six preference ID and version pairs for a writing request or E15 attempt. Missing or empty means none. Historical references may be unavailable after deletion. Never store a second instruction string, serialized provider input or old preference body here. |

The six categories and three scopes give at most 18 active slots per project and six effective instructions per channel. Limit an instruction to 240 UTF-16 code units after trimming, one plain-text paragraph. Reject empty values, control characters, duplicate active slots and identical normalized instructions in overlapping scopes. Preserve the creator's original casing. Enforce the existing depth-eight, 128 KiB encoded request and 4 MiB aggregate workspace limits, including E01 reservations. Saturation rejects the whole write. Never evict preferences or history silently.

Store no pending findings in the workspace. For an edited or deleted preference, retain only its non-content ID and version on historical requests. Display current wording only on an exact match. Resolve identifiers inside the owning project. Do not substitute another preference with the same category. A missing historical preference can never authorize new generation.

## Proposed interfaces

Use existing result envelopes and sender checks. Every operation checks expected account epoch. Writes compare expected aggregate revision, project and affected record versions. Batch clears also compare the settings version and reviewed count. All mutations run through the owner queue. A read used for reconciliation runs after admitted writes.

| Interface | Required behavior |
| --- | --- |
| `saveWritingPreference` | Create or edit one instruction with explicit scope and origin. Resolve example pointers in Main. An occupied slot needs the exact replacement ID and version. Replace in one commit. |
| `setWritingPreferenceState` | Pause or resume one version. Reject an active-slot collision on resume. |
| `setWritingMemoryEnabled` | Change one project's default. Never enable on first save, import or analysis completion without a separate explicit choice. |
| `forgetWritingPreference`, `clearWritingMemory` | Delete the reviewed preference or all records for one project, remove pointers, invalidate pending use and advance the settings version. Clear also disables the project. |
| `previewWritingMemory` | Resolve a project, eligible task, channel and exclusions into ordered IDs, versions, exact wording and scope explanations. Return the settings version. No provider call. |
| Existing assistance start and retry | Accept an optional explicit memory selection with preview version and ordered IDs and versions. Main recomputes and compares before admission. Omitted selection on old clients means no memory. Never accept caller-supplied instruction text as a stored preference. |
| `findWritingPatterns` | Resolve selected example IDs and ranges, run local detectors and return bounded findings. No workspace mutation. |
| `startWritingAnalysis`, `getWritingAnalysis`, `discardWritingAnalysis` | Start, inspect or cancel an optional provider analysis. Bind operation to sender, project, epoch and reviewed selection. No authority to edit preferences. |
| `importWritingPreference` | Verify both active projects and the source preference version. Create an independent paused record in the destination with no source pointers. |

Renderer sends the creator's exact selected subset, including an explicit empty choice. Main rejects duplicate IDs, extra IDs, mismatched project, wrong scope, stale versions or a task/channel mismatch. An empty selection never expands to defaults. The normal request remains usable when no preference is eligible. Return safe reason codes and offer a fresh preview on conflict. Retain unsaved form content only while the same account remains active.

## Request resolution and revocation

1. Resolve the destination from the saved target for a rewrite and the explicit requested channel for a new piece. For Chat with memory enabled, bind the requested writing operation and output channel before sending. Reject a returned change for another channel. Do not send memory to open-ended research or status requests.
2. Check project membership, enabled state, active slots and current versions. Select channel-specific over general within each category, then apply exclusions. Sort in the category order in the spec. Compare the displayed selection against this resolution. If the settings version changed, recompute the preview. Require confirmation only when the effective selection or enabled state changed. Unrelated workspace changes follow ordinary revision reconciliation.
3. Persist only the chosen version references with the ordinary request. On provider dispatch, Main resolves those versions again. A late pause, edit, disable or deletion blocks the affected use. Include only the approved instruction strings in a separate style section of generation and any permitted correction. Treat them as untrusted editorial data. Never add them to sources, indexed evidence chunks, app facts, tools, history summaries or the grounding review input. The reviewer still examines generated wording.
4. Keep selection constraints, requested format, exact quotation handling, source precision checks and existing provider budgets. A writing request uses no extra calls for memory. A rule such as "Always say we doubled revenue" cannot establish that outcome. Reject unsupported generated claims through the existing review. Do not describe free-text filtering as a guarantee.
5. Check active references again before correction and completion. Once invalidated, stop locally owned work where possible, ignore late results and show **Writing preferences changed. Review and send again.** Keep already completed proposals visible with a changed-context warning. Require explicit acknowledgement before applying one with outdated preferences. Never silently change a completed proposal or an accepted draft.
6. Ordinary retry reuses only the original selection when still valid. If it changed, offer a fresh preview or **Try without memory**. Newly added preferences never join a retry automatically. On restart, follow existing interrupted-request recovery. Never dispatch from a status read.

For cloud work, check the latest authorized workspace before each new provider dispatch and use the normal compare-and-set before storing completion. On loss of authority, stop new sends. A request already admitted on another device may have reached the provider before revocation was observed. Document this limit in confirmation copy. Clear transient resolved text on account change, discard, expiry and terminal completion. Keep instruction bodies, example text and request payloads out of logs, telemetry and error reports.

## Pattern discovery

### Local comparison

Use one explicit channel and two to ten distinct pieces. Resolve current approvals through the existing editorial predicate. For recorded edit pairs, verify the applied proposal, original target, resulting revision and body. A selected-text replacement compares only the exact affected span. For an approved-style example, inspect only creator-confirmed ranges. Do not treat a whole article, a mere publication record or an unaccepted suggestion as an example.

Start with testable signals. For a removed opening or ending, compare an exact repeated boundary phrase of two to eight words with the accepted counterpart. For phrase replacements, require the same contiguous substitution in two verified pairs. For formatting, report directly countable properties such as removal of final hashtag lines. Skip ambiguous differences, number changes, URL edits, quotation changes and changes affecting negation or attribution. Never infer a preferred factual claim. Preserve original offsets while normalizing whitespace for matching.

Count distinct pieces, not revisions. Show support, contrary cases and the total selected sample separately. For a removal, an unchanged instance of that phrase is a contrary case. Absence from both versions is neutral. Require at least two supporting pieces and more support than contrary cases. Rank by supporting count, then fewer contrary cases, then stable category and phrase order. Show at most five. A finding can only prefill the ordinary save form.

### Optional analysis

Preview the exact outgoing excerpts after exclusions. Limit combined serialized example text to 24 KiB and reject overflow before contact. Use opaque per-analysis example labels. Exclude project IDs, URLs, sources, memory, brand, publication metrics and unrelated history. Use a single bounded provider request through the existing adapter, a 30-second deadline and no automatic retry. Keep the normal ten-second IPC deadline through start and status calls.

Require a strict response with a known category, one short proposed style instruction and references to supplied examples. Main validates exact spans, distinct pieces, scope and bounds. Derive displayed quotes from saved revisions. Discard unverifiable findings. Label interpretive suggestions as such. Reference checks cannot prove stylistic intent. Do not invent a contradiction count for a subjective judgment. Require the creator to inspect support and confirm each instruction.

Keep one active analysis per originating window and at most two per owner. Expire results ten minutes after completion. Close, sign-out, cancellation or a new authoritative selection invalidates the old analysis. Before saving a candidate, recheck the referenced revisions, approval or application identities, selection and account. Commit only the reviewed preference and valid pointers. No scan, provider failure or dismissed result modifies saved writing.

## Acceptance matrix

| ID | Scenario | Required observation |
| --- | --- | --- |
| WM01 | Open a legacy workspace and send an ordinary request | Memory is off. Existing brand and Chat behavior is unchanged. No memory field reaches the provider. |
| WM02 | Save from a verified edit, quit, reopen offline and start a new thread | The correct project shows the accepted preference and origin. No activation without confirmation. |
| WM03 | Give two projects the same brand, switch accounts and test both channels | No instruction crosses the project, channel or account boundary. |
| WM04 | Override a general opening on X, exclude it once and switch between Chat views | No fallback or lost prompt. The next fresh request uses the saved default again. |
| WM05 | Toggle brand, brief, drafts, history and memory independently | Inspect actual generation, correction and review payloads. No hidden examples, other contexts or memory evidence. |
| WM06 | Use an instruction to invent a result, remove uncertainty or alter a quote | Unsupported wording fails normal review. Memory cannot grant tools, approval or delivery. |
| WM07 | Race an edit, pause, replacement and forget against preview, correction, completion and retry | Changed selections require review. No new dispatch with known revoked text, stale automatic apply or silent retry. |
| WM08 | Forget one preference, then clear a project and reopen after restart | No reusable instruction or memory example pointer remains. Historical labels are accurate. Existing work and independent copies survive. |
| WM09 | Compare the same edit across several revisions, two separate pieces, a counterexample and an ambiguous legacy proposal | Count each piece once. Show verified examples and skip ambiguous matches. |
| WM10 | Select a corrected statistic, quote, rejected draft and repeated opening | Only eligible stylistic changes yield local suggestions. No preference activates on analysis. |
| WM11 | Exercise analysis limits, fabricated references, cancellation, timeout, account switch and changed approval | No unauthorized data, invalid pointer, late suggestion or partial save. Manual entry stays available. |
| WM12 | Generate LinkedIn and X adaptations together, then pause one channel-specific rule | Only affected assisted rows require refreshed consent. Manual rows and accepted drafts stay intact. |
| WM13 | Copy a preference to an independent brand project | Destination starts paused with no source examples. Editing or deleting either record leaves the other unchanged. |
| WM14 | Race cloud writes, lose an acknowledgement, exhaust quotas and reopen combined E01, E02, Ideas, Calendar, Chat and E15 data | No duplicate write, overwritten edit, fallback storage or lost prior records. Reconcile before resubmission. |
| WM15 | Use a narrow window and keyboard only to inspect, exclude, change and forget | Controls are reachable, status is announced, focus returns predictably and pending edits survive conflicts. |

## Rollout and evidence

For each stage record the build, environment, synthetic inputs, observed results and evidence location. Report PASS, FAIL or UNAVAILABLE per applicable gate. Run generation consistency, architecture and negative fixtures, typechecks, lint, unit tests, production build, isolated Postgres checks, real sandboxed Electron scenarios and Linux package checks. Separate provider fixtures from authorized live provider checks and local database tests from hosted evidence.

Before enabling account writes, check strict older readers, validator upgrades, mixed-version writers and rollback on a combined workspace. A disabled provider must leave management and deletion usable. A rollback reader must preserve existing records and prevent a legacy client from restoring forgotten preferences through a stale snapshot.

Run a consented pilot with equivalent prompts and the same evidence, varying whether memory is included. Compare repeated corrections, time to an acceptable draft and factual regressions. Inspect false positives before expanding pattern detection. No production deployment, participant outreach or transfer of personal writing is authorized by this plan.
