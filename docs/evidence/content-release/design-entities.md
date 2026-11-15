# Normalized Content release design

The goal is F01–F34 with exact-version approval, private recovery across devices, and live assistance. The recommended model is normalized, immutable revisions behind one transactional writer. A single Electron feature named `content` can contain the first release without granting cross-feature access. Product areas become isolated files within that feature. Their navigation does not require separate generated feature namespaces.

This is a read-only design. No production files changed. The architecture handoff, interfaces, product handoff, status document, scratchpad owner, IPC adapter, generator, storage handle, secure session, and boundary checker were inspected. No new runtime checks ran. Existing G2 PASS is historical foundation evidence, not evidence that F01–F34 exist.

## Decision and alternatives

1. A nested workspace JSON aggregate has the smallest initial persistence change. It couples every save to the entire workspace revision, duplicates reused sources, and eventually collides with the 4 MiB response/store limits. It does not supply account isolation or cross-device concurrency.
2. Independent JSON resources for sources, projects, pieces, and approvals fit existing handles but cannot atomically compare source heads and save approval. Serial queues do not make several file replacements atomic. A crash between replacements can create false readiness. Do not choose this design without a real transaction protocol.
3. Normalized records with one transactional application writer preserve source reuse, immutable history, and atomic editorial decisions. Use a remote transactional store for the actual release. Main owns authenticated transport and any separately declared local recovery resource. The remote application owner alone decides and commits durable product state. SQL execution is a mechanical adapter. This is the recommendation.

For early manual implementation, normalized collections in one fixed `content.workspace` file are an acceptable explicitly local development slice. Keep commands and revision identifiers identical to the target design. Do not present this slice as F01 complete. Do not scatter file handles per entity simply to increase parallelism.

## Data shapes

All shapes below are illustrative schema outputs. The coordinator owns strict Zod schemas and derives production types from them. IDs are separately branded UUID strings. Timestamps are validated strings. Optional wire values use explicit nulls. Collections have explicit limits and paginated queries.

```ts
type Source = { id: SourceId; head: SourceRevisionId; archived: boolean };
type SourceRevision = {
	id: SourceRevisionId; sourceId: SourceId; parent: SourceRevisionId | null;
	title: string; kind: SourceKind; text: string; referenceUrl: string | null;
};
type Project = {
	id: ProjectId; name: string; version: number; archived: boolean;
	briefHead: BriefRevisionId; adoptedBrand: BrandRevisionId;
};
type SourceRef = { sourceId: SourceId; revisionId: SourceRevisionId };
type BriefRevision = {
	id: BriefRevisionId; projectId: ProjectId; parent: BriefRevisionId | null;
	audience: string; purpose: string; takeaway: string; angle: string;
	tone: string; desiredAction: string; sources: SourceRef[];
};
type PieceBody =
	| { channel: 'linkedin'; text: string }
	| { channel: 'x'; segments: { id: SegmentId; text: string }[] };
type PieceRevision = {
	id: PieceRevisionId; pieceId: PieceId; parent: PieceRevisionId | null;
	body: PieceBody; briefRevisionId: BriefRevisionId; sources: SourceRef[];
};
type Piece = { id: PieceId; projectId: ProjectId; title: string; head: PieceRevisionId };
type ReviewBasis = {
	pieceRevisionId: PieceRevisionId; briefRevisionId: BriefRevisionId;
	sources: SourceRef[]; adoptedBrandRevisionId: BrandRevisionId;
};
type Approval = {
	id: ApprovalId; pieceId: PieceId; basis: ReviewBasis;
	actorId: AccountId; approvedAt: string; reviewRevision: number;
};
type Publication = {
	id: PublicationId; pieceId: PieceId; revisionId: PieceRevisionId;
	bodySnapshot: PieceBody; publishedAt: string; referenceUrl: string | null;
	notes: string; recordedAt: string; provenance: 'manually-entered';
};
```

