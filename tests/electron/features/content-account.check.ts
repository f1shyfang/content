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
      assert.equal(await page.getByLabel('Recovery code', { exact: true }).count(), 0);
      assert.equal(await button('Reset password').count(), 0);
      assert.equal(await page.evaluate(() => Reflect.has(window.desktop.content, 'resetPassword')), false);
      for (const name of ['Sign in', 'Create account', 'Send recovery email']) assert(await button(name).isDisabled());
      await email.fill('sample@example.com');
      assert(await button('Send recovery email').isEnabled());
      assert(await button('Sign in').isDisabled());
      assert(await button('Create account').isDisabled());
      await password.fill('sample-password');
      assert(await button('Sign in').isEnabled());
      assert(await button('Create account').isEnabled());
      await password.fill('short');
      assert(await button('Sign in').isDisabled());
      assert(await button('Create account').isDisabled());
      assert(await button('Send recovery email').isEnabled());
      await sequence.application.evaluate(() => {
        const requests: unknown[] = [];
        const original = globalThis.fetch;
        globalThis.fetch = async (input, init) => {
          requests.push({ url: String(input), method: init?.method, body: JSON.parse(String(init?.body)), redirect: init?.redirect });
          return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
        };
        Reflect.set(globalThis.fetch, 'requests', requests);
        Reflect.set(globalThis.fetch, 'original', original);
      });
      try {
        await button('Send recovery email').click();
        await page.getByText('Check your email for a recovery link.', { exact: true }).waitFor();
        const requests = await sequence.application.evaluate(() => Reflect.get(globalThis.fetch, 'requests'));
        assert.deepEqual(requests, [{ url: 'https://unconfigured.supabase.co/auth/v1/recover', method: 'POST', body: { email: 'sample@example.com' }, redirect: 'error' }]);
      } finally {
        await sequence.application.evaluate(() => { globalThis.fetch = Reflect.get(globalThis.fetch, 'original'); });
      }
      assert.equal(await password.inputValue(), '');
      assert.deepEqual(await page.evaluate(() => window.desktop.content.getAccount()), account);
      const afterRecovery = await page.evaluate(() => window.desktop.content.readWorkspace());
      assert(!afterRecovery.ok && afterRecovery.error.code === 'FORBIDDEN');
      assert.equal(await page.locator('.project-row:visible').count(), 0);
      return ['Configured signed-out screen is visible', 'Workspace remains private before and after recovery', 'Sign-in and account creation require a password; recovery requires only email', 'Custom recovery controls and resetPassword API are absent', 'Mocked recovery request sends only email to the default Supabase endpoint; no provider email sent'];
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
