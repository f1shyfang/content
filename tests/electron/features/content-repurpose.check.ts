import { readFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import type { Workspace } from '../../../src/shared/schemas/content';
import { runElectronSequence } from '../../../scripts/electron-harness';

export async function scenario() {
  const evidence = await runElectronSequence(
    'E15 offline adaptation',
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
        assert(account.ok && account.value.mode === 'device' && !account.value.aiAvailable);
        await page.setViewportSize({ width: 1280, height: 900 });
        const prefs = await sequence.application.evaluate(({ app, BrowserWindow }) => {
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
      assert.equal(await field('X segment 1').inputValue(), '');
      await field('Output name').fill('Study method');
      await button('Use original wording').click();
      assert.equal(await field('X segment 1').inputValue(), published);
      await button('Create set').click();
      await button('Create draft').waitFor();
      await button('Add segment').click();
      const second = ' What should we test next? ';
      await field('X segment 2').fill(second);
      await button('Save output').click();
      await saved((w) => w.repurposeSets?.[0]?.value.body.segments[1] === second, 'edited output');
      await restart();
      await page.getByRole('button', { name: /Study method.*Editable/ }).click();
      await page.setViewportSize({ width: 420, height: 850 });
      await button('Output').press('Enter');
      assert.equal(await field('X segment 2').inputValue(), second);
      await button('Original').press('Enter');
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.setViewportSize({ width: 1280, height: 900 });
      assert.equal(await field('Original text').inputValue(), published);
      await button('Create draft').click();
      await button('Open draft').click();
      assert.equal(await field('X segment 1').inputValue(), published);
      const accepted = await read();
      const receipt = accepted.repurposeSets?.[0]?.receipt;
      assert(receipt);
      assert.equal(accepted.pieces.length, 2);
      assert.equal(accepted.approvals.length, 0);
      assert.deepEqual(accepted.pieceRevisions.find((r) => r.id === receipt.revisionId)?.body.segments, [
        published,
        second,
      ]);
      assert.equal(accepted.publications[0]?.body.segments[0], published);
      assert.equal(
        accepted.pieceRevisions.find((r) => r.id === accepted.pieces[0]?.revisionId)?.body.segments[0],
        edited,
      );
      await button('Repurpose this version').click();
      await button('Use original wording').click();
      assert.equal(await field('LinkedIn draft').inputValue(), published + '\n\n' + second);
      await field('Output name').fill('Follow-up');
      await button('Create set').click();
      await button('Create draft').click();
      await button('Open draft').click();
      await field('LinkedIn draft').waitFor();
      await sidebar('Sources');
      const source = '😀 Exact quote. Exact quote.';
      await field('Source title').fill('Interview');
      await field('Source text').fill(source);
      await button('Save source').click();
      await page.getByText('Source saved.', { exact: true }).waitFor();
      await button('Add to current project').click();
      await saved((w) => w.projects[0]?.sourceIds.length === 1, 'link interview');
      await sidebar('Projects');
      await section('Sources');
      await studio()
        .locator('.source-choice')
        .filter({ hasText: 'Interview' })
        .getByRole('button', { name: 'Repurpose', exact: true })
        .click();
      const area = field('Original text');
      const start = source.lastIndexOf('Exact quote.');
      await area.scrollIntoViewIfNeeded();
      const box = await area.boundingBox();
      assert(box);
      // Measure the prefix using the displayed font, then drag over the second occurrence.
      const left = await area.evaluate((el, offset) => {
        if (!(el instanceof HTMLTextAreaElement)) throw new Error('Expected a text area');
        const style = getComputedStyle(el);
        const context = document.createElement('canvas').getContext('2d')!;
        context.font = style.font;
        return (
          parseFloat(style.paddingLeft) +
          parseFloat(style.borderLeftWidth) +
          context.measureText(el.value.slice(0, offset)).width
        );
      }, start);
      await page.mouse.move(box.x + left + 1, box.y + 20);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width - 18, box.y + 20, { steps: 8 });
      await page.mouse.up();
      assert.deepEqual(
        await area.evaluate((el) =>
          el instanceof HTMLTextAreaElement ? [el.selectionStart, el.selectionEnd] : null,
        ),
        [start, source.length],
      );
      await page.locator('.repurpose-selection').getByText('Exact quote.', { exact: true }).waitFor();
      assert.equal(await button('Use original wording').count(), 0);
      await field('Output name').fill('Interview notes');
      await field('LinkedIn draft').fill('A question from the interview.');
      await button('Create set').click();
      await button('Create draft').waitFor();
      const savedSource = await saved((w) => w.repurposeSets?.length === 3, 'source set');
      assert.deepEqual(savedSource.repurposeSets?.[2]?.origin.range, {
        start: source.lastIndexOf('Exact quote.'),
        end: source.length,
        segment: 0,
      });
      await button('Create draft').click();
      await button('Open draft').waitFor();
      const disk = JSON.parse(
        await readFile(
          path.join(
            await sequence.application.evaluate(({ app }) => app.getPath('userData')),
            'resources/content/workspace.json',
          ),
          'utf8',
        ),
      );
      assert.equal(disk.pieces.length, 4);
      await restart();
      await page.getByRole('button', { name: /^Study method.*Created/ }).click();
      await button('Open draft').click();
      await button('Open the set').click();
      await button('Open original version').click();
      assert.equal(await field('Original text').inputValue(), published);
      assert.deepEqual((await read()).repurposeSets, disk.repurposeSets);
      await button('← Back').click();
      await button('Open draft').click();
      await button('Repurpose this version').click();
      await field('Channel').selectOption('x');
      await button('Use original wording').click();
      await field('Output name').fill('Intentional copy');
      await button('Create set').press('Enter');
      assert(await button('Create draft').isDisabled());
      await field('Keep this duplicate on purpose').press('Space');
      await button('Create draft').press('Enter');
      await button('Open draft').waitFor();
      assert.equal((await read()).pieces.length, 5);
      await button('Open draft').press('Enter');
      await button('Repurpose this version').press('Enter');
      await page.setViewportSize({ width: 420, height: 850 });
      await page.getByText('Choose exact offsets', { exact: true }).press('Enter');
      await field('Start offset').fill('2');
      await field('End offset').fill('4');
      await button('Use excerpt').press('Enter');
      await button('Output').press('Enter');
      await button('Use original wording').press('Enter');
      assert.equal(await field('LinkedIn draft').inputValue(), '41');
      await field('Output name').fill('Number only');
      await button('Create set').press('Enter');
      await page.getByRole('heading', { name: 'Number only', exact: true }).waitFor();
      await button('Output').press('Enter');
      await button('Dismiss').press('Enter');
      await button('Confirm dismissal').press('Enter');
      await page.getByRole('heading', { name: 'Dismissed' }).waitFor();
      await button('← All sets').press('Enter');
      await page.getByRole('button', { name: /^Number only.*Dismissed/ }).press('Enter');
      await page.getByRole('heading', { name: 'Dismissed' }).waitFor();
      const closed = await read();
      assert.equal(closed.pieces.length, 5);
      assert.deepEqual(closed.repurposeSets?.at(-1)?.origin.range, { segment: 0, start: 2, end: 4 });
      await button('Open original version').press('Enter');
      await button('Repurposed from Study method').press('Enter');
      await button('Open original version').press('Enter');
      await button('Repurposed from First report').press('Enter');
      await button('Open original version').press('Enter');
      assert.equal(await field('Original text').inputValue(), published);
      await button('Study method · X · Draft').press('Enter');
      await button('Open draft').waitFor();
      return [
        'Follow two immediate parents and reopen the direct adaptation of a publication',
        'Keyboard excerpt, dismissal and reopen',
        'Narrow keyboard comparison and intentional duplicate confirmation',
        'Device mode, AI disabled, sandbox active across three processes',
        'Publication pins earlier wording',
        'Both conversions and saved edits',
        'Exact repeated source selection',
        'Independent drafts, disk receipts and child to origin navigation',
      ];
    },
    undefined,
    { timeoutMs: 180000, chromiumSandbox: true },
  );
  return evidence;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const evidence = await scenario();
  console.log(JSON.stringify(evidence));
  process.exitCode = evidence.status === 'PASS' ? 0 : evidence.status === 'UNAVAILABLE' ? 2 : 1;
}
