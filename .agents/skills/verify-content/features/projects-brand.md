# Projects and brand

Creators set brand defaults, organize projects, return to saved work and archive it without losing history.

## Sub-features

- `brand-defaults`: save guidance and see it adopted by new projects.
- `create-button` and `create-enter`: create through either submission path.
- `project-list`: search, reopen and inspect the derived next action.
- `project-lifecycle`: rename, archive, find archived work and restore.
- `restart`: recover exact saved projects in a new application process.

## How to get to it (user POV)

- Content opens at **Projects**; the sidebar **Projects** returns there, and **← All projects** leaves the current studio.
- Enter a **Project name**, then click **New project** or press Enter in that field.
- Open a project row to reach **Rename**, **Archive project**, and **Restore project**.
- Select **Brand & account** to edit the brand profile; **Show archived** changes which projects the list shows.

## Driving it with Playwright Electron

Preconditions: fresh empty device workspace, build and doctor passed. The executable path is `xvfb-run -a ./.agents/skills/verify-content/scripts/verify.mjs projects` from repo root. It exercises both creation paths and every project-lifecycle step below. Use the index's handles for extensions.

- **Save defaults.** `await sidebar('Brand & account')`; fill `field('Brand name')` with `Acceptance sample brand`, `field('Default audience')` with `Team leaders`, and `field('Tone')` with `Plain and thoughtful`; click `button('Save brand')`. Require visible **Brand saved.** and read back the saved brand. The existing `content-ui.check.ts` executes this path.
- **Create by button.** `await sidebar('Projects')`; fill visible `field('Project name')` with `Verification button project`; click `button('New project')`. Require that exact project heading. With brand preconditions, the **Audience** field contains `Team leaders`.
- **Rename.** Fill visible `field('Project name')` with `Verification renamed project`; click `button('Rename')`; require the updated heading.
- **Archive and restore.** Click `button('Archive project')`; wait for **Restore project**; click `button('← All projects')`. Require the project absent from active rows. Check `field('Show archived')`; open `.project-row:visible` filtered by `Verification renamed project`; click **Restore project**. Return to the list and uncheck **Show archived**; require the restored active row.
- **Create by Enter.** Fill `field('Project name')` with `Verification keyboard project`; `await field('Project name').press('Enter')`. Require its heading, then return with **← All projects**.
- **Search/reopen.** Fill `field('Search projects')` with `renamed`; require one `.project-row:visible`; click it and require **Verification renamed project**. Clear search to prove both active rows return.
- **Prove persistence.** Read the Main-written `resources/content/workspace.json` only in the owned profile. The helper's project-only path has exactly two active projects and aggregate revision 5; compare to the named bridge read. Use `sequence.restart()`, require a new PID, both exact records, and reopen the renamed row visibly. Retain the copied JSON, actions, trace and screenshots after teardown.

- **Suggested step.** Focus the name button in a visible project row, press Tab and activate the sibling suggestion with Enter. Verify focus reaches the indicated field, piece or history entry, and the workspace revision stays unchanged with autosaves idle. Open the name button separately to test normal resume. Archived suggestions should focus **Restore project**.

## Gotchas

- The helper intentionally does not set brand defaults; its revision-5 assertion applies only to its own project-only sequence. Brand coverage remains separate.
- Overview and studios remain mounted while hidden. Scope **Project name** to visible controls, or it can match multiple inputs.
- **Projects** sidebar retains the current open studio; use **← All projects** for the list.
- Ordinary development instances share a profile. Never reuse them for this journey.
- A hidden or missing archived row with seeded data absent is a failed journey precondition; do not replace restore with creating a new project.