Separate tables or normalized collections hold brand revisions, project-source links, review items, publications, learning, conversations, messages, proposals, and generation requests. Account ownership is mandatory on every persisted row. The server obtains the account from verified authentication. The Renderer never chooses an owner account. Composite foreign keys include the account to prevent relationships to another owner's data.

A source reference preserves the revision used for writing. Readiness compares that reviewed reference with the current source head. Updating a reused source makes dependent approvals stale without changing any piece text. The dependency index is derived from stored links, not a second editable truth. Brand edits affect new work only. Explicit adoption creates a new brief/context revision in the selected project.

Approval is an atomic compare-and-commit operation. It reads the current piece, brief, adopted brand, linked source heads, and required review items in the same transaction. It rejects a changed basis or unresolved blocker. Ready is a query derived from a valid approval, active project, and absence of a publication for that revision. Do not persist `isReady` or an independent mutable approval boolean. Copy/export rechecks readiness inside its transaction and renders the approved immutable body. Publication snapshots never change after later edits.

Restore appends a revision and moves the head. Review item resolution belongs to the exact basis. Format checks and X segment order participate in approval. References are saved references, never an assertion that the linked page was retrieved.

## Named IPC seams

Use the existing generated `desktop.content` namespace. Every method returns `Promise<Result<T>>`; signatures below omit that wrapper for readability. Every write carries a bounded operation ID and expected revision/basis. The operation ID allows explicit reconciliation and idempotent request processing across uncertain remote outcomes.

```ts
listProjects({ query, archived, cursor }): ProjectPage
getProject({ projectId }): ProjectView
createProject({ operationId, name }): ProjectView
renameProject({ operationId, projectId, expectedVersion, name }): ProjectView
archiveProject({ operationId, projectId, expectedVersion }): ProjectView
restoreProject({ operationId, projectId, expectedVersion }): ProjectView
listSources({ query, kind, cursor }): SourcePage
saveSource({ operationId, sourceId, expectedHead, title, kind, text, referenceUrl }): SourceView
getSourceHistory({ sourceId, cursor }): SourceRevisionPage
attachSource({ operationId, projectId, expectedVersion, sourceId }): ProjectView
saveBrief({ operationId, projectId, expectedHead, value }): BriefRevision
createPiece({ operationId, projectId, expectedBrief, title, body }): PieceView
savePiece({ operationId, pieceId, expectedHead, body }): PieceRevision
restorePieceRevision({ operationId, pieceId, expectedHead, revisionId }): PieceRevision
resolveReviewItem({ operationId, pieceId, basis, itemId, expectedReviewRevision }): ReviewView
approvePiece({ operationId, pieceId, basis, expectedReviewRevision }): Approval
getApprovedDelivery({ pieceId, approvalId }): ApprovedDelivery
getProjectDelivery({ projectId }): ProjectDelivery
recordPublication({ operationId, pieceId, revisionId, publishedAt, referenceUrl, notes }): Publication
saveLearning({ operationId, publicationId, expectedVersion, observations, interpretation, nextExperiment }): Learning
startGeneration({ operationId, projectId, target, context, prompt }): GenerationRequest
getGeneration({ requestId }): GenerationView
stopGeneration({ operationId, requestId }): GenerationView
applyProposal({ operationId, proposalId, expectedBasis, editedChange }): ApplyResult
dismissProposal({ operationId, proposalId }): ProposalView
getConversation({ projectId, cursor }): ConversationPage
getOperation({ operationId }): OperationOutcome
onChanged(listener: (hint: { accountEpoch; sequence; projectId }) => void): () => void
```

The final contract also needs brand save/adopt, review question creation, history reads, authentication, and bounded clipboard/export actions. Keep each action named. Avoid `execute`, `patchEntity`, arbitrary JSON patches, path-taking file methods, URL-taking network methods, and an exposed SQL client. Large source/history data must use bounded pages, not an expanded global IPC allowance.

## Accounts, AI, and durable ownership

Keep Renderer CSP `connect-src 'none'` and its existing ephemeral browser session. A fixed-origin Main HTTPS adapter handles service requests. It rejects redirects to other origins and validates bounded responses. Browser fetch, cookies, localStorage, IndexedDB, and a localhost bridge remain prohibited.

