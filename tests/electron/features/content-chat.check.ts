import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { runElectronSequence } from '../../../scripts/electron-harness';

export async function scenario() {
  const environment = new Map<string, string | undefined>();
  for (const key of ['OPENAI_API_KEY', 'CONTENT_SUPABASE_URL', 'CONTENT_SUPABASE_ANON_KEY', 'ELECTRON_RUN_AS_NODE']) {
    environment.set(key, process.env[key]);
    delete process.env[key];
  }
  try {
    process.env.OPENAI_API_KEY = 'synthetic-project-chat';
    return await runElectronSequence('Content project chat', async sequence => {
      const openChat = async () => {
        const page = sequence.page;
        page.setDefaultTimeout(8000);
        await page.evaluate(() => { location.hash = '#/content'; });
        await page.locator('.content-sidebar').getByRole('button', { name: 'Chat', exact: true }).click();
        await page.getByRole('heading', { name: 'Chat', exact: true }).waitFor();
        return page;
      };
      let page = await openChat();
      await page.getByLabel('Project name', { exact: true }).filter({ visible: true }).fill('XYZ Brand');
      await page.getByRole('button', { name: 'New project', exact: true }).click();
      await page.locator('.chat-panel:visible .chat-composer textarea').fill('Unsent original draft');
      await page.getByText('New folder', { exact: true }).click();
      await page.getByLabel('Folder name', { exact: true }).fill('LinkedIn');
      await page.getByLabel('Default writing channel').selectOption('linkedin');
      await page.getByRole('button', { name: 'Create folder' }).click();
      await page.getByText('LinkedIn', { exact: true }).filter({ visible: true }).first().waitFor();
      await page.getByRole('button', { name: 'New thread', exact: true }).click();
      await page.getByLabel('Thread name', { exact: true }).fill('Launch ideas');
      await page.getByLabel('Thread folder').selectOption({ label: 'LinkedIn' });
      await page.getByRole('button', { name: 'Create thread' }).click();
      await page.getByRole('heading', { name: 'Launch ideas', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Conversation', exact: true }).click();
      assert.equal(await page.locator('.chat-panel:visible .chat-composer textarea').inputValue(), 'Unsent original draft');
      const launchThread = page.getByRole('button', { name: 'Launch ideas', exact: true });
      if (!await launchThread.isVisible()) await page.locator('.chat-tree summary').filter({ hasText: /^LinkedIn$/ }).click();
      await launchThread.click();
      await page.getByRole('button', { name: 'Open in Projects', exact: true }).click();
      await page.getByRole('button', { name: 'Open chat', exact: true }).click();
      await page.getByText('Context for this request', { exact: true }).filter({ visible: true }).click();
      await page.getByLabel('Include all drafts (0)', { exact: true }).filter({ visible: true }).check();
      await page.getByRole('button', { name: 'Open full chat', exact: true }).click();
      await page.getByText('Context for this request', { exact: true }).filter({ visible: true }).click();
      assert(await page.getByLabel('Include all drafts (0)', { exact: true }).filter({ visible: true }).isChecked());
      await page.locator('.chat-panel:visible .chat-composer textarea').fill('Synthetic question for the launch');
      await page.getByRole('button', { name: 'Send request' }).click();
      await page.locator('.chat-history:visible').getByText('Synthetic question for the launch', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Open in Projects', exact: true }).click();
      await page.locator('.chat-history:visible').getByText('Synthetic question for the launch', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Stop', exact: true }).waitFor();
      assert.equal(await page.getByLabel('Include all drafts (0)', { exact: true }).filter({ visible: true }).isChecked(), false);
      await sequence.application.evaluate(() => Reflect.get(globalThis, 'waitForContentChatReview')());
      assert.equal(await page.getByText('Reviewed synthetic reply', { exact: true }).filter({ visible: true }).count(), 0);
      await sequence.application.evaluate(() => Reflect.get(globalThis, 'releaseContentChatReview')());
      await page.getByText('Reviewed synthetic reply', { exact: true }).filter({ visible: true }).waitFor();
      await page.getByRole('button', { name: 'Open full chat', exact: true }).click();
      await page.getByRole('heading', { name: 'Launch ideas', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Conversation', exact: true }).click();
      assert.equal(await page.getByText('Manage thread', { exact: true }).count(), 0);
      if (!await launchThread.isVisible()) await page.locator('.chat-tree summary').filter({ hasText: /^LinkedIn$/ }).click();
      await launchThread.click();
      await page.getByText('Manage thread', { exact: true }).click();
      const manage = page.locator('.chat-page-actions details').filter({ hasText: 'Manage thread' });
      await manage.getByLabel('Thread name', { exact: true }).fill('Launch plans');
      await manage.getByLabel('Thread folder').selectOption({ label: 'Project' });
      await manage.getByRole('button', { name: 'Save thread', exact: true }).click();
      await page.getByRole('heading', { name: 'Launch plans', exact: true }).waitFor();
      await manage.getByRole('button', { name: 'Archive thread', exact: true }).click();
      await page.getByText('Restore this thread to send another message.', { exact: true }).filter({ visible: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Launch plans', exact: true }).count(), 0);
      await page.getByLabel('Show archived threads').check();
      await page.getByRole('button', { name: /^Launch plans/ }).waitFor();
      await manage.getByRole('button', { name: 'Restore thread', exact: true }).click();
      await page.getByRole('button', { name: 'Send request', exact: true }).waitFor();
      await sequence.restart();
      page = await openChat();
      await page.getByRole('button', { name: 'Launch plans', exact: true }).click();
      await page.locator('.chat-history:visible').getByText('Synthetic question for the launch', { exact: true }).waitFor();
      const snapshot = await page.evaluate(async () => window.desktop.content.readWorkspace());
      assert(snapshot.ok);
      assert.equal(snapshot.value.chat?.threads.length, 1);
      assert.equal(snapshot.value.requests[0]?.threadId, snapshot.value.chat?.threads[0]?.id);
      assert.equal(snapshot.value.requests[0]?.channel, 'linkedin');
      assert.deepEqual(snapshot.value.requests[0]?.draftRevisionIds, []);
      assert.equal(snapshot.value.requests[0]?.status, 'completed');
      assert.equal(snapshot.value.messages.at(-1)?.text, 'Reviewed synthetic reply');
      await page.setViewportSize({ width: 420, height: 850 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'chat fits a narrow viewport');
      return ['Project, folder and thread creation through visible controls', 'Shared sidebar and full-page conversation', 'Unsent text stays reachable after creating a thread',
        'Reviewed reply appears in the sidebar after switching views', 'Thread rename, move, archive and restore', 'Full process restart restores history'];
    }, undefined, { entry: 'tests/electron/features/content-chat-main.cjs' });
  } finally {
    for (const [key, value] of environment) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const output = await scenario();
  console.log(JSON.stringify(output));
  process.exitCode = output.status === 'PASS' ? 0 : output.status === 'UNAVAILABLE' ? 2 : 1;
}
