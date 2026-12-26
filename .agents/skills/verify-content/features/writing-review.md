# Writing and review

Creators edit independent LinkedIn posts and ordered X threads, restore saved drafts, review exact wording, and approve only current reviewed work.

## Sub-features

- `linkedin` and `x-thread`: independent pieces, segment editing/order and durable saving.
- `draft-history`: inspect and restore as a new revision.
- `review`: seven checks, private notes, blocking and optional questions.
- `approval`: exact saved piece/review/context identity, invalidated after changes.
- `ready-queue`: only current unpublished approvals, excluding archived projects.

## How to get to it (user POV)

- Open a project, select section **Write**, then **Add LinkedIn post** or **Add X thread**.
- Use **Selected piece** to switch; **Review** checks that selected piece. **Revision history** appears below its editor.
- Use section **Delivery** for the package preview, or sidebar **Ready to share** for individual ready pieces and their **Open project** control.

## Driving it with Playwright Electron

Preconditions: active project with a saved brief and linked synthetic source. Create these through the preceding map. The offline `content-ui.check.ts` exercises editing, review, ready queue and restoration. `content-local.check.ts` adds downward/upward movement, blocked approval, unresolved optional questions and ready-row Open project.

- **LinkedIn.** Select **Write**; fill **New piece name** with `Sample LinkedIn`; click **Add LinkedIn post**. Fill **LinkedIn draft** with `Sample post. End your next planning session with one clear action.`; click **Save draft**; require **Saved draft** and the exact persisted body.
- **X thread.** Fill **New piece name** with `Sample X`; click **Add X thread**. Fill **X segment 1** with `Sample first. Ask what comes next.`; click **Add segment**; fill **X segment 2** with `Sample second. Record the next action.`. Click **Move up** within `studio().locator('.segment').nth(1)` and require segment 1 now contains the second text. Add a third temporary segment and remove it within `.segment` index 2. Save and require the persisted two-element array in displayed order. Exercise **Move down** when that entry point is in scope; it must reverse the order consistently.
- **Review both independently.** Select **Selected piece** by label `Sample LinkedIn`, then **Review**. In `studio().locator('section.writing-area:visible')`, check exact labels **Accuracy**, **Source support**, **Clarity**, **Voice**, **Main takeaway**, **Desired action**, **Format**. Fill **Internal notes** with `Private review note must stay out of delivery.`. Fill **Question** with `Confirm the source supports this wording`; click **Add question**; resolve the checkbox matching that text. Click **Save review**, wait for **Review saved**, then **Approve revision**. Repeat separately for `Sample X`.
- **Prove blockers.** Before resolving a blocking question, save review and attempt approval; require no new approval, unchanged durable workspace, and **Conflict. Your draft is retained; review and save again.** in the top status. Resolve/save, then explicitly approve. `content-local.check.ts` exercises this branch and confirms unresolved optional questions permit approval.
- **Queue.** Open **Ready to share**. Use **Open in Delivery** on the second of two same-name rows. Verify the selected piece, revision and focused publication heading. Use **← Back to Ready** and verify row focus. Repeating the action should work without writing.
- **Invalidate and restore.** Edit/save the LinkedIn draft; require it absent from the ready queue. Open the earlier text's `details.history-row` summary in **Write**, click **Restore as new revision**, and require the old body under a new revision ID without silently restoring approval. A recorded publication must keep its earlier body.
- **Durability.** Read the owned workspace and use `sequence.restart()` to verify exact saved segment arrays, review records and history in a new PID, then reopen through visible project/piece controls.

## Gotchas

- **Saved draft** must correspond to acknowledged current text; wait for read-only stored-state confirmation because autosave can run asynchronously.
- Approval applies to one saved piece and reviewed context, not all outputs in a project. Missing review/brief/source preconditions fail the journey; do not set approval internally.
- Restoring historical wording creates a revision and still needs review/approval. Later source, brief, brand or review changes can remove readiness.
- Hidden studios can contain duplicate controls. Scope segment movement/removal and Review labels to the visible studio.
- Uncertain writes require read reconciliation and retained user drafts, not automatic resubmission.
