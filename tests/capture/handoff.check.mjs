import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { unzipSync } from 'fflate';
import { chromium } from 'playwright';
import { runElectronSequence } from '../../scripts/electron-harness.ts';
import { auditCaptureExtension } from '../../scripts/architecture/capture-extension.ts';

// Never drive the user's keyboard or replace the user's desktop clipboard.
if (!process.env.XAUTHORITY?.includes('/xvfb-run.') || !/^:\d+$/.test(process.env.DISPLAY ?? '')) {
  throw new Error('UNAVAILABLE: use npm run test:capture under a private Xvfb display');
}
for (const key of ['WAYLAND_DISPLAY','ELECTRON_RUN_AS_NODE','OPENAI_API_KEY','CONTENT_SUPABASE_URL','CONTENT_SUPABASE_ANON_KEY','CONTENT_WEB_ACCOUNT_ENABLED','CONTENT_EXTRACTOR_ENDPOINT']) delete process.env[key];
const tools = process.env.DUNE_NATIVE_TOOLS;
const key = combo => execFileSync(tools ? path.join(tools, 'usr/bin/xdotool') : 'xdotool', ['key', combo], {
  env: tools ? { ...process.env, LD_LIBRARY_PATH: path.join(tools, 'usr/lib/x86_64-linux-gnu') } : process.env
});
const title = 'Synthetic reading sample';
const quote = '  “41 of 80” 🙂 <b>plain text</b>  ';
const url = 'https://example.org/report?edition=2';
const output = path.resolve('artifacts', 'capture-' + randomUUID());
await mkdir(output, { recursive: true });
const zip = await readFile('artifacts/content-capture.zip');
const approved = auditCaptureExtension(process.cwd(), (...args) => assert.fail(args.join(' ')));
const files = unzipSync(zip);
assert.deepEqual(Object.keys(files).sort(), Object.keys(approved).sort());
const root = await mkdtemp(path.join(tmpdir(), 'content-browser-'));
const extension = path.join(root, 'extension');
const proof = { sha256: createHash('sha256').update(zip).digest('hex'), cases: [], status: 'FAIL' };
let context;
try {
  await mkdir(extension);
  for (const [name, data] of Object.entries(files)) {
    assert.deepEqual(Buffer.from(data), approved[name]);
    await writeFile(path.join(extension, name), data);
  }
  const manifest = JSON.parse(approved['manifest.json']);
  assert.deepEqual(manifest.permissions, ['activeTab','scripting']);
  assert.equal(manifest.incognito, 'not_allowed');
  for (const field of ['host_permissions','content_scripts','background','externally_connectable','optional_permissions']) assert(!(field in manifest));
  context = await chromium.launchPersistentContext(path.join(root,'profile'), {
    channel: 'chromium', headless: false, chromiumSandbox: true,
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension, '--ozone-platform=x11']
  });
  const browser = context.pages()[0];
  const cdp = await context.newCDPSession(browser);
  proof.chromium = (await cdp.send('Browser.getVersion')).product;
  const popup = async () => (await cdp.send('Target.getTargets')).targetInfos.find(t => t.url.startsWith('chrome-extension:') && t.url.endsWith('/popup.html'));
  async function until(probe) {
    for (let i = 0; i < 100; i++) {
      const result = await probe();
      if (result) return result;
      await wait(50);
    }
    assert.fail('Browser action did not reach expected state');
  }
  // The toolbar popup is a separate Chromium target. Observe it via CDP.
  // All interaction with the popup uses the native keyboard.
  async function openPopup() {
    assert.equal(await popup(), undefined);
    key('ctrl+shift+y');
    const {targetId} = await until(popup);
    const {sessionId} = await cdp.send('Target.attachToTarget', {targetId});
    let id = 0;
    async function inspect(method, params) {
      const request = ++id;
      const response = new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Popup inspection timed out')), 5000);
        const handle = event => {
          if (event.sessionId !== sessionId) return;
          const message = JSON.parse(event.message);
          if (message.id !== request) return;
          clearTimeout(timeout);
          cdp.off('Target.receivedMessageFromTarget', handle);
          if (message.error) reject(new Error(message.error.message));
          else resolve(message.result);
        };
        cdp.on('Target.receivedMessageFromTarget', handle);
      });
      await cdp.send('Target.sendMessageToTarget', {sessionId, message: JSON.stringify({id: request, method, params})});
      return response;
    }
    const read = async () => (await inspect('Runtime.evaluate', {
      expression: 'document.body && ({text:document.body.innerText, focus:document.activeElement.id, preview:document.querySelector("#preview")?.textContent})',
      returnByValue: true
    })).result.value;
    const state = await until(async () => {
      const state = await read();
      if (/Nothing captured|Selection ready/i.test(state?.text)) return state;
    });
    return {state, read, inspect};
  }
  const local = path.join(root,'sample.html');
  await writeFile(local, '<p>private</p>');
  let body;
  await context.route('**/*', route => route.fulfill({contentType:'text/html; charset=utf-8', body: '<title>' + title + '</title>' + body}));
  for (const [name, address, markup, selector, reason] of [
    ['empty', url, '<p>Not selected</p>', null, /No text is selected/],
    ['editable', url, '<input value="private">', 'input', /editable/],
    ['editable region', url, '<div contenteditable>private</div>', 'div', /editable/],
    ['overlapping form', url, '<p>public</p><form><p>private</p></form><p>public</p>', 'p', /overlaps a form/],
    ['nested frame', url, '<iframe srcdoc="<p>private</p>"></iframe>', 'iframe', /nested frame/],
    ['insecure', 'http://example.org/', '<p>private</p>', 'p', /public https/],
    ['local', 'https://localhost/', '<p>private</p>', 'p', /public article address/],
    ['signed', url+'&token=private', '<p>private</p>', 'p', /public article address/],
    ['oversize', url, '<p>'+'漢'.repeat(33000)+'</p>', 'p', /96 KiB/],
    ['file', pathToFileURL(local).href, '<p>private</p>', 'p', /unavailable|public https/],
    ['internal', 'chrome://version/', '', null, /unavailable|public https/],
    ['selection', url, '<pre>  “41 of 80” 🙂 &lt;b&gt;plain text&lt;/b&gt;  </pre>', 'pre', /Selection ready/]
  ]) {
    body = markup;
    await browser.goto(address);
    await browser.bringToFront();
    if (selector === 'iframe') await browser.frameLocator('iframe').locator('p').click();
    if (selector === 'input' || selector === 'div') await browser.locator(selector).focus();
    if (selector) await browser.keyboard.press('Control+a');
    const {state, read, inspect} = await openPopup();
    assert.match(state.text, reason, name + ': ' + state.text.slice(0,350));
    if (name !== 'selection') {
      assert.doesNotMatch(state.text, /Copy capture|private/);
    } else {
      const access = await inspect('Runtime.evaluate', {
        expression: 'chrome.extension.isAllowedIncognitoAccess()', awaitPromise: true, returnByValue: true
      });
      assert.equal(access.result.value, false);
      proof.privateAccess = access.result.value;
      assert.equal(state.preview, quote);
      assert(state.text.includes(url) && state.text.includes(title));
      assert.match(state.text, /replaces your system clipboard.*clipboard history/);
      assert.equal(state.focus, 'copy');
      const shot = await inspect('Page.captureScreenshot', {});
      await writeFile(path.join(output,'popup.png'), Buffer.from(shot.data,'base64'));
      key('Return');
      proof.copied = await until(async () => { const current = await read(); return current.text.includes('Copied') && current; });
      assert.doesNotMatch(proof.copied.text, /saved/i);
    }
    proof.cases.push(name);
    key('Escape');
    await until(async () => !await popup());
  }
  assert.equal(context.serviceWorkers().length, 0);
  console.log('Browser action PASS', proof.cases);
  // Chromium still owns the X selection. Only now launch the packaged desktop.
  proof.electron = await runElectronSequence('Browser selection handoff', async sequence => {
    let page = sequence.page;
    const read = () => page.evaluate(async () => {
      const result = await window.desktop.content.readWorkspace();
      if (!result.ok) throw new Error(result.error.code);
      return result.value;
    });
    const button = name => page.getByRole('button', { name, exact: true }).filter({visible:true});
    const sources = () => page.locator('.content-sidebar').getByRole('button', {name:'Sources',exact:true}).click();
    const enter = async () => {
      page.setDefaultTimeout(8000);
      await page.evaluate(() => { location.hash = '#/content'; });
      await page.locator('.content-sidebar').waitFor();
      const prefs = await sequence.application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences());
      assert(prefs.sandbox && prefs.contextIsolation && prefs.webSecurity && !prefs.nodeIntegration);
    };
    await enter();
    await page.getByLabel('Project name',{exact:true}).fill('Report review');
    await page.getByLabel('Project name',{exact:true}).press('Enter');
    await page.getByRole('heading',{name:'Report review',exact:true}).waitFor();
    await sources();
    const before = await read();
    const field = page.getByRole('textbox',{name:'Browser capture text',exact:true});
    const open = () => button('Paste browser capture').press('Enter');
    await open();
    await field.fill(JSON.stringify({format:'content-selection/1', url, text:quote, verified:true}));
    await button('Review capture').click();
    await page.getByRole('alert').filter({hasText:'not a readable browser capture'}).waitFor();
    await button('Enter a manual selection instead').click();
    assert.equal(await page.getByLabel('Permitted text',{exact:true}).inputValue(), '');
    let envelope;
    for (const cancel of [true,false]) {
      await open();
      await field.waitFor();
      assert.equal(await field.inputValue(), '');
      assert(await field.evaluate(el => document.activeElement === el));
      await page.keyboard.press('Control+v');
      envelope = JSON.parse(await field.inputValue());
      assert.deepEqual(envelope, {format:'content-selection/1', url, text:quote, title, capturedAt:envelope.capturedAt});
      await button('Review capture').press('Enter');
      const review = page.getByRole('region',{name:'Review browser selection'});
      await review.waitFor();
      assert.equal(await review.locator('.preserve').textContent(), quote);
      assert((await review.innerText()).includes(url));
      await review.getByRole('combobox').selectOption({label:'Report review'});
      assert.deepEqual(await read(), before);
      if (cancel) {
        await review.getByRole('button',{name:'Cancel',exact:true}).press('Enter');
        assert(await button('Paste browser capture').evaluate(el => document.activeElement === el));
        assert.deepEqual(await read(), before);
      } else {
        await writeFile(path.join(output,'review.aria.txt'),await review.ariaSnapshot());
        await review.screenshot({path:path.join(output,'review.png')});
        await button('Save browser selection').press('Enter');
      }
    }
    await page.getByText('Saved capture',{exact:true}).filter({visible:true}).waitFor();
    const saved = await read();
    assert.equal(saved.revision, before.revision+1);
    assert.equal(saved.sourceRevisions.length,1);
    const revision = saved.sourceRevisions[0];
    assert.equal(revision.text,quote);
    assert.equal(revision.web.method,'browser');
    assert.equal(revision.web.capturedAt,envelope.capturedAt);
    assert.equal(revision.web.finalUrl,url);
    assert.equal(revision.web.title,title);
    assert.equal(revision.web.savedAt,revision.createdAt);
    assert.equal(revision.web.receipt.projectId,before.projects[0].id);
    assert.deepEqual(saved.projects[0].sourceIds,[revision.sourceId]);
    const profile = await sequence.application.evaluate(({app})=>app.getPath('userData'));
    const disk = await readFile(path.join(profile,'resources/content/workspace.json'));
    assert.deepEqual(JSON.parse(disk), saved);
    await writeFile(path.join(output,'workspace.json'),disk);
    await sequence.restart();
    page = sequence.page;
    await enter();
    await sources();
    assert.deepEqual(await read(),saved);
    await page.locator('.source-row:visible').filter({hasText:title}).click();
    await page.getByText('Browser selection',{exact:true}).filter({visible:true}).first().waitFor();
    await button('Research').click();
    const filter = page.getByRole('combobox', {name:'Capture', exact:true});
    await filter.selectOption('pasted');
    const hits = page.locator('.research-hit:visible');
    assert.equal(await hits.count(),0);
    await filter.selectOption('browser');
    await hits.filter({hasText:title}).click();
    await page.locator('.research-detail').getByText('Browser selection',{exact:true}).waitFor();
    await page.locator('.research-detail').getByText(/Browser reported/).waitFor();
    assert.deepEqual(await read(),saved);
    await button('Back to source library').click();
    await open();
    const escaped = '"'.repeat(34000);
    await page.getByRole('textbox', {name:'Browser capture text', exact:true}).fill(JSON.stringify({
      format:'content-selection/1', url:'https://example.org/escaped', title:'Escaped selection', text:escaped
    }));
    await button('Review capture').click();
    await button('Save browser selection').click();
    await page.locator('.source-row:visible').filter({hasText:'Escaped selection'}).waitFor();
    assert.equal((await read()).sourceRevisions.at(-1).text, escaped);
    return ['quote-heavy selection fits IPC', 'browser research filter and attribution', 'sandbox and isolation', 'forgery rejected', 'empty manual fallback', 'native paste twice', 'keyboard cancel and focus', 'unchanged until confirmation', 'one project capture', 'disk and restart'];
  },path.resolve('out/content-linux-x64/content'));
  proof.status = proof.electron.status;
  assert.equal(proof.electron.status,'PASS',proof.electron.detail);
} finally {
  await context?.close();
  await rm(root,{recursive:true,force:true});
  await writeFile(path.join(output,'summary.json'),JSON.stringify(proof,null,2));
  console.log(output, proof.status);
}
