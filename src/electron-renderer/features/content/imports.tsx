import { useEffect, useRef, useState } from 'react';
import type { ImportFormat, Workspace } from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';
import { matchesUploadPrefix } from './model';

type Source = Workspace['sources'][number];
type Revision = Workspace['sourceRevisions'][number];
const formats = ['txt', 'docx', 'pdf', 'mp3', 'm4a', 'wav', 'mp4', 'mov'] as const;
const errors: Record<string, string> = { unsupported:'This format is not supported. Choose a listed format.', unreadable:'The file could not be read. Check the file and try again.', protected:'The file is protected. Choose an unprotected copy.', limit:'This file exceeds a processing limit. Choose a smaller file.', language:'Only English is supported. Choose English material.', noText:'No usable text was found. Scanned or image-only documents are not supported.', noSpeech:'No usable speech was found.', noAudio:'No usable audio was found in this video.', provider:'Processing is unavailable. Retry later.', interrupted:'Processing was interrupted. Retry when ready.' };
function encode(bytes: Uint8Array) { let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary); }
function formatOf(name: string): ImportFormat | undefined { const ext = name.split('.').pop()?.toLowerCase(); return formats.find(value => value === ext); }

export function ImportPanel({ workspace, api, session, projectId }: { workspace: Workspace; api: ContentApi; session: Session; projectId: string | null }) {
 const [file, setFile] = useState<File | null>(null); const [title, setTitle] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
 const destination = projectId ? workspace.projects.find(p => p.id === projectId)?.name ?? 'Project' : 'Source library';
 const upload = async (selected: File, id: string, offset: number) => {
  const bytes = new Uint8Array(await selected.arrayBuffer());
  for (let start = offset; start < bytes.length; start += 49152) {
   const result = await session.mutate(expectedRevision => api.uploadImportChunk({ expectedRevision, importId:id, offset:start, base64:encode(bytes.subarray(start, start + 49152)) }));
   if (!result) { setNotice('Upload outcome is unknown or failed. Check the saved attempt before continuing.'); return; }
  }
  const result = await session.mutate(expectedRevision => api.processImport({ expectedRevision, importId:id }));
  setNotice(result ? 'Original uploaded. Processing has started.' : 'Original uploaded. Check the attempt before starting processing again.');
 };
 const start = async () => {
  if (!file) return; const format = formatOf(file.name);
  if (!format || file.size === 0 || file.size > 1048576 || file.name.length > 255 || !title.trim()) { setNotice('Choose a supported non-empty file up to 1 MiB and enter a title.'); return; }
  setBusy(true); setNotice('Uploading original.'); const id = crypto.randomUUID(); const capturedProjectId = projectId;
  try { const result = await session.mutate(expectedRevision => api.beginImport({ expectedRevision, importId:id, projectId:capturedProjectId, title:title.trim(), filename:file.name, format, byteLength:file.size })); if (result) await upload(file, id, 0); else setNotice('Import was not acknowledged. Check the saved attempts before starting another.'); } catch { setNotice('Upload could not continue. Check the saved attempt before retrying.'); } finally { setBusy(false); }
 };
 const attempts = workspace.sources.filter(source => source.import && source.import.destinationProjectId === projectId);
 return <section className="content-panel import-panel"><h2>Import a source</h2><p>Destination: {destination}. One file per import. English only. TXT, DOCX, selectable-text PDF, MP3, M4A, WAV, MP4 and MOV. Maximum 1 MiB per file, 60 seconds per recording, 100 PDF pages and 48,000 extracted characters. The workspace has a 4 MiB aggregate limit.</p><p>Recordings must use MP3, PCM WAV, or AAC audio in M4A, MP4, or MOV. A supported extension can still contain an unsupported codec. Video transcription covers spoken audio only. Scenes, diagrams and on-screen text are not analysed. Scanned and image-only PDFs are not supported.</p><div className="import-fields"><label>Choose a file<input type="file" accept=".txt,.docx,.pdf,.mp3,.m4a,.wav,.mp4,.mov" onChange={event => { const chosen = event.target.files?.[0] ?? null; setFile(chosen); setTitle(chosen?.name.replace(/\.[^.]+$/, '') ?? ''); }} /></label><label>Title<input value={title} maxLength={500} onChange={event => setTitle(event.target.value)} /></label><button disabled={!file || busy} onClick={() => void start()}>Import to {destination}</button></div><p role="status">{notice}</p>
 {attempts.map(source => { const imp = source.import!; return <div className="history-row" key={source.id}><strong>{imp.title}</strong><p>{imp.stage === 'upload' ? 'Uploading original' : imp.stage === 'transcription' ? 'Transcription' : 'Extraction'}: {imp.status}. Original {imp.retained ? 'retained' : 'not yet fully retained'}.</p>{imp.error && <p>{errors[imp.error] ?? 'Processing did not complete. Check the original and retry.'}</p>}{imp.status === 'uploading' && <><p>To continue an interrupted upload, select the same file. The saved portion must match.</p><input aria-label={`Resume ${imp.title}`} type="file" onChange={event => { const selected = event.target.files?.[0]; if (!selected) return; void (async () => { const bytes = new Uint8Array(await selected.arrayBuffer()); const saved = atob(imp.base64); if (selected.name !== imp.filename || bytes.length !== imp.byteLength || !matchesUploadPrefix(bytes, saved)) { setNotice('The selected file does not match the saved upload.'); return; } setBusy(true); try { await upload(selected, source.id, saved.length); } finally { setBusy(false); } })(); }} /></>}{imp.status === 'queued' && <button onClick={() => void session.mutate(expectedRevision => api.processImport({ expectedRevision, importId:source.id }))}>Start processing</button>}{['failed','interrupted','processing','cancelled'].includes(imp.status) && imp.retained && <><p>Retrying supersedes the previous attempt. An active attempt in this session cannot be retried until it stops. If an attempt belongs to another session, restart that session cautiously before retrying.</p><button onClick={() => void session.mutate(expectedRevision => api.retryImport({ expectedRevision, importId:source.id }))}>Retry processing</button></>}{['uploading','queued','processing','failed','interrupted'].includes(imp.status) && <button onClick={() => void session.mutate(expectedRevision => api.cancelImport({ expectedRevision, importId:source.id }))}>Cancel attempt</button>}{imp.retained && !source.revisionId && <OriginalControls key={`${source.id}:${session.accountEpoch}`} source={source} api={api} session={session} />}<details><summary>Attempt history</summary>{imp.attempts.map(attempt => <p key={attempt.id}>{new Date(attempt.createdAt).toLocaleString()} · {attempt.status}{attempt.error ? ` · ${errors[attempt.error] ?? attempt.error}` : ''}</p>)}</details>{['completed','partial'].includes(imp.status) && <p>Open this source from the library or project sources.</p>}</div>; })}</section>;
}

