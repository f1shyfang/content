import type { Body } from '../../../shared/schemas/content';
import type { TargetChannel, Treatment } from './repurpose-model';
import {
  bodyBlockers,
  bodyWarnings,
  directionLimit,
  length,
  nameLimit,
  segmentLimit,
  segmentMaximum,
  treatmentCopy,
  treatmentOrder,
} from './repurpose-model';

export function BodyEditor({ body, onChange }: { body: Body; onChange: (body: Body) => void }) {
  const move = (index: number, offset: number) => {
    const target = index + offset;
    const segments = [...body.segments];
    const item = segments[index];
    const other = segments[target];
    if (item === undefined || other === undefined) return;
    segments[index] = other;
    segments[target] = item;
    onChange({ ...body, segments });
  };
  return (
    <>
      {body.segments.map((segment, index) => (
        <div className="segment" key={index}>
          <div className="segment-heading">
            <strong>{body.channel === 'x' ? `Post ${index + 1}` : 'Draft'}</strong>
            <span>
              {length(segment)} / {segmentLimit(body.channel)}
            </span>
          </div>
          <textarea
            aria-label={body.channel === 'x' ? `X segment ${index + 1}` : 'LinkedIn draft'}
            rows={body.channel === 'x' ? 5 : 12}
            value={segment}
            onChange={(event) =>
              onChange({
                ...body,
                segments: body.segments.map((item, position) => (position === index ? event.target.value : item)),
              })
            }
          />
          {body.channel === 'x' && (
            <div className="button-row">
              <button
                aria-label={`Move post ${index + 1} up`}
                disabled={index === 0}
                onClick={() => move(index, -1)}
              >
                Move up
              </button>
              <button
                aria-label={`Move post ${index + 1} down`}
                disabled={index === body.segments.length - 1}
                onClick={() => move(index, 1)}
              >
                Move down
              </button>
              <button
                disabled={body.segments.length === 1}
                onClick={() =>
                  onChange({ ...body, segments: body.segments.filter((_, position) => position !== index) })
                }
              >
                Remove
              </button>
            </div>
          )}
        </div>
      ))}
      {body.channel === 'x' && (
        <button
          disabled={body.segments.length >= segmentMaximum}
          onClick={() => onChange({ ...body, segments: [...body.segments, ''] })}
        >
          Add segment
        </button>
      )}
      {bodyBlockers(body).map((item) => (
        <p role="alert" key={item}>
          {item}
        </p>
      ))}
      {bodyWarnings(body).map((item) => (
        <p className="inline-note" key={item}>
          {item}
        </p>
      ))}
    </>
  );
}
export function ValueFields({
  target,
  body,
  name,
  treatment,
  direction,
  withBody = true,
  fixed = false,
  onChange,
}: {
  target: TargetChannel;
  body: Body;
  name: string;
  treatment: Treatment;
  direction: string;
  withBody?: boolean;
  fixed?: boolean;
  onChange: (next: {
    target?: TargetChannel;
    body?: Body;
    name?: string;
    treatment?: Treatment;
    direction?: string;
  }) => void;
}) {
  return (
    <>
      <label>
        Output name
        <input maxLength={nameLimit} value={name} onChange={(event) => onChange({ name: event.target.value })} />
      </label>
      <label>
        Treatment
        <select
          disabled={fixed}
          value={treatment}
          onChange={(event) => onChange({ treatment: event.target.value as Treatment })}
        >
          {treatmentOrder.map((item) => (
            <option key={item} value={item}>
              {treatmentCopy[item].label}
            </option>
          ))}
        </select>
      </label>
      <p>{treatmentCopy[treatment].instruction}</p>
      <label>
        Channel
        <select
          disabled={fixed}
          value={target}
          onChange={(event) => onChange({ target: event.target.value === 'x' ? 'x' : 'linkedin' })}
        >
          <option value="linkedin">LinkedIn post</option>
          <option value="x">X thread</option>
        </select>
      </label>
      <label>
        Direction for this output
        <textarea
          rows={3}
          maxLength={directionLimit}
          disabled={fixed}
          value={direction}
          onChange={(event) => onChange({ direction: event.target.value })}
        />
      </label>
      {withBody && <BodyEditor body={body} onChange={(next) => onChange({ body: next })} />}
    </>
  );
}
// A started assisted set fixes its channel, treatment and direction. Only the name and
// the saved wording stay editable.
