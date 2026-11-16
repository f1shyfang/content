# Imported evidence integration synthesis

The creator can link an imported excerpt to an idea, convert it, explicitly create an output, review its passages and plan it without losing uncertainty, coverage, locators or original access.

Grounding found that E01 evidence belongs to immutable sourceRevision.imported data, with original bytes once on source.import. Plain E03 conversion snapshots would lose that evidence and bypass passage review. The existing Content owner still serializes all three features and remains the only writer.

Two independent designs and a cross-judge selected materialized imported metadata on the derived source revision. Exact UTF-16 ranges, ambiguous-text rejection and clipping were grafted from the historical-lineage alternative. Its global evidence resolver was rejected because of wider consumer migration and historical availability requirements.

The implementation preserves the existing passage join invariant by assigning selected separator prefix/suffix characters to edge passages. Locators remain enclosing passage bounds. Correction, metadata save, restore and Library reconciliation retain imported evidence and provenance. Existing passage review predicates remain authoritative. Original controls use canonical IDs through existing account-checked commands, and reprocessing stays canonical-only.

A real wire-depth failure rejected duplicate imported metadata under idea references. The final shape stores only selection there and reads metadata from the exact immutable source revision. Converted revisions materialize clipped evidence within the existing E01 wire shape. No transport bound or policy exemption was added.

Default tests, compiler/lint/generation and source audits, focused capability fixtures, local SQL validation and independent parent/head user/package journeys pass. The summary records exact inputs, historical failures and live/platform limits.
