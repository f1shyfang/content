# Manual adaptation

Open **Repurpose** in an active project to resume saved work. To start with a particular version, use **Repurpose this version** in Write or expand a recorded publication in Delivery. In project Sources, use **Repurpose** beside a linked source. Save pending edits first. The original stays in the project.

Select part of a single post or source in the original pane, or keep the whole version. The selection belongs to the saved revision. With a recorded publication you can inspect newer wording separately. Write your own text for a source. For your own writing, **Use original wording** keeps the posts in order and inserts a blank line between them when joining an X thread for LinkedIn.

**Create set** saves the work in progress. **Save output** acknowledges later edits. **Create draft** adds an independent piece with no approval, publication or calendar entry. When the text matches another version, check the named matches before accepting. App length warnings still allow saving a draft. Ordinary review and passage checks apply before approval.

Open the set from the child’s revision history to inspect the starting version and the first accepted text. A change to the brief, project sources or starting draft blocks acceptance. **Start with current material** lets you review a new starting version. An edit to the current draft alone leaves a recorded publication usable.

When exporting approved adaptations, the JSON entry contains the channel and ordered segments only. Working names, revision IDs and origin information stay private. Ordinary pieces retain their existing export format, including in a mixed export.

## Data and recovery

Format one accepts an optional array of up to 250 sets. Each set holds one manual output. The set and output share an ID and version. Source selections use zero-based UTF-16 offsets with an exclusive end and segment zero. Piece selections use an explicit segment. Historical locators and coverage come from the immutable revision. The set does not copy the source or retain a separate original file.

The sole Content owner serializes writes. Each command uses the current account epoch, workspace revision and project ID. Creation binds an operation UUID to a digest of the origin and initial output. Edits and dismissal require the observed version. Acceptance validates the exact sorted duplicate revision IDs and writes the piece, first revision and receipt together. The receipt stores the reviewed version and choices. An identical replay returns the original child ID after subsequent edits. The UI reads the workspace after an uncertain outcome. It never resubmits automatically.

The first limit reached applies, including wire depth, node count, 128 KiB requests, 4 MiB workspace, import reservations, piece and revision limits. An unacknowledged edit remains local to the running window. Closing the application restores only acknowledged work.

## Account rollout

Device work requires no configuration. Account writes remain disabled by default. Before enabling them, review the [validator upgrade](content-repurpose-cloud.sql) against the latest hosted validator, test it on an isolated database, and ensure clients can read the new records. Only then enable `CONTENT_REPURPOSE_ACCOUNT_ENABLED=1` for compatible clients. The upgrade rejects writers that drop sets or replace a closed receipt. Earlier strict readers cannot open a workspace containing the new collection. For rollback, disable new adaptation writes and retain a compatible reader. No hosted upgrade or deployment is part of the local change.

## Verification

Run the focused tests with `node_modules/.bin/vitest run repurpose.test.ts --maxWorkers=1`, then `node tests/cloud/content-calendar.check.mjs` for the disposable PostgreSQL migration. After a production build, run `xvfb-run -a node --import tsx tests/electron/features/content-repurpose.check.ts` in a device-only environment with AI and cloud variables unset. The scenario checks its account mode and sandbox, uses synthetic content through visible controls, reads the actual workspace file and restarts the application twice.
