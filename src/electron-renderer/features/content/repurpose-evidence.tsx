import type { RepurposeAttempt, RepurposeOrigin, RepurposeSet, Workspace } from '../../../shared/schemas/content';
import type { EvidenceItem, EvidenceOption } from './repurpose-model';
import {
  adaptationsFor,
  adaptationStatus,
  evidenceOptions,
  rangeSummary,
  rangeValid,
  revisionLimitation,
  savedOffset,
  selectedPassages,
  sourceParent,
} from './repurpose-model';
import { WebAttribution } from './web-evidence';

export function OriginEvidence({ workspace, origin, nested = false }: { workspace: Workspace; origin: RepurposeOrigin; nested?: boolean }) {
  if (origin.kind === 'source') {
    const saved = workspace.sourceRevisions.find((r) => r.id === origin.revisionId);
    if (!saved) return null;
    const parent = sourceParent(saved, origin.range);
    return (
      <div className="repurpose-evidence">
        {!nested && <h3>{saved.title}</h3>}
        {saved.web ? <WebAttribution revision={saved} /> : <p>{saved.reference}</p>}
        <p>Saved {new Date(saved.createdAt).toLocaleString()}</p>
        {parent && (
          <p>
            {saved.provenance ? 'Idea snapshot' : 'Research excerpt'} · original source revision{' '}
            {parent.revisionId}
            {parent.offsets && (
              <>
                {' '}
                · offsets {parent.offsets.start}–{parent.offsets.end} (end excluded)
              </>
            )}
          </p>
        )}
        {saved.imported && (
          <p>
            {saved.imported.coverage} · {saved.imported.origin} · {saved.imported.limitations}
          </p>
        )}
        {selectedPassages(saved, origin.range).map((p) => (
          <details key={p.id}>
            <summary>
              {p.label} · {p.start}–{p.end}
            </summary>
            <p className="preserve">{p.text}</p>
          </details>
        ))}
      </div>
    );
  }
  const saved = workspace.pieceRevisions.find((r) => r.id === origin.revisionId);
  const projectId = workspace.pieces.find((p) => p.id === origin.pieceId)?.projectId;
  const linked = workspace.projects.find((p) => p.id === projectId)?.sourceIds ?? [];
  const publication =
    origin.kind === 'publication' ? workspace.publications.find((p) => p.id === origin.publicationId) : null;
  return (
    <>
      {publication && (
        <p>
          Published {publication.publishedAt} · {publication.reference}
        </p>
      )}
      <h3>Sources behind this version</h3>
      {!saved?.context.sourceRevisionIds.length && <p>No sources were linked to this revision.</p>}
      {saved?.context.sourceRevisionIds.map((id) => {
        const previous = workspace.sourceRevisions.find((r) => r.id === id);
        if (!previous) return null;
        const head = workspace.sources.find((s) => s.id === previous.sourceId)?.revisionId;
        const current = workspace.sourceRevisions.find((r) => r.id === head);
        const removed = !linked.includes(previous.sourceId);
        return (
          <details key={id}>
            <summary>
              {previous.title} · {removed ? 'Unlinked' : head === id ? 'Current' : 'Updated'}
            </summary>
            <p className="preserve">{previous.text}</p>
            {!removed && current && head !== id && (
              <>
                <strong>Current version</strong>
                <p className="preserve">{current.text}</p>
              </>
            )}
          </details>
        );
      })}
    </>
  );
}

export function DirectAdaptations({
  workspace,
  origin,
  onOpen,
}: {
  workspace: Workspace;
  origin: RepurposeOrigin;
  onOpen: (setId: string) => void;
}) {
  const items = adaptationsFor(workspace, origin);
  if (!items.length) return null;
  return (
    <section aria-label="Adaptations of this version">
      <h3>Adaptations of this version</h3>
      {items.map((item) => (
        <button key={item.id} onClick={() => onOpen(item.id)}>
          {item.value.name} · {item.value.body.channel === 'x' ? 'X' : 'LinkedIn'} ·{' '}
          {adaptationStatus(workspace, item)}
        </button>
      ))}
    </section>
  );
}

// The immutable selection behind one set. Ranges and limitations stay visible so the
// creator can recognize exactly what a suggestion was allowed to use.
export function EvidenceList({
  workspace,
  evidence,
  heading,
}: {
  workspace: Workspace;
  evidence: NonNullable<RepurposeSet['assistance']>['evidence'];
  heading: string;
}) {
  return (
    <div className="repurpose-evidence">
      <h3>{heading}</h3>
      {evidence.length === 0 && <p>No sources are part of this selection.</p>}
      {evidence.map((item) => {
        const revision = workspace.sourceRevisions.find(
          (r) => r.id === item.revisionId && r.sourceId === item.sourceId,
        );
        if (!revision)
          return (
            <p role="alert" key={item.revisionId}>
              A selected source revision is no longer available.
            </p>
          );
        const excerpt = item.range ? revision.text.slice(item.range.start, item.range.end) : revision.text;
        return (
          <details key={item.revisionId} open={!!item.range}>
            <summary>
              {revision.title} · {item.range ? rangeSummary(item.range, 'source') : 'Whole source'}
            </summary>
            <p>
              {rangeSummary(item.range, 'source')} · revision {revision.id.slice(0, 8)} · {revision.kind}
            </p>
            <OriginEvidence nested workspace={workspace} origin={{ kind: 'source', ...item }} />
            {item.range && (
              <p className="inline-note">
                Only this excerpt was available to the assisted draft. Omitted text stays out of generation and
                review.
              </p>
            )}
            <p className="preserve">{excerpt}</p>
            {revisionLimitation(revision) && (
              <p className="inline-note">Limitations: {revisionLimitation(revision)}</p>
            )}
          </details>
        );
      })}
    </div>
  );
}

