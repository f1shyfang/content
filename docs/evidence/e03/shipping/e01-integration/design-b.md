# Candidate B. Resolve fixed evidence lineage.

The user wants PR #4 merged without losing the E01 imports or E04 calendar behavior already on main. Imported sources must remain usable in ideas, including selected excerpts, and converted projects must retain their original evidence after later source changes.

This is a design artifact. Implementation, tests, builds, and external writes were not performed. Runtime verification is UNAVAILABLE for this candidate.

## Decision and boundary

Keep imported passage metadata exclusively on canonical immutable import revisions. Keep retained original bytes exclusively on the canonical `source.import`. A converted source remains an E03 snapshot with provenance pointing to the exact historical revision. A single pure resolver derives its effective imported evidence from that fixed lineage and clips passages to the selected text.

This differs structurally from candidate A. A materializes `imported` on a derived revision and relaxes the import/source pairing invariant for that specific case. B retains the existing pairing invariant and replaces direct `revision.imported` consumption with an effective evidence accessor. No new owner, service, storage resource, process crossing, or command is required.

Model the Domain shaped the choice of one evidence view for ordinary, canonical imported, and derived imported sources. Laziness Protocol shaped the reuse of existing provenance instead of copying import attempt state or retained bytes. B is viable but probably larger than A for this merge because all downstream evidence consumers must change together.

## Grounding

The current `convertIdea` writes `text: ref.excerpt || ref.sourceText` and E03 provenance to a new source revision. It does not carry E01 evidence. `store.ts` currently requires `!!revision.imported === !!source.import` and requires canonical imported revision text to equal ordered passage text joined with two newlines. `editorial.ts` checks `revision.imported` directly when enforcing support. `saveSource` protects whole-text edits only when `source.import` exists. These paths would interpret converted imported material as ordinary text.

`services.ts` already transmits imported metadata for project requests but `generateIdea` constructs only title, kind, and selected text. Blindly attaching a canonical revision's entire imported object to that idea payload would disclose out-of-excerpt passage text.

Current E01 revisions are immutable and append-only. E03 provenance already records original source and revision IDs. Those two facts make fixed historical references viable. B requires continued retention of all historical revisions reachable from converted sources. It must never resolve the current source head in place of the referenced revision.

The authoritative Electron handoff, both sides of the conflicted interfaces document, implementation status, E01 walkthrough, E03 walkthrough, architect skill, arena skill, Codex adapter, and architect red flags were read. This worker owns only this artifact. The coordinator owns all shared schemas, configuration, generated output, and product implementation.

## Caller usage first

The intended signatures below are sketches, not implemented declarations.

```ts
// Main owner, after validating account, aggregate revision, and idea version.
const selected = resolveEvidence(workspace, {
  sourceRevisionId: reference.sourceRevisionId,
  selection: reference.selection,
});
if (!selected.ok) throw new Error('INVALID_INPUT');
// Existing conversion snapshots selected.text and fixed provenance atomically.

// Main saveSource, before creating a metadata revision.
const previous = resolveEvidence(workspace, {
  sourceRevisionId: source.revisionId,
  selection: null,
});
if (!previous.ok) throw new Error('INVALID_INPUT');
if (previous.value.imported && input.text !== previous.value.text)
  throw new Error('INVALID_INPUT');
// Preserve the previous provenance, including its exact selection.

// Main approval/delivery and Renderer review.
const evidence = resolveEvidence(workspace, {
  sourceRevisionId: linkedRevisionId,
  selection: null,
});
// Failure is blocking. imported === null alone means ordinary material.
// Review keys use linkedRevisionId and the resolved passage ID.

// Both provider entry points and their independent grounding reviewer.
const evidence = resolveEvidence(workspace, selectedReference);
// Serialize only evidence.value.text and evidence.value.imported.
// Neither the workspace nor the canonical uncut revision enters provider data.
```

The API returns the evidence text and evidence metadata together. Callers must not combine text from one revision or selection with passages from another.

## Shapes and module location

```ts
type TextSelection = { start: number; end: number };
// UTF-16 offsets, matching textarea selectionStart/selectionEnd and JS slice.

type EvidenceSelection = {
  sourceRevisionId: string;
  selection: TextSelection | null; // null means the whole stored revision.
};

type EvidencePassage = {
  id: string;
  text: string;                    // Only the selected intersection.
  startSeconds: number | null;
  endSeconds: number | null;
  speaker: string;
  uncertain: boolean;
  page: number | null;
  selectionStart: number;           // Offsets in returned evidence text.
  selectionEnd: number;
  clipped: boolean;
};

type EvidenceView = {
  text: string;
  imported: null | {
    originalSourceId: string;       // Original controls, never AI authority.
    originalRevisionId: string;
    runId: string;
    origin: 'automatic' | 'correction';
    coverage: 'complete' | 'partial';
    limitations: string;
    selectionLimited: boolean;
    passages: EvidencePassage[];
  };
};

type EvidenceResult =
  | { ok: true; value: EvidenceView }
  | { ok: false; reason: 'missing' | 'invalid-selection' | 'invalid-lineage' };

function resolveEvidence(
  workspace: Pick<Workspace, 'sources' | 'sourceRevisions'>,
  selected: EvidenceSelection,
): EvidenceResult;
```

