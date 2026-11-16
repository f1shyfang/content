import assert from 'node:assert/strict';
import { readFile, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { runElectronSequence } from '../../scripts/electron-harness';

const directory = path.resolve(process.env.CONTENT_RECOVERY_FIXTURE_DIR ?? 'artifacts/content-recovery-live');
const accountPath = path.join(directory, 'account.json');
assert.equal((await stat(accountPath)).mode & 0o077, 0, 'Fixture must be private');
const account = JSON.parse(await readFile(accountPath, 'utf8'));
const origin = process.env.CONTENT_SUPABASE_URL;
const key = process.env.CONTENT_SUPABASE_ANON_KEY;
assert.equal(origin, 'https://tnlaeeyenowarngrzops.supabase.co');
assert(key?.startsWith('sb_publishable_'));
const destination = 'https://content-account-recovery.vercel.app/';
const checks: string[] = [];
const passed = (name: string) => { checks.push(name); console.log(`PASS ${name}`); };
const result = await runElectronSequence('Content live default recovery', async sequence => {
 await sequence.application.context().tracing.stop();
 let page = sequence.page;
 await page.getByRole('heading', { name: 'Access your workspace', exact: true }).waitFor();
 await page.getByLabel('Email', { exact: true }).fill(account.email);
 await page.getByRole('button', { name: 'Send recovery email', exact: true }).click();
 await page.getByText('Check your email for a recovery link.', { exact: true }).waitFor({ timeout: 20000 });
 await page.getByLabel('Email', { exact: true }).fill('');
 passed('Content requested a real default recovery email');
 await writeFile(path.join(directory, 'email-requested.json'), JSON.stringify({ requestedAt: new Date().toISOString() }) + '\n');
 let link = '';
 const deadline = Date.now() + 240000;
 while (!link && Date.now() < deadline) {
  try { link = (await readFile(path.join(directory, 'recovery-link.txt'), 'utf8')).trim(); } catch {}
  if (!link) await new Promise(resolve => setTimeout(resolve, 1000));
 }
 assert(link, 'Recovery message must arrive in the connected inbox');
 const verification = new URL(link);
 assert.equal(verification.origin, origin);
 assert.equal(verification.pathname, '/auth/v1/verify');
 assert.equal(verification.searchParams.get('type'), 'recovery');
 const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
 try {
  const context = await browser.newContext();
  const reset = await context.newPage();
  const errors: string[] = [];
  reset.on('pageerror', () => errors.push('browser execution error'));
  const calls: { method: string; path: string; status: number }[] = [];
  reset.on('response', response => { const url = new URL(response.url()); if (url.origin === origin) calls.push({ method: response.request().method(), path: url.pathname, status: response.status() }); });
  try {
   await reset.goto(link);
   await reset.getByText(`Account: ${account.email}`, { exact: true }).waitFor({ timeout: 20000 });
   assert.equal(reset.url(), destination);
   passed('Delivered email link reached the deployed HTTPS form and verified its account');
   await reset.getByLabel('New password', { exact: true }).fill(account.newPassword);
   await reset.getByLabel('Confirm new password', { exact: true }).fill(account.newPassword);
   await reset.getByRole('button', { name: 'Update password', exact: true }).click();
   await reset.getByText('Password updated. You can now sign in to Content with your new password.', { exact: true }).waitFor({ timeout: 30000 });
  } catch { throw new Error('Live hosted reset failed; credentials and link omitted'); }
  assert.equal(errors.length, 0);
  assert.equal(calls.filter(call => call.method === 'PUT' && call.path === '/auth/v1/user' && call.status === 200).length, 1);
  assert(calls.some(call => call.method === 'POST' && call.path === '/auth/v1/logout' && call.status >= 200 && call.status < 300));
  assert.deepEqual(await reset.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length, cookie: document.cookie })), { local: 0, session: 0, cookie: '' });
  assert.equal((await context.cookies()).length, 0);
  passed('Deployed page changed the password once and closed its recovery session under production CSP');
  passed('Recovery URL is clean and browser persistence is empty');
  await reset.reload();
  await reset.getByText(/This recovery link is missing, expired, or has already been used/).waitFor();
  await context.close();
  const reused = await browser.newPage();
  try { await reused.goto(link); } catch { throw new Error('Reused-link navigation failed; link omitted'); }
  await reused.getByText(/This recovery link is missing, expired, or has already been used/).waitFor();
  assert.equal(await reused.getByRole('button', { name: 'Update password', exact: true }).isVisible(), false);
  assert.equal(reused.url(), destination);
  passed('Original emailed link cannot be reused and reloading does not restore a session');
 } finally { await browser.close(); }
 const oldLogin = await fetch(`${origin}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: account.email, password: account.password }), redirect: 'error', signal: AbortSignal.timeout(15000) });
 assert.equal(oldLogin.status, 400);
 passed('Old password is rejected by Supabase');
 const signIn = async () => {
  try {
   await page.getByLabel('Email', { exact: true }).fill(account.email);
   await page.getByLabel('Password', { exact: true }).fill(account.newPassword);
   await page.getByRole('button', { name: 'Sign in', exact: true }).click();
   await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor({ timeout: 20000 });
  } catch { throw new Error('Content new-password sign-in failed; credentials omitted'); }
 };
 await signIn();
 passed('New password signs in through the actual Content UI');
 await page.getByLabel('Project name', { exact: true }).fill('Recovery verification project');
 await page.getByRole('button', { name: 'New project', exact: true }).click();
 await page.getByRole('heading', { name: 'Recovery verification project', exact: true }).waitFor();
 await sequence.application.context().tracing.start({ screenshots: true, snapshots: true, sources: false });
 await sequence.restart();
 await sequence.application.context().tracing.stop();
 page = sequence.page;
 await page.getByRole('heading', { name: 'Access your workspace', exact: true }).waitFor();
 await signIn();
 await page.getByText('Recovery verification project', { exact: true }).waitFor();
 passed('Reset account saves and reopens its project after a full Content restart');
 await page.getByRole('button', { name: 'Brand & account', exact: true }).click();
 await page.getByRole('button', { name: 'Sign out', exact: true }).click();
 await page.getByRole('heading', { name: 'Access your workspace', exact: true }).waitFor();
 await page.getByLabel('Email', { exact: true }).fill('');
 passed('Content signs out and clears the private workspace');
 await sequence.application.context().tracing.start({ screenshots: true, snapshots: true, sources: false });
 return checks;
});
await writeFile(path.join(directory, 'live-summary.json'), JSON.stringify({ date: new Date().toISOString(), status: result.status, detail: result.status === 'PASS' ? result.detail : 'Live verification failed; inspect private local evidence', checks, destination, providerInterception: false, emailDelivery: checks.includes('Delivered email link reached the deployed HTTPS form and verified its account') }, null, 2) + '\n');
console.log(JSON.stringify({ status: result.status, report: path.join(directory, 'live-summary.json') }));
process.exitCode = result.status === 'PASS' ? 0 : result.status === 'UNAVAILABLE' ? 2 : 1;
