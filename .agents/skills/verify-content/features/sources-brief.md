# Sources and brief

Creators capture original material, link it to a project, preserve corrections, and distinguish evidence from editorial interpretation.

## Sub-features

- `capture-library`: create, search and filter source material.
- `link-inspect`: attach material and inspect it in the project.
- `source-history`: inspect/restore earlier revisions without erasing history.
- `brief-angle`: save audience, purpose, takeaway, angle, tone, support, action, excerpt, interpretation and payoff.
- `context-correction`: see used and newer source text beside an unchanged draft.

## How to get to it (user POV)

- Sidebar **Sources** opens the library; **New source** starts another capture and a source row opens editing/history.
- After opening a project, use **Add to current project** in the library. Project section **Sources** offers **Inspect source**.
- Project section **Brief** holds direction and angle fields. **Write** shows source context beside the selected saved draft.

## Driving it with Playwright Electron

Preconditions: one active, visibly opened project. For correction/context proof, save a draft using the linked original source first. Run the skill's offline `node --import tsx tests/electron/features/content-ui.check.ts` command for the existing complete path; these exact handles allow a scoped journey in `runElectronSequence`.

- **Capture.** `await sidebar('Sources')`; click `button('New source')` when editing another source. Fill **Source title** with `Sample interview`, **Source text** with `Sample evidence: The team asked for clearer next actions. No measured results are available.`, **Reference URL** with `https://example.com/sample-reference`, and **Tags, separated by commas** with `sample, planning`. Click **Save source**; require **Source saved.** and one persisted source/revision.
- **Find and filter.** Fill **Search sources** with `clearer`; require the source row. Clear it. In the library toolbar use `page.locator('.content-toolbar:visible').getByRole('combobox').selectOption('research')` and require no matching note; select `all` and require it again. `content-local.check.ts` exercises both type filters, empty search, clearing and source-row reopening.
- **Link and inspect.** Click **Add to current project**. Select sidebar **Projects**, section **Sources**, and `studio().getByText('Inspect source', { exact: true })`. Require the exact original text and the saved project-source link.
- **Save direction.** Select **Brief**. Fill **Audience**=`Team leaders`, **Purpose**=`Share a useful practice`, **Main takeaway**=`End planning with a clear next action`, **Angle**=`Clarity before speed`, **Tone**=`Thoughtful`, **Supporting material**=`Sample interview only`, **Desired action**=`Try a written next action`, **Source excerpt**=`The team asked for clearer next actions.`, **Your interpretation**=`Clarity may matter more than duration.`, **Audience payoff**=`A practical experiment`. Click **Save brief**; require **Unsaved brief** hidden and the persisted brief's separate values.
- **Correct and inspect history.** After saving the linked draft, return to **Sources**, fill **Source text** with `Corrected sample evidence. We did not measure an outcome.`, click **Save source**. Open `details.history-row:visible` filtered by the original text via its `summary`; require the original text still visible and two source revisions saved.
- **Inspect dependency.** Return to the project's **Write** section. Require `.context-panel` to show both original and corrected text, **Latest source**, and an **Updated** summary; the draft wording remains unchanged and its old approval is absent from **Ready to share**.
- **Restore entry point.** In source history click the original row's **Restore** button. Accept the native confirmation only if intentionally discarding this run's unsaved draft. Require a new current revision with the old text and all earlier revisions retained. This branch is additional to the existing manual scenario's history inspection.

## Gotchas

- A reference URL is saved metadata; Content does not fetch the page.
- Two **Type** selectors exist: library filtering and source editing. Scope the filter to the visible toolbar.
- Exact `getByLabel('Type')` includes the wrapped select's option text in Playwright. Use the scoped combobox role; this selector correction is recorded in the local-workflow verification evidence.
- Project source checkboxes reflect acknowledged workspace state. Use `click()`, wait for the read-only link result, then inspect `isChecked()`; Playwright `check()`/`uncheck()` can fail their immediate post-click assertion while the real save is still pending.
- Missing opened project means **Add to current project** is unavailable: fail the linking precondition and create/open the required project through UI.
- Missing draft using the earlier source fails the context journey. Do not skip the older-context assertion or create it by editing JSON.
- Use the index's label fallback for brief fields with nested explanations. A generic `getByText('Sources')` confuses the sidebar and project section.
