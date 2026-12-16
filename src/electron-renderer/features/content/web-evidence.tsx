import { useState } from 'react';
import type { Workspace } from '../../../shared/schemas/content';

type Revision = Workspace['sourceRevisions'][number];
type Web = NonNullable<Revision['web']>;

function stamp(value: string | null | undefined): string | null {
  if (!value) return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at.toLocaleString();
}

function methodLabel(w: Web): string {
  if (w.method === 'pasted') return 'Pasted selection';
  if (w.method === 'browser') return 'Browser selection';
  return w.coverage === 'partial' ? 'Partial extraction' : 'Extracted article';
}

export function WebAttribution({ revision }: { revision: Revision }) {
  const w = revision.web;
  if (!w) return null;
  const capturedAt = w.method === 'browser' ? stamp(w.capturedAt) : null;
  return <div className="web-attribution">
    <strong>{methodLabel(w)}{w.method === 'retrieved' && w.selection && ' · Selected excerpt'}</strong>
    <p>{w.finalUrl}</p>
    <p>{w.title || 'Title unknown'} · {w.byline || 'Byline unknown'} · Publication date {w.date || 'unknown'}</p>
    {w.method === 'pasted' && <p>You supplied this text and attribution. Content did not retrieve it.</p>}
    {w.method === 'browser' && <p>Browser selection. You supplied this text and the page address, and Content did not retrieve the page.
      {capturedAt ? ` The browser reported ${capturedAt}.` : ' The browser reported no capture time.'}</p>}
    {w.method === 'retrieved' && <>
      <p>Retrieved {new Date(w.retrievedAt).toLocaleString()} · {w.extractorVersion}</p>
      {w.requestedUrl !== w.finalUrl && <p>Requested {w.requestedUrl}</p>}
      {w.limitations && <p>{w.limitations}</p>}
      {w.selection && <p>Selection {w.selection.start} to {w.selection.end} in the original preview. Only the excerpt was saved.</p>}
    </>}
    <p>Saved {new Date(w.savedAt).toLocaleString()}</p>
  </div>;
}

export function WebEvidence({ revision }: { revision: Revision }) {
  const [query, setQuery] = useState('');
  if (!revision.web) return null;
  const matches = revision.web.passages.filter(p =>
    revision.text.slice(p.start, p.end).toLowerCase().includes(query.toLowerCase()));
  return <section>
    <WebAttribution revision={revision} />
    <label>Find a passage<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
    {!matches.length && <p>No matching passages.</p>}
    {matches.map(p => <details className="history-row" key={p.id}>
      <summary>Passage {p.ordinal + 1}</summary><p className="preserve">{revision.text.slice(p.start, p.end)}</p>
    </details>)}
  </section>;
}

export function reviewPassages(revision: Revision) {
  return revision.imported?.passages ?? revision.web?.passages.map(p => ({
    id: p.id, text: revision.text.slice(p.start, p.end), startSeconds: null, page: null, speaker: '', uncertain: false
  })) ?? [];
}
