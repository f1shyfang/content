# E03 design candidate A

## Recommendation

Keep ideas, conversations, and conversion in the existing content workspace and its single `store.ts` owner. One queued, revision-checked workspace replacement creates the project, initial brief, selected source context, and idea link. This provides a single durable commit point in device mode and a single cloud compare-and-set in account mode. No new owner, resource, IPC escape hatch, or process-root dependency is needed.

Evidence. `store.ts` serializes `enqueue`, validates and commits the whole workspace, calls `services.saveWorkspace(next, state.revision)` for accounts, and uses one resource replacement on device. `createProject` creates a project and brief in one mutation. `services.ts` loads and saves account workspaces and implements the existing grounded generation review. `session.ts` and the content UI already reconcile snapshots and retain drafts. `library.tsx` captures sources and shows source revisions. `project.sourceIds` refers to mutable source heads, while `brief.sourceRevisionIds` snapshots heads. `editorial.ts` computes current context from project source heads. These facts mean old selected source revisions cannot simply be placed in `project.sourceIds` and expected to remain the selected version.

## Data and commands

Coordinator owns `src/shared/schemas/content.ts`, `src/shared/contracts/content/contract.ts`, generated bridge outputs, and integration configuration. Add optional top-level bounded arrays to schema version 1 for backward read compatibility. Normalize missing arrays to empty at every load boundary, including `services.loadWorkspace`, before use and before output; do not rely on `.default` only at one load site. Keep SQL schemaVersion 1 because `docs/content-cloud.sql` requires it. Preserve all existing fields and project/request variants. Enforce bounds and reference invariants in `store.ts` and schema. Check full workspace quota and wire limits.

Suggested persisted shapes, with IDs UUIDs and timestamps ISO strings:

```ts
type Idea = {
  id: string; captureId: string; captureText: string; title: string;
  originalThought: string; notes: string;
  audience: string; angle: string; benefit: string; takeaway: string;
  preferredFormat: '' | 'linkedin' | 'x';
  triage: 'captured' | 'exploring' | 'ready'; starred: boolean;
  tags: string[]; archived: boolean; projectId: string | null;
  version: number; createdAt: string; updatedAt: string;
  sources: IdeaSource[];
};
type IdeaSource = {
  id: string; sourceId: string; sourceRevisionId: string;
  excerpt: string; sourceTitle: string; sourceTextSnapshot: string;
  selectedForConversion: boolean;
};
type IdeaRequest = {
  id: string; ideaId: string; ideaVersion: number;
  sourceRefIds: string[]; sourceRevisionIds: string[]; prompt: string;
  status: 'pending' | 'running' | 'completed' | 'stopped' | 'failed';
  error: string; retryOf: string | null; createdAt: string;
};
type IdeaChange = { kind: 'ideaFields'; notes: string; audience: string;
  angle: string; benefit: string; takeaway: string; preferredFormat: '' | 'linkedin' | 'x' }
  | { kind: 'discussion'; text: string }
  | { kind: 'angles'; angles: { angle: string; benefit: string; support: string; gaps: string }[] };
type IdeaProposal = { id: string; ideaId: string; requestId: string;
  ideaVersion: number; sourceRefIds: string[]; change: IdeaChange;
  appliedChange?: IdeaChange; explanation: string;
  status: 'open' | 'applied' | 'dismissed'; createdAt: string };
type IdeaMessage = { id: string; ideaId: string; requestId: string;
  role: 'user' | 'assistant'; text: string; createdAt: string };
```

A `captureId` is a client-generated UUID held with the pending draft until acknowledged. Make it unique within the workspace. Validate a repeat against its stored `captureText` and return the same idea ID before checking aggregate revision. A different payload with the same key conflicts. A deliberately new capture gets a fresh UUID even if text matches. Store the initially submitted text separately from editable `originalThought` so retries remain identifiable after edits. Trim for nonblank validation without unexpectedly discarding the user's content. Derive a bounded initial title from the opening text if the title is empty. Keep ID, capture payload and conversion link immutable to general edits.

Use literal, strict commands and bounded schemas, not a generic dispatcher:

```ts
captureIdea({expectedRevision, captureId, text, title}) -> {revision,id}
saveIdea({expectedRevision, ideaId, expectedIdeaVersion, value}) -> {revision,id}
setIdeaSource({expectedRevision, ideaId, expectedIdeaVersion, sourceId,
  sourceRevisionId, excerpt, selectedForConversion, linked}) -> {revision,id}
archiveIdea({expectedRevision, ideaId, archived}) -> {revision,id}
startIdeaAssistance({expectedRevision, ideaId, expectedIdeaVersion,
  sourceRefIds, prompt, includeHistory}) -> {revision,id}
stopIdeaAssistance({expectedRevision, requestId}) -> {revision,id}
retryIdeaAssistance({expectedRevision, requestId}) -> {revision,id}
applyIdeaProposal({expectedRevision, proposalId, editedChange}) -> {revision,id}
dismissIdeaProposal({expectedRevision, proposalId}) -> {revision,id}
convertIdea({expectedRevision, ideaId, expectedIdeaVersion, name,
  sourceSelections, direction}) -> {revision,id}
```

