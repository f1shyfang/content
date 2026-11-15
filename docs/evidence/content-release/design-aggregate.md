# Content aggregate candidate

The release needs one content feature with a single workspace aggregate owner. The existing scratchpad owner provides the local queue, optimistic revision, fixed resource, atomic replacement, invalidation, and timeout reconciliation pattern. It does not provide an account, cross-device sync, or AI. Those are release prerequisites, not properties that can be inferred from local persistence.

## Domain and invariants

Schemas below are illustrative TypeScript shapes. The production source of truth must be bounded, strict Zod schemas in `src/shared/schemas/content.ts`, with types inferred from those schemas. IDs and timestamps are bounded strings. Collections, text and nested data need explicit sizes and wire depth limits. Never truncate source or draft text.

```ts
type RevisionId = string;
type SourceRef = { sourceId: string; revisionId: RevisionId };
type ContextStamp = { briefRevisionId: RevisionId; sources: SourceRef[] };
type Body = { kind: 'linkedin'; text: string }
  | { kind: 'x'; segments: { id: string; text: string }[] };
type Revision<T> = { id: RevisionId; createdAt: string; value: T };
type Brief = { audience: string; purpose: string; takeaway: string; angle: string;
  tone: string; supportingMaterial: string; desiredAction: string };
type Source = { id: string; title: string; type: string; referenceUrl: string | null;
  tags: string[]; revisions: Revision<string>[]; currentRevisionId: RevisionId };
type ReviewItem = { id: string; category: string; note: string;
  blocking: boolean; resolved: boolean };
type Approval = { pieceRevisionId: RevisionId; context: ContextStamp;
  approvedBy: string; approvedAt: string };
type Piece = { id: string; name: string; revisions: Revision<Body>[];
  currentRevisionId: RevisionId; context: ContextStamp; reviewItems: ReviewItem[];
  approvals: Approval[] };
type Publication = { id: string; pieceId: string; revisionId: RevisionId;
  bodySnapshot: Body; context: ContextStamp; date: string; url: string | null;
  notes: string; feedback: string; observation: string; lesson: string; experiment: string };
type RequestState = { status: 'pending' | 'running'; requestId: string; projectId: string;
  target: Target; context: ContextStamp; baseRevisionId: RevisionId | null }
  | { status: 'completed'; requestId: string; proposalIds: string[] }
  | { status: 'stopped'; requestId: string }
  | { status: 'failed'; requestId: string; reason: 'network' | 'limit' | 'provider' | 'interrupted' };
type Target = { kind: 'brief'; projectId: string } | { kind: 'piece'; projectId: string; pieceId: string }
  | { kind: 'newPiece'; projectId: string; clientPieceId: string } | { kind: 'discussion'; projectId: string };
type Proposal = { id: string; requestId: string; target: Target; baseRevisionId: RevisionId | null;
  context: ContextStamp; before: string | null; proposed: string; status: 'open' | 'applied' | 'dismissed' };
type Project = { id: string; name: string; archived: boolean; sourceIds: string[];
  briefs: Revision<Brief>[]; currentBriefRevisionId: RevisionId; pieces: Piece[];
  publications: Publication[]; requests: RequestState[]; proposals: Proposal[]; messages: ChatMessage[] };
type Workspace = { schemaVersion: 1; revision: number; brand: Brand; sources: Source[]; projects: Project[] };
```

`Brand` includes name, description, audience, tone, examples, and prohibited words or claims. `ChatMessage` retains role, text, request ID, and time. Requests must retain their selected source versions, brief version, project, target, and base wording throughout every state, including terminal states. The shortened union above omits repeated immutable fields for readability; production should factor them into a common request record. Store support excerpts separately from the creator's interpretations. Store brief revisions and each source and piece revision immutably. Restoring wording appends a new revision. A new brand default only affects new work until the creator explicitly adopts it as a new brief revision.

Current context is the current brief revision plus current revisions of the sources linked to that piece. An approval is current only when its exact piece revision and context match current values and all blocking review items are resolved. Ready additionally requires no publication record for that piece revision. Derive this state; do not persist a mutable ready flag. Source changes expose dependent pieces by traversing links and stamps. Context changes leave body and old approval intact but invalidate current readiness. Store snapshots in publication records, and derive exported text solely from the approved body, retaining ordered X segments. Record copying or export separately from publication. Publication is an explicit user action and does not assert the external post was inspected.

Apply a proposal within the owner's serialized transaction. Check its original target, base revision, and context against current state. On mismatch return conflict and preserve the proposal and current writing. A deliberate reconciliation must carry the newly inspected base and revised proposal, and undergo the same check. Application appends a revision and leaves approval separate. Persist the request before sending provider work; completed responses remain attached to their original request even when the UI changes selection. Stop is best-effort cancellation and only becomes `stopped` if no completed result already won the serialized transition. After restart, mark nonterminal requests interrupted and preserve all writing. A retry is a new attempt linked to the original request and never creates a piece until the user applies a proposal. Use client-generated operation IDs and server-side deduplication for remote retries; IPC timeout still requires reconciliation, not automatic mutation retry.

## Named IPC and callers

Use `defineContract({version:1, commands:{...}, events:{changed}})` with literal names. Separate named business methods, never `execute(command)`, arbitrary storage, endpoint, or channel methods. All calls return `Result<T>`. Every mutation includes `expectedRevision` and an operation ID where remote idempotency requires it. A successful mutation returns the new workspace revision and relevant entity ID or result. Follow existing bounds, safe errors, authorize-before-parse, queue recheck, event validation, and uncertain outcome rules.

