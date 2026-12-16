import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import type { Workspace } from '../../../src/shared/schemas/content';
import { runElectronSequence } from '../../../scripts/electron-harness';

export async function scenario() {
  const keys = ['OPENAI_API_KEY', 'CONTENT_SUPABASE_URL', 'CONTENT_SUPABASE_ANON_KEY', 'ELECTRON_RUN_AS_NODE'];
  const previous = new Map(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  process.env.OPENAI_API_KEY = 'synthetic-adaptation';
  try {
    return await runElectronSequence(
      'E15-assisted',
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
          assert(account.ok && account.value.mode === 'device' && account.value.aiAvailable);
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
        assert.deepEqual(await calls(), []);
        await field('Output name').fill('Study question');
        await page.setViewportSize({ width: 420, height: 850 });
        await button('Output').press('Enter');
        await button('Generate draft').press('Enter');
        assert(await button('Generate suggestion').isDisabled());
        const consent = page.getByRole('checkbox', { name: /I confirm this writing/ });
        assert(await page.getByRole('checkbox', { name: /Attendance report/ }).isChecked());
        assert(!(await field('Include the project brief').isChecked()));
        assert(!(await field('Include the effective project brand').isChecked()));
        await consent.check();
        await field('Direction for this output').fill('Ask about the method.');
        assert(!(await consent.isChecked()));
        await consent.check();
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await button('Generate suggestion').press('Enter');
        await page.setViewportSize({ width: 1280, height: 900 });
        await button('Stop').waitFor();
        await saved((w) => w.repurposeSets?.[0]?.attempts?.[0]?.status === 'running', 'durable in-flight status');
        const requests = await calls();
        assert.equal(requests.length, 2);
        assert.deepEqual(requests[0].payload.writing.segments, [published]);
        assert.equal(requests[0].payload.direction, 'Ask about the method.');
        for (const call of requests) {
          assert(JSON.stringify(call).includes('41 of 80 participants returned for a second session.'));
          for (const omitted of [edited, 'Private learning', 'https://example.com/report'])
            assert(!JSON.stringify(call).includes(omitted));
        }
        await button('Stop').click();
        await saved((w) => w.repurposeSets?.[0]?.attempts?.[0]?.status === 'stopped', 'acknowledged stop');
        const retry = async () => {
          await button('Try again').click();
          await button('Confirm retry').click();
        };
        await retry();
        await saved((w) => w.repurposeSets?.[0]?.attempts?.[1]?.status === 'ready', 'reviewed retry');
        await sequence.application.evaluate(() => Reflect.get(globalThis, 'releaseAdaptationReview')());
        await button('Restore original suggestion').waitFor();
        assert.equal(await field('X segment 1').inputValue(), 'What would you test next?');
        assert.equal((await read()).pieces.length, 1);
        const wording = 'Which method would you try next?';
        await field('X segment 1').fill(wording);
        await page.getByText(/Edited since the automated check/).waitFor();
        assert(await button('Create draft').isDisabled());
        await button('Save output').click();
        await saved((w) => w.repurposeSets?.[0]?.value.body.segments[0] === wording, 'creator edit');
        await retry();
        await button('Keep my text').waitFor();
        assert.equal(await button('Create draft').count(), 0);
        await page.getByText('Another experiment?', { exact: true }).filter({ visible: true }).waitFor();
        await page.setViewportSize({ width: 420, height: 850 });
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await button('Keep my text').press('Enter');
        await button('Output').press('Enter');
        await button('Create draft').click();
        await button('Open draft').waitFor();
        const accepted = await read();
        const set = accepted.repurposeSets?.[0];
        assert(set?.receipt);
        assert.equal(accepted.pieces.length, 2);
        assert.equal(accepted.approvals.length, 0);
        assert.equal(accepted.publications.length, 1);
        assert.equal(accepted.publications[0]?.body.segments[0], published);
        assert.equal(
          accepted.pieceRevisions.find((r) => r.id === accepted.pieces[0]?.revisionId)?.body.segments[0],
          edited,
        );
        assert.equal(
          accepted.pieceRevisions.find((r) => r.id === set.receipt?.revisionId)?.body.segments[0],
          wording,
        );
        assert.deepEqual(
          set.attempts?.map((a) => a.status),
          ['stopped', 'ready', 'ready'],
        );
        assert.equal(set.attempts?.[0]?.suggestion, null);
        assert.equal(set.attempts?.[1]?.suggestion?.segments[0], 'What would you test next?');
        assert.equal((await calls()).length, 6);
        await restart();
        await page.getByRole('button', { name: /Study question/ }).click();
        await button('Open draft').waitFor();
        assert.deepEqual((await read()).repurposeSets, accepted.repurposeSets);
        assert.deepEqual(await calls(), []);
        await button('Open draft').click();
        assert.equal(await field('X segment 1').inputValue(), wording);
        await sidebar('Sources');
        const phrase = '41 of 80 returned.';
        const source = '😀 ' + phrase + ' Omitted private detail. ' + phrase;
        await field('Source title').fill('Repeated observations');
        await field('Source text').fill(source);
        await button('Save source').click();
        await page.getByText('Source saved.', { exact: true }).waitFor();
        await button('Add to current project').click();
        await saved((w) => w.projects[0]?.sourceIds.length === 2, 'link second source');
        await sidebar('Projects');
        await section('Sources');
        await studio()
          .locator('.source-choice')
          .filter({ hasText: 'Repeated observations' })
          .getByRole('button', { name: 'Repurpose', exact: true })
          .click();
        await page.getByText('Choose exact offsets', { exact: true }).press('Enter');
        const start = source.lastIndexOf(phrase);
        await field('Start offset').fill(String(start));
        await field('End offset').fill(String(source.length));
        await button('Use excerpt').press('Enter');
        await button('Generate draft').press('Enter');
        assert.equal(await field('Exact selected text').inputValue(), phrase);
        assert(!(await page.getByRole('checkbox', { name: /Attendance report/ }).isChecked()));
        await page.getByRole('checkbox', { name: /I confirm this writing/ }).check();
        await button('Generate suggestion').press('Enter');
        const reviewed = await saved(
          (w) => w.repurposeSets?.[1]?.attempts?.[0]?.status === 'ready',
          'selected evidence review',
        );
        const output = reviewed.repurposeSets![1]!;
        assert.equal(reviewed.pieces.length, 2);
        assert.deepEqual(output.attempts![0]!.support, [
          { revisionId: output.origin.revisionId, start, end: source.length },
        ]);
        await page
          .getByText('Passages cited by the automated check', { exact: true })
          .filter({ visible: true })
          .press('Enter');
        const selectedCalls = await calls();
        assert.equal(selectedCalls.length, 2);
        assert.equal(selectedCalls[0].payload.writing.evidenceIndex, 0);
        assert.equal(selectedCalls[0].payload.evidence.length, 1);
        for (const call of selectedCalls) {
          assert(!JSON.stringify(call).includes('Omitted private detail'));
          assert(!JSON.stringify(call).includes('Attendance report'));
        }
        return [
          'Exact repeated source selection and inspectable support',
          'Sandboxed production bundle with controlled Responses API',
          'Exact older publication, narrow keyboard setup and consent reset',
          'Stop, retry, discard a late review',
          'Edit, compare and retain saved text',
          'Explicit unapproved child, restart without provider replay',
        ];
      },
      undefined,
      { entry: 'tests/electron/features/content-repurpose-ai-main.cjs', timeoutMs: 150000, chromiumSandbox: true },
    );
  } finally {
    for (const [key, value] of previous)
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const output = await scenario();
  console.log(JSON.stringify(output));
  process.exitCode = output.status === 'PASS' ? 0 : output.status === 'UNAVAILABLE' ? 2 : 1;
}
