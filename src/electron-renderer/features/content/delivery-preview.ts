import type { CopyInput } from '../../../shared/schemas/content';
import type { ContentApi } from './session';

type Selection = Extract<Awaited<ReturnType<ContentApi['getDelivery']>>, { ok: true }>['value'];
type State = { phase: 'pending' | 'stale' | 'failed' } | { phase: 'loaded'; selection: Selection };
export type Request = { sequence: number; projectId: string; accountEpoch: number };
export type Preview = Request & State;

export function resolvePreview(current: Preview | null, request: Request, selection?: Selection): Preview | null {
  if (!current || current.phase !== 'pending' || current.sequence !== request.sequence ||
      current.projectId !== request.projectId || current.accountEpoch !== request.accountEpoch) return current;
  if (!selection) return { ...request, phase: 'failed' };
  if (selection.accountEpoch !== request.accountEpoch) return { ...request, phase: 'stale' };
  return { ...request, phase: 'loaded', selection };
}

type View =
  | { phase: 'direct'; input: CopyInput }
  | { phase: 'ready'; input: CopyInput; selection: Selection }
  | { phase: 'pending' | 'stale' | 'failed'; input: null };

export function previewView(preview: Preview | null, projectId: string, epoch: number | null, revision: number): View {
  if (epoch === null) return { phase: 'stale', input: null };
  if (!preview) return { phase: 'direct', input: { projectId, pieceId: null } };
  if (preview.projectId !== projectId || preview.accountEpoch !== epoch) return { phase: 'stale', input: null };
  if (preview.phase !== 'loaded') return { phase: preview.phase, input: null };
  const { selection } = preview;
  if (selection.revision !== revision) return { phase: 'stale', input: null };
  const expectation = { projectId, expectedRevision: selection.revision, expectedAccountEpoch: selection.accountEpoch };
  return { phase: 'ready', input: { projectId, pieceId: null, expectation }, selection };
}
