import { BrowserCapture } from './browser-capture';
import { useEffect, useRef, useState } from 'react';
import type { WebPreview, Workspace, WebSubmission } from '../../../shared/schemas/content';
import { publicAddress } from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';
import './web-capture.css';

type Revision = Workspace['sourceRevisions'][number];
type Preview = { id: string; purpose: 'save' | 'refresh'; head: string | null; value: WebPreview };
type Readback = { captureId: string; action: 'save' | 'adopt' };
type Pasted = { url: string; byline: string; date: string; text: string };
type Match = { revision: Revision; exact: boolean };

const blankPaste: Pasted = { url: '', text: '', byline: '', date: '' };
const unknown = 'Unknown';
const failures: Record<string, string> = {
  restricted: 'The publisher restricts this page, or the address is not permitted. Open the page yourself and paste the permitted text instead.',
  denied: 'The publisher denied access. Sign-in, consent, paywall and challenge pages are never saved as sources. Paste a permitted selection instead.',
  unsupported: 'The page is not a supported HTML article. Use file import for documents and recordings, or paste a permitted selection.',
  unreadable: 'No usable article text was found. Paste a permitted selection of the page text instead.',
  limit: 'The page exceeds the extraction limits. Paste a smaller permitted selection instead.',
  timeout: 'Retrieval timed out. Try again, or paste a permitted selection.',
  busy: 'The capture service is busy. Try again later.',
  offline: 'The capture service is unreachable. Check your connection and try again, or paste a permitted selection.',
  disabled: 'Article retrieval is not available in this build. Paste a permitted selection, or keep a reference link.'
};