Representative command set, each with a distinct strict input and output schema:

- `readWorkspace`, `createProject`, `renameProject`, `archiveProject`, `restoreProject`, `saveBrand`.
- `createSource`, `reviseSource`, `linkSource`, `unlinkSource`, `saveBrief`, `createPiece`, `revisePiece`, `restorePiece`.
- `saveReview`, `approvePiece`, `readReady`, `recordDelivery`, `recordPublication`, `saveLearning`.
- `startAssistance`, `stopAssistance`, `retryAssistance`, `sendChat`, `applyProposal`, `dismissProposal`.
- `onChanged` carries only `{revision}` as an invalidation hint.

Search/filter and source dependency display can derive from a bounded snapshot; paginate with typed queries if the configured quota requires it. `startAssistance` accepts an enumerated purpose and explicitly selected IDs and prompt text, not a URL, provider credential, raw transport instruction, or arbitrary endpoint. Input must fit 128 KiB and depth eight. Large source content should already be owned data and referenced by ID, not resent through the bridge.

```ts
const unsubscribe = api.onChanged(({ revision }) => markDirty(revision));
const initial = await api.readWorkspace(null);
await api.revisePiece({ projectId, pieceId, body, expectedRevision, operationId });
await api.approvePiece({ projectId, pieceId, pieceRevisionId, context, expectedRevision, operationId });
await api.applyProposal({ projectId, proposalId, expectedRevision, operationId });
```

The renderer subscribes before reading, ignores older snapshots, coalesces refreshes, preserves unsaved editor buffers on conflict, and reconciles uncertain writes through a serialized fresh read. It reports saving only after a durable acknowledgment. It never retries an uncertain mutation automatically. Each handler validates domain preconditions inside the same owner queue as the commit. AI calls run outside that queue after persisting the request, and their completions re-enter the queue with the original IDs.

## Seams and prerequisites

- `src/shared/contracts/content/feature.json`, `contract.ts`, and `src/shared/schemas/content.ts` define the feature's inert metadata and neutral contract. Shared never imports a process root, including type-only imports.
- `src/electron-main/features/content/index.ts`, `handlers.ts`, `store.ts`, and `ownership.json` own the single `content.workspace` fixed local resource. Generated composition binds that exact handle once. The owner persists bounded versioned state, serializes writes, validates on load, preserves corrupt or future files, and faults on uncertain post-rename outcomes. Only the approved persistence adapter touches the filesystem.
- `src/electron-renderer/features/content/entrypoint.tsx` and feature-local components receive only `Desktop['content']`. Generated process-local composition and Desktop declarations are regenerated by the coordinator. No direct IPC, browser persistence, generated exemption, or cross-feature implementation dependency is introduced.
- True F01 needs authenticated account recovery, account-isolated server authorization, and a remote durable workspace shared across devices. A server-side transactional aggregate is the single authoritative writer across devices. The Main owner remains the sole writer of its local cache and serializes local operations; it must not present a local cache as account isolation or cross-device durability. The server checks identity on every request, expected aggregate version, operation ID, and revision invariants. A disconnected or stale client keeps unsaved work visible and reports conflict or pending sync; it does not silently overwrite another device. Secure credential storage, recovery, encryption, service hosting, backup, privacy, and network policy need a concrete design and live integration.
- Live AI requires a real provider or service, credentials held outside the renderer, authenticated narrowly scoped requests, bounded context, cancellation, rate and cost handling, and validation of provider responses. Source text is untrusted data, not instructions. The response identifies supporting excerpts, assumptions, and missing evidence; provider quality cannot guarantee factual correctness. No canned fallback counts as live assistance.
- This is an architecture change. The current handoff expressly excludes authentication, cloud storage, remote content and network access, and the current policy permits only Electron and Zod external packages in Main. Session network requests are denied and production CSP is `connect-src 'none'`. The single-maintainer architecture review must specify and mechanically enforce the minimal Main-only remote capability, credential ownership, approved endpoints and dependency closure, without changing process boundaries or exposing generic network access. A functioning external identity, backend, and AI provider plus credentials are separate operational prerequisites. Do not weaken checks or label absent services as working.

## Risks and verification

1. **Two devices and a local cache can lose work or leak it across accounts.** Exercise two real authenticated accounts and two device profiles against the real backend. Race writes from the same server revision, verify one conflicts, test restart, account switching, recovery, and unauthorized reads. Check the remote idempotency record after a dropped response. Validate the local owner through real Electron windows and restart. A local-only test cannot pass F01.
2. **AI results can overwrite later edits or fabricate support.** Run a real provider request with selected source versions, switch projects while it runs, then edit before the response and verify stale apply is rejected. Test stop, interruption, provider failure, repeated request, unsupported claims, and a source containing adversarial instructions. Compare source citations to actual source revisions; retain honest uncertainty. A deterministic mock helps test transitions but cannot prove live AI or quality.

Run generator staleness, all four independent typechecks, architecture and negative checks, lint, build, local owner fault and concurrency tests, Electron bridge/security and two-window tests, package checks, and all fourteen product acceptance scenarios. Report each as PASS, FAIL, or UNAVAILABLE with actual evidence. The remote account and live-provider scenarios remain UNAVAILABLE until real services and credentials are present. Model the Domain shaped the revision and request unions; Boundary Discipline shaped strict IPC and provider validation.
