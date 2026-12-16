# E15-B · One assisted adaptation

From a saved piece, publication or linked source, open **Repurpose this version**. Choose the whole version or an excerpt, then choose the format and treatment. **Write myself** works without an AI key. **Generate draft** opens the material for inspection. Review the selected text and sources before confirming. Brief and effective brand are separate opt-ins. A working name stays local.

## What leaves the workspace

Main resolves persisted IDs, source versions and UTF-16 offsets. A recorded publication keeps the exact published revision even if the parent changes. Other draft text, publication details, private notes, learning records, Chat, review history, unselected sources, retained files, account details and capture URLs are excluded. The selected text itself can contain private material or links. An author can narrow the selection or choose manual writing.

An origin from a source appears once in the evidence list. A piece or publication supplies writing guidance. Only selected source text can support an external fact. The provider receives clipped passage positions, coverage, uncertainty and relevant attribution. A converted Idea uses the saved snapshot, without the earlier Idea conversation or original excerpt. No page is fetched again.

A generation can use four Responses API calls in 60 seconds. Main checks a single new-piece result against the requested channel, then independently reviews its name, segments and explanation. A rejected claim allows one correction and one further review against the same evidence. Invalid references, inconclusive reviews and unsupported corrections produce no selectable suggestion. Inspect cited passages as context for the automated check. They do not certify factual accuracy or identify which sentence each passage supports.

## Recovery and acceptance

The start and first running attempt commit together. Only that acknowledged owner sends the request. Another client can stop it. The owner cancels further calls when it observes the stop. Calls already sent can incur usage. Closing the owning app interrupts its unfinished attempts when a save succeeds. After a crash or lost acknowledgement, reload the workspace and stop any unresolved request before retrying. Reading a set never starts work.

A successful first attempt fills the empty editor. A later result stays beside saved wording until the author chooses. Saved edits keep the original suggestion and lose its review status. Source changes, changed source membership, a different brief, a changed current-draft parent or a changed included brand block acceptance. Inspect the old version and start a new set with current material. A missing provider still allows manual edits and explicit acceptance.

**Create draft** uses acknowledged wording and the observed version. It records the child and its initial revision in the same save. A repeated acknowledgement resolves to that child, including after edits. The draft has its own review, approval, schedule and publication state.

## Verification and rollout

Run the following from the checkout with its installed dependencies. The Electron scenario uses a temporary profile and an in-process synthetic Responses fixture. It verifies sandbox settings and restarts the app. The PostgreSQL scenario uses a disposable local database.

```sh
npm run generate:check
npm run build
npm test
node tests/cloud/content-calendar.check.mjs
xvfb-run -a node --import tsx tests/electron/features/content-repurpose-ai.check.ts
```

Use the E15-A account rollout procedure with the updated `content-repurpose-cloud.sql` validator. Keep `CONTENT_REPURPOSE_ACCOUNT_ENABLED` off for account writes until the combined validator and client compatibility have been verified. This change performs no hosted migration. Batch generation and subset acceptance belong to E15-C.