`sourceSelections` includes ref ID and exact observed source head revision ID, while `direction` has explicit inclusion flags and values for audience, angle, benefit, takeaway and preferred format. Preview is built from a workspace snapshot, with its idea version and observed head IDs. The owner verifies the idea version, every selected immutable reference, selected source head, and submitted values against the currently saved idea. Reject stale previews with `CONFLICT`; UI reloads and requires deliberate review. Unrelated aggregate updates may also conflict under the existing revision rule. If already linked, `convertIdea` returns the existing project ID before the stale check and does not mutate it. This makes retries and concurrent attempts converge. Reload after uncertain outcomes before permitting a new action; show the linked project if committed. Archived ideas can be linked without altering archive or triage state.

An idea source record is a captured immutable selection, validated on insertion against the named source revision and exact contained excerpt. Keep the snapshot and title when a source or revision becomes unavailable, mark it unavailable, exclude it from evidence and conversion until explicitly resolved, and never silently replace it. On a changed head show the captured revision and the current revision side by side; adding or choosing a current revision makes a new reference and retains the old one. Validate IDs and provenance but do not require a dangling idea reference to resolve at workspace load, otherwise unavailable material destroys access to the entire workspace. Explicitly label unverified source material and assumptions.

For conversion, choose a clear policy that preserves selected material despite live project sources. For each selected older revision, create a distinct ordinary source and immutable source revision copied from the selected snapshot, with a visible title indicating it is a captured version, in the same transaction. Store its originating source and revision IDs in a conversion provenance record on the idea. For an unchanged head, link the existing source ID. Initial brief's sourceRevisionIds must match the chosen project source heads. Validate excerpt against the selected source revision and populate `brief.excerpt` only when exactly one explicitly selected excerpt is chosen; otherwise preserve excerpts and selections in conversion provenance and leave that existing singular field empty. Map explicitly selected saved audience, angle and takeaway to their brief fields; benefit can map to `payoff`, and preferred format remains informational because project piece creation chooses channel later. Do not inject notes or original thought into the brief. If no fields are selected, leave them empty. Do not silently adopt brand audience in this path. The project can navigate back by finding the unique idea whose `projectId` equals its ID. A project archived later remains linked and must be visibly identified, with restoration routed to the existing project control.

## Assistance and UI

`services.ts` needs a typed idea-specific generation input and provider response variant, not a fabricated project. Reuse or extract its private grounding pipeline while preserving indexed immutable selected source chunks, field-by-field atomic claim checks, correction and fail-closed behavior, shared 60-second deadline and abort signal. Original thought, notes, previous conversation and idea fields are editorial context, never factual evidence. Proposals may include clear hypotheses, questions and gaps without asserting unsupported facts. Extend reviewer field enumeration to every new generated string, including explanations. Do not permit AI changes to triage, priority, source selection, archive or conversion. `store.ts` validates selected source refs and captures idea version and source context when accepting a request. It stores messages and proposals under that idea, owns lifecycle and shutdown recovery, and checks epoch and request status before persisting a result. Apply checks the captured idea version and referenced context, including relevant current source head changes. If stale, require a new proposal or explicit reconciliation rather than overwriting newer text. Applying an edited proposal is an explicit user decision and records both original and applied changes. Repeated apply returns the existing outcome.

Add backlog and detail components under `src/electron-renderer/features/content/`, and integrate navigation and quick capture into `entrypoint.tsx` and the existing workspace shell. Default list is active and unconverted, sorted by `updatedAt`; search title, original thought and notes, and show clearable triage, star, tag, converted and archived filters. Show source and linked project context in results. Reuse source library capture, then select exact revision/excerpt in idea details. Keep unsaved drafts per idea and pending capture, show saving, saved, failed and uncertain states, and use the existing session reconciliation discipline. UI must keep request results anchored to their idea ID when selection changes. Provide keyboard controls and responsive layout. The preview makes source changes and all selected directions visible; confirmation creates or opens the linked project.

## Alternative and tradeoffs

A separate Idea feature and durable resource would isolate files and permit independent growth, but conversion would require a cross-owner transaction or recoverable multi-step journal. The current architecture prohibits cross-feature implementation edges and does not offer atomic multi-resource writes. Adding such infrastructure would expand scope and make interrupted conversions harder to prove. The single owner does grow the content aggregate and increases pressure on its 4 MiB quota, so collection and snapshot limits plus quota errors need visible treatment. Avoid copying full source text for every reference if validated retained source revision history suffices; a bounded snapshot is needed only for the stated missing-material continuity and must remain within quota.

## Verification needed

PASS means executed evidence, not a design assertion. Exercise old device and cloud workspaces, persisted reload, account changes, revision races, repeated capture key with same and different payload, delayed response after commit, competing conversions, stale preview and proposals, source updates/missing references, archived links, generation with excluded sources and malformed review, request switching and shutdown. Test the normal project draft, review, approval and export after conversion, and keyboard and narrow-screen flows. Run `npm run generate`, `npm run generate:check`, `npm run typecheck`, `npm run lint`, `npm run arch:test-negative`, `npm test`, `npm run test:e2e`, and relevant package/live checks where available. Record each as PASS, FAIL or UNAVAILABLE. This proposal is based on code inspection only; no implementation or runtime test was performed.
