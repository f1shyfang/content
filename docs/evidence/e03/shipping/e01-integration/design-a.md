# Candidate A. Imported revisions on derived snapshot sources

Goal. Convert an idea's selected imported excerpt without losing source uncertainty or passage review. Keep the original once, preserve the converted snapshot after later source corrections, and send only selected text to idea assistance.

## Workflow scope

- Ground. Completed through static inspection of E01 schemas, owner, provider, inspector and review flows, plus E01 and E03 requirements.
- Sketch. This document is one candidate for the coordinator's two-candidate arena.
- Agree. Coordinator synthesis remains pending.
- Implement. Deferred by the assignment. No product changes.
- Scrap. Reassess if preserving the existing imported revision shape requires duplicating originals or silently widening source selection.

Arena framing, fan-out, cross-judging, selection, grafting and verification belong to the coordinator. This candidate does not spawn other candidates.

## Usage first

The creator links an available imported source revision or excerpt to an idea. Conversion produces an independent source with the selected text, passage locators and coverage warning. The project's existing passage review controls require fidelity and suitability checks before approval. Inspecting the snapshot can play or save the canonical original. Correcting the snapshot creates another snapshot revision and changes neither the idea reference nor the canonical source.

```ts
const selected = selectImportedMaterial(originalRevision, ideaReference.excerpt);
// Conversion stores selected.text and selected.imported on its new source revision.
// It stores the existing E03 provenance and no source.import on its new source.
const original = resolveImportedOriginal(workspace, snapshotSource.id);
// Original-byte commands resolve this in Main before existing digest/account checks.
```

## Data and helper shape

Keep existing schemas. `sourceRevision` admits both optional `imported` and optional E03 `provenance`. A canonical import source has `source.import`. A derived imported source has no `source.import`; its imported revisions have validated provenance to an existing imported revision. Workspace collections, schema version, owner and public command names remain unchanged.

```ts
type SelectedImportedMaterial = {
  text: string;
  imported: ImportedRevision;
};
function selectImportedMaterial(
  revision: Workspace['sourceRevisions'][number],
  excerpt: string,
): SelectedImportedMaterial; // Pure, throws INVALID_INPUT on invalid selection.

function validImportedLineage(
  workspace: Workspace,
  revision: Workspace['sourceRevisions'][number],
): boolean; // Pure, checks canonical or derived invariants.

function resolveImportedOriginal(
  workspace: Workspace,
  sourceId: string,
): Workspace['sources'][number]; // Returns the retained canonical import source.
```

Place these functions in one private Main Content module such as `imported-snapshot.ts`. The owner and services consume its public functions. It owns selection and lineage knowledge, not persistence or account state. Renderer consumes the existing serializable metadata and cannot import this module. The three functions hide clipping, lineage traversal and the canonical-versus-derived distinction from callers.

## Selection and clipping

An empty excerpt selects the full saved revision. A nonempty excerpt selects its first exact occurrence, matching E03's current substring representation. Refuse an absent or whitespace-only imported excerpt. Repeated occurrences resolve deterministically to the first occurrence and the UI should say so if exposing locator preview.

Compute each passage's character interval in the canonical `passages.map(p => p.text).join('\n\n')` text. Intersect these intervals with the selected interval. Retain only intersecting passage characters and copy each retained passage's ID, page, start/end seconds, speaker and uncertainty unchanged. Times remain passage-level bounds, never interpolated word timing. Preserve run ID, origin, coverage and limitations. Clearly describe the result as a selected excerpt; complete extraction coverage does not claim the excerpt contains the full document.

Keep snapshot `revision.text` exactly equal to the selected substring. Leading or trailing separator whitespace can differ from the clipped passages' joined text. Therefore retain E01's exact join invariant for canonical imports, but validate a derived initial snapshot against the exact selected substring and its clipped passages instead of imposing the canonical join invariant. Do not normalize or widen the source selection to satisfy the old check.

Idea provider input uses the same selection function. Include clipped passages, origin, coverage and limitations in generator and grounding inputs. Neither full unselected passages nor `source.import.base64` enters either payload. Reuse E01's import-aware generator and grounding instructions for both writing and ideas. Existing 48,000-character source, 300-passage and whole-workspace bounds still apply.

## Owner and validation changes

`convertIdea` retains E03's idea-version and observed-head comparisons. It copies imported selected material atomically with the existing new source, project, brief and idea link. It never links the project to the mutable canonical source head.

