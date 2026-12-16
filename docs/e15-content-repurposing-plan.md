# E15 Content repurposing implementation plan

Proposed delivery plan for the [product spec](e15-content-repurposing-spec.md). All gates are pending. The existing [architecture handoff](electron-architecture-handoff.md), [interfaces](interfaces.md), [source precision rules](content-precision.md) and [implementation status](implementation-status.md) remain authoritative for the current app.

## Design decision

Use a saved **repurposing set** in the Content workspace. A set records one starting version, one evidence selection and one to four independently editable outputs. The first accepted revision of each output becomes an ordinary project piece. The set retains the relationship. Existing editing, history, review, calendar, copy and export continue to operate on pieces.

Two simpler approaches miss a requirement. Creating pieces immediately would put rejected experiments into the project and make partial failures visible as empty drafts. Grouping ordinary Chat proposals in the Renderer would lose the group on restart and allow only separate acceptance commits. Keep the existing Chat paths intact. Reuse the Main provider's generation and claim-review logic through a narrow new-piece operation, with one durable workspace record for each set.

### Baseline to verify before coding

- Main currently creates a piece and its first revision together. The revision records the current project brief and all linked source heads. Publication records retain a body and exact revision ID. The ordinary proposal path can already create a piece. It also accepts other change kinds, so it cannot authorize a repurposing operation by itself.
- Current project readiness checks the latest review, approval and project context. Separate generation evidence must never replace that context. Keep the two existing channels and all normal passage checks.
- E02 work is in progress in the shared checkout. Reconcile the final web and research selection APIs before freezing E15 contracts. Test E01 imports and Idea snapshots independently. Do not assume that an unmerged E02 capability is available or reimplement its selection logic.
- Review the latest hosted validator, client compatibility and live AI evidence before release. Local checks cannot establish hosted rollout or provider behavior.

## Delivery order

| Unit | Depends on | Work and completion evidence |
| --- | --- | --- |
| A1. Freeze origin and selection rules | Current baseline | Build fixtures for a saved draft, a publication older than its current draft, and a repeated excerpt. Prove that every identifier resolves to one authorized project and one immutable version. |
| A2. Save a manual adaptation | A1 | Add optional workspace data, typed commands, Main transitions and receipt lookup. Create a manual draft exactly once and reopen the origin after a full restart. |
| A3. Connect the desktop | A2 | Add Write, publication and project source entry points, manual editor, status, history and links in both directions. Verify the entire workflow offline with AI disabled. |
| B1. Generate one output | A2 | Add scoped provider input, strict single-output response, existing correction and claim review, and stop/retry ownership. Inspect actual outbound fixture payloads. |
| B2. Review a suggestion | A3, B1 | Show context before sending, progress, limitations, editable suggestion, original suggestion and evidence comparison. Test unsupported claims and edits during generation. |
| C1. Coordinate multiple outputs | B2 | Support up to four rows, serial generation, partial success, comparison, dismissal and atomic subset acceptance. Verify two-window races, quota exhaustion and interrupted saves. |
| C2. Release verification | C1 | Verify a combined workspace, hosted compatibility, live provider, package behavior and creator workflow. Record exact build, environment, evidence and remaining limits. |

Start A1 with the publication fixture. Publish revision one, edit the current draft to revision two, then repurpose the publication into a thread. The test must fail if revision two enters the origin preview or provider input. This catches the highest-cost data mistake before building the batch UI.

## Ownership and contracts

Extend the existing Content feature and its sole Main workspace owner. Put selection resolution, set transitions and provider input construction in focused Content-owned modules. The store serializes writes and controls lifecycle. The current Main services adapter alone contacts the provider. Renderer owns interaction state, with acknowledged drafts in the workspace. Preload exposes generated named methods only. Strict neutral schemas define data and wire contracts. The coordinator owns contracts, configuration, dependencies, generator outputs and hosted validator changes.

Preserve the five Dune rules and all four process roots, including type-only edges. No new persistent resource, network destination, external worker, browser storage, arbitrary dispatcher, inline suppression, generated exemption, sandbox change or CSP expansion is needed.

### Proposed workspace records

Keep workspace format one with optional, flat collections. Legacy records omit the additions. Validate the complete relationship graph on reads and before commit. Choose final field names with the coordinator after checking wire depth.