function OriginalControls({ source, api, session, audio }: { source: Source; api: ContentApi; session: Session; audio?: React.RefObject<HTMLAudioElement | null> }) {
 const imp = source.import; const [url, setUrl] = useState(''); const [notice, setNotice] = useState(''); const [savingOriginal, setSavingOriginal] = useState(false); const alive = useRef(true); const ownAudio = useRef<HTMLAudioElement>(null); const media = audio ?? ownAudio;
 useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
 useEffect(() => { const element = media.current; return () => { if (element) { element.pause(); element.removeAttribute('src'); element.load(); } }; }, [media, url]);
 useEffect(() => {
  let active = true; let objectUrl = ''; setUrl('');
  if (!imp?.retained || !['mp3','m4a','wav','mp4','mov'].includes(imp.format)) return;
  void (async () => {
   try {
    const chunks: ArrayBuffer[] = []; let offset = 0; let total = 0; let digest = ''; let mime = '';
    do {
     const result = await api.readImportAudioChunk({ sourceId:source.id, offset });
     if (!result.ok) throw new Error();
     const value = result.value;
     if (!offset) { total = value.totalBytes; digest = value.sha256; mime = value.mime; }
     if (value.totalBytes !== total || value.sha256 !== digest || value.mime !== mime || total > 1048576) throw new Error();
     const bytes = Uint8Array.from(atob(value.base64), char => char.charCodeAt(0));
     if (!bytes.length || offset + bytes.length > total) throw new Error();
     chunks.push(Uint8Array.from(bytes).buffer); offset += bytes.length;
    } while (offset < total);
    const content = new Blob(chunks, { type:mime });
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await content.arrayBuffer()))].map(byte => byte.toString(16).padStart(2, '0')).join('');
    if (hash !== digest) throw new Error();
    if (active) { objectUrl = URL.createObjectURL(content); setUrl(objectUrl); }
   } catch { if (active) setNotice('Original audio is unavailable.'); }
  })();
  return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
 }, [api, source.id, imp?.retained, imp?.format, session.accountEpoch]);
 const saveOriginal = async () => {
  const exportId = crypto.randomUUID(); setSavingOriginal(true); setNotice('Opening save dialog.');
  let result: Awaited<ReturnType<ContentApi['getExportStatus']>> | null = null;
  try { result = await api.saveOriginal({ sourceId:source.id, exportId }); } catch { result = null; }
  while (alive.current && (!result || (result.ok && result.value.status === 'pending') || (!result.ok && ['TIMEOUT','UNAVAILABLE','INTERNAL','STORE_UNAVAILABLE','BUSY'].includes(result.error.code)))) {
   setNotice('Confirming save status...'); await new Promise(resolve => setTimeout(resolve, 1000));
   try { result = await api.getExportStatus({ exportId }); } catch { result = null; }
  }
  if (!alive.current) return;
  setSavingOriginal(false);
  if (!result || !result.ok) { setNotice('Save outcome is unknown. Check the destination before trying again.'); return; }
  setNotice(result.value.status === 'completed' ? (result.value.receipt.cancelled ? 'Save cancelled.' : 'Original saved.') : 'Save could not be confirmed. Check the destination before trying again.');
 };
 return <>{url && <audio ref={media} controls src={url}>Audio playback is unavailable.</audio>}<button disabled={savingOriginal} onClick={() => void saveOriginal()}>Save original file</button><p role="status">{notice}</p></>;
}

