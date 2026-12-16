import { useEffect, useRef, useState } from "react";
import type { Session } from "./session";
import type { ResearchApi, ResearchSelection, ResearchWorkspace } from "./research-contract";
import type { ResearchEntry } from "./research-model";
import { captureReceipt, checkRange, claimLabel, formatInstant } from "./research-model";
import { isWholeIdeaSource } from "../../../shared/schemas/content";
import { ideaLabel } from "./ideas-model";

export function ResearchIdeaPicker({ workspace, api, session, entry, head, selection, onCancel, onSaved }: {
  workspace: ResearchWorkspace;
  api: ResearchApi;
  session: Session;
  entry: ResearchEntry;
  head: string | null;
  selection: ResearchSelection | null;
  onCancel: () => void;
  onSaved: (message: string) => void;
}) {
  const range = selection ? checkRange(entry.text, selection.start, selection.end) : null;
  const blocked = range !== null && !range.ok;
  const quote = range?.ok ? range.quote : entry.text;
  const ideas = (workspace.ideas ?? []).filter(idea => !idea.archived && idea.projectId === null).slice().sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const [target, setTarget] = useState<string>("new");
  const [thought, setThought] = useState("");
  const [title, setTitle] = useState("");
  const [observedHead, setObservedHead] = useState<string | null>(head);
  const [historicalAck, setHistoricalAck] = useState(false);
  const [capture, setCapture] = useState<string>(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const thoughtRef = useRef(thought);
  thoughtRef.current = thought;
  const titleRef = useRef(title);
  titleRef.current = title;
  const focusRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { focusRef.current?.focus(); }, []);
  const stale = observedHead !== head;
  const historical = observedHead !== entry.revisionId;
  const idea = ideas.find(item => item.id === target);
  const linked = !!idea && idea.sources.some(source =>
    source.sourceId === entry.sourceId && source.sourceRevisionId === entry.revisionId &&
    (!selection || (selection.start === 0 && selection.end === entry.text.length)
      ? isWholeIdeaSource(source)
      : source.selection?.start === selection.start && source.selection.end === selection.end));
  const epoch = session.accountEpoch;
  const excerpt = range?.ok ? range.quote : "";

  const submit = () => {
    if (busy || blocked || stale || epoch === null || !observedHead) return;
    if (historical && !historicalAck) { setNotice("Confirm that you want to cite this historical edition."); return; }
    if (target === "new") {
      if (!thought.trim()) { setNotice("Write the thought that goes with this passage."); return; }
      setBusy(true); setNotice("Saving");
      const submitted = capture;
      const submittedThought = thought;
      const submittedTitle = title;
      void session.mutate(expectedRevision => api.captureIdeaWithSource({
        expectedRevision,
        expectedAccountEpoch: epoch,
        captureId: submitted,
        text: thought,
        title,
        sourceId: entry.sourceId,
        sourceRevisionId: entry.revisionId,
        excerpt,
        ...(selection ? { selection } : {}),
        expectedHeadId: observedHead,
      })).then(result => {
        setBusy(false);
        if (!result) {
          const receipt = captureReceipt(
            { id: submitted, text: thoughtRef.current, title: titleRef.current },
            { id: submitted, text: submittedThought, title: submittedTitle },
            crypto.randomUUID(),
          );
          setCapture(receipt.id);
          setNotice("Save was not acknowledged. The reference is retained; check the backlog before trying again.");
          return;
        }
        setCapture(crypto.randomUUID());
        setThought(""); setTitle(""); setHistoricalAck(false);
        onSaved("Idea saved with this passage.");
      });
      return;
    }
    if (!idea) { setNotice("Choose an idea to link this passage to."); return; }
    if (linked) { setNotice("This idea already quotes this passage."); return; }
    setBusy(true); setNotice("Saving");
    void session.mutate(expectedRevision => {
      const input = {
        expectedRevision,
        expectedAccountEpoch: epoch,
        ideaId: idea.id,
        expectedIdeaVersion: idea.version,
        sourceId: entry.sourceId,
        sourceRevisionId: entry.revisionId,
        excerpt,
        expectedHeadId: observedHead,
      };
      return api.linkIdeaSource(selection ? { ...input, selection: { start: selection.start, end: selection.end } } : input);
    }).then(result => {
      setBusy(false);
      if (!result) { setNotice("Save was not acknowledged. Check the idea before trying again."); return; }
      setHistoricalAck(false);
      onSaved("Passage linked to the idea.");
    });
  };

  return <section className="research-picker" aria-label="Add to idea">
    <div className="research-picker-head"><h3>Add to idea</h3><button type="button" onClick={onCancel}>Cancel</button></div>
    <p className="research-picker-meta">{entry.title} · {claimLabel(entry)} · saved {formatInstant(entry.createdAt)}{historical ? " · historical edition" : ""}</p>
    {entry.host && <p className="research-picker-meta">Source: {entry.host}</p>}
    {blocked && range && !range.ok && <p role="alert">{range.reason}</p>}
    <blockquote className="preserve research-quote">{quote}</blockquote>
    {stale
      ? <div className="research-warning"><p role="alert">This source changed since you opened this picker. Review the current edition before linking.</p>
        <div className="button-row"><button type="button" onClick={() => { setObservedHead(head); setHistoricalAck(false); }}>Review current edition</button></div></div>
      : historical && <div className="research-warning"><p>A newer edition of this source is saved. Linking this passage keeps the revision you reviewed.</p>
        <label className="check"><input type="checkbox" checked={historicalAck} onChange={event => setHistoricalAck(event.target.checked)} /> Cite this historical revision</label></div>}
    <label>Add to<select value={target} onChange={event => { setTarget(event.target.value); setNotice(""); }}>
      <option value="new">New idea</option>
      {ideas.map(item => <option key={item.id} value={item.id}>{ideaLabel(item)}</option>)}
    </select></label>
    {target === "new" ? <>
      <label>Your thought<textarea disabled={busy} ref={focusRef} rows={4} maxLength={48000} value={thought} onChange={event => setThought(event.target.value)} /></label>
      <label>Idea title, optional<input disabled={busy} maxLength={500} value={title} onChange={event => setTitle(event.target.value)} /></label>
    </> : idea && <p className="research-picker-meta">{linked ? "This idea already quotes this passage." : `Idea version ${idea.version} · ${idea.sources.length} reference${idea.sources.length === 1 ? "" : "s"}`}</p>}
    <div className="button-row">
      <button type="button" className="primary" disabled={busy || blocked || stale || (historical && !historicalAck) || (target !== "new" && (!idea || linked))} onClick={submit}>Save to idea</button>
      <button type="button" onClick={onCancel}>Cancel</button>
    </div>
    <p role="status">{notice}</p>
  </section>;
}
