import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { runElectronSequence } from '../../../scripts/electron-harness';

export async function scenario() {
  const previousUrl = process.env.CONTENT_SUPABASE_URL;
  const previousKey = process.env.CONTENT_SUPABASE_ANON_KEY;
  process.env.CONTENT_SUPABASE_URL = 'https://unconfigured.supabase.co';
  process.env.CONTENT_SUPABASE_ANON_KEY = 'test-anon';
  try {
    return await runElectronSequence('Content signed-out account screen', async sequence => {
      const page = sequence.page;
      page.setDefaultTimeout(8000);
      await page.evaluate(() => { location.hash = '#/content'; });
      await page.getByText('Sign in to access your account workspace.', { exact: true }).waitFor();
      const account = await page.evaluate(() => window.desktop.content.getAccount());
      assert(account.ok && account.value.configured && account.value.mode === 'signedOut');
      const workspace = await page.evaluate(() => window.desktop.content.readWorkspace());
      assert(!workspace.ok && workspace.error.code === 'FORBIDDEN');
      assert.equal(await page.getByRole('heading', { name: 'Projects', exact: true }).count(), 0);
      assert.equal(await page.locator('.project-row:visible').count(), 0);
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      const email = page.getByLabel('Email', { exact: true });
      const password = page.getByLabel('Password', { exact: true });
      const code = page.getByLabel('Recovery code', { exact: true });
      for (const name of ['Sign in', 'Create account', 'Recover account', 'Reset password']) assert(await button(name).isDisabled());
      await email.fill('sample@example.com');
      assert(await button('Recover account').isEnabled());
      assert(await button('Sign in').isDisabled());
      assert(await button('Create account').isDisabled());
      assert(await button('Reset password').isDisabled());
      await password.fill('sample-password');
      assert(await button('Sign in').isEnabled());
      assert(await button('Create account').isEnabled());
      assert(await button('Reset password').isDisabled());
      await code.fill('12345x');
      assert(await button('Reset password').isDisabled());
      await code.fill('123456');
      assert(await button('Reset password').isEnabled());
      await password.fill('short');
      assert(await button('Sign in').isDisabled());
      assert(await button('Create account').isDisabled());
      assert(await button('Reset password').isDisabled());
      assert(await button('Recover account').isEnabled());
      return ['Configured signed-out screen is visible', 'Workspace read is forbidden and projects are not rendered', 'Sign-in, account creation, recovery, and password-reset input gating', 'No account action submitted'];
    });
  } finally {
    if (previousUrl === undefined) delete process.env.CONTENT_SUPABASE_URL; else process.env.CONTENT_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.CONTENT_SUPABASE_ANON_KEY; else process.env.CONTENT_SUPABASE_ANON_KEY = previousKey;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const evidence = await scenario();
  console.log(JSON.stringify(evidence));
  process.exitCode = evidence.status === 'PASS' ? 0 : evidence.status === 'UNAVAILABLE' ? 2 : 1;
}
