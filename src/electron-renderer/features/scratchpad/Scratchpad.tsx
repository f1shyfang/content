import { useState } from 'react';
import type { FormEvent } from 'react';
import type { ScratchpadApi } from './session';
import { useScratchpad } from './useScratchpad';
import './scratchpad.css';
export function Scratchpad({api}:{api:ScratchpadApi}){
 const model=useScratchpad(api);const [draft,setDraft]=useState('');const [editing,setEditing]=useState<string|null>(null);const [draftRevision,setDraftRevision]=useState<number|null>(null);
 const entries=model.snapshot?.entries??[];
 const blocked=model.loading||model.busy||model.uncertain||model.error==='STORE_UNAVAILABLE'||!model.snapshot;
 async function save(event:FormEvent<HTMLFormElement>){event.preventDefault();if(await model.save(draft,editing,draftRevision)){setDraft('');setEditing(null);setDraftRevision(null);}else setDraftRevision(model.getRevision());}
 return <section className="scratchpad" aria-labelledby="scratchpad-heading">
  <header className="scratchpad-header"><div><h2 id="scratchpad-heading">Scratchpad</h2><p>Keep a few things close at hand.</p></div><span className="scratchpad-count">{entries.length} {entries.length===1?'entry':'entries'}</span></header>
  <form className="scratchpad-composer" onSubmit={event=>{void save(event);}}>
   <label htmlFor="scratchpad-draft">{editing?'Edit entry':'New entry'}</label>
   <textarea id="scratchpad-draft" value={draft} onChange={event=>{if(draftRevision===null)setDraftRevision(model.snapshot?.revision??null);setDraft(event.target.value);}} maxLength={16384} rows={4} placeholder="Write something to remember" disabled={model.loading||model.busy||model.uncertain||model.error==='STORE_UNAVAILABLE'}/>
   <div className="scratchpad-actions"><button type="submit" disabled={blocked||draft.length===0}>{model.busy?'Saving…':editing?'Save changes':'Add entry'}</button>{editing&&<button type="button" className="scratchpad-secondary" disabled={model.busy} onClick={()=>{setEditing(null);setDraft('');setDraftRevision(null);}}>Cancel editing</button>}</div>
  </form>
  <p className={model.error?'scratchpad-notice scratchpad-error':'scratchpad-notice'} role="status" aria-live="polite" data-testid="scratchpad-status">{model.loading?'Loading entries…':model.uncertain?'Waiting for reconciliation. '+model.message:model.message||'All changes are saved on this device.'}</p>
  {(model.error||model.uncertain)&&<button type="button" className="scratchpad-secondary" onClick={()=>{void model.refresh();}} disabled={model.busy}>Refresh entries</button>}
  {model.error==='STORE_UNAVAILABLE'&&<p role="alert">Your saved file could not be opened safely. It has been preserved. Editing is disabled.</p>}
  {!model.loading&&entries.length===0&&<p className="scratchpad-empty">Your scratchpad is empty. Add an entry above.</p>}
  <ol className="scratchpad-list" aria-label="Saved entries">{entries.map((entry,index)=><li key={entry.id} data-entry-id={entry.id}><p className="scratchpad-text">{entry.text}</p><div className="scratchpad-entry-actions"><button type="button" className="scratchpad-secondary" aria-label={`Edit entry ${index+1}`} disabled={blocked} onClick={()=>{setEditing(entry.id);setDraft(entry.text);setDraftRevision(model.snapshot?.revision??null);document.getElementById('scratchpad-draft')?.focus();}}>Edit</button><button type="button" className="scratchpad-delete" aria-label={`Delete entry ${index+1}`} disabled={blocked} onClick={()=>{void model.remove(entry.id);}}>Delete</button></div></li>)}</ol>
 </section>;
}
