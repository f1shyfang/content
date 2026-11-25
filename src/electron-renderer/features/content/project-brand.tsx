import { useState } from 'react';
import type { Workspace } from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';

const labels = {
  name: 'Brand name',
  description: 'Description',
  audience: 'Audience',
  tone: 'Tone',
  examples: 'Writing examples',
  avoid: 'Words or claims to avoid',
} as const;

export function ProjectBrand({ project, workspaceBrand, api, session }: {
  project: Workspace['projects'][number];
  workspaceBrand: Workspace['brand'];
  api: ContentApi;
  session: Session;
}) {
  const [draft, setDraft] = useState<{ value: Workspace['brand']; baseline: Workspace['brand'] } | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const current = project.brand ?? workspaceBrand;
  const value = draft?.value ?? current;
  return <details>
    <summary>Project brand</summary>
    {!project.brand && <p>This project uses the workspace brand. Save a project brand to customize it.</p>}
    <form className="chat-management" onSubmit={event => {
      event.preventDefault();
      if (saving || !draft) return;
      if (JSON.stringify(draft.baseline) !== JSON.stringify(current)) {
        setNotice('The brand changed elsewhere. Reload the saved brand before editing again.');
        return;
      }
      setSaving(true);
      const submitted = draft.value;
      void session.mutate(expectedRevision => api.saveProjectBrand({ expectedRevision, projectId: project.id, value: submitted }))
        .then(result => {
          if (result) {
            setDraft(previous => previous?.value === submitted ? null : previous);
            setNotice('Project brand saved.');
          } else setNotice('The brand was not acknowledged. Your changes are retained.');
        }).finally(() => setSaving(false));
    }}>
      {(Object.keys(labels) as Array<keyof typeof labels>).map(field => <label key={field}>{labels[field]}
        <textarea disabled={saving} value={value[field]} rows={field === 'description' || field === 'examples' || field === 'avoid' ? 3 : 1}
          onChange={event => {
            const text = event.target.value;
            setDraft(previous => ({ baseline: previous?.baseline ?? current, value: { ...(previous?.value ?? current), [field]: text } }));
          }} />
      </label>)}
      <button disabled={saving || !draft} type="submit">Save project brand</button>
      {draft && <button disabled={saving} type="button" onClick={() => { setDraft(null); setNotice(''); }}>Reload saved brand</button>}
      <p role="status">{notice}</p>
    </form>
  </details>;
}