Define this pure helper in the existing Content shared schema module if the protected feature public-surface rules admit that export. It executes no I/O and retains no mutable state. Its definitions derive passage fields from the existing schemas. Do not introduce an unclassified shared module or widen an architecture rule merely for file organization. Main and Renderer may import the same neutral helper through their existing own-feature shared surface. Preload continues to validate serializable DTOs only.

The sole persisted extension needed beyond merging the two branches is optional `selection` on `ideaSource` and source-revision provenance. Add the same optional selection to `linkIdeaSourceInput`. New imported excerpt references always include exact offsets. Main checks that `sourceText.slice(start, end) === excerpt` and that the range has meaningful text. The DTO remains within existing wire depth limits. No imported object is copied to the idea reference or derived revision.

For legacy records with no selection, an empty excerpt denotes the whole revision. A nonempty excerpt can be mapped only when it occurs exactly once. Ambiguous imported legacy excerpts remain visible but require explicit reselection before conversion or AI. Do not silently select the first occurrence and attach potentially wrong page or timestamp metadata. Ordinary non-imported references keep their existing text semantics.

## Resolver behavior and exact invariants

1. Resolve the supplied revision by exact ID and check that its source exists. A missing revision is an error, never ordinary evidence.
2. A canonical imported revision has `imported` and belongs to a source with `source.import`. Preserve the current boolean equivalence and canonical `text === passages.map(text).join('\n\n')` invariant.
3. A derived revision has E03 provenance and no `imported` or `source.import`. Resolve its provenance revision, validate the exact selection, and require its text to equal the selected parent text when the lineage reaches imported evidence. Metadata revisions preserve provenance and text. An unresolved provenance cannot degrade to ordinary evidence.
4. Follow fixed provenance recursively with a visited-ID set and a bound no larger than the workspace revision count. Reject cycles, source-ID mismatch, malformed ranges, and missing ancestors. Do not invent a small arbitrary nesting limit that prevents a converted source from supporting another idea.
5. Compose selections through the lineage. The final evidence text is the exact requested slice. Compute each canonical passage's position in canonical text with the actual two-newline separators, intersect it with the composed slice, and return only nonempty intersections.
6. Preserve each intersecting passage ID, speaker, uncertainty flag, original time range, and original page. Never interpolate word timestamps. A clipped passage explicitly says its timestamp locates the parent passage. Its displayed text contains only the intersection.
7. Preserve canonical coverage and limitations exactly. `selectionLimited` separately records whether the selection omitted any canonical text. Selecting one clean passage never turns a partial extraction into complete coverage.
8. Effective passage text need not join to selected text because a selection can include part of an inter-passage separator. The offsets prove each passage is an exact slice of returned text. The canonical E01 join invariant remains untouched. A whitespace-only selection with no real passage intersection is rejected before creation.
9. Retained bytes are never copied. Original inspection uses `originalSourceId` with the existing account-checked named read/save methods. Original access cannot substitute its full content into provider context.
10. A later canonical source head change, import candidate adoption, idea edit, or account refresh does not alter resolved evidence. Canonical historical revisions and their original bytes are retained. B is incompatible with future garbage collection that deletes reachable revisions; such a feature must retain or materialize them first.

Validate converted-source lineage when loading and committing the workspace. Preserve E03's ability to display unavailable *idea references*. An idea reference can be unavailable without invalidating unrelated work. A persisted converted imported source requires its lineage because approval and delivery depend on it. New conversion already rejects missing historical references.

## Source changes and review guards

`saveSource` resolves effective evidence before deciding whether unrestricted text editing is allowed. For either canonical or derived imported evidence, permit metadata changes while preserving provenance and exact text. Never strip provenance when making a new metadata revision. The resulting new revision ID naturally invalidates old review support.

Keep `correctImportPassage`, reprocess, and adoption on the canonical import identity. The derived-source inspector offers an explicit route to the original for correction, with a clear explanation that its snapshot stays fixed. Users may link a newly corrected revision explicitly. Do not render canonical correction controls against the derived source ID or silently update its project context. This preserves the existing snapshot contract and still permits imported sources and arbitrary excerpts in ideas and projects.

Change `saveReview` passage lookup and `editorial.passageReviewValid` to use effective evidence for every selected context revision. At least one selected passage with both fidelity and suitability true is required for each linked revision with effective imported evidence. Membership is checked against the clipped passage set. Review keys remain the derived revision ID plus the original passage ID, so two snapshots from the same parent cannot share approval accidentally. The current review/context identity checks remain mandatory for approval, copy, export, and delivery. Unknown evidence blocks rather than satisfying a vacuous ordinary-source condition.

