# Delivery and learning

Creators copy or export exactly approved public wording, record what they published, and retain observations and lessons separately from later writing.

## Sub-features

- `package-delivery`: preview, copy and export approved project outputs.
- `individual-delivery`: copy/export one ready piece from the queue.
- `pending-export`: delayed dialog, cancellation and eventual success without duplicate writes.
- `publication`: manually record a selected saved revision.
- `learning`: preserve observations, interpretation and next experiment.

## How to get to it (user POV)

- Project section **Delivery** has **Preview project package**, **Copy approved**, and **Export approved**.
- Sidebar **Ready to share** has **Copy**, **Export** and **Open in Delivery** per `.ready-row`.
- In project **Delivery**, select **Published revision**, enter the publication details, and choose **Record publication**. Expand its history row for **Add or edit learning**.

## Driving it with Playwright Electron

Preconditions: independently approved LinkedIn and X pieces plus an unfinished piece, created through UI. The offline `content-ui.check.ts` proves project preview/copy, publication and learning. `content-local.check.ts` visibly creates its own approvals and proves individual copy, real project and individual Save dialogs, and delayed native cancellation. It needs the native tools documented in the skill. `content-export.check.ts` adds export continuation/fault regressions with disclosed named-bridge setup and native-selection substitution. Run the latter as `env -u OPENAI_API_KEY -u CONTENT_SUPABASE_URL -u CONTENT_SUPABASE_ANON_KEY -u ELECTRON_RUN_AS_NODE xvfb-run -a node --import tsx tests/electron/features/content-export.check.ts`.

- **Preview.** Select section **Delivery**; click **Preview project package**. Require **Included**, exactly two public `pre` blocks within the **Project package** region, and `Unfinished sample: Not currently approved` in exclusions.
- **Project copy.** Click **Copy approved**; require **Copied 2 pieces.**. Read `sequence.application.evaluate(({ clipboard }) => clipboard.readText())`; compare byte-for-byte with the saved LinkedIn text followed by ordered X segments separated by blank lines. Require private review notes absent.
- **Individual copy.** Select sidebar **Ready to share**, scope `.ready-row:visible` by `Sample X`, and click its **Copy** button. Compare native clipboard text to that piece alone. Do not infer this entry point from package copy.
- **Export both entries.** If a preview was requested, refresh it after each revision change and verify **Included** again. Click **Export approved** in project Delivery, then separately **Export** in the ready row. In a real desktop journey choose a destination in the run's scratch directory through the native Save dialog. Retain exact JSON bytes as evidence and compare segment order, revision IDs, included count and absence of private notes. In automated continuation checks, substitute only `dialog.showSaveDialog` using the pattern in `content-export.check.ts`; label the native dialog UI unverified.
- **Delay/cancel.** Leave Save pending beyond ten seconds. Require no premature timeout/success, no second dialog, and readable workspace. Cancel and require **Export cancelled.**, no destination file and no delivery history increment. Repeat accepting Save; require **Exported 1 piece.** or the appropriate count, exact file contents, and exactly one history entry. A timeout of status reads must reconcile the same operation ID, not create another export.
- **Publication.** In **Delivery**, choose **Selected piece**=`Sample LinkedIn`. Choose its saved revision via **Published revision**; fill **Publication date**=`2026-11-15`, **Publication URL**=`https://example.com/manual-publication`, **Publication notes**=`Manually recorded sample; external post not verified.`; click **Record publication**. Expand **2026-11-15 · Sample LinkedIn** and require the saved body.
- **Learning.** Click **Add or edit learning**; fill **Audience questions**=`What comes next?`, **Observations**=`One sample question`, **Results**=`No measured results`, **Interpretation**=`Clarity may help`, **Lesson**=`Ask for a next action`, **Next experiment**=`Try writing one action`; click **Save learning**. Verify all six separate stored values.
- **Immutable return.** Later edit/restore the piece, restart the entire application, reopen Delivery history and require the earlier publication body and learning unchanged. Copy saved export bytes to evidence before removing scratch destinations.

- **Piece isolation.** Fill separate publication dates and notes for two pieces. Switch back, confirm the saved body and record once. Require **Record another** and verify the other draft survives. Re-entering the same revision, date and URL requires an intentional repost confirmation. A changed plan requires a fresh choice.
- **Uncertain outcomes.** After a failed read, retry only the workspace read. Inspect new possible matches before keeping or discarding a draft. A copy history warning must never create a publication.

## Gotchas

- Native clipboard is shared with the host. Use an isolated desktop/session for copy journeys; the `projects` helper does not touch it.
- The existing export suite supplies approved setup through named commands. It proves export behavior, not visible source-to-approval entry. Its dialog substitute and write/status faults are test-only and do not prove the OS Save UI.
- Missing approval or selected publication revision is a failed precondition. Do not weaken the included-count or historical-identity assertion.
- Publication records are manual app snapshots; Content does not post to LinkedIn/X or verify the external URL.
- The default harness deadline is 90 seconds. The existing delayed-export scenario fits it; a real two-minute dialog journey needs an explicit bounded deadline up to 300 seconds.
- GTK's Name field can keep the old extension selected separately. The proven native recipe uses `ctrl+l`, `ctrl+a`, types the exact scratch destination, then `alt+s`; cancellation uses Escape. The scenario verifies dialog PID ownership and exact output bytes. Use its recorded native commands rather than typing into an unowned window.
- Native input uses XTEST after checking the retained dialog's PID, title and actual focus. Direct window-addressed Escape can close later GTK dialogs unexpectedly because the target disappears during the key sequence. Screenshots and cleanup use only the verified dialog ID; ownership regressions cover foreign IDs and changes before cancellation.