function normalize(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || !publicAddress(trimmed.split('#')[0] ?? '')) return '';
  try {
    const parsed = new URL(trimmed);
    parsed.hash = '';
    return parsed.toString();
  } catch { return trimmed; }
}
function addressProblem(value: string): string {
  if (!value) return 'Enter one public HTTPS article address.';
  if (!/^https:\/\//i.test(value)) return 'Only HTTPS addresses are accepted. Change the address scheme to https.';
  if (value.length > 2000) return 'The address is longer than 2,000 characters. Shorten it, or remove sensitive parameters, before previewing.';
  return 'This address is not a permitted public article address. It may contain credentials, a literal address, a local host name, a fragment or a signed or secret parameter. Remove the sensitive part, or paste the permitted text instead.';
}
function hostOf(value: string): string {
  try { return new URL(value).host; } catch { return ''; }
}
function clip(value: string, limit = 400): string {
  const single = value.replace(/\s+/g, ' ').trim();
  return single.length > limit ? `${single.slice(0, limit)}…` : single;
}
function tagsOf(value: string): string[] {
  return value.split(',').map(tag => tag.trim()).filter(tag => tag.length > 0);
}
function splitsPair(value: string, index: number): boolean {
  if (index <= 0 || index >= value.length) return false;
  const before = value.charCodeAt(index - 1); const after = value.charCodeAt(index);
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
}
function paragraphs(value: string): string[] {
  return value.split(/\n{2,}/).map(item => item.trim()).filter(item => item.length > 0);
}
function difference(candidate: string, saved: string): { added: string[]; removed: string[] } {
  const before = paragraphs(saved); const after = paragraphs(candidate);
  const counts = new Map<string, number>();
  for (const value of before) counts.set(value, (counts.get(value) ?? 0) + 1);
  const added: string[] = [];
  for (const value of after) { const count = counts.get(value) ?? 0; if (count > 0) counts.set(value, count - 1); else added.push(value); }
  const seen = new Map<string, number>();
  for (const value of after) seen.set(value, (seen.get(value) ?? 0) + 1);
  const removed: string[] = [];
  for (const value of before) { const count = seen.get(value) ?? 0; if (count > 0) seen.set(value, count - 1); else removed.push(value); }
  return { added, removed };
}
function methodLabel(revision: Revision): string {
  const web = revision.web; if (!web) return 'Reference link';
  if (web.method === 'browser') return 'Browser selection';
  if (web.method === 'pasted') return 'Pasted selection';
  if (web.selection) return `Selected excerpt${web.coverage === 'partial' ? ' · partial extraction' : ''}`;
  return web.coverage === 'partial' ? 'Partial extraction' : 'Extracted article';
}
function matchesFor(revisions: Revision[], url: string, text: string): Match[] {
  const found: Match[] = [];
  if (!url) return found;
  for (const revision of revisions) {
    const web = revision.web; if (!web) continue;
    if (web.finalUrl === url) found.push({ revision, exact: revision.text === text });
  }
  return found;
}

export function WebCapture({ workspace, api, session, projectId, current, onOpen, openRequest }: {
  openRequest?: number;
  workspace: Workspace;
  api: ContentApi;
  session: Session;
  projectId: string | null;
  current: Workspace['sourceRevisions'][number] | undefined;
  onOpen: (sourceId: string) => void;
}) {
  const epoch = session.accountEpoch;
  const liveEpoch = useRef(epoch); liveEpoch.current = epoch;
  const open = useRef(onOpen); open.current = onOpen;
  const alive = useRef(true); const generation = useRef(0); const textRef = useRef<HTMLTextAreaElement>(null);
  const browserTrigger = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [expanded, expand] = useState(false);
  useEffect(() => {
    if (openRequest) { expand(true); trigger.current?.focus(); }
  }, [openRequest]);
  const [destinationId, chooseDestination] = useState(projectId);
  const [mode, setMode] = useState<'article' | 'selection' | 'browser'>('article');
  const [address, setAddress] = useState('');
  const [title, setTitle] = useState('');
  const [tags, setTags] = useState('');
  const [pasted, setPasted] = useState<Pasted>(blankPaste);
  const [notice, setNotice] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [selected, setSelected] = useState<{ start: number; end: number } | null>(null);
  const [partialAccepted, setPartialAccepted] = useState(false);
  const [separate, setSeparate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<{ sourceId: string; revisionId: string } | null>(null);
  const [readback, setReadback] = useState<Readback | null>(null);
  const captureKey = useRef({ key: '', id: '' });
  const project = workspace.projects.find(item => item.id === destinationId && !item.archived);
  const destination = project?.name ?? (destinationId ? 'Unavailable project' : 'Source library');
  const heads = new Set(workspace.sources.map(item => item.revisionId));
  const webHeads = workspace.sourceRevisions.filter(item => item.web && heads.has(item.id));
  const ready = preview && preview.value.status === 'ready' ? preview.value : null;
  const savedRevision = saved ? workspace.sourceRevisions.find(item => item.id === saved.revisionId) : undefined;
  const savedWeb = current?.web;
  const sourceHead = current ? workspace.sources.some(item => item.id === current.sourceId && item.revisionId === current.id) : false;
  const refreshSource = current && !savedWeb?.parent && !current.provenance && sourceHead && savedWeb?.method === 'retrieved' ? current : undefined;
  const capturedEdition = savedWeb !== undefined && savedWeb.method === 'retrieved' && savedWeb.selection !== null;
  const staleCurrent = current && current.web && !sourceHead ? current : undefined;
  const pastedAddress = savedWeb !== undefined && savedWeb.method !== 'retrieved' ? savedWeb.finalUrl : '';
  const retained = ready ? (selected ? ready.text.slice(selected.start, selected.end) : ready.text) : '';
  const readyMatches = ready ? matchesFor(webHeads, ready.finalUrl, retained) : [];
  const otherEdition = readyMatches.some(match => !match.exact);
  const pastedUrl = normalize(pasted.url);
  const pastedMatches = mode === 'selection' ? matchesFor(webHeads, pastedUrl, pasted.text) : [];
  const pastedEdition = pastedMatches.some(match => !match.exact);
  const compare = ready && preview?.head === refreshSource?.id && refreshSource && savedWeb?.method === 'retrieved' ? (() => {
    const text = difference(retained, refreshSource.text);
    const fields: Array<[string, string, string]> = [
      ['Selection offsets', savedWeb.selection ? `${savedWeb.selection.start}–${savedWeb.selection.end}` : 'Whole article', selected ? `${selected.start}–${selected.end}` : 'Whole article'],
      ['Reported title', savedWeb.title ?? unknown, ready?.title ?? unknown],
      ['Byline', savedWeb.byline ?? unknown, ready?.byline ?? unknown],
      ['Publisher date', savedWeb.date ?? unknown, ready?.date ?? unknown],
      ['Final address', savedWeb.finalUrl, ready?.finalUrl ?? unknown],
      ['Requested address', savedWeb.requestedUrl, ready?.requestedUrl ?? unknown],
      ['Coverage', savedWeb.coverage, ready.coverage], ['Limitations', savedWeb.limitations, ready.limitations]
    ];
    const changes = fields.filter(([, before, after]) => before !== after);
    return { added: text.added, removed: text.removed, changes, unchanged: retained === refreshSource.text && changes.length === 0 };
  })() : null;
  const selectionKey = selected ? `${selected.start}:${selected.end}` : 'whole';
  const partialBlocked = ready?.coverage === 'partial' && !partialAccepted;
  const unavailable = session.account?.mode === 'account' && session.account.webAccountEnabled !== true;
  const blocked = busy || readback !== null || unavailable;
  const destinationOf = (revision: Revision) => workspace.projects.find(item => item.id === revision.web?.receipt?.projectId)?.name ?? 'Source library';

  useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current++; }; }, []);

  const previousEpoch = useRef(epoch);
  useEffect(() => {
    if (previousEpoch.current === epoch) return;
    previousEpoch.current = epoch;
    captureKey.current = { key: '', id: '' };
    generation.current++;
    if (mode === 'browser') setMode('article');
    setPreview(null); setSelected(null); setPartialAccepted(false); setSeparate(false); setSaved(null); setReadback(null);
    setAddress(''); setTitle(''); setTags(''); setPasted(blankPaste);
    setNotice('Your account changed. The preview and any unsaved capture were cleared.');
  }, [epoch]);

  useEffect(() => {
    if (!preview || preview.value.status !== 'pending' || epoch === null) return;
    const marker = generation.current; const previewId = preview.id; const accountEpoch = epoch;
    let attempt = 0; let stopped = false; let timer = 0;
    const poll = async () => {
      attempt += 1;
      let result: Awaited<ReturnType<ContentApi['getWebPreview']>> | null = null;
      try { result = await api.getWebPreview({ expectedAccountEpoch: accountEpoch, previewId }); } catch { result = null; }
      if (stopped || marker !== generation.current || !alive.current) return;
      if (!result || !result.ok) {
        const known = result !== null && !['TIMEOUT', 'UNAVAILABLE', 'INTERNAL', 'STORE_UNAVAILABLE', 'BUSY'].includes(result.error.code);
        if (known && result) { stopped = true; setNotice(`Preview progress is unavailable: ${result.error.message}. Cancel the preview and start again.`); return; }
        if (attempt > 90) { stopped = true; setNotice('Preview progress is taking longer than expected. Cancel the preview and start a fresh one.'); return; }
        timer = window.setTimeout(() => void poll(), 1200);
        return;
      }
      if (result.value.status === 'pending') {
        timer = window.setTimeout(() => void poll(), 1200);
        return;
      }
      const value = result.value;
      setNotice('');
      setPreview(previous => previous && previous.id === previewId ? { ...previous, value } : previous);
    };
    timer = window.setTimeout(() => void poll(), 900);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [api, epoch, preview?.id, preview?.value.status]);

  useEffect(() => {
    if (busy || !preview || preview.value.status !== 'ready') return;
    const at = Date.parse(preview.value.expiresAt);
    if (!Number.isFinite(at)) return;
    const expire = () => {
      generation.current++;
      setPreview(null); setSelected(null); setPartialAccepted(false); setSeparate(false);
      setNotice('This preview expired. Your saved sources and history are unchanged.');
    };
    const remaining = at - Date.now();
    if (remaining <= 0) { expire(); return; }
    const timer = window.setTimeout(expire, remaining);
    return () => window.clearTimeout(timer);
  }, [preview, busy]);

  useEffect(() => {
    if (!preview) return;
    setPartialAccepted(false); setSelected(null); setSeparate(false);
    const value = preview.value;
    if (value.status !== 'ready' || preview.purpose !== 'save') return;
    setTitle(previous => previous.trim() ? previous : value.title ?? hostOf(value.finalUrl));
  }, [preview?.id, preview?.value.status]);

  const captureIdFor = (key: string) => {
    if (captureKey.current.key !== key || !captureKey.current.id) captureKey.current = { key, id: crypto.randomUUID() };
    return captureKey.current.id;
  };

  const resolveOutcome = async (captureId: string, action: 'save' | 'adopt', submissionEpoch: number, marker: number, head: string | null) => {
    let read: Awaited<ReturnType<ContentApi['readWorkspace']>> | null = null;
    try { read = await api.readWorkspace(); } catch { read = null; }
    if (marker !== generation.current || !alive.current) return;
    if (liveEpoch.current !== submissionEpoch) {
      setPreview(null); setReadback(null);
      setNotice('Your account changed before the outcome was confirmed, so nothing is claimed. Reopen the capture in the current workspace.');
      return;
    }
    setReadback({ captureId, action });
    if (!read || !read.ok) {
      setNotice('The save outcome is unknown and readback is unavailable. Check recent captures before trying again.');
      return;
    }
    const found = read.value.sourceRevisions.find(item => item.web?.receipt && item.web.captureId === captureId);
    if (found && (action !== 'adopt' || found.id !== head)) {
      captureKey.current = { key: '', id: '' };
      setReadback(null); setPreview(null); setSelected(null); setPartialAccepted(false); setSeparate(false);
      if (mode === 'browser') setMode('article');
      expand(false);
      setSaved({ sourceId: found.sourceId, revisionId: found.id });
      if (action === 'save') {
        setTitle(''); setTags(''); setAddress(''); setPasted(blankPaste);
        setNotice('Saved. The source and its first revision are in your library. Open it to find a passage, add it to an idea or link it to a project.');
      } else setNotice('Update adopted. Linked projects now use the new revision. Earlier snapshots stay in history.');
      void session.refresh(); open.current(found.sourceId);
      return;
    }
    setReadback(null);
    setNotice('No capture receipt was found. Review the latest workspace before submitting again.');
    void session.refresh();
  };

  const startPreview = async (purpose: 'save' | 'refresh') => {
    if (epoch === null) { setNotice('Open your workspace before previewing an article.'); return; }
    if (purpose === 'refresh' && !refreshSource) return;
    const normalized = normalize(address);
    const selector = purpose === 'refresh'
      ? (refreshSource ? { sourceId: refreshSource.sourceId, expectedHead: refreshSource.id } : null)
      : (publicAddress(normalized) ? { url: normalized } : null);
    if (!selector) { setNotice(purpose === 'refresh' ? 'Check for updates is available only on a current retrieved article.' : addressProblem(address.trim())); return; }
    if (preview || busy) return;
    if (readback) { setNotice('Finish the unresolved save before starting another preview.'); return; }
    const previewId = crypto.randomUUID(); const marker = ++generation.current;
    setBusy(true); setSaved(null); setPreview(null); setSelected(null); setPartialAccepted(false); setSeparate(false);
    setNotice(purpose === 'refresh' ? 'Checking the saved address for a new extraction.' : 'Starting the preview.');
    try {
      const result = await api.startWebPreview({ expectedAccountEpoch: epoch, previewId, selector });
      if (marker !== generation.current || !alive.current) return;
      if (!result.ok) {
        setNotice(result.error.code === 'BUSY' ? 'The preview limit has been reached. Close a preview or wait and try again.' : `The preview could not start: ${result.error.message}`);
        return;
      }
      setPreview({ id: previewId, purpose, head: purpose === 'refresh' ? refreshSource?.id ?? null : null, value: result.value });
      setNotice(result.value.status === 'pending' ? 'Retrieving the article. You can keep editing elsewhere. The preview expires ten minutes after retrieval.' : '');
    } catch {
      if (marker === generation.current) setNotice('The preview outcome is unknown. You can start another preview.');
    } finally { if (marker === generation.current) setBusy(false); }
  };

  const discardPreview = async (message: string, id: string) => {
    generation.current++;
    setPreview(null); setSelected(null); setPartialAccepted(false); setSeparate(false); setBusy(false); setNotice(message);
    trigger.current?.focus();
    const accountEpoch = liveEpoch.current;
    if (accountEpoch === null) return;
    try { await api.discardWebPreview({ expectedAccountEpoch: accountEpoch, previewId: id }); } catch { /* a discarded preview cannot be revived by a late completion */ }
  };

  const pickSelection = () => {
    const field = textRef.current;
    if (!field || !ready) return;
    const { selectionStart: start, selectionEnd: end } = field;
    if (!ready.text.slice(start,end).trim() || splitsPair(ready.text,start) || splitsPair(ready.text,end)) {
      setNotice('Select a passage using whole characters.');
      return;
    }
    setSelected({ start, end });
    setNotice('Review the selected text below.');
  };

  const submit = async () => {
    if (blocked || epoch === null) return;
    const adopting = preview?.purpose === 'refresh';
    const tagList = tagsOf(tags);
    if (!adopting && (!title.trim() || tagList.length > 20 || tagList.some(tag => tag.length > 500))) {
      setNotice('Enter a title and up to 20 tags of at most 500 characters each.'); return;
    }
    if (!adopting && destinationId && !project) { setNotice('Choose an active project or the source library.'); return; }
    if (adopting && (!refreshSource || !compare || (capturedEdition && !selected))) return;
    const choice = preview && ready ? { previewId: preview.id, digest: ready.digest, selection: selected, acceptPartial: partialAccepted } : null;
    if (choice && (partialBlocked || !retained.trim() || (!adopting && otherEdition && !separate))) return;
    if (!choice && (mode !== 'selection' || !publicAddress(pastedUrl) || !pasted.text.trim() || (pastedEdition && !separate))) return;
    if (!choice && pasted.text.length > 48000) { setNotice('Select up to 48,000 characters.'); return; }
    const captureId = captureIdFor(JSON.stringify([choice, adopting, refreshSource?.id, pasted, title, tags, destinationId]));
    const common = { captureId, expectedAccountEpoch: epoch, expectedRevision: workspace.revision };
    const input: WebSubmission = adopting && choice && refreshSource
      ? { ...common, ...choice, sourceId: refreshSource.sourceId, expectedHead: refreshSource.id }
      : { ...common, projectId: destinationId, title: title.trim(), tags: tagList, material: choice ?? {
          url: pastedUrl, text: pasted.text, byline: pasted.byline.trim() || null, date: pasted.date.trim() || null
        } };
    await commitCapture(input);
  };

  const commitCapture = async (input: WebSubmission) => {
    if (blocked || epoch === null) return;
    const { captureId } = input;
    const adopting = 'sourceId' in input;
    const marker = generation.current;
    setBusy(true); setNotice('Saving…');
    let failure = '';
    let unchanged = false;
    try {
      await session.mutate(async () => {
        const result = 'material' in input ? await api.saveWebCapture(input) : await api.adoptWebUpdate(input);
        if (!result.ok) failure = result.error.code;
        else unchanged = result.value.unchanged;
        return result;
      });
      if (!alive.current || marker !== generation.current) return;
      if (unchanged && preview) {
        await discardPreview('No changes. The saved version is current.', preview.id);
      } else if (failure && !['TIMEOUT','UNAVAILABLE','INTERNAL','STORE_UNAVAILABLE'].includes(failure)) {
        setNotice(failure === 'LIMIT_EXCEEDED' ? 'The request or workspace is full. Try a smaller selection or save to the library.' :
          failure === 'FORBIDDEN' ? 'Web capture is unavailable for this account.' :
          failure === 'CONFLICT' ? 'The workspace changed. Check the current source and destination before confirming again.' :
          'Could not save. Check the address, selected text and destination.');
      } else {
        await resolveOutcome(captureId, adopting ? 'adopt' : 'save', epoch, marker, preview?.head ?? null);
      }
    } finally { if (marker === generation.current) setBusy(false); }
  };

  const pasteInstead = () => {
    const url = preview?.purpose === 'refresh' && savedWeb?.method === 'retrieved' ? savedWeb.requestedUrl : address;
    if (preview) void discardPreview('', preview.id);
    setPasted(previous => ({ ...previous, url: url || previous.url }));
    setMode('selection'); setSeparate(false); setNotice('');
  };
  const recent = workspace.sourceRevisions.filter(item => item.web?.receipt)
    .slice().sort((left, right) => (right.web?.savedAt ?? '').localeCompare(left.web?.savedAt ?? '')).slice(0, 6);

  return <section className="content-panel web-capture">
    <div className="web-capture-modes">
      <button ref={trigger} aria-expanded={expanded} onClick={() => expand(!expanded)}>{expanded ? 'Close web capture' : preview ? 'Return to preview' : 'Add from web'}</button>
      {!preview && <button ref={browserTrigger} disabled={blocked} aria-pressed={expanded && mode === 'browser'}
        onClick={() => { setMode('browser'); setNotice(''); expand(true); }}>Paste browser capture</button>}
      {expanded && !preview && <><button disabled={blocked} aria-pressed={mode === 'article'} onClick={() => setMode('article')}>Article URL</button>
        <button disabled={blocked} aria-pressed={mode === 'selection'} onClick={pasteInstead}>Paste selection</button></>}
      {!expanded && refreshSource && !preview && <button onClick={() => { setMode('article'); expand(true); }}>Check for updates</button>}
    </div>
    {readback && epoch !== null && <button disabled={busy} onClick={() => void resolveOutcome(readback.captureId, readback.action, epoch, generation.current, null)}>Check the latest workspace</button>}
    <p className="web-capture-status" role="status">{notice}</p>
    {saved && savedRevision && <div className="web-capture-saved">
      <strong>Saved capture</strong>
      <small>{methodLabel(savedRevision)} · {destinationOf(savedRevision)} · Saved {new Date(savedRevision.web?.savedAt ?? savedRevision.createdAt).toLocaleString()}</small>
      <button onClick={() => open.current(savedRevision.sourceId)}>Open saved source</button>
    </div>}

    {expanded && <>
    <p>{session.account?.mode === 'account' ? 'Account workspace. Saving sends retained material to your account.' : 'Device workspace. Saved material stays on this device.'} Previous editions stay in history. Previewing does not send text to AI.</p>
    {unavailable && <p role="alert">Saving web captures to this account is unavailable. Your saved sources are still readable.</p>}
    {mode === 'browser' && <BrowserCapture key={epoch} busy={blocked} projects={workspace.projects.filter(item => !item.archived)}
      defaultProjectId={destinationId} heads={webHeads} onOpen={onOpen}
      onCancel={() => { captureKey.current = { key: '', id: '' }; setMode('article'); expand(false); setNotice(''); browserTrigger.current?.focus(); }}
      onManual={pasteInstead}
      onSave={({ browserCapture, projectId, title, tags }) => {
        if (epoch === null || blocked) return;
        const captureId = captureIdFor(JSON.stringify([browserCapture, projectId, title, tags]));
        const input = { captureId, expectedAccountEpoch: epoch, expectedRevision: workspace.revision,
          projectId, title, tags, material: { browserCapture } };
        if (new TextEncoder().encode(JSON.stringify(input)).length > 128 * 1024) {
          setNotice('The capture and library details exceed 128 KiB. Shorten the tags or title before saving.');
          return;
        }
        void commitCapture(input);
      }} />}
    {mode !== 'browser' && preview?.purpose !== 'refresh' && <label>Save to<select disabled={blocked} value={destinationId ?? ''} onChange={event => chooseDestination(event.target.value || null)}>
      <option value="">Source library</option>
      {destinationId && !project && <option value={destinationId} disabled>Unavailable project</option>}
      {workspace.projects.filter(item => !item.archived).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>}
    {mode === 'article' && !preview && <form onSubmit={event => { event.preventDefault(); void startPreview('save'); }}>
      <label>Article address<input disabled={busy} placeholder="https://" value={address} onChange={event => setAddress(event.target.value)} /></label>
      <p className="web-capture-normalized">Address to send: <span className="preserve">{normalize(address) || 'Enter one public HTTPS address.'}</span></p>
      <p>Preview sends this address to the capture service, which contacts the publisher. Use a public HTTPS link. Remove private or signed parameters first.</p>
      <button className="primary" disabled={blocked || epoch === null} type="submit">Preview article</button>
    </form>}

    {mode === 'selection' && <form onSubmit={event => { event.preventDefault(); void submit(); }}>
      <p>Content did not retrieve this quote. Pasting contacts neither the publisher nor the extractor. Save only text you have permission to use.</p>
      <label>Page address<input disabled={busy} placeholder="https://" value={pasted.url} onChange={event => setPasted({ ...pasted, url: event.target.value })} /></label>
      <p className="web-capture-normalized">Address to record: <span className="preserve">{pastedUrl || 'Enter one public HTTPS address.'}</span></p>
      {pasted.url && !publicAddress(pastedUrl) && <p role="alert">{addressProblem(pasted.url)}</p>}
      <label>Permitted text<textarea disabled={busy} rows={8} value={pasted.text} onChange={event => setPasted({ ...pasted, text: event.target.value })} /></label>
      <p className="web-capture-normalized">Exact text retained: {pasted.text.length} characters. Maximum 48,000.</p>
      <div className="web-capture-fields">
        <label>Byline, optional<input disabled={busy} maxLength={500} value={pasted.byline} onChange={event => setPasted({ ...pasted, byline: event.target.value })} /></label>
        <label>Date, optional<input disabled={busy} maxLength={500} placeholder="As published, or leave blank" value={pasted.date} onChange={event => setPasted({ ...pasted, date: event.target.value })} /></label>
      </div>
    </form>}

    {preview && preview.value.status === 'pending' && <div className="web-capture-preview">
      <h3>{preview.purpose === 'refresh' ? 'Checking for updates' : 'Previewing the article'}</h3>
      <p>Retrieving the page. You can keep editing elsewhere while this runs. An unsaved preview expires, and cancelling it keeps no material.</p>
      <div className="button-row"><button disabled={busy} onClick={() => void discardPreview(preview.purpose === 'refresh' ? 'Update check cancelled. The saved revision is unchanged.' : 'Preview cancelled. Nothing was saved.', preview.id)}>{preview.purpose === 'refresh' ? 'Cancel check' : 'Cancel preview'}</button></div>
    </div>}

    {preview && preview.value.status === 'failed' && <div className="web-capture-preview">
      <h3>Preview not available</h3>
      <p>{failures[preview.value.error] ?? 'The preview did not complete. Try again, or paste a permitted selection.'}</p>
      <div className="button-row"><button onClick={pasteInstead}>Paste selection</button><button onClick={() => void discardPreview('', preview.id)}>Close preview</button></div>
    </div>}

    {preview && ready && <div className="web-capture-preview">
      <h3>{preview.purpose === 'refresh' ? `Compare with ${refreshSource?.title ?? 'the saved revision'}` : 'Preview'}</h3>
      <dl className="web-capture-meta">
        <dt>Publisher address</dt><dd className="preserve">{ready.finalUrl}</dd>
        {ready.finalUrl !== ready.requestedUrl && <><dt>Requested address</dt><dd className="preserve">{ready.requestedUrl}</dd></>}
        <dt>Reported title</dt><dd>{ready.title ?? unknown}</dd>
        <dt>Byline</dt><dd>{ready.byline ?? unknown}</dd>
        <dt>Publisher date</dt><dd>{ready.date ?? unknown}</dd>
        <dt>Content retrieved</dt><dd>{new Date(ready.retrievedAt).toLocaleString()} · extractor {ready.extractorVersion}</dd>
        <dt>Coverage</dt><dd>{ready.coverage === 'partial' ? 'Partial extraction' : 'Extracted article'}{ready.limitations ? ` · ${ready.limitations}` : ''}</dd>
        <dt>Preview expires</dt><dd>{new Date(ready.expiresAt).toLocaleString()}</dd>
      </dl>
      {ready.coverage === 'partial' && <p className="inline-note"><strong>Partial extraction.</strong> The extractor detected omitted or uncertain sections: {ready.limitations || 'no reason was reported'}. Review the text and accept the limits explicitly before saving.</p>}
      <textarea readOnly rows={10} aria-label="Extracted article text" className="web-capture-text" ref={textRef} value={ready.text} />
      <div className="button-row">
        <button disabled={blocked} onClick={() => pickSelection()}>Use my text selection</button>
        <button disabled={!selected || blocked} onClick={() => { setSelected(null); setNotice('The whole extracted text will be retained.'); }}>Use the whole text</button>
      </div>
      <label>Or choose one paragraph<select disabled={blocked} value={selectionKey} onChange={event => {
        if (event.target.value === 'whole') { setSelected(null); return; }
        const [start, end] = event.target.value.split(':').map(Number);
        if (start !== undefined && end !== undefined && Number.isFinite(start) && Number.isFinite(end) && end > start) setSelected({ start, end });
      }}>
        <option value="whole">Whole extracted text</option>
        {ready.passages.map((passage, index) => <option key={passage.id} value={`${passage.start}:${passage.end}`}>Paragraph {index + 1}: {clip(ready.text.slice(passage.start, passage.end), 60)}</option>)}
      </select></label>
      <p>{selected ? `Selected excerpt: ${selected.end - selected.start} of ${ready.text.length} characters, positions ${selected.start}–${selected.end}.` : 'Nothing is selected: the whole extracted text is retained.'}</p>
      {selected && <pre aria-label="Retained selection" className="web-capture-selection preserve">{ready.text.slice(selected.start, selected.end)}</pre>}

      {preview.purpose === 'save' ? <>
        <div className="web-capture-fields">
          <label>Library title<input disabled={blocked} maxLength={500} value={title} onChange={event => setTitle(event.target.value)} /></label>
          <label>Capture tags, separated by commas<input disabled={blocked} maxLength={1000} value={tags} onChange={event => setTags(event.target.value)} /></label>
        </div>
        <p>Save to {destination}</p>
        <p>Coverage label: {selected ? 'Selected excerpt' : ready.coverage === 'partial' ? 'Partial extraction' : 'Extracted article'}. Save only material you have permission to use.</p>
        {ready.coverage === 'partial' && <label className="check"><input checked={partialAccepted} disabled={blocked} type="checkbox" onChange={event => setPartialAccepted(event.target.checked)} />I accept that this extraction is explicitly partial and may omit sections</label>}
        {readyMatches.length > 0 && <div className="web-capture-matches">
          <h4>Existing captures of this address</h4>
          {readyMatches.map(match => <div className="web-capture-match" key={match.revision.id}>
            <div><strong>{match.revision.title}</strong><small>{methodLabel(match.revision)} · {destinationOf(match.revision)} · Saved {new Date(match.revision.web?.savedAt ?? match.revision.createdAt).toLocaleString()}</small></div>
            <button disabled={blocked} onClick={() => open.current(match.revision.sourceId)}>{match.exact ? 'Open matching capture' : 'Open existing edition'}</button>
          </div>)}
          <p>{readyMatches.some(match => match.exact) ? 'A saved capture of this address already has identical text.' : 'The saved text for this address differs, so this would be a separate edition of the page.'} Distinct excerpts may coexist.</p>
          {otherEdition && <label className="check"><input checked={separate} disabled={blocked} type="checkbox" onChange={event => setSeparate(event.target.checked)} />Save this as a separate capture of a changed edition</label>}
        </div>}
        <div className="button-row">
          <button className="primary" disabled={blocked || partialBlocked || (otherEdition && !separate) || !title.trim()} onClick={() => void submit()}>{selected ? 'Save selection' : 'Save extracted text'}</button>
          <button disabled={busy} onClick={() => void discardPreview('Preview discarded. Nothing was saved.', preview.id)}>Discard preview</button>
        </div>
      </> : <div className="web-capture-compare">
        <h4>Compared with the saved revision</h4>
        {!compare && <p role="alert">The selected source or its revision changed. Keep the saved version and check again.</p>}
        {compare?.unchanged && <p>No changes. The text, attribution, location and coverage match the saved revision.</p>}
        {compare && !compare.unchanged && <>
          <p>Text, attribution, coverage or location differs from the saved revision. Nothing changes until you adopt the update.</p>
          {compare.changes.length > 0 && <><h4>Changed attribution, address and coverage</h4><ul>{compare.changes.map(([label, before, after]) => <li key={label}><strong>{label}</strong>: {before} → {after}</li>)}</ul></>}
          {compare.added.length > 0 && <><h4>Added paragraphs</h4>{compare.added.map((value, index) => <p key={`added-${index}`}><strong>Added</strong> {value}</p>)}</>}
          {compare.removed.length > 0 && <><h4>Removed paragraphs</h4>{compare.removed.map((value, index) => <p key={`removed-${index}`}><strong>Removed</strong> {value}</p>)}</>}
          <p>Affected projects: {workspace.projects.filter(item => item.sourceIds.includes(refreshSource?.sourceId ?? '')).map(item => item.name).join(', ') || 'no linked projects yet'}.</p>
        </>}
        {capturedEdition && <p className="inline-note">This source was saved from a selected excerpt. Choose a new passage to keep.</p>}
        {ready.coverage === 'partial' && <label className="check"><input checked={partialAccepted} disabled={blocked} type="checkbox" onChange={event => setPartialAccepted(event.target.checked)} />I accept that this extraction is explicitly partial and may omit sections</label>}
        <div className="button-row">
          <button disabled={busy} onClick={() => void discardPreview('Kept the saved version. No revision was created.', preview.id)}>Keep saved version</button>
          <button className="primary" disabled={!compare || compare.unchanged || blocked || partialBlocked || (capturedEdition && !selected)} onClick={() => void submit()}>Adopt update</button>
        </div>
      </div>}
    </div>}

    {mode === 'selection' && !preview && <div className="web-capture-pasted">
      <div className="web-capture-fields">
        <label>Library title<input disabled={busy} maxLength={500} value={title} onChange={event => setTitle(event.target.value)} /></label>
        <label>Capture tags, separated by commas<input disabled={busy} maxLength={1000} value={tags} onChange={event => setTags(event.target.value)} /></label>
      </div>
      <p>Destination: <strong>{destination}</strong>. The result is labelled <strong>Pasted selection</strong> and records when you saved it.</p>
      {pastedMatches.length > 0 && <div className="web-capture-matches">
        <h4>Existing captures of this address</h4>
        {pastedMatches.map(match => <div className="web-capture-match" key={match.revision.id}>
          <div><strong>{match.revision.title}</strong><small>{methodLabel(match.revision)} · {destinationOf(match.revision)} · Saved {new Date(match.revision.web?.savedAt ?? match.revision.createdAt).toLocaleString()}</small></div>
          <button disabled={busy} onClick={() => open.current(match.revision.sourceId)}>{match.exact ? 'Open matching capture' : 'Open existing edition'}</button>
        </div>)}
        {pastedEdition && <label className="check"><input checked={separate} disabled={busy} type="checkbox" onChange={event => setSeparate(event.target.checked)} />Save this as a separate capture of a changed edition</label>}
      </div>}
      <div className="button-row">
        <button className="primary" disabled={blocked || !title.trim() || !pasted.text.trim() || !publicAddress(pastedUrl) || (pastedEdition && !separate)} onClick={() => void submit()}>Save pasted selection</button>
        <button disabled={busy} onClick={() => { setPasted(blankPaste); setNotice('Pasted text cleared. Nothing was saved.'); }}>Clear pasted text</button>
      </div>
    </div>}

    {mode === 'article' && staleCurrent && <div className="web-capture-refresh">
      <h3>Check for updates</h3>
      <p>This revision is not the current head of its source, so there is nothing to compare. Open the current revision first.</p>
      <button onClick={() => open.current(staleCurrent.sourceId)}>Open current revision</button>
    </div>}

    {mode === 'article' && refreshSource && !preview && <div className="web-capture-refresh">
      <h3>Check for updates</h3>
      <p>Checking sends {savedWeb?.method === 'retrieved' && savedWeb.requestedUrl} to the capture service again. It will contact the publisher.</p>
      <button disabled={blocked || epoch === null} onClick={() => void startPreview('refresh')}>Check for updates</button>
    </div>}

    {mode === 'article' && pastedAddress && sourceHead && <div className="web-capture-refresh">
      <h3>Check for updates</h3>
      <p>You supplied this selection. Content cannot establish what the publisher served, so it cannot be checked for changes. You can start a separate article preview of the same address without changing this capture.</p>
      <button disabled={busy} onClick={() => { setAddress(pastedAddress); setNotice('Previewing a separate article capture of this address.'); }}>Preview this address as an article</button>
    </div>}

    </>}
    {!!recent.length && !projectId && <details className="web-capture-recent">
      <summary>Recent captures</summary>
      <p>Check a save you could not confirm. Times are when Content saved the capture, not what the publisher reported. Opening a capture never contacts the publisher.</p>
      {recent.length === 0 ? <p>No saved web captures yet. A reference link is not a capture.</p> : recent.map(revision => <div className="web-capture-capture-row" key={revision.id}>
        <div><strong>{revision.title}</strong><small>{methodLabel(revision)} · {destinationOf(revision)} · Saved {new Date(revision.web?.savedAt ?? revision.createdAt).toLocaleString()}</small></div>
        <button onClick={() => open.current(revision.sourceId)}>Open</button>
      </div>)}
    </details>}
  </section>;
}