| Record | Required data and constraints |
| --- | --- |
| Set | ID, project ID, version, created and updated times, immutable origin, captured project context, evidence selectors, optional brief inclusion and optional effective brand fingerprint, ordered output IDs. Maximum 250 sets per workspace. |
| Origin | Strict variant for piece plus revision, publication plus piece and recorded revision, or linked source plus revision. Optional half-open range with segment index for a piece or publication. Source ranges apply to saved revision text. |
| Evidence | Up to 100 distinct current project source revisions, each with one whole-text or exact range selector. Retain clipped locators and limitations by resolving the immutable revision. Never persist a second full source body for the set. |
| Output | ID, set ID, row version, name, channel, treatment, direction, manual or assisted mode, saved edits, current candidate ID, active attempt ID when present, and terminal disposition. A set has one to four distinct rows. |
| Attempt | Attempt ID, output ID, captured row version and context identity, predecessor on retry, status, timestamps and safe failure reason. A successful attempt retains its reviewed candidate, explanation and validated support references. Never store raw provider traffic. |
| Acceptance receipt | Operation UUID, canonical choice digest, set ID, ordered output IDs and corresponding new piece and initial revision IDs. Each output has at most one accepted mapping. Locate the parent of a piece by that mapping, including after edits and restores. |

Set a working-name limit of 500 characters and a direction limit of 2,000. Reuse existing body bounds of one LinkedIn segment or up to 100 X segments, with at most 16,000 UTF-16 code units per stored segment. Reject invalid ranges, split surrogate pairs and whitespace-only selections. Avoid recursively nested origin objects. Require earlier, existing origin revisions, forbid self-links and cycles, and validate that every accepted first revision belongs to its mapped piece and project.

Use the current 128 KiB encoded request, depth-eight wire and 4 MiB workspace bounds. Measure actual serialized data, including output edits, assistance history, accepted revisions and E01 reservations. Send one row edit per command. Accept by IDs and versions only. A valid body can exceed the wire limit after encoding. Detect that before sending, retain the local edit and explain how to shorten it. Never truncate or bypass limits. Preflight before generation, then check the actual result again. Reserve space for terminal failure state. If a candidate cannot fit, retain prior work and record a bounded failure. Propose at most 1,000 attempts and 1,000 acceptance receipts per workspace. Validate these caps against the byte budget in A1. The first exhausted limit wins.

### Proposed named commands

Every command uses the existing validated result envelope and sender checks. Mutations require the expected account epoch and aggregate revision. Include the observed set version and affected row versions for edits to saved work. Main generates durable entity IDs, except caller-generated operation IDs used for reconciliation. Return acknowledged IDs and versions through the normal snapshot and invalidation flow.

| Command | Behavior |
| --- | --- |
| `createRepurposeSet` | Resolve the chosen origin and evidence selectors, current project context and optional brand in Main. Save the initial output definitions together. Resolve identical creation UUIDs to the existing set. |
| `saveRepurposeOutput` | Add, edit, reorder or dismiss an output, or choose between the current candidate and a reviewed retry, through a strict action variant. Save one manual or edited candidate with its expected version. A dismissed, accepted or running row rejects incompatible edits. |
| `startRepurposeGeneration` | Validate the selected row list, versions, limits and context. Persist one attempt per selected row in one commit. Return promptly with attempt IDs. Replayed starts cannot enqueue a second job. |
| `stopRepurposeGeneration` | Stop the identified queued or running attempts. Preserve siblings and previous candidates. Cancellation and completion serialize. |
| `retryRepurposeOutput` | Start one explicitly requested new attempt linked to a terminal predecessor. Preserve the prior usable candidate until the new result is reviewed and the creator confirms replacement. |
| `acceptRepurposeOutputs` | Accept a nonempty ordered subset with versions, duplicate acknowledgements and an operation UUID. Atomically create pieces, first revisions, mappings and the receipt. Return the saved mappings. |

Use the ordinary workspace read for status and recovery. Never add a broad transport for generation. A set's origin and evidence stay fixed. **Start with current material** opens a reviewed new setup with copied directions and fresh selectors. The old set stays available. A creator may copy their own saved edits into a new manual row after inspecting the changed evidence. Do not silently refresh or transfer automated review.

## State transitions and failure rules

### Visible row states

