# Content verification map

This is the maintained user-journey index for `verify-content`. Product scope is F01–F34 in `docs/content-release.md`; the foundation map remains `references/features/scratchpad.md`. Read the skill's launch, evidence and cleanup contract before driving anything.

## Baseline and harness

Build once from the repo root, then use the existing Playwright Electron harness with its fresh empty device profile. No fixture seeding is required: create preconditions through visible UI. `verify.mjs projects` is the quick executable journey. The broader `tests/electron/features/content-ui.check.ts` creates its own synthetic brand, projects, sources, brief, LinkedIn/X pieces, approvals and publication, mutating only through visible controls. `tests/electron/features/content-local.check.ts` covers the remaining local branches, including real native Save/cancel and offline chat; use the launch commands and native-tool prerequisites in the skill. Together they cover the first four files and device-only account/assistance behavior. Live provider journeys remain separate.

For a custom scoped journey, use `runElectronSequence` from `scripts/electron-harness.ts`, navigate with `await page.evaluate(() => { location.hash = '#/content'; })`, and wait for **Projects**. Inside that callback these handles match the existing manual scenario:

```js
const button = name => page.getByRole('button', { name, exact: true });
const field = name => page.getByLabel(name, { exact: true })
  .or(page.locator(`xpath=//label[normalize-space(text()[1])=${JSON.stringify(name)}]/*[self::input or self::textarea or self::select]`))
  .filter({ visible: true });
const studio = () => page.locator('.studio-layout:visible');
const sidebar = name => page.locator('.content-sidebar').getByRole('button', { name, exact: true }).click();
const section = name => studio().getByRole('navigation', { name: 'Project sections' }).getByRole('button', { name, exact: true }).click();
```

The label fallback is needed for labels containing explanatory children. Keep `page` rebound after `sequence.restart()`. Existing scenarios perform read-only `window.desktop.content.readWorkspace()` assertions; UI mutations must stay on visible controls. Snapshot/trace plus independent saved-state checks are required. Never seed a product journey through internal setters or by writing its JSON.

## Feature index

| Journey | Scope | Runnable starting point |
| --- | --- | --- |
| [Projects and brand](projects-brand.md) | F02–F04, F17: creation, defaults, rename, search, archive and restart | `verify.mjs projects`; brand path in `content-ui.check.ts` |
| [Sources and brief](sources-brief.md) | F05–F09, F11, F15: library, linking, history and editorial direction | `content-ui.check.ts` + `content-local.check.ts` |
| [Writing and review](writing-review.md) | F12, F14, F17–F23: LinkedIn/X, revision history, approval, ready queue | `content-ui.check.ts` + `content-local.check.ts` |
| [Delivery and learning](delivery-learning.md) | F24–F26: project/individual copy and export, publication and learning | Both UI scenarios; `content-export.check.ts` for boundary regression |
| [Account and assistance](account-assistance.md) | F01, F10, F13, F16, F19, F27–F34: sign-in, recovery, resume, project chat, threads and proposals | `content-chat.check.ts` shared views and restart; `content-local.check.ts` offline state/retry; controlled account/session suites; opt-in live suites |

## Coverage accounting

Record feature/sub-feature, entry point, preconditions, exact command, exit/status and artifact paths. Cover all listed entry points relevant to the requested feature. A PASS through project Delivery does not prove an individual Ready-to-share export; button creation does not prove Enter submission. Do not mark the whole map PASS from the helper's one feature run. If required data is missing, report the journey FAIL with the reason in that feature's Gotchas. Missing display, service configuration or OS capability is UNAVAILABLE, with no success inferred from mocks. Keep failed evidence as well as passing reruns.

The retained [local-workflow coverage](../../../../docs/evidence/local-workflows/coverage.json) records the 16 November 2026 pass, its real native-dialog evidence, controlled provider boundaries and unavailable live journeys. It is a historical run; rerun the relevant scenarios after changes.
