import type { Result } from '../../../shared/types/ipc';

export type Mutation = { revision: number; id: string | null };
export type Outcome<T> =
  | { kind: 'blocked' | 'rejected' | 'conflict' | 'unknown'; message: string; afterRead: number }
  | { kind: 'acknowledged'; receipt: T };

export function classify<T>(result: Result<T> | undefined, afterRead: number): Outcome<T> {
  if (result?.ok) return { kind: 'acknowledged', receipt: result.value };
  if (!result || ['TIMEOUT', 'UNAVAILABLE', 'INTERNAL', 'STORE_UNAVAILABLE'].includes(result.error.code)) {
    return { kind: 'unknown', message: 'Outcome unknown. Check the latest workspace before trying again.', afterRead };
  }
  if (result.error.code === 'CONFLICT') {
    return { kind: 'conflict', message: 'Conflict. Your draft is retained. Review and save again.', afterRead };
  }
  return { kind: 'rejected', message: result.error.message, afterRead };
}