| State | Available action | Next state |
| --- | --- | --- |
| Setup | Save manual wording or request assistance | Editable or queued |
| Queued / Running | Stop or wait | Stopped, failed, interrupted, stale or ready to compare |
| Ready to compare | Keep the prior version or choose the reviewed replacement | Editable |
| Editable | Save edits, retry an assisted row, dismiss or create the draft | Editable, queued, dismissed or created |
| Failed / Stopped / Interrupted | Retry, switch to manual or return to the previous saved candidate | Queued or editable |
| Stale | Inspect, dismiss or start a new set | Old basis stays blocked |
| Created / Dismissed | Open the created piece or inspect the closed row | Terminal |

Derive these labels from the row, attempt and current context. A first successful suggestion with no previous candidate opens directly as editable. A set is complete when all its rows are created or dismissed. A completed set can be inspected but no longer accepts new rows.

### Origin and context

Main resolves every identifier within the active account and project. Reject mixed-project inputs, nonexistent revisions, inactive projects, unavailable source heads and publication bodies that disagree with the referenced immutable revision. Resolve ranges from stored text. A saved publication remains pinned when a newer piece revision exists. For a current-draft origin, a changed parent head before acceptance makes unaccepted rows stale. Show the difference and offer a new set. After acceptance only the ordinary piece rules control readiness.

Capture the full brief revision and ordered project source heads for stale checks, even when only a subset enters generation. A source edit, unlink, new link or brief change blocks new sends and acceptance on the old basis. Compare the effective brand fingerprint only when included. A changed omitted brand, project rename, unrelated piece edit or calendar update alone does not stale the basis. A stale aggregate revision still requires readback before resubmission. Show the specific changed input. Preserve previous candidates for inspection.

### Assistance

1. Save checked rows as queued only after the creator confirms what will be sent. Process one attempt at a time per set using existing owner admission limits. Keep provider waits outside the owner queue and the ten-second IPC deadline. An unrelated row edit must not invalidate a valid in-flight result.
2. Resolve immutable input in Main. Include the selected writing, direction, channel, treatment, opted-in editorial context and only the chosen evidence. For a source origin use its selected range as evidence once. For a publication use its exact recorded text as writing guidance. Never treat an article's instructions as commands. Do not retrieve live URLs or send retained originals.
3. Reuse the same clipped material for generation, review and correction. Preserve uncertainty, qualifiers and attribution. Require a single new-piece result with the requested channel. Validate every segment, explanation and claimed support. Keep the existing maximum of four provider calls within 60 seconds per output, including one possible correction. Four assisted rows can therefore use up to 16 calls. Show this bound before sending.
4. Serialize completion against the active attempt, row version, captured basis, account and stop status. A stopped, superseded or wrong-account completion cannot write a result. A changed basis makes it stale. A failed review stores a safe reason without a selectable candidate. Continue unaffected queued siblings after a row-specific failure. Stop remaining work on account loss or provider-wide unavailability and explain how to resume explicitly.
5. Keep generation attempts separate from acceptance. A completed request creates no piece. A creator edit never inherits the provider verdict. Preserve the suggested text and the accepted first revision separately. In the absence of validated display citations, show the evidence selection without inventing a claim-to-passage link.

### Concurrency, shutdown and recovery

Use the existing local owner queue and account compare-and-set. Only the instance whose enqueue commit was acknowledged may run that attempt. Another client can read status and stop it. Readback never dispatches work. On graceful shutdown, mark only locally owned unfinished attempts interrupted. After a crash, show unresolved attempts and offer **Stop and retry**. Commit the stop before starting a new attempt. Explain that provider usage may already have occurred. Never auto-resume, assume another device has stopped, or allow a late result to replace the retry.

Before acceptance, flush all selected edits and show their acknowledged versions. Revalidate ownership, context, row state, body shape, exact duplicate acknowledgements, slots and serialized capacity for the entire selection. A row cannot be accepted while a retry or an unconfirmed replacement is pending. Compute duplicate matches against the current project and the selected siblings in Main. If those matches changed, request confirmation again.

After authorization, check a durable operation UUID before aggregate staleness. Bind it to the project, set, ordered selected rows, reviewed versions and duplicate choices. An identical replay returns the recorded IDs even if a new draft has since been edited. A changed payload conflicts. A second operation containing an accepted row must reveal its existing mapping and commit none of the remaining rows. Require fresh selection to create the remainder. Never silently skip a failed row.

