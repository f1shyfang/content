import type { ContentApi } from './session';

type Resume = Extract<Awaited<ReturnType<ContentApi['getResume']>>, { ok: true }>['value'];
export type Cursor = NonNullable<Resume['cursor']>;
type Api = Pick<ContentApi, 'getResume' | 'saveResume'>;

export function createResume(api: Api, accountEpoch: number, apply: (cursor: Cursor) => void, report: (message: string) => void = () => {}) {
  let active = true;
  let navigation = 0;
  let pending: Cursor | null | undefined;
  let writing = false;
  let uncertain = false;
  const restore = async () => {
    const started = navigation;
    try {
      const result = await api.getResume();
      if (active && started === navigation && result.ok && result.value.accountEpoch === accountEpoch && result.value.cursor) apply(result.value.cursor);
    } catch { return; }
  };
  const write = async () => {
    if (writing) return;
    writing = true;
    try {
      while (active && pending !== undefined) {
        if (uncertain) {
          try {
            const result = await api.getResume();
            if (!active || !result.ok || result.value.accountEpoch !== accountEpoch) { if (active) report('Could not confirm your last location was saved.'); return; }
            uncertain = false;
          } catch { if (active) report('Could not confirm your last location was saved.'); return; }
        }
        const cursor = pending;
        pending = undefined;
        try {
          const result = await api.saveResume({ accountEpoch, cursor });
          if (!result.ok && ['TIMEOUT', 'UNAVAILABLE', 'INTERNAL', 'STORE_UNAVAILABLE'].includes(result.error.code)) uncertain = true;
          if (active && pending === undefined) report(result.ok ? '' : 'Could not confirm your last location was saved.');
        } catch { uncertain = true; if (active && pending === undefined) report('Could not confirm your last location was saved.'); }
      }
    } finally { writing = false; }
  };
  return {
    restore,
    navigate(cursor: Cursor | null) { navigation++; pending = cursor; void write(); },
    dispose() { active = false; pending = undefined; navigation++; },
  };
}
