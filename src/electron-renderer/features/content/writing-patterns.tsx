import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type {
  PatternExcerpt,
  PatternFinding,
  PatternOption,
  PatternSource,
  Workspace,
  WritingAnalysis,
  WritingPatterns as PatternResult,
  WritingPreference,
} from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';
import './writing-patterns.css';

type Channel = 'linkedin' | 'x';
type Project = Workspace['projects'][number];
type Range = { side: 'before' | 'after'; segment: number; start: number; end: number };

export type PatternFormRequest = {
  channel: Channel;
  instruction: string;
  category: WritingPreference['category'];
  source: PatternSource;
};

type Props = {
  workspace: Workspace;
  project: Project;
  api: ContentApi;
  session: Session;
  readOnly: boolean;
  renderForm: (request: PatternFormRequest, done: (message: string) => void) => ReactNode;
};

const categories: Record<WritingPreference['category'], string> = {
  opening: 'Opening',
  structure: 'Structure',
  language: 'Language',
  formatting: 'Formatting',
  ending: 'Ending',
  words: 'Words to avoid',
};
const channelLabels: Record<Channel, string> = { linkedin: 'LinkedIn', x: 'X' };
const exampleLimit = 10;

function accountEpoch(session: Session): number {
  return session.accountEpoch ?? 0;
}

function keyOf(option: PatternOption): string {
  return `${option.proposalId ?? 'approval'}:${option.revisionId}`;
}