Keep all canonical import processing guards on concrete `source.import` and `revision.imported`. Those guards concern ownership of processing and original bytes. Only evidence consumers migrate to `resolveEvidence`. Name that distinction in the schema comments or interfaces contract so a future contributor does not use the storage marker as the review predicate.

## Provider and Renderer migration

Both project generation and idea generation resolve their exact saved revision and selection before creating payloads. The idea path retains its current captured-head and idea-version checks. Include coverage, limitations, speaker, uncertainty, clipped indicators, and original page/time locators for selected passages only. Do not spread the original revision, idea source record, or full imported object into either generator or reviewer input.

Use the existing E01 instruction about automatic output, corrections, limited coverage, approximate locators, and unverified spoken claims in the idea provider path too. Generator and grounding-reviewer source chunks must both derive from the clipped text. The same restriction applies to repair prompts and retry payloads. Title/reference metadata remains comparison context, not additional factual evidence. Provider assertions must check the complete serialized request for an out-of-excerpt sentinel.

Update `workflow.tsx`, Renderer model approval indicators, `library.tsx`, `studio.tsx`, and the imported inspector to use the resolved view. The review UI shows clipped text, inherited warnings, locators, and two separate checks. The idea linker captures selection offsets and previews the corresponding locators. Conversion preview shows that same exact view. Pending sources with `revisionId:null` remain unavailable for linking and conversion. Missing evidence displays a blocking explanation rather than an empty imported section.

Original playback/save controls resolve the canonical source ID. Derived snapshot inspectors show read-only evidence and original access. Canonical import inspectors retain correction and reprocessing controls. No new IPC method, browser persistence, media transport, or sandbox exception is involved.

## Adversarial acceptance matrix

| Case | Required result |
| --- | --- |
| Whole imported source converted | Passage review required before approval and delivery. |
| Excerpt clips two passages and their separator | Exact excerpt text, two clipped passages, original locators and uncertainty retained. |
| Same sentence appears on pages 1 and 3 | Explicit range selects the intended page. Ambiguous legacy input requires reselection. |
| Sentinel exists outside selected excerpt | Absent from every generator, grounding, correction, and retry request payload. |
| Partial canonical extraction, clean selected passage | Partial coverage warning remains. |
| Original corrected or candidate adopted after conversion | Snapshot text, effective passage IDs, and prior valid snapshot approval remain unchanged. |
| Save metadata on derived import | Provenance persists and new revision requires current support. |
| Whole-text save against derived import | Rejected before commit. |
| Selected supporting passage belongs only to omitted text | Review rejected. |
| Same canonical passage supports two snapshot revisions | Reviews remain separate by snapshot revision ID. |
| Converted source is linked into another idea | Bounded cycle-safe lineage preserves selection and review requirements. |
| Dangling lineage, cycle, or altered selected text in durable snapshot | Validation fails closed; no ordinary-source fallback. |
| Missing history of an unconverted idea reference | Existing visible unavailable-reference behavior remains; conversion and AI reject it. |
| Account switches during original read or conversion | Existing epoch and owner checks reject stale authority. |
| Legacy ordinary sources and E04 plans | Existing behavior and persisted calendar retained. |
| Conversion reply lost or retried | Existing project link reconciles once; no duplicate imports or retained originals. |

All rows are proposed verification, not executed results. Runtime result is UNAVAILABLE.

## Comparison with candidate A

| Criterion | Candidate B | Candidate A as briefed |
| --- | --- | --- |
| Canonical E01 pairing and join invariants | Unchanged. | Needs narrow derived-import validation branch. |
| Original retention | Canonical bytes once. | Canonical bytes once. |
| Metadata copies | No passage metadata copy. | Copies clipped imported evidence into each snapshot. |
| Independence from later edits | Uses immutable historical lineage. | Self-contained evidence snapshot. |
| Missing historical revisions | Converted evidence unavailable. | Snapshot evidence can remain readable if materialized completely. |
| Consumer edit surface | Every evidence consumer changes. | Existing imported-based review paths can be reused with focused adjustments. |
| Clipped text semantics | Separate evidence text and passage intersections model separators exactly. | Must define cropped passage/join behavior without changing selected text. |
| Next contributor risk | A new direct `.imported` read could bypass derived evidence. | A new raw-source import assumption could mishandle derived evidence. |

B passes the conceptual ownership and process-boundary review. Its largest architectural red flag is supporting two predicates for different purposes. Concrete import ownership still uses storage fields while evidence consumption must use the resolver. Migrating consumers in one change and explicitly testing all approval/delivery paths is essential. A narrowly scoped source audit can detect new direct imported checks in evidence consumers, but it must not become a policy exception or suppression mechanism.

For this merge I would select A if it preserves exact excerpt text, clipped locators, uncertainty, canonical original access, metadata-edit guards, and self-contained snapshot validation. It reuses more of the E01 review machinery. B is preferable only if keeping passage metadata normalized and the canonical pairing invariant is more valuable than a wider consumer migration. The useful graft from B is the exact selection range and clipping algorithm, including separator handling and rejection of ambiguous legacy excerpts.
