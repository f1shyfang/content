import { useCallback, useRef, useState } from 'react';
import type { CopyInput, CopyReceipt } from '../../../shared/schemas/content';
import type { Outcome } from './session-outcome';

type Feedback = { message: string; excluded: number };
export function copyFeedback(result: Outcome<CopyReceipt>): Feedback {
  if (result.kind !== 'acknowledged') {
    return { message: result.kind === 'unknown'
      ? 'Copy outcome unknown. Check your clipboard before trying again.'
      : result.message, excluded: 0 };
  }
  const { count, excluded, outcome } = result.receipt;
  const copied = `Copied ${count} piece${count === 1 ? '' : 's'}.`;
  const messages = {
    empty: 'Nothing eligible to copy.',
    cancelled: 'Copy cancelled.',
    copied,
    historyUnconfirmed: `${copied} Copy history could not be confirmed. Check the clipboard before copying again.`
  };
  return { message: messages[outcome], excluded: excluded.length };
}

// One synchronous guard per workspace, even when several studios and Ready stay mounted.
export function useCopyDelivery(dispatch: (input: CopyInput) => Promise<Outcome<CopyReceipt>>) {
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<(Feedback & { key: string }) | null>(null);
  const operation = useRef<object | null>(null);
  const visible = useRef<object | null>(null);
  const clearNotice = useCallback(() => {
    visible.current = null;
    setNotice(null);
  }, []);
  const reset = useCallback(() => {
    operation.current = null;
    setPending(false);
    clearNotice();
  }, [clearNotice]);
  const start = async (input: CopyInput, onConflict?: () => void, revisionId?: string) => {
    if (operation.current) return;
    const token = {};
    operation.current = visible.current = token;
    const key = copyKey(input, revisionId);
    setNotice({ key, message: 'Copying...', excluded: 0 });
    setPending(true);
    try {
      const result = await dispatch(input);
      if (operation.current !== token) return;
      if (result.kind === 'conflict') onConflict?.();
      if (visible.current === token) setNotice({ key, ...copyFeedback(result) });
    } finally {
      if (operation.current === token) {
        operation.current = null;
        setPending(false);
      }
    }
  };
  return { pending, notice, start, clearNotice, reset };
}

function copyKey(input: CopyInput, revisionId?: string) {
  return input.projectId ? `project:${input.projectId}` : `piece:${input.pieceId}:${revisionId}`;
}

type Props = { session: { copy: ReturnType<typeof useCopyDelivery>; blocked: boolean } } & (
  | { pieceId: string; revisionId: string }
  | { selector: CopyInput | null; projectId: string; onConflict: () => void }
);

export function CopyButton(props: Props) {
  const { copy, blocked } = props.session;
  const project = 'selector' in props;
  const input = project ? props.selector : { projectId: null, pieceId: props.pieceId };
  const key = project ? `project:${props.projectId}` : `piece:${props.pieceId}:${props.revisionId}`;
  const feedback = copy.notice?.key === key ? copy.notice : null;
  return <>
    <button className={project ? '' : 'primary'} disabled={copy.pending || blocked || !input}
      onClick={() => { if (input) void copy.start(input, project ? props.onConflict : undefined, project ? undefined : props.revisionId); }}>{project ? 'Copy approved' : 'Copy'}</button>
    <span role="status">{feedback && <><span>{feedback.message}</span>{feedback.excluded > 0 && <span> {feedback.excluded} excluded.</span>}</>}</span>
  </>;
}
