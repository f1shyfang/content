# Independent implementation review

Goal. Merge E03 without losing E01 imported-source fidelity or E04 planning behavior.

Final static result. PASS after reinspection of the Renderer fix below. No blocking owner, provider, contract, Renderer, deployment-source or process-boundary defect remains in this scoped static pass. Runtime verification remains UNAVAILABLE to this reviewer.

## Resolved finding

`src/electron-renderer/features/content/library.tsx` still distinguishes imported sources through `source.import` in its draft reconciliation effect and `current?.import` in its save payload. The newly supported derived snapshot has `revision.imported` and no `source.import`.

Select a derived source in the library, then save a passage correction in its inspector. The cached source form retains the old text and base revision. Its read-only textarea remains stale. A metadata save first shows a conflict, and Save my version submits that stale text. Main correctly rejects it as unrestricted imported-text replacement. Dirty unrelated title, kind, URL or tags drafts are also unable to save after the passage correction.

Use the current saved revision's `imported` field for both reconciliation branches and the authoritative-text save decision, matching the already updated read-only textarea and inspector detection. Retain dirty metadata fields while refreshing their imported text. A focused visible-flow check should correct a derived passage while retaining an unsaved metadata change, then save that metadata successfully and confirm the corrected text remains authoritative.

Reinspection confirms both reconciliation branches now use `saved.imported`. Save resolves `currentRevision` and supplies its authoritative text when `currentRevision.imported` exists. The dirty branch copies existing form fields and changes only text, preserving unrelated metadata drafts. The original blocking finding is resolved by source inspection. No visible-flow execution is claimed here.

## Passing static findings

- The shared schema retains optional calendar, the all-four idea-array refinement, nullable pending source heads, E03 preferred format/provenance, E01 imported data and optional explicit selection ranges.
- `selectImportedMaterial` preserves exact text, passage IDs, enclosing locators, coverage and uncertainty. Prefix/suffix separator characters stay on edge passages, preserving the join invariant for later conversions. Ambiguous legacy and whitespace-only imported excerpts fail closed. Wire selections use validated integer offsets.
- Conversion stores imported material on the derived immutable revision without copying `source.import`, original bytes or processing attempts. Metadata saves and restores preserve imported/provenance data. Main blocks whole-text edits while named passage correction creates another revision.
- `validImportedSources` distinguishes canonical and derived imports, validates available historical lineage and rejects cycles. Its explicit creator-correction case permits correction fields while preserving passage identity and locator fields. Missing historical originals leave copied evidence available under the chosen policy.
- Idea generation, grounding review and repair use the same clipped imported material. The provider projection contains selected text and clipped metadata rather than the idea reference's complete source text or retained base64. Import-aware instructions remain present for writer and idea requests.
- Existing editorial passage-review predicates inspect `revision.imported`, so derived sources require fidelity and suitability review. Corrections change source context while existing calendar plans and historical publication bodies remain separate.
- The inspector resolves the canonical original through bounded existing workspace traversal and invokes existing named methods with that canonical ID. Main retains its original account, digest and sender checks. Derived snapshots expose passage correction and hide reprocessing/adoption controls.
- The new helper remains inside Main Content and imports only neutral shared types. No new storage owner, generic IPC, browser persistence, wire-depth relaxation or policy exemption appeared in the inspected changes.

## Evidence and limits

Read the helper, owner conversion/edit/validation paths, provider projections, shared schema, Renderer selection/library/inspector/review paths, design verdict and the focused owner/provider test sources. The focused tests assert clipping, repeated-text selection, retained-original count, passage approval, canonical/snapshot corrections, metadata save, restore, restart and provider sentinels. Reading tests is not execution evidence.

The later `tests/main/content/imported-snapshot.test.ts` source additionally covers every non-whitespace substring of its separator/Unicode fixture, second-generation clipping, repeated text and invalid selections. This reviewer did not run it or the coordinator's broader suites.

Inspected cloud deployment sources and E01 guidance. E01 adds nested source/import data and does not add or replace a `save_workspace` SQL function. `docs/content-cloud.sql` is the initial 17-key schema. `docs/content-calendar-cloud.sql` is the historical 17/18-key extension and explicitly says to apply it before `content-cloud-ideas.sql`. The combined ideas migration admits legacy, calendar, ideas and combined workspaces with 17/18/21/22 keys and validates optional calendar plus complete idea collections. Its nested array admission permits E01 source metadata without changing top-level shape. Keep the combined migration last. No additional E01 SQL reconciliation is required by these source files. Actual hosted migration/function state is UNAVAILABLE because no external calls were authorized for this review.

Runtime, tests, builds, architecture checks, actual native-original controls and full E01/E03/E04 acceptance are UNAVAILABLE in this assignment. No product files, branch state or external services changed. Only this review artifact was written.
