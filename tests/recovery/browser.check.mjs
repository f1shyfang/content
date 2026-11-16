import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { chromium } from 'playwright';

const root = resolve('web/recovery');
const reportPath = process.env.RECOVERY_REPORT || '/tmp/content-recovery-browser-report.json';
const checks = [];
const server = createServer(async (req, res) => {
  const name = new URL(req.url, 'http://localhost').pathname === '/' ? 'index.html' : new URL(req.url, 'http://localhost').pathname.slice(1);
  if (!['index.html', 'recovery.js', 'styles.css', 'config.js'].includes(name)) { res.writeHead(404).end(); return; }
  try {
    const body = await readFile(resolve(root, name));
    res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[extname(name)], 'cache-control': 'no-store' });
    res.end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  async function scenario(name, run) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const calls = [];
    let handler = async (route, request) => {
      if (request.method() === 'GET') await route.fulfill({ json: { email: 'synthetic@example.test' } });
      else await route.fulfill({ status: 204 });
    };
    await page.route('https://*/auth/v1/**', async route => {
      const request = route.request();
      calls.push({ method: request.method(), path: new URL(request.url()).pathname, urlAtFetch: page.url(), body: request.postData() });
      await handler(route, request);
    });
    try {
      await run({ page, context, calls, setHandler: value => { handler = value; } });
      checks.push({ name, result: 'PASS' });
    } catch (error) {
      checks.push({ name, result: 'FAIL', error: error.message.replace(/https?:\/\/[^\s]+/g, '[url]') });
    } finally { await context.close(); }
  }
  const link = '#access_token=synthetic-access-token&type=recovery';
  const button = page => page.getByRole('button', { name: 'Update password' });
  const ready = async page => { await page.goto(`${origin}/?private=synthetic${link}`); await page.getByText('Account: synthetic@example.test').waitFor(); };
  const fill = async page => { await page.getByLabel('New password', { exact: true }).fill('synthetic-password'); await page.getByLabel('Confirm new password').fill('synthetic-password'); };
  const assertNoStorage = async page => {
    assert.deepEqual(await page.evaluate(async () => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage), cookies: document.cookie, databases: (await indexedDB.databases()).map(db => db.name) })), { local: [], session: [], cookies: '', databases: [] });
  };
  for (const [name, suffix] of [['missing link', ''], ['invalid recovery type', '#access_token=synthetic-access-token&type=signup'], ['duplicate token', '#access_token=one&access_token=two&type=recovery']]) {
    await scenario(name, async ({ page, calls }) => {
      await page.goto(`${origin}/${suffix}`);
      await page.getByText(/This recovery link is missing, expired/).waitFor();
      assert.equal(calls.length, 0);
      assert.equal(new URL(page.url()).hash, '');
      await assertNoStorage(page);
    });
  }
  await scenario('expired link', async ({ page, calls, setHandler }) => {
    setHandler(route => route.fulfill({ status: 401, json: {} }));
    await page.goto(`${origin}/${link}`);
    await page.getByText(/This recovery link is missing, expired/).waitFor();
    assert.equal(calls.length, 1);
    await assertNoStorage(page);
  });
  await scenario('success scrubs URL, updates once, logs out, and does not persist', async ({ page, calls }) => {
    await ready(page);
    assert.equal(calls.length, 1);
    assert.equal(new URL(calls[0].urlAtFetch).search, '');
    assert.equal(new URL(calls[0].urlAtFetch).hash, '');
    await fill(page);
    await button(page).click();
    await page.getByText('Password updated. You can now sign in to Content with your new password.', { exact: true }).waitFor();
    assert.deepEqual(calls.map(({ method, path }) => [method, path]), [['GET', '/auth/v1/user'], ['PUT', '/auth/v1/user'], ['POST', '/auth/v1/logout']]);
    assert.deepEqual(JSON.parse(calls[1].body), { password: 'synthetic-password' });
    assert.equal(await page.getByLabel('New password', { exact: true }).inputValue(), '');
    await assertNoStorage(page);
    await page.reload();
    await page.getByText(/This recovery link is missing, expired/).waitFor();
    assert.equal(calls.length, 3);
    await assertNoStorage(page);
  });
  await scenario('mismatched and rejected passwords', async ({ page, calls, setHandler }) => {
    setHandler((route, request) => request.method() === 'PUT' ? route.fulfill({ status: 422, json: {} }) : route.fulfill({ json: { email: 'synthetic@example.test' } }));
    await ready(page);
    await page.getByLabel('New password', { exact: true }).fill('synthetic-password');
    await page.getByLabel('Confirm new password').fill('different-password');
    await button(page).click();
    await page.getByRole('alert').getByText('Passwords do not match.').waitFor();
    assert.equal(calls.length, 1);
    await fill(page);
    await button(page).click();
    await page.getByRole('alert').getByText(/password was not accepted/).waitFor();
    assert.equal(await button(page).isEnabled(), true);
    assert.equal(calls.length, 2);
  });
  await scenario('double submit is prevented while update is pending', async ({ page, calls, setHandler }) => {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    setHandler(async (route, request) => {
      if (request.method() === 'PUT') { await gate; await route.fulfill({ status: 204 }); }
      else if (request.method() === 'GET') await route.fulfill({ json: { email: 'synthetic@example.test' } });
      else await route.fulfill({ status: 204 });
    });
    await ready(page); await fill(page); await button(page).click();
    await page.waitForFunction(() => document.querySelector('#submit').disabled);
    await page.locator('#reset-form').evaluate(form => form.requestSubmit());
    assert.equal(calls.filter(call => call.method === 'PUT').length, 1);
    release();
    await page.getByText('Password updated. You can now sign in to Content with your new password.', { exact: true }).waitFor();
    assert.equal(calls.filter(call => call.method === 'PUT').length, 1);
  });
  await scenario('uncertain update cannot be resubmitted', async ({ page, calls, setHandler }) => {
    setHandler((route, request) => request.method() === 'PUT' ? route.abort('failed') : route.fulfill({ json: { email: 'synthetic@example.test' } }));
    await ready(page); await fill(page); await button(page).click();
    await page.getByText(/could not confirm whether your password changed/).waitFor();
    assert.equal(await button(page).isVisible(), false);
    assert.equal(calls.filter(call => call.method === 'PUT').length, 1);
    await assertNoStorage(page);
  });
  await scenario('logout failure is disclosed after successful update', async ({ page, calls, setHandler }) => {
    setHandler((route, request) => request.method() === 'GET' ? route.fulfill({ json: { email: 'synthetic@example.test' } }) : route.fulfill({ status: request.method() === 'POST' ? 500 : 204 }));
    await ready(page); await fill(page); await button(page).click();
    await page.getByText(/could not confirm that the recovery session was closed/).waitFor();
    assert.equal(calls.filter(call => call.method === 'PUT').length, 1);
    await assertNoStorage(page);
  });
} catch (error) {
  checks.push({ name: 'browser setup', result: 'UNAVAILABLE', error: error.message.split('\n')[0] });
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
const result = checks.some(check => check.result === 'FAIL') ? 'FAIL' : checks.some(check => check.result === 'UNAVAILABLE') ? 'UNAVAILABLE' : 'PASS';
await writeFile(reportPath, JSON.stringify({ result, browser: 'Chromium', chromiumSandbox: true, provider: 'mocked', checks }, null, 2) + '\n');
console.log(JSON.stringify({ result, report: reportPath, checks: checks.map(({ name, result }) => ({ name, result })) }));
process.exitCode = result === 'PASS' ? 0 : result === 'FAIL' ? 1 : 2;