function trimText(value: string, max: number): string {
  const text = value.replace(/\s+/gu, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// Textareas expose normalized LF offsets. Translate them back to the
// original UTF-16 text before Main verifies and clips the exclusion.
function savedOffset(text: string, offset: number) {
  let position = 0;
  for (let i = 0; i < offset && position < text.length; i++) {
    if (text[position] === '\r' && text[position + 1] === '\n') position++;
    position++;
  }
  return position;
}

function PassagePicker({side, segment, label, text, exclude}: {
  side: Range['side']; segment: number; label: string; text: string; exclude: (range: Range) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [hint, setHint] = useState('');
  return <div>
    <label>{label}<textarea ref={field} readOnly rows={4} value={text} /></label>
    <button type="button" onClick={() => {
      const input = field.current;
      if (!input || input.selectionStart === input.selectionEnd) {
        setHint('Select the passage in the box above first.');
        input?.focus();
        return;
      }
      setHint('');
      exclude({side, segment, start: savedOffset(text, input.selectionStart), end: savedOffset(text, input.selectionEnd)});
    }}>Exclude selected passage</button>
    {hint && <p role="status">{hint}</p>}
  </div>;
}

function reason(code: string): string {
  if (code === 'CONFLICT') return 'The selected writing changed. Review the selection and find patterns again.';
  if (code === 'NOT_FOUND') return 'This analysis is no longer available. Find patterns again.';
  if (code === 'BUSY') return 'Two analyses are already running. Wait for one to finish.';
  if (code === 'LIMIT_EXCEEDED') return 'This selection is too large. Select shorter examples.';
  if (code === 'FORBIDDEN') return 'Writing memory is not available for this account on this build.';
  if (code === 'INVALID_INPUT') return 'Review the selected examples and try again.';
  return 'The analysis could not be completed. Nothing was saved; try again.';
}

function sideText(option: PatternOption, side: Range['side']): string[] {
  return side === 'before' ? option.before ?? [] : option.after;
}

/** Exact evidence text for the stored range, or an empty string when stale. */
function rangeText(option: PatternOption, range: Range): string {
  return (sideText(option, range.side)[range.segment] ?? '').slice(range.start, range.end);
}

function Finding({
  finding,
  total,
  kind,
  index,
  workspace,
  readOnly,
  onSave,
  onDismiss,
}: {
  finding: PatternFinding;
  total: number;
  kind: 'local' | 'ai';
  index: number;
  workspace: Workspace;
  readOnly: boolean;
  onSave: () => void;
  onDismiss: () => void;
}) {
  const [reviewed, setReviewed] = useState(false);
  const name = (pieceId: string) =>
    workspace.pieces.find(item => item.id === pieceId)?.name ?? 'Selected piece';
  return (
    <li className="writing-pattern-finding">
      <p className="writing-pattern-meta">
        <strong>{categories[finding.category]}</strong>
        {' · '}
        {kind === 'ai' ? 'Suggested by AI · interpretive · review the support' : 'Local finding'}
      </p>
      <p className="writing-instruction">{finding.instruction}</p>
      <p className="writing-pattern-meta">
        Supported by {finding.support.length} of {total} selected pieces
        {finding.contrary === null ? ' · contrary examples not assessed' : finding.contrary.length > 0 ? ` · ${finding.contrary.length} contrary` : ' · no contrary examples'}
      </p>
      <details className="writing-pattern-evidence" onToggle={event => { if (event.currentTarget.open) setReviewed(true); }}>
        <summary>View examples</summary>
        <p className="writing-pattern-meta">Supporting passages, exactly as saved</p>
        <ul>
          {finding.support.map((item, position) => (
            <li key={`${item.pieceId}:${position}`}>
              <p className="writing-pattern-meta">{name(item.pieceId)}</p>
              {item.before !== null && item.before !== '' && (
                <>
                  <p className="writing-pattern-meta">Before</p>
                  <p className="preserve writing-example">{item.before}</p>
                </>
              )}
              {item.after !== '' && (
                <>
                  <p className="writing-pattern-meta">After</p>
                  <p className="preserve writing-example">{item.after}</p>
                </>
              )}
            </li>
          ))}
        </ul>
        {finding.contrary && finding.contrary.length > 0 && (
          <>
            <p className="writing-pattern-meta">Contrary examples</p>
            <ul>
              {finding.contrary.map((item, position) => (
                <li key={`contrary:${item.pieceId}:${position}`}>
                  <p className="writing-pattern-meta">{name(item.pieceId)}</p>
                  {item.before && <p className="preserve writing-example">{item.before}</p>}
                  <p className="preserve writing-example">{item.after}</p>
                </li>
              ))}
            </ul>
          </>
        )}
      </details>
      <div className="button-row">
        <button type="button" disabled={readOnly || !reviewed} onClick={onSave}>Edit and save</button>
        <button type="button" onClick={onDismiss}>Dismiss</button>
      </div>
      {readOnly && <p className="writing-pattern-meta">Account writing memory is not enabled on this build.</p>}
      <p className="writing-pattern-meta">Suggestion {index + 1}. View examples to unlock editing.</p>
    </li>
  );
}

export function WritingPatterns({ workspace, project, api, session, readOnly, renderForm }: Props) {
  const epoch = accountEpoch(session);
  const [channel, setChannel] = useState<Channel>(project.preferredFormat ?? 'linkedin');
  const [options, setOptions] = useState<PatternOption[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [ranges, setRanges] = useState<Record<string, Range[]>>({});
  const [confirmed, setConfirmed] = useState(false);
  const [result, setResult] = useState<PatternResult | null>(null);
  const [analysisId, setAnalysisId] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<WritingAnalysis | null>(null);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [consent, setConsent] = useState(false);
  const [form, setForm] = useState<PatternFormRequest | null>(null);
  const [notice, setNotice] = useState('');
  const [alert, setAlert] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef<{ id: string; projectId: string; epoch: number } | null>(null);
  const generation = useRef(0);
  const heading = useId();
  const exclusionsHelp = useId();


  const clear = (message: string) => {
    generation.current++;
    const prior = active.current;
    active.current = null;
    if (prior) void api.discardWritingAnalysis({
      expectedAccountEpoch: prior.epoch, projectId: prior.projectId, analysisId: prior.id,
    });
    setConfirmed(false);
    setResult(null);
    setAnalysis(null);
    setAnalysisId(null);
    setDismissed([]);
    setConsent(false);
    setForm(null);
    setAlert('');
    setNotice(message);
    setBusy(false);
    setLoading(false);
  };

  const revision = useRef(workspace.revision);
  useEffect(() => {
    if (revision.current === workspace.revision) return;
    revision.current = workspace.revision;
    clear(active.current ? 'The workspace changed. Review the examples again.' : '');
    setOptions(null);
    setSelected([]);
    setRanges({});
  }, [workspace.revision]);

  useEffect(() => () => {
    generation.current++;
    const prior = active.current;
    active.current = null;
    if (prior) void api.discardWritingAnalysis({
      expectedAccountEpoch: prior.epoch, projectId: prior.projectId, analysisId: prior.id,
    });
  }, [api]);

  const pending = analysis?.status === 'pending';
  useEffect(() => {
    if (!analysisId || pending) return;
    const timer = setTimeout(() => clear('This analysis expired. Compare the examples again.'), 600000);
    return () => clearTimeout(timer);
  }, [analysisId, pending]);

  useEffect(() => {
    if (!analysis || analysis.status !== 'pending' || !analysisId) return;
    const timer = setTimeout(() => {
      api.getWritingAnalysis({ expectedAccountEpoch: epoch, projectId: project.id, analysisId })
        .then(result => {
          if (active.current?.id !== analysisId) return;
          if (result.ok) {
            setAnalysis(result.value);
            return;
          }
          setAnalysis({ status: 'failed' });
          setAlert(reason(result.error.code));
        })
        .catch(() => {
          if (active.current?.id !== analysisId) return;
          setAnalysis({ status: 'failed' });
          setAlert('The AI suggestion status is unavailable.');
        });
    }, 2000);
    return () => clearTimeout(timer);
  }, [analysis, analysisId, api, epoch, project.id]);

  const load = () => {
    if (loading) return;
    clear('');
    const version = generation.current;
    setLoading(true);
    setAlert('');
    setNotice('');
    setOptions(null);
    setSelected([]);
    setRanges({});

    api.listWritingExamples({ expectedAccountEpoch: epoch, projectId: project.id, channel })
      .then(response => {
        if (generation.current !== version) return;
        if (!response.ok) {
          setOptions(null);
          setAlert(reason(response.error.code));
          return;
        }
        setOptions(response.value);
        setSelected([]);
        setRanges({});
        setConfirmed(false);
        if (!response.value.length) setNotice('No approved writing or accepted edits are eligible for this channel yet.');
      })
      .catch(() => {
        if (generation.current !== version) return;
        setOptions(null);
        setAlert('Examples are unavailable. Try again.');
      })
      .finally(() => { if (generation.current === version) setLoading(false); });
  };

  const chosen = (options ?? []).filter(option => selected.includes(keyOf(option)));
  const toggle = (option: PatternOption) => {
    clear('');
    const key = keyOf(option);
    if (selected.includes(key)) {
      setSelected(selected.filter(item => item !== key));
      setRanges(previous => {
        const next = { ...previous };
        delete next[key];
        return next;
      });
      return;
    }
    // One example per piece: choosing a different revision of the same piece
    // replaces the earlier choice instead of inflating the support count.
    const samePiece = (options ?? []).filter(item => item.pieceId === option.pieceId && item !== option).map(keyOf);
    setSelected([...selected.filter(item => !samePiece.includes(item)), key]);
  };

  const addRange = (option: PatternOption, range: Range) => {
    clear('');
    const key = keyOf(option);
    const existing = ranges[key] ?? [];
    if (existing.length >= 64 || existing.some(item => item.side === range.side && item.segment === range.segment && item.start < range.end && range.start < item.end)) {
      setAlert('Choose a separate passage. You can exclude up to 64 passages per piece.');
      return;
    }
    setRanges(previous => {
      return { ...previous, [key]: [...existing, range].sort((left, right) => left.side.localeCompare(right.side) || left.segment - right.segment || left.start - right.start) };
    });
    setAlert('');
  };

  const removeRange = (option: PatternOption, range: Range) => {
    clear('');
    const key = keyOf(option);
    setRanges(previous => ({
      ...previous,
      [key]: (previous[key] ?? []).filter(item => !(item.side === range.side && item.segment === range.segment && item.start === range.start && item.end === range.end)),
    }));
  };

  const find = () => {
    if (busy) return;
    if (chosen.length < 2) {
      setAlert('Select at least two distinct pieces.');
      return;
    }
    if (chosen.length > exampleLimit) {
      setAlert(`Select ${exampleLimit} pieces or fewer.`);
      return;
    }
    if (!confirmed) {
      setAlert('Confirm that the selected examples represent the voice you want.');
      return;
    }
    clear('');
    setConfirmed(true);
    const version = generation.current;
    const id = crypto.randomUUID();
    active.current = { id, projectId: project.id, epoch };
    setBusy(true);
    setAlert('');
    setNotice('');
    api.findWritingPatterns({
      expectedAccountEpoch: epoch,
      projectId: project.id,
      expectedRevision: workspace.revision,
      channel,
      confirmed: true,
      analysisId: id,
      examples: chosen.map(option => ({
        pieceId: option.pieceId,
        revisionId: option.revisionId,
        proposalId: option.proposalId,
        approvalId: option.approvalId,
        exclusions: ranges[keyOf(option)] ?? [],
      })),
    }).then(response => {
      if (generation.current !== version) return;
      if (!response.ok) {
        setAlert(reason(response.error.code));
        return;
      }
      setResult(response.value);
      setAnalysisId(id);
      setAnalysis(null);
      setDismissed([]);
      setConsent(false);
      active.current = { id, projectId: project.id, epoch };
      setNotice(response.value.findings.length
        ? 'Local comparisons complete. Review each suggestion before saving.'
        : 'No repeated style choice was found locally. You can still add a preference manually or ask for AI suggestions.');
    }).catch(() => { if (generation.current === version) setAlert('The local comparison could not run. Nothing was saved.'); })
      .finally(() => { if (generation.current === version) setBusy(false); });
  };

  const startAi = () => {
    if (busy || !analysisId) return;
    if (!consent) {
      setAlert('Review the exact excerpts and confirm before sending them.');
      return;
    }
    setBusy(true);
    setAlert('');
    const version = generation.current;
    api.startWritingAnalysis({ expectedAccountEpoch: epoch, projectId: project.id, analysisId, consent: true })
      .then(response => {
        if (generation.current !== version) return;
        if (!response.ok) {
          if (response.error.code === 'TIMEOUT' || response.error.code === 'UNAVAILABLE') {
            setAnalysis({status: 'pending'});
          } else setAlert(reason(response.error.code));
          return;
        }
        setAnalysis(response.value);
      })
      .catch(() => { if (generation.current === version) setAnalysis({status: 'pending'}); })
      .finally(() => { if (generation.current === version) setBusy(false); });
  };

  const cancelAi = () => clear('Analysis cancelled. Nothing was saved.');

  const openForm = (finding: PatternFinding, kind: 'local' | 'ai', index: number) => {
    if (!analysisId) return;
    setForm({ channel, instruction: finding.instruction, category: finding.category, source: { analysisId, kind, index } });
    setAlert('');
    setNotice('');
  };

  const findings = (result?.findings ?? [])
    .map((finding, index) => ({ finding, kind: 'local' as const, index }))
    .filter(item => !dismissed.includes(`local:${item.index}`)).slice(0, analysis?.status === 'ready' ? 5 - analysis.findings.filter((_, i) => !dismissed.includes(`ai:${i}`)).length : 5);
  const aiFindings = (analysis?.status === 'ready' ? analysis.findings : [])
    .map((finding, index) => ({ finding, kind: 'ai' as const, index }))
    .filter(item => !dismissed.includes(`ai:${item.index}`));
  const excerpts: PatternExcerpt[] = result?.excerpts ?? [];
  const approvedOptions = (options ?? []).filter(option => option.approvalId !== null);
  const editOptions = (options ?? []).filter(option => option.proposalId !== null);
  const ordered = [...approvedOptions, ...editOptions];

  return <details className="writing-patterns" aria-labelledby={heading} onToggle={event => {
    if (event.target === event.currentTarget && !event.currentTarget.open) clear('');
  }}>
    <summary>Find patterns</summary>
    <div className="writing-patterns-body">
      <h3 id={heading}>Find patterns in this project</h3>
      <p className="writing-patterns-lede">
        Compares the currently approved revision of each piece and accepted edits in {project.name}. Only saved writing is
        read. Publication alone never makes a piece eligible, and nothing is remembered until you save a preference.
      </p>
      {readOnly && <p className="writing-patterns-note">Account writing memory is not enabled on this build, so saving a discovered preference is unavailable.</p>}
      <div className="writing-patterns-toolbar">
        <label>Channel
          <select value={channel} disabled={busy || loading}
            onChange={event => {
              setChannel(event.target.value === 'x' ? 'x' : 'linkedin');
              setOptions(null);
              setSelected([]);
              clear('');
            }}>
            <option value="linkedin">LinkedIn</option>
            <option value="x">X</option>
          </select>
        </label>
        <button type="button" disabled={busy || loading} onClick={load}>{loading ? 'Reading examples' : 'Show eligible writing'}</button>
      </div>
      {alert && <p role="alert">{alert}</p>}
      {notice && <p role="status">{notice}</p>}
      {options !== null && (
        <fieldset className="writing-patterns-examples" disabled={busy}>
          <legend>Select two to ten distinct pieces</legend>
          {options.length === 0
            ? <p>No approved writing or accepted edits are eligible for {channelLabels[channel]} in this project.</p>
            : <ul>
              {ordered.map((option, position) => {
                const key = keyOf(option);
                const checked = selected.includes(key);
                return <li key={key} className={checked ? 'selected' : ''}>
                  {position === 0 && approvedOptions.length > 0 && <p className="writing-pattern-group">Approved drafts</p>}
                  {position === approvedOptions.length && editOptions.length > 0 && <p className="writing-pattern-group">Accepted edits</p>}
                  <label className="check">
                    <input type="checkbox" checked={checked} disabled={!checked && chosen.length >= exampleLimit && !chosen.some(item => item.pieceId === option.pieceId)} onChange={() => toggle(option)} />
                    <span>{option.name}</span>
                  </label>
                  <p className="writing-pattern-meta">
                    {option.approvalId ? 'Approved draft' : 'Accepted edit'}
                    {' · '}{new Date(option.createdAt).toLocaleString()}
                  </p>
                  {checked && <div className="writing-patterns-capture">
                    {(['before', 'after'] as const).map(side => {
                      const segments = sideText(option, side);
                      if (!segments.length) return null;
                      const label = side === 'before' ? 'Assistant proposed' : option.before ? 'Creator accepted' : 'Approved writing';
                      return segments.map((text, segment) => <PassagePicker key={side + segment} side={side}
                        label={segments.length > 1 ? label + ' · post ' + (segment + 1) : label}
                        segment={segment} text={text} exclude={range => addRange(option, range)} />);
                    })}
                    <div className="button-row">
                      <button type="button" disabled={loading} onClick={() => { clear(''); setRanges(previous => ({ ...previous, [key]: [] })); }}>Clear exclusions</button>
                    </div>
                  </div>}
                  {(ranges[key] ?? []).length > 0 && <div className="writing-patterns-exclusions">
                    <p className="writing-pattern-meta">Excluded from analysis</p>
                    <ul>
                      {(ranges[key] ?? []).map(range => <li key={`${range.side}:${range.segment}:${range.start}:${range.end}`}>
                        <span className="writing-pattern-meta">{range.side === 'before' ? 'Assistant proposed' : option.before ? 'Creator accepted' : 'Approved writing'}</span>
                        <span className="preserve writing-example">{trimText(rangeText(option, range), 120) || 'Selected range'}</span>
                        <button type="button" onClick={() => removeRange(option, range)}>Include again</button>
                      </li>)}
                    </ul>
                  </div>}
                </li>;
              })}
            </ul>}
          <p id={exclusionsHelp} className="writing-pattern-meta">
            Select a passage on either side, then choose Exclude selected passage. Exclude quotations and collaborators’ words. Excluded text is not
            compared or sent. Exclude material you did not write and anything of uncertain origin. Local edit checks skip segments with exclusions.
          </p>
        </fieldset>
      )}
      {options !== null && options.length > 0 && (
        <div className="writing-patterns-actions">
          <label className="check">
            <input type="checkbox" checked={confirmed} disabled={busy} onChange={event => { if (!event.target.checked) clear(''); else setConfirmed(true); }} />
            <span>These examples represent the voice I want</span>
          </label>
          <button type="button" className="primary" disabled={busy || chosen.length < 2 || !confirmed} onClick={find}>
            {busy ? 'Comparing' : `Find patterns · ${chosen.length} selected`}
          </button>
        </div>
      )}
      {result && <section className="writing-patterns-result" aria-label="Local findings">
        <h4>Local findings</h4>
        {result.findings.length === 0
          ? <p>No repeated style choice met the evidence rule. A style suggestion needs at least two supporting pieces and more support than contrary examples.</p>
          : <ul className="writing-patterns-list">
            {findings.map(item => <Finding total={chosen.length} key={`${analysisId}:local:${item.index}`} finding={item.finding} kind="local" index={item.index}
              workspace={workspace} readOnly={readOnly}
              onSave={() => openForm(item.finding, 'local', item.index)}
              onDismiss={() => { setForm(null); setDismissed([...dismissed, `local:${item.index}`]); }} />)}
          </ul>}
        <h4>Optional AI suggestions</h4>
        {result.aiBlocked === 'limit' && <p role="status">The selected excerpts are larger than the 24 KiB analysis limit. Exclude more text or analyse fewer pieces. Local findings and manual entry stay available.</p>}
        {result.aiBlocked === 'unsafe' && <p role="status">The selected excerpts still contain a link, an email address or a control character. Exclude that text before sending anything. Local findings and manual entry stay available.</p>}
        {!session.account?.aiAvailable && <p>AI suggestions are unavailable. Local comparisons still work.</p>}
        {session.account?.aiAvailable && result.aiBlocked === null && !analysis && <>
          <p className="writing-patterns-lede">
            Only the excerpts below and temporary labels go to the writing provider. Remove private details before sending. The provider may retain sent text. Cancelling cannot recall it.
          </p>
          <details className="writing-patterns-excerpts">
            <summary>Review the exact outgoing excerpts · {excerpts.length}</summary>
            <p className="writing-pattern-meta">
              Each excerpt is an exact saved passage. Labels are opaque references that exist only for this analysis.
            </p>
            <ol>
              {excerpts.map(item => <li key={item.label}>
                <p className="writing-pattern-meta">{item.side === 'before' ? 'Proposed' : 'Accepted'}</p>
                <p className="preserve writing-example">{item.text}</p>
              </li>)}
            </ol>
          <label className="check">
            <input type="checkbox" checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)} />
            <span>I reviewed these exact excerpts and agree to send them for a style suggestion</span>
          </label>
          <div className="button-row">
            <button type="button" disabled={busy || !consent} onClick={startAi}>Suggest style preferences with AI</button>
          </div>
          </details>
        </>}
        {analysis?.status === 'pending' && <div className="writing-patterns-pending">
          <p role="status">Checking with the writing provider. This takes up to 30 seconds.</p>
          <button type="button" disabled={busy} onClick={cancelAi}>Cancel analysis</button>
        </div>}
        {analysis?.status === 'failed' && <p role="status">No AI suggestions were returned. Local findings and manual entry are unaffected.</p>}
        {aiFindings.length > 0 && <ul className="writing-patterns-list">
          {aiFindings.map(item => <Finding total={chosen.length} key={`${analysisId}:ai:${item.index}`} finding={item.finding} kind="ai" index={item.index}
            workspace={workspace} readOnly={readOnly}
            onSave={() => openForm(item.finding, 'ai', item.index)}
            onDismiss={() => { setForm(null); setDismissed([...dismissed, `ai:${item.index}`]); }} />)}
        </ul>}
        {analysis?.status === 'ready' && aiFindings.length === 0 && <p role="status">The provider returned no verifiable style suggestion. Local findings and manual entry are unaffected.</p>}
        <p className="writing-pattern-meta">Dismissal applies to this analysis only; a later explicit scan may find the same pattern again.</p>
      </section>}
      {form && renderForm(form, message => {
        if (message) clear(message);
        setForm(null);
        if (message) setNotice(message);
      })}
    </div>
  </details>;
}