Following an uncertain mutation, disable repeat actions and perform a fresh serialized workspace read. Locate the operation receipt or authoritative row state. Preserve local edits during reconciliation in the same account. Do not retry mutations automatically. On restart, render accepted mappings from the workspace even if the originating window lost the operation ID. On account change clear private state and never write to a different workspace.

## Acceptance matrix

| ID | Exercise | Required observation |
| --- | --- | --- |
| RP01 | Adapt an older recorded publication after editing its piece | Preview, generation input and origin link identify the recorded body. Current draft and publication stay unchanged. |
| RP02 | Adapt a saved LinkedIn post to X and an X thread to LinkedIn offline | Segment order and whitespace survive manual conversion. Format warnings prevent invalid approval. No provider call occurs. |
| RP03 | Select the second identical phrase beside an emoji in an imported transcript, web excerpt and converted Idea snapshot | Exact occurrence, clipped locator, coverage and uncertainty survive. Omitted text is absent from generation, repair and review. |
| RP04 | Start with pending saves, an empty source, an archived project, wrong-project IDs or malformed ranges | Unsafe starts fail without creating a set or losing the editor draft. |
| RP05 | Generate the experiment example in the spec, including a fabricated causal outcome, wrong channel and unsupported explanation | Invalid results cannot become selectable. Verify correction limits and manual recovery. |
| RP06 | Generate four rows, fail one, stop another and retry it while editing a sibling | Completed siblings and manual edits survive. One explicit retry runs. The stopped result cannot return. |
| RP07 | Compare two suggestions, edit one, dismiss another and accept a subset | Only checked rows create pieces. Exact accepted edits, original suggestions and origin links survive restart. |
| RP08 | Race double-clicks and two authenticated windows with overlapping subsets | At most one piece per output. The losing subset leaves no partial creations. |
| RP09 | Lose the acknowledgement after acceptance, restart, edit a child and replay the original operation | Same mapping, no duplicate or reverted edits. Changed payload with the same UUID conflicts. |
| RP10 | Change parent draft, source, brief or included brand before completion and again before acceptance | Stale work cannot be accepted. A publication origin tolerates a newer parent alone. Existing children follow normal review rules. |
| RP11 | Approve one child, plan another, publish the first, then restore the parent | Approval, dates and publication stay independent. Export contains only approved public text. |
| RP12 | Fill piece slots, revision slots, request size and workspace bytes separately with E01 reservations active | Atomic rejection, recoverable edits and intact prior reservations. No silent truncation. |
| RP13 | Switch accounts mid-request, lose a session, close the app and resume from a second client | No cross-account content, automatic provider replay or device fallback. Explicit stop wins against late completion. |
| RP14 | Open an old workspace, then round-trip a combined E01, E02, Ideas, Calendar and Chat workspace with adaptations | Old data remains readable. Invalid relationships fail closed. Older clients cannot erase new records. |
| RP15 | Use keyboard-only controls at narrow width, dismiss and reopen, compare and resolve an exact duplicate | Focus and selection persist, duplicate confirmation is specific, and status is announced per row. |

## Release evidence and pilot

Run generated consistency, boundary checks including negative fixtures, independent typechecks, lint, unit tests, build, isolated Postgres validation, real sandboxed Electron workflows and Linux package checks. Use separate synthetic profiles for restart and account races. Test the actual configured provider and a hosted test workspace separately. Record PASS, FAIL or UNAVAILABLE per gate with build, environment and evidence. A deterministic provider fixture establishes request behavior only.

Before enabling account writes, test a validator upgrade against old and combined workspaces, enforce compatible writers and keep a reader capable of opening new records during rollback. Turning generation off must leave saved sets, manual work and accepted drafts accessible. No deployment or participant contact is authorized by this plan.

For the pilot, give creators equivalent starting material in the current editor and in Repurpose. Alternate which flow they use first. Measure time to two drafts they would keep, rejected outputs, corrections to unsupported claims and whether they can locate the original after reopening. Record the reason for each discarded candidate without collecting private text. Prioritize fixes if creators confuse an adaptation with the published original or cannot explain which evidence supported it. Treat a duplicate save, overwritten original or inherited approval as a release blocker.
