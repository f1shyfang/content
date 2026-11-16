# Cross-judge verdict

Choose **A as the base, conditional on the grafts below**. Its materialized `revision.imported` keeps the existing Main review/approval/delivery predicates and Renderer passage review useful. B is conceptually viable, but migrating every evidence consumer and retaining historical lineage is unnecessary risk for this compatibility merge. Both retain the sole owner, named IPC and process boundaries. No independent model-family diversity is claimed.

| Rubric | A | B |
| --- | --- | --- |
| Coverage, uncertainty, passages and mandatory review | PASS in design; reuses consumers | PASS only after complete consumer migration |
| Exact selection; no excluded text or original bytes in providers | Conditional: clipping shared by idea generator and reviewer | PASS in design; explicit paired evidence view |
| Bytes once; snapshot independence | Bytes once; materialized evidence preferred | Bytes once; historical metadata must remain available |
| Metadata, correction, restore; authority boundaries | Conditional: preserve provenance on every new revision | Conditional: preserve provenance; derived correction is unavailable |
| Minimum interface/consumer churn | Preferred | Wider migration and shared-helper admission question |
| Unambiguous page/time selection and separators | FAIL as written: first repeated occurrence can be wrong | Preferred: offsets, ambiguity rejection, exact intersections |

These are static design findings, not executed acceptance results. Tests, runtime and architecture verification are **UNAVAILABLE** in this review assignment.

## Required grafts and blockers

1. **Graft B's exact selection identity.** Persist optional UTF-16 `{start,end}` on idea references and snapshot provenance; add it to the named link input. Validate bounds and `savedText.slice(start,end) === excerpt` in Main. Legacy nonempty imported excerpts may resolve only when unique; repeated text requires reselection. Reject whitespace-only/separator-only ranges. Never silently pick the first occurrence. Keep legacy whole-source and ordinary-source behavior.
2. **Graft B's clipping semantics, not its global resolver.** The text must remain the exact selected substring, including partial separators. Preserve only intersecting passage characters and their original IDs, enclosing timestamps/pages, uncertainty, coverage and limitations. Describe locators as enclosing passage bounds. Preserve canonical extraction coverage and separately communicate selection restriction. Define interval reconstruction for an already-derived snapshot, including leading/trailing separator whitespace; assuming every imported revision satisfies the canonical join invariant will fail on a second conversion.
3. **Make A's validation exception narrow and explicit.** Canonical imports retain source/import parity and exact passage join checks. Derived imported revisions require validated snapshot provenance and consistent clipped metadata, unique passages, and accounted text. No architecture checker suppression is involved. A helper that validates original uncorrected text must have an explicit correction case: existing passage correction rebuilds text with `join('\n\n')`, so it can change boundary whitespace. Metadata edits and restore must preserve the full imported/provenance/selection tuple. Reprocessing/adoption remain canonical-only.
4. **Separate evidence availability from original availability.** Retained bytes being absent must not prevent loading, reviewing, restoring or using materialized snapshot evidence; original controls alone become unavailable. Both candidates require historical records as written. If “absent original” includes deletion of the canonical source/revision records, neither design fully meets that interpretation yet: A's mandatory ancestry check must be revised or historical retention made an explicit supported invariant. Do not claim record-deletion independence merely because passages are copied.
5. **Protect every provider attempt.** Construct idea generator, grounding reviewer and repair/retry inputs from the same clipped material. Project requests after conversion consume materialized clipped revisions. Never spread an idea reference containing full `sourceText`, a full canonical revision, or `source.import`. Check the complete serialized requests, not only their text field.
6. **Keep original-command authority intact.** A may resolve a displayed snapshot ID to its canonical original inside Main. Native-save replay remains keyed by the caller's selector; digest/account/sender checks repeat after waits. Audio cache identity uses the resolved canonical source and digest. Renderer cannot import the Main helper or gain paths, new persistence, broad IPC or original-byte provider context.

## Required acceptance cases

- Partial/uncertain imported PDF or recording → idea → conversion → review → approval → copy/export/publication: passage fidelity and suitability remain mandatory, including on restored revisions; omitted passage IDs cannot support approval.
- Same excerpt on different pages/times: explicit offsets choose the intended occurrence; ambiguous legacy excerpt blocks conversion/AI until reselection. Include UTF-16 surrogate pairs.
- Excerpt inside one passage, across two passages, starting/ending inside separators, and derived-snapshot → second idea → second conversion: exact saved/provider text and correct enclosing locators; separator-only selection rejected.
- Distinct sentinels outside the excerpt and in retained base64: absent from every serialized generator/reviewer/repair/retry payload.
- Canonical correction/adoption after conversion leaves snapshot text, coverage, passage IDs and approval identities fixed. Snapshot passage correction creates a new revision, invalidates its approval, preserves planning and historical publication bodies, and remains valid after metadata save/restore/restart.
- Missing retained original: snapshot remains usable, original actions safely unavailable. Missing/cyclic/mismatched lineage follows the explicitly chosen record-retention policy without silently becoming ordinary evidence.
- Canonical original stored once; derived sources contain no original/attempt copies. Account changes during audio/save reject stale work. Legacy ordinary E03 records, pending imports and E04 calendar remain valid.

Rejected grafts: B's global effective-evidence resolver and consumer migration; A's first-occurrence selection policy. No code, tests/builds or GitHub actions were performed.
