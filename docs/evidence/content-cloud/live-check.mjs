import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { runElectronSequence } from '/home/micha/.codex/worktrees/ddb8/content/scripts/electron-harness.ts';

const project = 'tnlaeeyenowarngrzops';
const root = '/home/micha/.codex/worktrees/ddb8/content';
const output = '/home/micha/.codex/worktrees/2f29/content/docs/evidence/content-cloud/live-results.json';
const ledger = path.join(root, 'artifacts/content-cloud-test-accounts.json');
const origin = process.env.CONTENT_SUPABASE_URL;
const key = process.env.CONTENT_SUPABASE_ANON_KEY;
const runId = randomUUID();
const accounts = [];
const checks = [];
const report = { project, runId, startedAt: new Date().toISOString(), syntheticAddressNote: 'Preflight returned HTTP 400 validation_failed with an overlong password and reserved-domain test address. The revised fixture uses a shorter password and reserved example.com addresses with verified automatic confirmation. The email domain was not established as the cause. No mail is requested.', checks };
const workspace = {
  schemaVersion: 1, revision: 1,
  brand: { name: 'Synthetic cloud verification', description: '', audience: '', tone: '', examples: '', avoid: '' },
  projects: [], sources: [], sourceRevisions: [], briefs: [], pieces: [], pieceRevisions: [],
  reviews: [], approvals: [], publications: [], learnings: [], requests: [], proposals: [], messages: [], deliveries: [],
};