An account adapter can expose named email-code sign-in, session inspection, sign-out, and recovery operations. Choosing a provider remains a coordinator integration decision. Tokens stay inside Main and a declared credential resource. Never embed a service-role or AI provider key in an Electron package. OS credential persistence requires a supported vault and a fail-closed path when unavailable. Memory-only tokens with sign-in after launch are honest initial behavior and still allow server-held work across devices.

Authentication adds an account epoch. Logout revokes pending delivery, clears process-local snapshots, and invalidates all windows. Responses and invalidation events from an old epoch cannot repopulate another account's UI. The backend separately verifies every request and scopes queries and row relationships. A single-instance Electron lock does not serialize another device. Remote transactions require expected versions and request deduplication scoped to the account.

Generation requests capture immutable context, target IDs, and the target basis before scheduling. Request state is a discriminated union for pending, running, completed, stopped, and failed. Completion writes a proposal and conversation message, never the piece. A proposal contains its target, before value, typed proposed change, and base basis. Apply atomically compares the current basis, writes the actual revision, and marks the proposal applied. Stale proposals remain inspectable. Stop prevents a late completion from becoming an applicable result. Retry creates or resumes one known request, never a duplicate piece. AI cannot approve, publish, or silently adopt brand facts.

The model gateway belongs in the trusted service or a narrowly approved Main provider adapter after the pending credential decision. No API-dependent implementation is authorized by this design. Provider credentials, account service, live requests, and deployment are external prerequisites, not simulated success.

## Minimum policy additions

The existing checker hard-codes approved public Main paths and owner wiring. Add exact infrastructure paths for authenticated service transport, credential handling, and approved delivery adapters. Add declared ownership for tokens, local recovery if used, and delegated remote resources. Keep generated composition as the sole constructor. Add negative fixtures for unauthorized transport use, origin/credential injection, cross-account access, account-switch races, and new owner factories.

A server implementation requires an explicitly classified executable location, independent compiler program, tests, and dependency allowlist. No existing process may import server implementation or declarations. Shared schemas remain runtime-neutral; they may be copied into the service build only through an explicitly audited neutral contract path. The architecture amendment must state which server owner writes each table and how transactions preserve invariants. A service API is a finite command contract, never a permission to expose generic network authority.

A single `content` feature avoids any need to weaken the cross-feature prohibition. Internal files for project, source, editorial, review, delivery, and conversation logic can be added without editing protected roots. The coordinator alone changes schemas/contracts, policy/checkers, configuration/dependencies, and generated aggregates. No exceptions registry suppression, generated exemption, raw filesystem import, or process type edge is needed.

## Dependency order and partitions

1. Coordinator freezes schemas, command list, operation deduplication, account context, ownership, and exact infrastructure additions. Prove old negative fixtures still fail correctly.
2. Domain worker builds pure editorial operations and normalized persistence through the sole owner. Verify source reuse, stale approval, source-change races, restore, and immutable publication snapshots.
3. Renderer workers can separately own source/project views, editor/review views, and delivery/learning views after contracts freeze. One assigned integrator owns `content/entrypoint.tsx` and shared feature session wiring.
4. Infrastructure work supplies authenticated transactional persistence and account isolation. Verify separate accounts and two clients against the real service before F01 PASS.
5. AI/chat worker builds request/proposal state transitions and UI after the credential decision. Verify genuine live assistance, stale apply rejection, stop races, retries, and target switching.
6. Integrator runs all 14 product acceptance scenarios through Electron, then unchanged security and package gates. Report live AI or account checks UNAVAILABLE when prerequisites cannot run. Unit tests do not substitute for those results.

Model the Domain shaped the choice of immutable revisions and derived readiness. Type System Discipline shaped distinct IDs, strict schema-derived DTOs, and discriminated piece/request shapes. Both principle leaf skills were read. No numerical performance or implementation PASS is claimed.