export function ImportedSourceInspector({ source, revision, workspace, api, session, onExcerpt }: { source: Source; revision: Revision; workspace: Workspace; api: ContentApi; session: Session; onExcerpt?: (text: string, reference: string) => void }) {
 const imp = source.import; const imported = revision.imported; const audio = useRef<HTMLAudioElement>(null); const [query, setQuery] = useState('');
 if (!imported) return null;
 const candidate = imp ? workspace.sourceRevisions.find(item => item.id === imp.candidateRevisionId) : undefined;
 let original = source, originalRevision = revision;
 const visited = new Set<string>();
 while (!original.import && originalRevision.provenance && !visited.has(original.id)) {
  visited.add(original.id);
  const parent = workspace.sources.find(item => item.id === originalRevision.provenance?.sourceId);
  const parentRevision = workspace.sourceRevisions.find(item => item.id === originalRevision.provenance?.sourceRevisionId && item.sourceId === parent?.id);
  if (!parent || !parentRevision) break;
  original = parent; originalRevision = parentRevision;
 }
 return <div className="import-inspector"><h3>Imported material</h3><p>{imported.origin === 'automatic' ? 'Automatically generated' : 'Creator corrected'} · {imported.coverage} coverage. {imported.limitations}</p><p>Passage timing is approximate. Check wording against the original; spoken claims are not independently verified.</p>{original.import ? <OriginalControls key={`${original.id}:${session.accountEpoch}`} source={original} api={api} session={session} audio={audio} /> : <p>The original file is unavailable. The saved passage snapshot remains available.</p>}<label>Search passages<input value={query} onChange={event => setQuery(event.target.value)} /></label>{imported.passages.map(passage => <div key={`${source.id}:${passage.id}`} hidden={!`${passage.text} ${passage.speaker}`.toLowerCase().includes(query.toLowerCase())}><PassageEditor passage={passage} sourceId={source.id} api={api} session={session} seek={seconds => { if (audio.current) { audio.current.currentTime = seconds; void audio.current.play().catch(() => {}); } }} onExcerpt={onExcerpt} /></div>)}{imp && <button onClick={() => void session.mutate(expectedRevision => api.reprocessImport({ expectedRevision, importId:source.id }))}>Reprocess original</button>}{candidate && <div><h4>Candidate result</h4><p>Compare this result with the current corrected text before adopting it. Adoption creates a changed source context and affected work needs review.</p><strong>Current</strong><p className="preserve">{revision.text}</p><strong>Candidate</strong><p className="preserve">{candidate.text}</p><p>{candidate.imported?.coverage} coverage. {candidate.imported?.limitations}</p><button onClick={() => void session.mutate(expectedRevision => api.adoptImportResult({ expectedRevision, importId:source.id, candidateRevisionId:candidate.id, expectedSourceRevisionId:revision.id }))}>Adopt candidate</button></div>}</div>;
}
function PassageEditor({ passage, sourceId, api, session, seek, onExcerpt }: { passage: NonNullable<Revision['imported']>['passages'][number]; sourceId: string; api: ContentApi; session: Session; seek: (seconds: number) => void; onExcerpt?: ((text: string, reference: string) => void) | undefined }) {
 const fields = { text:passage.text, speaker:passage.speaker, uncertain:passage.uncertain };
 const [draft, setDraft] = useState(fields); const [base, setBase] = useState(fields); const [notice, setNotice] = useState('');
 const same = (a: typeof fields, b: typeof fields) => a.text === b.text && a.speaker === b.speaker && a.uncertain === b.uncertain;
 useEffect(() => {
  const incoming = { text:passage.text, speaker:passage.speaker, uncertain:passage.uncertain };
  if (same(draft, base) || same(draft, incoming)) { setDraft(incoming); setBase(incoming); setNotice(''); }
 }, [passage.text, passage.speaker, passage.uncertain]);
 const save = () => {
  if (!same(base, fields)) { setBase(fields); setNotice('This passage changed elsewhere. Your draft is retained. Review it and save again to replace the newer version.'); return; }
  void session.mutate(expectedRevision => api.correctImportPassage({ expectedRevision, sourceId, passageId:passage.id, ...draft })).then(result => { if (result) { setBase(draft); setNotice('Correction saved.'); } });
 };
 return <div className="history-row">{passage.startSeconds !== null && <button onClick={() => seek(passage.startSeconds!)}>{Math.floor(passage.startSeconds / 60)}:{String(Math.floor(passage.startSeconds % 60)).padStart(2, '0')}</button>}{passage.page !== null && <span>Page {passage.page}</span>}<label>Passage<textarea aria-label="Passage" value={draft.text} onChange={event => setDraft({ ...draft, text:event.target.value })} /></label><label>Speaker<input value={draft.speaker} onChange={event => setDraft({ ...draft, speaker:event.target.value })} /></label><label className="check"><input type="checkbox" checked={draft.uncertain} onChange={event => setDraft({ ...draft, uncertain:event.target.checked })} />Unclear or uncertain attribution</label><button onClick={save}>Save correction</button><p role="status">{notice}</p>{onExcerpt && <button onClick={() => onExcerpt(passage.text, [passage.startSeconds !== null ? `At ${passage.startSeconds}s` : '', passage.page !== null ? `Page ${passage.page}` : '', passage.speaker, passage.uncertain ? 'Uncertain' : ''].filter(Boolean).join(' · '))}>Use as brief excerpt</button>}</div>;
}