export function EvidencePicker({
  workspace,
  projectId,
  origin,
  evidence,
  onChange,
}: {
  workspace: Workspace;
  projectId: string;
  origin: RepurposeOrigin;
  evidence: EvidenceItem[];
  onChange: (evidence: EvidenceItem[]) => void;
}) {
  const options = evidenceOptions(workspace, projectId, origin);
  const toggle = (option: EvidenceOption, checked: boolean) => {
    if (option.pinned) return;
    onChange(
      checked
        ? [...evidence, { sourceId: option.sourceId, revisionId: option.revisionId, range: null }]
        : evidence.filter((item) => item.revisionId !== option.revisionId),
    );
  };
  const setRange = (option: EvidenceOption, range: EvidenceItem['range']) => {
    onChange(
      evidence.map((item) =>
        item.revisionId === option.revisionId
          ? { sourceId: item.sourceId, revisionId: item.revisionId, range }
          : item,
      ),
    );
  };
  return (
    <div className="repurpose-evidence-picker">
      {options.length === 0 && (
        <p>
          This project has no current sources. Add one in Project Sources and try again, or write the draft
          yourself.
        </p>
      )}
      {evidence
        .filter((item) => !options.some((option) => option.revisionId === item.revisionId))
        .map((item) => (
          <button key={item.revisionId} onClick={() => onChange(evidence.filter((entry) => entry !== item))}>
            Remove outdated selection · {workspace.sourceRevisions.find((r) => r.id === item.revisionId)?.title}
          </button>
        ))}
      {options.map((option) => {
        const item = evidence.find((entry) => entry.revisionId === option.revisionId);
        const excerpt = item?.range ? option.text.slice(item.range.start, item.range.end) : null;
        return (
          <div className="repurpose-evidence-row" key={option.key}>
            <label className="check">
              <input
                type="checkbox"
                disabled={(!option.available && !item) || option.pinned}
                checked={!!item}
                onChange={(event) => toggle(option, event.target.checked)}
              />
              {option.title}
              {option.pinned
                ? ' · Starting selection'
                : option.context
                  ? ' · Behind the original'
                  : ' · Project source'}
              {!option.available ? ' · Unavailable' : ''}
            </label>
            <small>{option.detail}</small>
            {option.note && <p className="inline-note">{option.note}</p>}
            {option.limitation && <p className="inline-note">Limitations: {option.limitation}</p>}
            {item && (
              <details open={!!item.range}>
                <summary>{item.range ? rangeSummary(item.range, 'source') : 'Whole source'}</summary>
                <label>
                  {option.pinned ? 'Exact selected text' : 'Select an excerpt, or keep the whole source'}
                  <textarea
                    className="preserve"
                    readOnly
                    rows={6}
                    value={option.pinned ? (excerpt ?? option.text) : option.text}
                    onSelect={(event) => {
                      if (option.pinned) return;
                      const input = event.currentTarget;
                      if (input.selectionEnd <= input.selectionStart) return;
                      const range = {
                        segment: 0,
                        start: savedOffset(option.text, input.selectionStart),
                        end: savedOffset(option.text, input.selectionEnd),
                      };
                      if (rangeValid(option.text, range)) setRange(option, range);
                    }}
                  />
                </label>
                {item.range && excerpt && (
                  <p className="repurpose-selection">
                    <strong>{rangeSummary(item.range, 'source')}</strong>
                    <span className="preserve">{excerpt}</span>
                  </p>
                )}
                <OriginEvidence nested workspace={workspace} origin={{ kind: 'source', ...item }} />
                {!option.pinned && (
                  <button className="text-button" onClick={() => setRange(option, null)}>
                    Use the whole source
                  </button>
                )}
              </details>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function ReviewedSupport({ workspace, attempt }: { workspace: Workspace; attempt: RepurposeAttempt }) {
  if (!attempt.support?.length) return null;
  return (
    <details>
      <summary>Passages cited by the automated check</summary>
      {attempt.support.map(({ revisionId, start, end }) => {
        const revision = workspace.sourceRevisions.find((item) => item.id === revisionId);
        return (
          revision && (
            <div key={revisionId + ':' + start}>
              <strong>
                {revision.title} · {start}–{end}
              </strong>
              <p className="preserve">{revision.text.slice(start, end)}</p>
            </div>
          )
        );
      })}
    </details>
  );
}