async function request(endpoint, { token, method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(`${origin}${endpoint}`, {
    method, redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { apikey: key, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}

function verify(name, condition) {
  checks.push({ name, status: condition ? 'PASS' : 'FAIL' });
  assert(condition, name);
}

async function buildHash() {
  const hash = createHash('sha256');
  const directory = path.join(root, '.vite');
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  const files = entries.filter(entry => entry.isFile()).map(entry => path.join(entry.parentPath, entry.name)).sort();
  for (const file of files) { hash.update(path.relative(directory, file)); hash.update(await readFile(file)); }
  return hash.digest('hex');
}

async function signIn(sequence, account) {
  await sequence.page.getByRole('heading', { name: 'Access your workspace', exact: true }).waitFor();
  await sequence.application.context().tracing.stop();
  try {
    await sequence.page.getByLabel('Email', { exact: true }).fill(account.email);
    await sequence.page.getByLabel('Password', { exact: true }).fill(account.password);
    await sequence.page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await sequence.page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
  } catch {
    throw new Error('UI sign-in failed. Credential details were omitted.');
  } finally {
    const password = sequence.page.getByLabel('Password', { exact: true });
    if (await password.count()) await password.fill('').catch(() => {});
    await sequence.application.context().tracing.start({ screenshots: true, snapshots: true, sources: false });
  }
}

async function signOut(sequence) {
  await sequence.page.getByRole('button', { name: 'Brand & account', exact: true }).click();
  await sequence.page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await sequence.page.getByRole('heading', { name: 'Access your workspace', exact: true }).waitFor();
}

try {
  verify('Configuration targets the intended project', origin === `https://${project}.supabase.co` && typeof key === 'string' && key.length > 0);
  process.chdir(root);
  const settings = await request('/auth/v1/settings');
  verify('Synthetic signup cannot send confirmation mail', settings.status === 200 && settings.data.mailer_autoconfirm === true && settings.data.disable_signup === false && settings.data.external?.email === true);
  let previousAccounts = [];
  try { previousAccounts = JSON.parse(await readFile(ledger, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw new Error('Cleanup ledger could not be read'); }
  verify('Existing cleanup ledger has the expected shape', Array.isArray(previousAccounts));
  for (let index = 0; index < 2; index++) {
    const account = { email: `content-cloud-${randomUUID()}@example.com`, password: `Content-${randomUUID()}!`, id: '', token: '' };
    const signup = await request('/auth/v1/signup', { method: 'POST', body: { email: account.email, password: account.password } });
    if (typeof signup.data?.user?.id === 'string') {
      account.id = signup.data.user.id;
      previousAccounts.push({ runId, id: account.id, email: account.email });
      await writeFile(ledger, `${JSON.stringify(previousAccounts, null, 2)}\n`, { mode: 0o600 });
      await chmod(ledger, 0o600);
    }
    const signupCode = typeof signup.data?.error_code === 'string' && /^[a-z_]+$/.test(signup.data.error_code) ? signup.data.error_code : 'unspecified';
    verify(`Synthetic account ${index + 1} created without mail, HTTP ${signup.status}, code ${signupCode}`, signup.status >= 200 && signup.status < 300 && account.id.length === 36 && typeof signup.data.access_token === 'string');
    account.token = signup.data.access_token;
    accounts.push(account);
  }
  const [first, second] = accounts;
  for (const [index, account] of accounts.entries()) {
    const empty = await request('/rest/v1/content_workspace?select=owner,revision,value', { token: account.token });
    verify(`Account ${index + 1} starts without workspace rows`, empty.status === 200 && Array.isArray(empty.data) && empty.data.length === 0);
  }
  const created = await request('/rest/v1/rpc/content_save_workspace', { token: first.token, method: 'POST', body: { p_value: workspace, p_expected_revision: 0 } });
  verify('Authenticated RPC creates revision one', created.status === 200 && created.data === true);
  const own = await request('/rest/v1/content_workspace?select=owner,revision,value', { token: first.token });
  verify('Owner reads exactly its saved workspace', own.status === 200 && own.data.length === 1 && own.data[0].owner === first.id && own.data[0].revision === 1 && own.data[0].value.brand.name === workspace.brand.name);
  const isolated = await request('/rest/v1/content_workspace?select=owner,revision,value', { token: second.token });
  verify('Another authenticated account cannot read the owner workspace', isolated.status === 200 && Array.isArray(isolated.data) && isolated.data.length === 0);
  const targeted = await request(`/rest/v1/content_workspace?owner=eq.${first.id}&select=owner,value`, { token: second.token });
  verify('Explicit foreign owner filter remains isolated', targeted.status === 200 && targeted.data.length === 0);
  const stale = await request('/rest/v1/rpc/content_save_workspace', { token: first.token, method: 'POST', body: { p_value: workspace, p_expected_revision: 0 } });
  verify('Stale compare-and-set returns false', stale.status === 200 && stale.data === false);
  const fresh = await request('/rest/v1/rpc/content_save_workspace', { token: first.token, method: 'POST', body: { p_value: { ...workspace, revision: 2 }, p_expected_revision: 1 } });
  verify('Current compare-and-set advances revision', fresh.status === 200 && fresh.data === true);
  const anotherSession = await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: first.email, password: first.password } });
  verify('Independent device session authenticates', anotherSession.status === 200 && typeof anotherSession.data.access_token === 'string');
  const raced = await Promise.all([first.token, anotherSession.data.access_token].map((token, index) => request('/rest/v1/rpc/content_save_workspace', { token, method: 'POST', body: { p_value: { ...workspace, revision: 3, brand: { ...workspace.brand, name: `Synthetic CAS contender ${index + 1}` } }, p_expected_revision: 2 } })));
  verify('Independent sessions racing one revision produce one commit and one conflict', raced.every(result => result.status === 200) && raced.filter(result => result.data === true).length === 1 && raced.filter(result => result.data === false).length === 1);
  for (const method of ['POST', 'PATCH', 'DELETE']) {
    const direct = await request(`/rest/v1/content_workspace?owner=eq.${first.id}`, { token: first.token, method, ...(method === 'DELETE' ? {} : { body: method === 'POST' ? { owner: first.id, revision: 3, value: { ...workspace, revision: 3 } } : { revision: 4 } }) });
    verify(`Direct authenticated ${method} is denied`, direct.status === 401 || direct.status === 403);
  }
  const anonymousRead = await request('/rest/v1/content_workspace?select=value');
  verify('Anonymous workspace read is denied', anonymousRead.status === 401 || anonymousRead.status === 403);
  const anonymousWrite = await request('/rest/v1/rpc/content_save_workspace', { method: 'POST', body: { p_value: workspace, p_expected_revision: 0 } });
  verify('Anonymous workspace RPC is denied', anonymousWrite.status === 401 || anonymousWrite.status === 403);
  const privateSchema = await request('/rest/v1/rpc/save_workspace', { token: first.token, method: 'POST', headers: { 'Content-Profile': 'content_private' }, body: { p_value: workspace, p_expected_revision: 0 } });
  verify('Private definer schema is not exposed by the Data API', privateSchema.status === 406 && privateSchema.data.code === 'PGRST106');
  const stable = await request('/rest/v1/content_workspace?select=revision', { token: first.token });
  verify('Denied requests leave the committed revision unchanged', stable.status === 200 && stable.data.length === 1 && stable.data[0].revision === 3);
  report.buildHashBefore = await buildHash();
  const projectName = `Synthetic cloud project ${runId.slice(0, 8)}`;
  const electron = await runElectronSequence('Content live cloud', async sequence => {
    await sequence.page.evaluate(() => { location.hash = '#/content'; });
    await signIn(sequence, first);
    await sequence.page.getByLabel('Project name', { exact: true }).fill(projectName);
    await sequence.page.getByRole('button', { name: 'New project', exact: true }).click();
    await sequence.page.getByRole('heading', { name: projectName, exact: true }).waitFor();
    const saved = await sequence.page.evaluate(async () => window.desktop.content.readWorkspace());
    assert(saved.ok && saved.value.projects.some(item => item.name === projectName), 'UI project was not persisted');
    await signOut(sequence);
    const signedOutRead = await sequence.page.evaluate(async () => window.desktop.content.readWorkspace());
    assert(!signedOutRead.ok && signedOutRead.error.code === 'FORBIDDEN', 'Signed-out workspace remained accessible');
    assert(!(await sequence.page.locator('body').innerText()).includes(projectName), 'Signed-out UI retained private project');
    await signIn(sequence, first);
    await sequence.page.getByText(projectName, { exact: true }).waitFor();
    await sequence.restart();
    await sequence.page.evaluate(() => { location.hash = '#/content'; });
    await sequence.page.getByRole('heading', { name: 'Access your workspace', exact: true }).waitFor();
    const restartedAccount = await sequence.page.evaluate(async () => window.desktop.content.getAccount());
    assert(restartedAccount.ok && restartedAccount.value.mode === 'signedOut', 'Restart retained an authenticated session');
    await signIn(sequence, first);
    await sequence.page.getByText(projectName, { exact: true }).waitFor();
    const restored = await sequence.page.evaluate(async () => window.desktop.content.readWorkspace());
    assert(restored.ok && restored.value.projects.some(item => item.name === projectName), 'Account project did not survive restart');
    await signOut(sequence);
    await signIn(sequence, second);
    const other = await sequence.page.evaluate(async () => window.desktop.content.readWorkspace());
    assert(other.ok && other.value.projects.length === 0 && other.value.revision === 0, 'Second account received another workspace');
    assert(!(await sequence.page.locator('body').innerText()).includes(projectName), 'Second account UI retained private project');
    await signOut(sequence);
    return ['UI sign-in and project creation', 'Sign-out clears private state and denies reads', 'Process restart clears session', 'Reauthentication restores remote project', 'Second account has an empty isolated workspace'];
  }, undefined, { timeoutMs: 240000 });
  checks.push(electron);
  report.buildHashAfter = await buildHash();
  verify('Existing build stayed unchanged during Electron verification', report.buildHashBefore === report.buildHashAfter);
  const finalRemote = await request('/rest/v1/content_workspace?select=value', { token: first.token });
  verify('Independent REST session observes UI-created project', finalRemote.status === 200 && finalRemote.data.length === 1 && finalRemote.data[0].value.projects.some(item => item.name === projectName));
} catch {
  if (!checks.some(check => check.status === 'FAIL')) checks.push({ name: 'Live verification completed', status: 'FAIL', detail: 'A prerequisite or operation failed. Provider payloads and credentials were omitted.' });
} finally {
  for (const [index, account] of accounts.entries()) {
    try {
      const loggedOut = await request('/auth/v1/logout?scope=global', { token: account.token, method: 'POST' });
      checks.push({ name: `Revoke synthetic account ${index + 1} sessions`, status: loggedOut.status >= 200 && loggedOut.status < 300 ? 'PASS' : 'FAIL' });
    } catch {
      checks.push({ name: `Revoke synthetic account ${index + 1} sessions`, status: 'FAIL' });
    }
  }
  checks.push({ name: 'Confirmation and recovery email delivery', status: 'UNAVAILABLE', detail: 'No mail was requested. Synthetic accounts use reserved example.com and automatic confirmation. Recovery template configuration is unavailable through the connected MCP tools.' });
  report.finishedAt = new Date().toISOString();
  report.status = checks.some(check => check.status === 'FAIL') ? 'FAIL' : checks.some(check => check.status === 'UNAVAILABLE') ? 'UNAVAILABLE' : 'PASS';
  await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ status: report.status, checks: checks.length, passed: checks.filter(check => check.status === 'PASS').length, failed: checks.filter(check => check.status === 'FAIL').length, unavailable: checks.filter(check => check.status === 'UNAVAILABLE').length, output }));
  process.exitCode = report.status === 'FAIL' ? 1 : report.status === 'UNAVAILABLE' ? 2 : 0;
}
