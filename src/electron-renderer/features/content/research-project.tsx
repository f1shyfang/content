import { useState } from "react";
import type { Session } from "./session";
import type { ResearchApi, ResearchEvidenceItem, ResearchWorkspace } from "./research-contract";
import { alreadyLinked, claimLabel, formatInstant, linkSummary, approvalImpact, projectItems, projectThreads, revisionSummary, sourceHead } from "./research-model";

export function ResearchProjectPicker({ workspace, api, session, evidence, onCancel, onLinked }: {
  workspace: ResearchWorkspace;
  api: ResearchApi;
  session: Session;
  evidence: ResearchEvidenceItem[];
  onCancel: () => void;
  onLinked: (projectId: string, threadId: string | null, sourceIds: string[]) => void;
}) {
  const projects = workspace.projects.filter(project => !project.archived).slice().sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [threadId, setThreadId] = useState("");
  const [observedHeads, setObservedHeads] = useState<Record<string, string | null>>(() => {
    const heads: Record<string, string | null> = {};
    for (const item of evidence) heads[item.sourceId] = item.observedHeadId;
    return heads;
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const observed = (sourceId: string) => (sourceId in observedHeads ? observedHeads[sourceId] ?? null : sourceHead(workspace, sourceId));
  const reviewed = evidence.map(item => ({ ...item, observedHeadId: observed(item.sourceId) }));
  const stale = evidence.filter(item => sourceHead(workspace, item.sourceId) !== observed(item.sourceId));
  const threads = projectThreads(workspace, projectId);
  const project = projects.find(item => item.id === projectId);
  const summary = projectId ? linkSummary(workspace, projectId, reviewed) : null;
  const approvals = projectId ? approvalImpact(workspace, projectId) : 0;
  const webSources = evidence.filter(item => revisionSummary(workspace, item.sourceRevisionId)?.method !== "none").length;
  const epoch = session.accountEpoch;

  const needsRange = reviewed.some(item => item.sourceRevisionId !== item.observedHeadId && item.start === null);
  const ask = () => {
    if (busy || needsRange || stale.length > 0 || !project || evidence.length === 0 || epoch === null) return;
    setBusy(true); setNotice("Linking sources");
    void session.mutate(() => api.addResearchToProject({
      expectedRevision: workspace.revision,
      expectedAccountEpoch: epoch,
      projectId: project.id,
      items: projectItems(reviewed),
    })).then(result => {
      setBusy(false);
      if (!result) {
        setNotice("The link was not acknowledged. Open the project and check its sources before trying again.");
        return;
      }
      setNotice("Sources linked. Review the Chat context and send your question separately.");
      onLinked(project.id, threadId || null, result.sourceIds);
    });
  };

  return <section className="research-picker" aria-label="Ask in project">
    <div className="research-picker-head"><h3>Ask in project</h3><button type="button" onClick={onCancel}>Cancel</button></div>
    {projects.length === 0
      ? <p>Create a project before asking a project question.</p>
      : <>
        <label>Project<select value={projectId} onChange={event => { setProjectId(event.target.value); setThreadId(""); setNotice(""); }}>
          {projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>Conversation<select value={threadId} onChange={event => setThreadId(event.target.value)}>
          <option value="">Default conversation</option>
          {threads.map(thread => <option key={thread.id} value={thread.id}>{thread.name}</option>)}
        </select></label>
      </>}
    <h4>Evidence to link</h4>
    {evidence.length === 0 ? <p>Choose at least one passage or source.</p> : <ul className="research-evidence-list">
      {evidence.map(item => {
        const revision = revisionSummary(workspace, item.sourceRevisionId);
        const current = revision && observed(item.sourceId) === item.sourceRevisionId;
        const reused = project && alreadyLinked(workspace, project.sourceIds, item);
        const shape = reused ? "already linked, reused" : item.start === null ? "Full source link" : "Selected excerpt snapshot";
        return <li key={item.key}>
          <strong>{revision?.title ?? "Unavailable revision"}</strong>
          <span className="research-picker-meta">{revision ? `${claimLabel(revision)} · ${formatInstant(revision.createdAt)}` : "Revision no longer saved"} · {shape}{current ? "" : " · historical edition"}</span>
          <blockquote className="preserve research-quote">{item.excerpt}</blockquote>
        </li>;
      })}
    </ul>}
    {stale.length > 0 && <div className="research-warning">
      <p role="alert">{stale.length === 1 ? "One source changed" : `${stale.length} sources changed`} since you chose this evidence. Review the current editions before asking.</p>
      <button type="button" onClick={() => {
        const heads: Record<string, string | null> = { ...observedHeads };
        for (const item of evidence) heads[item.sourceId] = sourceHead(workspace, item.sourceId);
        setObservedHeads(heads);
      }}>Review current editions</button>
    </div>}
    {needsRange && <p role="alert">For an earlier edition, remove the full source and select the exact passage you want to keep.</p>}
    {summary && <div className="research-picker-facts">
      <p>{summary.reused} existing link{summary.reused === 1 ? "" : "s"} reused · {summary.snapshots} new link or excerpt{summary.snapshots === 1 ? "" : "s"}{summary.historical > 0 ? ` · ${summary.historical} historical` : ""}</p>
      {approvals > 0 && summary.snapshots > 0 && <p>{approvals} approval{approvals === 1 ? "" : "s"} in this project must be reviewed again before delivery, because the linked sources change.</p>}
      {webSources > 0 && <p>{webSources} linked web source{webSources === 1 ? "" : "s"} need current passage review before approval.</p>}
      <p>Only the evidence above enters the question. Other paragraphs, private notes and full addresses with query strings stay out.</p>
    </div>}
    <div className="button-row">
      <button type="button" className="primary" disabled={busy || needsRange || !project || evidence.length === 0 || stale.length > 0} onClick={ask}>Link sources and open Chat</button>
      <button type="button" onClick={onCancel}>Cancel</button>
    </div>
    <p role="status">{notice}</p>
  </section>;
}