Replace the blanket `!!revision.imported === !!source.import` condition with two admitted cases. Canonical imported revisions require their source's import record and canonical passage/text invariants. Derived imported revisions require E03 provenance to a real imported revision, matching source/revision identities, valid selected text, preserved import metadata and clipped passage identity/locator subset. Resolve lineage with a visited set bounded by the workspace revision count. Reject cycles, missing ancestors, plain-source ancestry, unknown passage IDs, changed locators, duplicate passage IDs and unaccounted non-whitespace text.

Creator corrections remain explicit. `correctImportPassage` may edit text, speaker and uncertainty on a derived revision while preserving its provenance, passage identities and locators. It sets origin to correction and reconstructs text from ordered passages as E01 does now. Lineage validation permits creator-corrected text and speaker/uncertainty changes while preserving the selected passage identity set, import coverage/limitations and locator values. These checks establish structural lineage, not the factual correctness of a creator correction. Metadata-only `saveSource` preserves both imported metadata and provenance. Whole-text replacement protection must key off `previous.imported`, while pending `source.import` records remain blocked. Restoring a derived revision preserves its lineage.

Existing `editorial.passageReviewValid`, approval, readiness and calendar logic already inspect `revision.imported`. They consequently require passage review for the snapshot without a new review mechanism. Review identities use the derived revision ID plus retained passage ID. A canonical correction never changes those snapshot identities. A snapshot correction changes its revision ID and invalidates its dependent approvals while keeping planned dates.

Original read, normalized audio and native-save commands resolve the supplied source ID through validated immutable provenance to the canonical retained source. Existing current-account, sender, digest and native-dialog checks remain authoritative. Keep export identity keyed to the caller's original selector. Do not expose canonical byte storage or permit paths. Audio cache uses the resolved canonical source ID and digest. Reprocessing and candidate adoption stay available only on canonical import sources; they cannot adopt a canonical candidate into an immutable snapshot.

## Renderer changes

Show the imported inspector when `revision.imported` exists, even without `source.import`. Keep passage editing addressed to the displayed snapshot source. Resolve the canonical original for playback/save presentation through the known provenance chain, or pass the displayed source ID to Main's resolver. Display snapshot lineage, selected-excerpt status and approximate passage locators. Show reprocess/adopt controls only when the displayed source itself has `source.import`. The library's read-only text field, save behavior and draft reconciliation must recognize current `revision.imported` rather than only `source.import`.

The existing review UI already enumerates imported revisions and their passages. Preserve it. The original controls need the canonical file format/retained state for presentation, but commands may still use the snapshot source ID so Main owns the resolution. Account changes revoke object URLs and retain existing cache clearing.

## Invariants and adversarial cases

- One canonical original record. Any number of immutable derived snapshots contains no copied bytes and no second import processing state.
- No source-head coupling after conversion. Canonical correction, reprocessing, adoption and title edits cannot rewrite snapshot text, metadata or approval identity.
- No provider selection widening. Test an excerpt inside one passage with secret sentinel text before/after it, an excerpt crossing passages, separator boundaries and repeated text. Sentinels must appear in neither generator nor grounding payload.
- No review bypass. A converted imported excerpt fails approval without current passage fidelity and suitability checks. Snapshot correction invalidates approval but preserves calendar dates and historical publication bodies.
- No locator invention. Clipped text keeps enclosing passage timestamps/page and neutral or corrected speaker metadata. It never claims word alignment.
- No original mutation through snapshots. Plain save rejects changed imported text. Named correction creates a snapshot revision. Reprocess/adopt refuses derived source IDs.
- No authority laundering. Missing/cyclic/cross-workspace provenance, wrong original digest and account changes during original read/audio/save fail closed.
- Legacy plain E03 snapshots and ordinary E01 imports remain readable. Existing optional calendar and idea completeness checks remain intact.

## Tradeoffs and alternatives

This accepts one explicit derived-import validation case and small inspector changes in exchange for reuse of E01's passage review and correction model. It avoids a second review schema or copying original bytes. Its main cost is preserving clipping and lineage invariants in one Main module while Renderer changes its imported detection.

Linking the project directly to the canonical imported source is smaller, but later corrections would change the converted context and violate E03 snapshot independence. Copying the entire source import record would duplicate originals and processing state. Treating the snapshot as plain text with a warning would preserve neither passage review nor inspectable lineage.

## Synthesis and verification

Synthesis is pending. No candidate is selected here. Static feasibility is PASS with the explicit derived-import case. Runtime, architecture checks and tests are UNAVAILABLE because this assignment permits a design artifact only.

Minimal viable implementation starts with the selection/lineage helper and owner conversion plus focused behavior tests. Then wire existing review, provider and inspector paths to the derived metadata and run the complete E01/E03/E04 combined journey.
