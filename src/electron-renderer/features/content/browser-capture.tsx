import { useEffect, useId, useRef, useState } from 'react';
import type { Workspace } from '../../../shared/schemas/content';
import type { KeyboardEvent } from 'react';
import { parseBrowserCapture, publicAddress } from '../../../shared/schemas/content';

type Capture = NonNullable<ReturnType<typeof parseBrowserCapture>>;

type BrowserCaptureSave = {
  browserCapture: Capture;
  title: string;
  tags: string[];
  projectId: string | null;
};

type BrowserCaptureProps = {
  projects: readonly { id: string; name: string }[];
  defaultProjectId: string | null;
  heads: Workspace['sourceRevisions'];
  onOpen: (id: string) => void;
  busy: boolean;
  onSave: (capture: BrowserCaptureSave) => void;
  onCancel: () => void;
  onManual: () => void;
};

const titleLimit = 500;
const tagLimit = 20;
const tagLengthLimit = 500;

function parseTags(value: string): string[] {
  const tags: string[] = [];
  for (const part of value.split(',')) {
    const tag = part.trim();
    if (tag && !tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

function reportedTime(value: string | null | undefined): string | null {
  if (!value) return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at.toLocaleString();
}

export function BrowserCapture({ projects, defaultProjectId, heads, onOpen, busy, onSave, onCancel, onManual }: BrowserCaptureProps) {
  const headingBase = useId();
  const pasteId = useId();
  const pasteHintId = useId();
  const reviewHeadingId = useId();
  const titleId = useId();
  const tagsId = useId();
  const destinationId = useId();
  const pasteRef = useRef<HTMLTextAreaElement>(null);
  const reviewRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const tagsRef = useRef<HTMLInputElement>(null);
  const [separate, setSeparate] = useState(false);
  const [raw, setRaw] = useState('');
  const [capture, setCapture] = useState<Capture | null>(null);
  const [title, setTitle] = useState('');
  const [tags, setTags] = useState('');
  const [projectId, setProjectId] = useState<string | null>(defaultProjectId ?? null);
  const [error, setError] = useState('');
  const blocked = busy;

  useEffect(() => {
    if (capture) reviewRef.current?.focus();
    else pasteRef.current?.focus();
  }, [capture]);

  function cancel() {
    if (blocked) return;
    onCancel();
  }
  function dismissWithEscape(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape' || event.target instanceof HTMLSelectElement) return;
    event.preventDefault();
    cancel();
  }
  function review() {
    if (!raw.trim()) {
      setError('Paste the browser capture text before reviewing it.');
      pasteRef.current?.focus();
      return;
    }
    const parsed = parseBrowserCapture(raw);
    if (!parsed) {
      setError('This is not a readable browser capture. It may be malformed, incomplete, over 96 KiB or from an unsupported version. Nothing was saved. You can enter a manual selection instead.');
      pasteRef.current?.focus();
      return;
    }
    const address = normalizedAddress(parsed.url);
    if (!address || !publicAddress(address)) {
      setError('This address is unavailable for capture. Enter a public HTTPS address manually.');
      pasteRef.current?.focus();
      return;
    }
    setError('');
    setSeparate(false);
    setCapture(parsed);
    setTitle(parsed.title ?? '');
    setTags('');
    setProjectId(defaultProjectId ?? null);
  }
  function back() {
    setCapture(null);
    setError('');
  }
  function confirm() {
    if (!capture || blocked || unavailable || (matches.length && !separate)) return;
    const libraryTitle = title.trim();
    if (!libraryTitle) {
      setError('Enter a library title before saving.');
      titleRef.current?.focus();
      return;
    }
    if (libraryTitle.length > titleLimit) {
      setError(`Keep the library title within ${titleLimit} characters.`);
      titleRef.current?.focus();
      return;
    }
    const selected = parseTags(tags);
    if (selected.length > tagLimit) {
      setError(`Use at most ${tagLimit} tags.`);
      tagsRef.current?.focus();
      return;
    }
    if (selected.some(tag => tag.length > tagLengthLimit)) {
      setError(`Keep every tag within ${tagLengthLimit} characters.`);
      tagsRef.current?.focus();
      return;
    }
    setError('');
    onSave({ browserCapture: capture, title: libraryTitle, tags: selected, projectId });
  }

  const manual = <button type="button" disabled={blocked} className="text-button" onClick={onManual}>Enter a manual selection instead</button>;
  const cancelButton = <button type="button" disabled={blocked} className="text-button" onClick={cancel}>Cancel</button>;
  const capturedAt = capture ? reportedTime(capture.capturedAt) : null;
  const unavailable = projectId !== null && !projects.some(project => project.id === projectId);
  const matches = capture ? heads.filter(item => item.web?.finalUrl === normalizedAddress(capture.url)) : [];

  if (!capture) return <section className="content-panel" aria-labelledby={`${headingBase}-paste`} onKeyDown={dismissWithEscape}>
    <h3 id={`${headingBase}-paste`}>Paste browser capture</h3>
    <p id={pasteHintId}>Choose Copy capture in the extension, then paste below. Clipboard history may retain your selection.</p>
    <label htmlFor={pasteId}>Browser capture text
      <textarea id={pasteId} ref={pasteRef} value={raw} aria-describedby={pasteHintId} rows={5} spellCheck={false}
        onChange={event => { setRaw(event.target.value); setError(''); }} />
    </label>
    <div className="button-row">
      <button className="primary" onClick={review} disabled={blocked}>Review capture</button>
      {manual}
      {cancelButton}
    </div>
    <p>{blocked ? 'Working. The form is unavailable until the previous save resolves.' : 'Review the address and selection before saving.'}</p>
    {error && <p role="alert">{error}</p>}
  </section>;

  return <section className="content-panel" ref={reviewRef} tabIndex={-1} aria-labelledby={reviewHeadingId} onKeyDown={dismissWithEscape}>
    <h3 id={reviewHeadingId}>Review browser selection</h3>
    <p className="inline-note">Content did not retrieve this page. Anyone can create a capture, so check the address and quote.</p>
    <div className="web-attribution">
      <p>Address: <span>{normalizedAddress(capture.url)}</span></p>
      <p>{capture.title ? `Page title: ${capture.title}` : 'Page title unknown'}</p>
      <p>{capturedAt ? `Browser capture time: ${capturedAt}` : 'The browser reported no capture time'}. Content records the save time when you save.</p>
      <p>Byline and publication date are unknown for a browser capture.</p>
    </div>
    <h3>Selected text</h3>
    <pre className="preserve web-capture-selection" tabIndex={0}>{capture.text}</pre>

    <label htmlFor={titleId}>Library title
      <input id={titleId} ref={titleRef} disabled={blocked} value={title} maxLength={titleLimit} onChange={event => { setTitle(event.target.value); setError(''); }} />
    </label>
    <label htmlFor={tagsId}>Tags
      <input id={tagsId} ref={tagsRef} disabled={blocked} value={tags} placeholder="Separate tags with commas" onChange={event => { setTags(event.target.value); setError(''); }} />
    </label>
    <label htmlFor={destinationId}>Destination
      <select id={destinationId} value={projectId ?? ''} disabled={blocked} onChange={event => setProjectId(event.target.value || null)}>
        <option value="">Source library</option>
        {unavailable && <option value={projectId ?? ''} disabled>Unavailable project</option>}
        {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
      </select>
    </label>
    {unavailable && <p role="alert">Choose an available destination before saving.</p>}
    {matches.length > 0 && <div className="web-capture-matches">
      {matches.map(item => <p key={item.id}>{item.text === capture.text ? 'Same selection' : 'Same address'} · {item.title}
        <button disabled={blocked} onClick={() => onOpen(item.sourceId)}>Open existing source</button></p>)}
      <label className="check"><input type="checkbox" checked={separate} disabled={blocked}
        onChange={event => setSeparate(event.target.checked)} />Save as a separate capture</label>
    </div>}
    <p className="inline-note">Save only material you may use.</p>
    <div className="button-row">
      <button className="primary" onClick={confirm} disabled={blocked || unavailable || (matches.length > 0 && !separate)}>{blocked ? 'Saving' : 'Save browser selection'}</button>
      <button type="button" onClick={back} disabled={blocked}>Back to paste</button>
      {cancelButton}
    </div>
    {error && <p role="alert">{error}</p>}

    {manual}
  </section>;
}

function normalizedAddress(url: string): string | null {
  try {
    return new URL(url).href;
  } catch {
    return null;
  }
}
