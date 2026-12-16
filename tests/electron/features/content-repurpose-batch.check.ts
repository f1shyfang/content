import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Workspace } from '../../../src/shared/schemas/content';
import { runElectronSequence } from '../../../scripts/electron-harness';

export async function scenario(assisted = false, packaged = false, memory = false) {
  assert(!(assisted && packaged), 'The synthetic transport runs only against unpackaged test Main.');
  const keys = ['OPENAI_API_KEY', 'CONTENT_SUPABASE_URL', 'CONTENT_SUPABASE_ANON_KEY', 'ELECTRON_RUN_AS_NODE'];
  const previous = new Map(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  if (assisted) process.env.OPENAI_API_KEY = 'synthetic-adaptation';
  try {
    return await runElectronSequence(
      memory ? 'E16-C-reuse' : assisted ? 'E15-group-assisted' : 'E15-group-offline',
      async (sequence) => {
        let page = sequence.page;
        page.setDefaultTimeout(15000);
        const field = (name: string) =>
          page
            .getByLabel(name, { exact: true })
            .or(
              page.locator(
                `xpath=//label[normalize-space(text()[1])=${JSON.stringify(name)}]/*[self::input or self::textarea or self::select]`,
              ),
            )
            .filter({ visible: true });
        const button = (name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
        const read = () =>
          page.evaluate(async () => {
            const result = await window.desktop.content.readWorkspace();
            if (!result.ok) throw new Error(result.error.code);
            return result.value;
          });
        const saved = async (predicate: (workspace: Workspace) => boolean, description: string) => {
          const deadline = Date.now() + 15000;
          while (Date.now() < deadline) {
            const workspace = await read();
            if (predicate(workspace)) return workspace;
            await new Promise((resolve) => setTimeout(resolve, 40));
          }
          assert.fail(`Save was not observed: ${description}`);
        };
        const studio = () => page.locator('.studio-layout:visible');
        const section = (name: string) =>
          studio()
            .getByRole('navigation', { name: 'Project sections' })
            .getByRole('button', { name, exact: true })
            .click();
        const sidebar = (name: string) =>
          page.locator('.content-sidebar').getByRole('button', { name, exact: true }).click();
        await page.evaluate(() => {
          location.hash = '#/content';
        });
        await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();

        const verifyDevice = async () => {
          const account = await page.evaluate(() => window.desktop.content.getAccount());
          assert(account.ok && account.value.mode === 'device' && account.value.aiAvailable === assisted);
          if (memory && process.platform === 'linux') {
            const userData = await sequence.application.evaluate(({ app }) => app.getPath('userData'));
            assert.equal(userData, path.join(sequence.profile, 'config', 'dune-desktop'));
          }
          await page.setViewportSize({ width: 1280, height: 900 });
          const prefs = await sequence.application.evaluate(({ BrowserWindow, app }) => {
            const window = BrowserWindow.getAllWindows()[0]!;
            const settings = Reflect.get(window.webContents, 'getLastWebPreferences').call(window.webContents);
            return [
              settings.sandbox,
              settings.contextIsolation,
              settings.webSecurity,
              settings.nodeIntegration,
              window.webContents.session.isPersistent(),
              app.commandLine.hasSwitch('no-sandbox'),
              app.commandLine.hasSwitch('disable-web-security'),
            ];
          });
          assert.deepEqual(prefs, [true, true, true, false, false, false, false]);
        };
        const restart = async () => {
          const pid = sequence.application.process().pid;
          await sequence.restart();
          assert.notEqual(sequence.application.process().pid, pid);
          page = sequence.page;
          page.setDefaultTimeout(15000);
          await page.evaluate(() => {
            location.hash = '#/content';
          });
          await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
          await verifyDevice();
          await sidebar('Repurpose');
          await page.getByRole('button', { name: /Reminder study.*repurposing sets/ }).click();
        };
        await verifyDevice();
        await field('Project name').fill('Reminder study');
        await field('Project name').press('Enter');
        await studio().getByRole('heading', { name: 'Reminder study', exact: true }).waitFor();
        const instructions = { x: 'Open with the method.', linkedin: 'Start with a short question.' };
        if (memory) {
          await page.evaluate(async choices => {
            const api = window.desktop.content;
            const snapshot = await api.readWorkspace();
            const account = await api.getAccount();
            if (!snapshot.ok || !account.ok) throw new Error('Device session required');
            const projectId = snapshot.value.projects[0]!.id;
            const expectedAccountEpoch = account.value.epoch;
            let expectedRevision = snapshot.value.revision;
            for (const scope of ['x', 'linkedin'] as const) {
              const result = await api.saveWritingPreference({ projectId, expectedAccountEpoch, expectedRevision,
                scope, category: 'opening', instruction: choices[scope], existing: null });
              if (!result.ok) throw new Error(result.error.code);
              expectedRevision = result.value.revision;
            }
            const enabled = await api.setWritingMemoryEnabled({ projectId, expectedAccountEpoch, expectedRevision,
              enabled: true, settingsVersion: 2 });
            if (!enabled.ok) throw new Error(enabled.error.code);
          }, instructions);
        }
        await sidebar('Sources');
        await field('Source title').fill('Attendance report');
        await field('Source text').fill('41 of 80 participants returned for a second session.');
        await button('Save source').click();
        await page.getByText('Source saved.', { exact: true }).waitFor();
        await button('Add to current project').click();
        await saved((w) => w.projects[0]?.sourceIds.length === 1, 'link source');
        await sidebar('Projects');
        await section('Write');
        await field('New piece name').fill('First report');
        await button('Add LinkedIn post').click();
        const published = '  41 of 80 returned. We tested a reminder.  ';
        const edited = '39 of 80 returned. New private draft.';
        await field('LinkedIn draft').fill(published);
        assert(await button('Repurpose this version').isDisabled());
        await button('Save draft').click();
        const before = await saved(
          (w) => w.pieceRevisions.some((r) => r.body.segments[0] === published),
          'published wording',
        );
        const parent = before.pieces[0]!;
        await section('Delivery');
        await field('Published revision').selectOption(parent.revisionId);
        await field('Publication date').fill('2026-11-15');
        await field('Publication URL').fill('https://example.com/report');
        await field('Publication notes').fill('Private learning');
        await button('Record publication').click();
        await saved((w) => w.publications.length === 1, 'publication');
        await section('Write');
        await field('LinkedIn draft').fill(edited);
        await button('Save draft').click();
        await saved((w) => w.pieceRevisions.some((r) => r.body.segments[0] === edited), 'later draft');
        await section('Delivery');
        await studio().getByText('2026-11-15 · First report', { exact: true }).click();
        await button('Repurpose this version').click();
        assert.equal(await field('Original text').inputValue(), published);
        const calls = () => sequence.application.evaluate(() => Reflect.get(globalThis, 'adaptationCalls')());
        const beforePublication = (await read()).publications;
        await field('Output name').fill('Study method');
        if (assisted) await button('Generate draft').click();
        else await field('X segment 1').fill('Method in two steps.');
        await button('Add another output').click();
        const extra = (n: number) => page.getByRole('group', { name: 'Output ' + n, exact: true });
        await extra(2).getByLabel('Output name').fill('A second question');
        if (assisted) {
          await extra(2).getByLabel('Writing mode').selectOption('assisted');
          await extra(2).getByRole('combobox', { name: 'Channel', exact: true }).selectOption(memory ? 'linkedin' : 'x');
        } else await extra(2).getByLabel('LinkedIn draft').fill(published);
        await button('Add another output').click();
        await extra(3).getByLabel('Output name').fill('Set aside');
        await extra(3).getByLabel('LinkedIn draft').fill('Unused wording.');
        await button('Save 3 outputs').click();
        const row = (n: number) => page.locator('.batch-row').nth(n - 1);
        const keep = (n: number) => page.getByRole('checkbox', { name: 'Select output ' + n + ' for a draft' });
        const open = (n: number) => row(n).locator('.batch-open').press('Enter');
        const group = await saved((w) => w.repurposeBatches?.length === 1, 'group setup');
        assert.equal(group.pieces.length, 1);
        await row(3).waitFor();
        for (const n of [1, 2, 3]) assert.equal(await keep(n).isChecked(), false);
        if (assisted) {
          assert.deepEqual(await calls(), []);
          for (const n of [2, 1])
            await page.getByRole('checkbox', { name: 'Generate output ' + n }).press('Space');
          if (memory) {
            await page.setViewportSize({ width: 420, height: 850 });
            const controls = page.getByRole('checkbox', { name: /Use writing memory/i });
            assert.equal(await controls.count(), 2);
            for (const [index, instruction] of Object.values(instructions).entries()) {
              const control = controls.nth(index);
              assert.equal(await control.isChecked(), false);
              await control.press('Space');
              await page.getByText(instruction, { exact: false }).first().waitFor();
              await page.getByRole('checkbox', { name: /I reviewed these exact instructions/ }).nth(index).press('Space');
            }
            const reviewed = page.getByRole('checkbox', { name: /I reviewed these exact instructions/ });
            await page.evaluate(async () => {
              const api = window.desktop.content;
              const snapshot = await api.readWorkspace();
              const account = await api.getAccount();
              if (!snapshot.ok || !account.ok) throw new Error('Device session required');
              const { id, version, projectId, scope, category } = snapshot.value.writingPreferences!.find(item => item.scope === 'x')!;
              const edit = await api.saveWritingPreference({ projectId, existing: { id, version }, scope, category,
                instruction: 'Describe the method first.', expectedRevision: snapshot.value.revision,
                expectedAccountEpoch: account.value.epoch });
              if (!edit.ok) throw new Error(edit.error.code);
            });
            instructions.x = 'Describe the method first.';
            await page.getByText(instructions.x, { exact: true }).waitFor();
            await reviewed.nth(1).waitFor();
            assert.equal(await reviewed.nth(0).isChecked(), false);
            assert.equal(await reviewed.nth(1).isChecked(), true);
            await reviewed.nth(0).press('Space');
            assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          }
          assert(await button('Generate 2 outputs').isDisabled());
          await page.getByRole('checkbox', { name: /I reviewed the starting version/ }).press('Space');
          await button('Generate 2 outputs').press('Enter');
          await saved(
            (w) =>
              w.repurposeSets?.[0]?.attempts?.[0]?.status === 'running' &&
              w.repurposeSets[1]?.attempts?.[0]?.status === 'queued',
            'serial dispatch',
          );
          await open(3);
          if (memory) await button('Output').press('Enter');
          await field('LinkedIn draft').fill('Edited while generating.');
          await button('Save wording').click();
          await saved(
            (w) => w.repurposeSets?.[2]?.value.body.segments[0] === 'Edited while generating.',
            'sibling edit',
          );
          if (memory) {
            const deadline = Date.now() + 10000;
            while ((await calls()).length < 2 && Date.now() < deadline)
              await new Promise(resolve => setTimeout(resolve, 40));
            const first = await calls();
            assert.equal(first.length, 2);
            assert(JSON.stringify(first[0]).includes(instructions.x));
            assert(!JSON.stringify(first).includes(instructions.linkedin));
            assert(!JSON.stringify(first[1]).includes(instructions.x));
            await page.evaluate(async () => {
              const api = window.desktop.content;
              const snapshot = await api.readWorkspace();
              const account = await api.getAccount();
              if (!snapshot.ok || !account.ok) throw new Error('Device session required');
              const { id, version, projectId } = snapshot.value.writingPreferences!.find(item => item.scope === 'x')!;
              const pause = await api.setWritingPreferenceState({ projectId, preference: { id, version }, active: false,
                expectedRevision: snapshot.value.revision, expectedAccountEpoch: account.value.epoch });
              if (!pause.ok) throw new Error(pause.error.code);
            });
          }
          await sequence.application.evaluate(() => Reflect.get(globalThis, 'releaseAdaptationReview')());
          await saved((w) => w.repurposeSets?.[1]?.attempts?.[0]?.status === 'ready', 'two suggestions');
          assert.equal((await calls()).length, 4);
          assert(!JSON.stringify(await calls()).includes(edited));
          if (memory) {
            const final = await read();
            const rows = final.repurposeSets!;
            assert.equal(rows[0]?.attempts?.[0]?.status, 'stale');
            assert.equal(rows[1]?.attempts?.[0]?.status, 'ready');
            assert.equal(rows[2]?.value.body.segments[0], 'Edited while generating.');
            assert(!rows[2]?.attempts);
            const outbound = await calls();
            assert(JSON.stringify(outbound[2]).includes(instructions.linkedin));
            assert(!JSON.stringify(outbound.slice(2)).includes(instructions.x));
            for (const instruction of Object.values(instructions)) {
              assert(!JSON.stringify(outbound[3]).includes(instruction));
              assert(!JSON.stringify(rows).includes(instruction));
            }
            await sidebar('Chat');
            await page.getByText('Create project', { exact: true }).click();
            await field('Project name').fill('New independent brand');
            await button('New project').click();
            await saved(w => w.projects.length === 2, 'destination');
            await page.locator('.writing-memory > summary').press('Enter');
            await button('Import preference').press('Enter');
            await field('Source project').selectOption({ label: 'Reminder study' });
            await page.getByRole('radio', { name: /Start with a short question/ }).press('Space');
            await page.getByRole('combobox', { name: /Scope in New independent brand/ }).selectOption('both');
            assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
            await button('Import preference').press('Enter');
            const copied = await saved(w => w.writingPreferences?.length === 3, 'paused copy');
            const destination = copied.projects.find(project => project.name === 'New independent brand')!;
            const copy = copied.writingPreferences!.find(item => item.projectId === destination.id)!;
            assert.equal(copy.active, false);
            assert.equal(copy.scope, 'both');
            assert.equal(copy.example, undefined);
            assert.equal(copy.patternExamples, undefined);
            assert(!JSON.stringify(copy).includes('Reminder study'));
            assert.equal(copied.writingSettings?.find(item => item.projectId === destination.id)?.enabled, false);
            await restart();
            assert.deepEqual((await read()).writingPreferences, copied.writingPreferences);
            assert.deepEqual((await read()).repurposeSets, rows);
            assert.deepEqual(await calls(), []);
            return ['Sandbox and isolation', 'Default-off assisted rows and keyboard preview',
              'X revocation while LinkedIn and manual editing survive', 'Generation-only outbound context',
              'Independent paused import and restart without replay'];
          }
          await open(1);
        }
        await page.setViewportSize({ width: 420, height: 850 });
        const compare = page.getByLabel('Compare with');
        await compare.press('Home');
        await compare.press('ArrowDown');
        await compare.press('Enter');
        assert.equal(await compare.inputValue(), group.repurposeBatches![0]!.rowIds[1]);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
        await button('Compare').press('Enter');
        assert(
          (await page.locator('.batch-readonly:visible').first().innerText()).includes(
            assisted ? 'What would you test next?' : published.trim(),
          ),
        );
        await button('Output').press('Enter');
        const acceptedEdit = 'What else could we measure?';
        const text = field('X segment 1');
        await text.press('Control+a');
        await page.keyboard.insertText(acceptedEdit);
        await text.press('Home');
        await text.press('Shift+ArrowRight');
        await button('Compare').press('Enter');
        await button('Output').press('Enter');
        assert.equal(await text.inputValue(), acceptedEdit);
        assert.deepEqual(
          await text.evaluate(
            (node) => node instanceof HTMLTextAreaElement && [node.selectionStart, node.selectionEnd],
          ),
          [0, 1],
        );
        await button('Save wording').press('Enter');
        await saved((w) => w.repurposeSets?.[0]?.value.body.segments[0] === acceptedEdit, 'edited wording');
        await open(3);
        const unsaved = 'Keep this unsaved wording until I confirm.';
        await field('LinkedIn draft').fill(unsaved);
        const beforeDismiss = await read();
        const cancel = page.waitForEvent('dialog').then(async (dialog) => {
          await dialog.dismiss();
          return dialog.message();
        });
        await row(3).getByRole('button', { name: 'Dismiss' }).press('Enter');
        assert.match(await cancel, /discard unsaved changes/i);
        assert.equal(await field('LinkedIn draft').inputValue(), unsaved);
        assert.deepEqual(await read(), beforeDismiss);
        page.once('dialog', (dialog) => void dialog.accept());
        await row(3).getByRole('button', { name: 'Dismiss' }).press('Enter');
        const dismissed = await saved((w) => !!w.repurposeSets?.[2]?.dismissed, 'dismiss one');
        assert.deepEqual(dismissed.repurposeSets?.[2]?.value, beforeDismiss.repurposeSets?.[2]?.value);
        await button('← All sets').press('Enter');
        await page.getByRole('button', { name: /Study method.*2 of 3 open/ }).press('Enter');
        await row(3).getByText('Dismissed', { exact: true }).waitFor();
        for (const n of [1, 2]) {
          assert.equal(await keep(n).isChecked(), false);
          await keep(n).press('Space');
          assert(await keep(n).evaluate((node) => node === document.activeElement));
        }
        if (!assisted) {
          assert(await button('Create 2 drafts').isDisabled());
          await page.getByRole('checkbox', { name: 'Keep this duplicate on purpose' }).press('Space');
        }
        const prior = await read();
        await button('Create 2 drafts').press('Enter');
        const accepted = await saved((w) => w.pieces.length === 3, 'atomic subset');
        assert.equal(accepted.revision, prior.revision + 1);
        assert.deepEqual(accepted.publications, beforePublication);
        assert.equal(accepted.approvals.length, 0);
        const rows = accepted.repurposeSets!;
        assert(rows[0]?.receipt && rows[1]?.receipt && !rows[2]?.receipt);
        assert.equal(rows[0].receipt.batchOperationId, rows[1].receipt.batchOperationId);
        assert.equal(
          accepted.pieceRevisions.find((r) => r.id === rows[0]?.receipt?.revisionId)?.body.segments[0],
          acceptedEdit,
        );
        if (assisted)
          assert.equal(rows[0].attempts?.[0]?.suggestion?.segments[0], 'Discard this late suggestion?');
        await restart();
        await page.getByRole('button', { name: /Study method.*Complete/ }).click();
        await page.locator('.batch-accept').getByRole('button', { name: 'Open draft' }).first().waitFor();
        assert.deepEqual((await read()).repurposeSets, rows);
        if (assisted) assert.deepEqual(await calls(), []);
        await page.locator('.batch-accept').getByRole('button', { name: 'Open draft' }).first().click();
        assert.equal(await field('X segment 1').inputValue(), acceptedEdit);
        return [
          'Sandbox and isolation',
          'Three outputs from an older publication',
          'Narrow comparison with preserved edit',
          assisted
            ? 'Serial reviewed suggestions with a concurrent manual edit'
            : 'Exact duplicate consent, offline',
          'Keyboard subset creation, dismissal, independent receipts and restart',
        ];
      },
      packaged ? path.resolve('out/content-linux-x64/content') : undefined,
      {
        ...(assisted ? { entry: 'tests/electron/features/content-repurpose-ai-main.cjs' } : {}),
        timeoutMs: 150000,
        chromiumSandbox: true,
      },
    );
  } finally {
    for (const [key, value] of previous)
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const output = await scenario(process.argv.includes('--assisted') || process.argv.includes('--memory'), process.argv.includes('--packaged'), process.argv.includes('--memory'));
  console.log(JSON.stringify(output));
  process.exitCode = output.status === 'PASS' ? 0 : output.status === 'UNAVAILABLE' ? 2 : 1;
}
