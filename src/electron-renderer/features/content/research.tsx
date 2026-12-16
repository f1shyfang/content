import { useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "./session";
import type { ResearchApi, ResearchCollection, ResearchHighlight, ResearchEvidenceItem, ResearchSelection, ResearchWorkspace } from "./research-contract";
import type { ResearchEntry, ResearchFilters, ResearchHit } from "./research-model";
import {
  blankFilters,
  checkRange,
  claimLabel,
  collectionNameProblem,
  collectionsOfSource,
  citedAnswers,
  entryOf,
  evidenceFor,
  filtersActive,
  formatInstant,
  highlightQuote,
  highlightsFor,
  hostsOf,
  mergeEvidence,
  newerRevisionAvailable,
  normalizeCollectionName,
  normalizeMembership,
  researchEntries,
  researchEditIsCurrent,
  searchEntries,
  segmentText,
  sourceHead,
  sourceRevision,
  tagsOf,
  NOTE_LIMIT,
} from "./research-model";
import { importedExcerptChoices } from "./ideas-model";
import { ResearchIdeaPicker } from "./research-ideas";
import { ResearchProjectPicker } from "./research-project";
import "./research.css";

function QuotePicker({ revision, reveal }: {
  revision: ResearchWorkspace["sourceRevisions"][number];
  reveal: (range: ResearchSelection) => void;
}) {
  const [quote, setQuote] = useState("");
  const [offset, setOffset] = useState("");
  const choices = useMemo(() => importedExcerptChoices(revision, quote), [revision, quote]);
  const selected = choices.length === 1 ? choices[0] : choices.find(choice => String(choice.start) === offset);
  return <details>
    <summary>Choose a quote by typing</summary>
    <label>Exact quote<textarea rows={2} value={quote} onChange={event => {
      setQuote(event.target.value);
      setOffset("");
    }} /></label>
    {quote && !choices.length && <p>No exact match in this edition.</p>}
    {choices.length > 300 && <p>Enter a longer quote to narrow the matches.</p>}
    {choices.length > 1 && choices.length <= 300 && <label>Quote occurrence
      <select value={offset} onChange={event => setOffset(event.target.value)}>
        <option value="">Choose an occurrence</option>
        {choices.map(choice => <option key={choice.start} value={choice.start}>{choice.label}</option>)}
      </select>
    </label>}
    <button type="button" disabled={!selected || choices.length > 300} onClick={() => selected && reveal(selected)}>Select quote</button>
  </details>;
}

type Props = {
  workspace: ResearchWorkspace;
  api: ResearchApi;
  session: Session;
  onWeb: () => void;
  onChat: (projectId: string, threadId: string | null, sourceIds: string[]) => void;
};

type Editing = { original: ResearchCollection | null; name: string; members: string[] };

export function Research({ workspace, api, session, onWeb, onChat }: Props) {
  const [collectionId, setCollectionId] = useState("");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<ResearchFilters>(blankFilters);
  const [selected, setSelected] = useState<{ sourceId: string; revisionId: string } | null>(null);
  const [selection, setSelection] = useState<ResearchSelection | null>(null);
  const [note, setNote] = useState("");
  const [noteTarget, setNoteTarget] = useState<ResearchHighlight | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [memberQuery, setMemberQuery] = useState("");
  const [basket, setBasket] = useState<ResearchEvidenceItem[]>([]);
  const [ideaPicker, setIdeaPicker] = useState<{ selection: ResearchSelection | null } | null>(null);
  const [askOpen, setAskOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const pendingReveal = useRef<ResearchSelection | null>(null);
  const ideaButton = useRef<HTMLButtonElement>(null);
  const wholeIdeaButton = useRef<HTMLButtonElement>(null);
  const askButton = useRef<HTMLButtonElement>(null);
  const epoch = session.accountEpoch;
  const readOnly = session.account?.mode === "account" && !session.account.webAccountEnabled;

  const entries = useMemo(() => researchEntries(workspace), [workspace]);
  const group = workspace.collections?.find(item => item.id === collectionId);
  const hits = useMemo(() => searchEntries(group ? entries.filter(entry => group.sourceIds.includes(entry.sourceId)) : entries, query, filters), [entries, group, query, filters]);
  const hosts = useMemo(() => hostsOf(entries), [entries]);
  const tags = useMemo(() => tagsOf(entries), [entries]);
  const collections = workspace.collections ?? [];
  const storedHighlights = workspace.highlights ?? [];
  const staleNote = noteTarget !== null && !researchEditIsCurrent(noteTarget, workspace);
  const staleCollection = !!editing?.original && !researchEditIsCurrent(editing.original, workspace);
  const projects = workspace.projects.filter(project => !project.archived).slice().sort((left, right) => left.name.localeCompare(right.name));
  const sourceChoices = useMemo(() => workspace.sources.map(source => ({
    id: source.id,
    title: workspace.sourceRevisions.find(revision => revision.id === source.revisionId)?.title ?? "Source without saved text",
  })), [workspace]);

  useEffect(() => {
    setQuery(""); setCollectionId(""); setFilters(blankFilters); setSelected(null); setSelection(null); setNote(""); setNoteTarget(null);
    setEditing(null); setMemberQuery(""); setBasket([]); setIdeaPicker(null); setAskOpen(false); setNotice(""); setBusy(false);
  }, [epoch]);

  useEffect(() => {
    const pending = pendingReveal.current;
    const node = textRef.current;
    if (!pending || !node) return;
    pendingReveal.current = null;
    node.focus();
    node.setSelectionRange(pending.start, pending.end);
  }, [selected, selection]);

  const revision = selected ? sourceRevision(workspace, selected.revisionId) : undefined;
  const entry = revision ? entryOf(workspace, revision) : null;
  const head = selected ? sourceHead(workspace, selected.sourceId) : null;
  const highlights = selected ? highlightsFor(storedHighlights, selected.sourceId, selected.revisionId) : [];
  const citations = selected ? citedAnswers(workspace, selected.sourceId, selected.revisionId) : [];
  const revisions = selected ? workspace.sourceRevisions.filter(item => item.sourceId === selected.sourceId).slice().reverse() : [];
  const chosen = revision && selection && selection.end > selection.start ? checkRange(revision.text, selection.start, selection.end) : null;
  const marked = revision ? [...highlights.map(item => ({ start: item.start, end: item.end })), ...(chosen?.ok ? [chosen.range] : [])] : [];

  const reveal = (range: ResearchSelection) => {
    pendingReveal.current = range;
    setSelection({ start: range.start, end: range.end });
  };
  const open = (hit: ResearchHit) => {
    setIdeaPicker(null); setSelected({ sourceId: hit.entry.sourceId, revisionId: hit.entry.revisionId });
    setNote(""); setNoteTarget(null); setNotice("");
    if (hit.match) reveal(hit.match); else setSelection(null);
  };
  const openRevision = (sourceId: string, revisionId: string) => {
    setIdeaPicker(null); setSelected({ sourceId, revisionId }); setNote(""); setNoteTarget(null); setSelection(null);
  };

  const addEvidence = (range: ResearchSelection | null) => {
    if (!entry) return;
    setBasket(previous => mergeEvidence(previous, evidenceFor(entry, sourceHead(workspace, entry.sourceId), range)));
    setNotice(range ? "Passage added to the question evidence." : "Source added to the question evidence.");
  };
  const saveHighlight = () => {
    if (!revision || epoch === null || busy || staleNote) return;
    const range = noteTarget ?? selection;
    if (!range) { setNotice("Select a passage in the saved text first."); return; }
    const check = checkRange(revision.text, range.start, range.end);
    if (!check.ok) { setNotice(check.reason); return; }
    if (note.length > NOTE_LIMIT) { setNotice(`Private notes are limited to ${NOTE_LIMIT} characters.`); return; }
    const target = noteTarget;
    setBusy(true); setNotice("Saving");
    void session.mutate(() => api.saveWebHighlight({
      expectedRevision: workspace.revision,
      expectedAccountEpoch: epoch,
      highlightId: target?.id ?? null,
      sourceId: revision.sourceId,
      sourceRevisionId: revision.id,
      start: check.range.start,
      end: check.range.end,
      note,
    })).then(result => {
      setBusy(false);
      if (!result) { setNotice("Save was not acknowledged. Your note is retained; check the latest highlights."); return; }
      setNote(""); setNoteTarget(null); setSelection(null);
      setNotice(target ? "Note saved." : "Highlight saved.");
    });
  };
  const removeHighlight = (highlightId: string) => {
    if (epoch === null || busy || !window.confirm("Remove this highlight and its private note?")) return;
    setBusy(true);
    void session.mutate(() => api.removeWebHighlight({ expectedRevision: workspace.revision, expectedAccountEpoch: epoch, highlightId })).then(result => {
      setBusy(false);
      if (result) { setNotice("Highlight removed."); if (noteTarget?.id === highlightId) { setNoteTarget(null); setNote(""); } }
      else setNotice("The removal was not acknowledged. Check the latest highlights.");
    });
  };

  const startNewCollection = () => { setEditing({ original: null, name: "", members: [] }); setMemberQuery(""); setNotice(""); };
  const startEditCollection = (collection: ResearchCollection) => {
    setEditing({ original: collection, name: collection.name, members: [...collection.sourceIds] });
    setMemberQuery(""); setNotice("");
  };
  const toggleMember = (sourceId: string) => setEditing(previous => previous && ({
    ...previous,
    members: previous.members.includes(sourceId) ? previous.members.filter(id => id !== sourceId) : [...previous.members, sourceId],
  }));
  const saveCollection = () => {
    if (!editing || epoch === null || busy || staleCollection) return;
    const problem = collectionNameProblem(editing.name, collections, editing.original?.id ?? null);
    if (problem) { setNotice(problem); return; }
    const members = normalizeMembership(editing.members, id => workspace.sources.some(source => source.id === id));
    setBusy(true); setNotice("Saving");
    void session.mutate(() => api.saveResearchCollection({
      expectedRevision: workspace.revision,
      expectedAccountEpoch: epoch,
      collectionId: editing.original?.id ?? null,
      name: normalizeCollectionName(editing.name),
      sourceIds: members,
    })).then(result => {
      setBusy(false);
      if (!result) { setNotice("Save was not acknowledged. Your collection draft is retained."); return; }
      setEditing(null); setNotice("Collection saved.");
    });
  };
  const removeCollection = (collection: ResearchCollection) => {
    if (epoch === null || busy || !window.confirm(`Remove the collection “${collection.name}”? Sources, project links and ideas stay.`)) return;
    setBusy(true);
    void session.mutate(() => api.removeResearchCollection({ expectedRevision: workspace.revision, expectedAccountEpoch: epoch, collectionId: collection.id })).then(result => {
      setBusy(false);
      if (result) { if (editing?.original?.id === collection.id) setEditing(null); setNotice("Collection removed."); }
      else setNotice("The removal was not acknowledged. Check the latest collections.");
    });
  };

  const focusIdea = () => (chosen?.ok ? ideaButton : wholeIdeaButton).current?.focus();
  const filteredChoices = sourceChoices.filter(source => `${source.title}`.toLowerCase().includes(memberQuery.toLowerCase()));
  const pickerSelection = chosen?.ok ? chosen.range : null;

  return <div className="content-page research-page">
    <div className="content-heading">
      <div><p className="content-kicker">Find and reuse evidence</p><h1>Research</h1><p>Search saved material, keep exact passages, and reuse them in ideas and projects.</p></div>
      <button type="button" className="primary" onClick={onWeb}>Add from web</button>
    </div>
    {readOnly && <p role="status">Research is read-only until this account supports research storage.</p>}
    <div className="content-toolbar research-filters">
      <label>Search saved material<input value={query} onChange={event => setQuery(event.target.value)} placeholder="Words to find" /></label>
      <label>Collection<select value={group?.id ?? ""} onChange={event => setCollectionId(event.target.value)}>
        <option value="">All collections</option>{collections.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label>Capture<select value={filters.method} onChange={event => setFilters({ ...filters, method: event.target.value === "web" || event.target.value === "retrieved" || event.target.value === "browser" || event.target.value === "pasted" || event.target.value === "none" ? event.target.value : "all" })}>
        <option value="all">Any capture</option><option value="web">All web material</option><option value="retrieved">Web article</option><option value="pasted">Pasted selection</option><option value="browser">Browser selection</option><option value="none">Saved note</option>
      </select></label>
      <label>Host<select value={filters.host} onChange={event => setFilters({ ...filters, host: event.target.value })}>
        <option value="">Any host</option>{hosts.map(host => <option key={host} value={host}>{host}</option>)}
      </select></label>
      <label>Tag<select value={filters.tag} onChange={event => setFilters({ ...filters, tag: event.target.value })}>
        <option value="">Any tag</option>{tags.map(tag => <option key={tag} value={tag}>{tag}</option>)}
      </select></label>
      <label>Project<select value={filters.project} onChange={event => setFilters({ ...filters, project: event.target.value })}>
        <option value="all">Anywhere</option><option value="library">Not in a project</option>
        {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
      </select></label>
      <label>Captured from<input type="date" value={filters.from} onChange={event => setFilters({ ...filters, from: event.target.value })} /></label>
      <label>Captured to<input type="date" value={filters.to} onChange={event => setFilters({ ...filters, to: event.target.value })} /></label>
      {hits.length > 0 && (filtersActive(filters) || group || query) && <button type="button" onClick={() => { setQuery(""); setCollectionId(""); setFilters(blankFilters); }}>Clear filters</button>}
    </div>
    <div className="research-layout">
      <div className="research-list-column">
        <section className="research-results" aria-label="Search results">
          <div className="section-heading"><h2>Saved material</h2><span>{hits.length} of {entries.length}</span></div>
          {entries.length === 0
            ? <div className="content-empty"><h2>No saved material yet</h2><p>Preview an article or paste a permitted selection to start your library.</p><button type="button" onClick={onWeb}>Add from web</button></div>
            : hits.length === 0
              ? <div className="content-empty"><h2>No matches</h2><p>Adjust the words or filters to widen the search.</p><button type="button" onClick={() => { setQuery(""); setCollectionId(""); setFilters(blankFilters); }}>Clear filters</button></div>
              : <ul className="research-hits">{hits.map(hit => <li key={hit.entry.revisionId}>
                <button type="button" className={selected?.revisionId === hit.entry.revisionId ? "research-hit selected" : "research-hit"} onClick={() => open(hit)}>
                  <strong>{hit.entry.title}</strong>
                  <small>{hit.entry.host ?? "Local material"} · {claimLabel(hit.entry)} · saved {formatInstant(hit.entry.createdAt)}{hit.entry.coverage === "partial" ? " · partial coverage" : ""}</small>
                  <span className="preserve research-snippet">{hit.snippet}</span>
                  {hit.titleMatch && <span className="research-badge">Title match</span>}
                </button>
              </li>)}</ul>}
        </section>
        <section className="research-basket" aria-label="Question evidence">
          <div className="section-heading"><h2>Question evidence</h2><span>{basket.length}</span></div>
          {basket.length === 0
            ? <p>Choose passages or sources, then ask about them together in a project.</p>
            : <ul className="research-evidence-list">{basket.map(item => <li key={item.key}>
              <blockquote className="preserve research-quote">{item.excerpt.length > 160 ? `${item.excerpt.slice(0, 160)}…` : item.excerpt}</blockquote>
              <div className="button-row"><button type="button" onClick={() => setBasket(previous => previous.filter(other => other.key !== item.key))}>Remove</button></div>
            </li>)}</ul>}
          <div className="button-row">
            <button type="button" ref={askButton} disabled={readOnly || basket.length === 0} onClick={() => setAskOpen(true)}>Ask in project…</button>
            {basket.length > 0 && <button type="button" onClick={() => setBasket([])}>Clear evidence</button>}
          </div>
        </section>
        <section className="research-collections" aria-label="Collections">
          {storedHighlights.length > 0 && <details><summary>All highlights ({storedHighlights.length})</summary>
            {storedHighlights.map(item => {
              const saved = sourceRevision(workspace, item.sourceRevisionId);
              return saved && <button key={item.id} type="button" className="research-hit" onClick={() => {
                openRevision(item.sourceId, item.sourceRevisionId);
                reveal(item);
              }}>
                <strong>{saved.title}</strong> · {formatInstant(saved.createdAt)}
                {sourceHead(workspace, item.sourceId) !== saved.id && " · Newer version available"}
                <span className="research-snippet">{highlightQuote(saved.text, item)}</span>
              </button>;
            })}
          </details>}
          <div className="section-heading"><h2>Collections</h2>{!editing && <button type="button" disabled={readOnly} onClick={startNewCollection}>New collection</button>}</div>
          {collections.length === 0 && <p>Group sources to find related evidence later. Membership never changes approvals.</p>}
          <ul className="research-collection-list">{collections.map(collection => <li key={collection.id}>
            <div><button onClick={() => setCollectionId(collection.id)}>{collection.name}</button><small>{collection.sourceIds.length} source{collection.sourceIds.length === 1 ? "" : "s"}{editing?.original?.id === collection.id ? " · editing" : ""}</small></div>
            <div className="button-row"><button type="button" disabled={readOnly} onClick={() => startEditCollection(collection)}>Edit</button><button type="button" disabled={readOnly} onClick={() => removeCollection(collection)}>Remove</button></div>
          </li>)}</ul>
          {editing && <div className="research-collection-editor">
            <h3>{editing.original ? "Edit collection" : "New collection"}</h3>
            {staleCollection && <p role="alert">This collection changed or was removed. Your draft is still here. Copy your changes before reopening the collection.</p>}
            <label>Name<input disabled={busy} maxLength={100} value={editing.name} onChange={event => setEditing(previous => previous && { ...previous, name: event.target.value })} /></label>
            <label>Find sources<input value={memberQuery} onChange={event => setMemberQuery(event.target.value)} placeholder="Filter the list" /></label>
            <fieldset><legend>Members</legend>
              {filteredChoices.map(source => <label className="check" key={source.id}>
                <input type="checkbox" checked={editing.members.includes(source.id)} onChange={() => toggleMember(source.id)} /> {source.title}
              </label>)}
            </fieldset>
            <div className="button-row"><button type="button" className="primary" disabled={busy || staleCollection} onClick={saveCollection}>Save collection</button><button type="button" onClick={() => setEditing(null)}>Cancel</button></div>
          </div>}
        </section>
      </div>
      <section className="research-detail" aria-label="Selected source">
        {!revision || !entry
          ? <div className="content-empty"><h2>Choose a saved source</h2><p>Open a result to read the saved text, keep a highlight and reuse the exact passage.</p></div>
          : <>
            <div className="content-heading"><div>
              <p className="content-kicker">{claimLabel(entry)}</p>
              <h1>{revision.title}</h1>
              <p className="preserve">{revision.reference || "No reference address saved"}</p>
            </div><div className="research-detail-facts">
              <p>{entry.host ?? "Local material"} · saved {formatInstant(revision.createdAt)}</p>
              {revision.web?.byline && <p>Byline: {revision.web.byline}</p>}
              {revision.web?.date && <p>Publisher date: {revision.web.date}</p>}
              {revision.web?.method === "browser" && <p>Creator supplied. Content did not retrieve this page.
                {revision.web.capturedAt && ` Browser reported ${formatInstant(revision.web.capturedAt)}.`}</p>}
              {revision.web?.method === "retrieved" && <p>Retrieved {formatInstant(revision.web.retrievedAt)} · extractor {revision.web.extractorVersion}</p>}
              {entry.limitations && <p className="inline-note">{entry.limitations}</p>}
              {newerRevisionAvailable(head, revision.id) && <p className="inline-note">Newer version available. You are reading revision saved {formatInstant(revision.createdAt)}.</p>}
              {entry.tags.length > 0 && <p>Tags: {entry.tags.join(", ")}</p>}
              {collectionsOfSource(collections, revision.sourceId).length > 0 && <p>Collections: {collectionsOfSource(collections, revision.sourceId).map(item => item.name).join(", ")}</p>}
            </div></div>
            <div className="button-row research-actions">
              <button type="button" ref={ideaButton} disabled={readOnly || !chosen?.ok} onClick={() => setIdeaPicker({ selection: pickerSelection })}>Add selection to idea</button>
              <button type="button" disabled={readOnly} ref={wholeIdeaButton} onClick={() => setIdeaPicker({ selection: null })}>Add whole revision to idea</button>
              <button type="button" disabled={!chosen?.ok} onClick={() => addEvidence(pickerSelection)}>Add selection to question</button>
              <button type="button" disabled={head !== entry.revisionId} onClick={() => addEvidence(null)}>Add whole source to question</button>
            </div>
            {head !== entry.revisionId && <p className="inline-note">Select a passage to link this historical edition.</p>}
            <p className="research-selection-readout" role="status">
              {chosen
                ? chosen.ok
                  ? `Selection ${chosen.range.start}–${chosen.range.end}: ${chosen.quote.length > 80 ? `${chosen.quote.slice(0, 80)}…` : chosen.quote}`
                  : chosen.reason
                : "Select text in the saved passage to reuse an exact quote."}
            </p>
            <QuotePicker key={revision.id} revision={revision} reveal={reveal} />
            <textarea aria-label="Saved passage" ref={textRef} className="research-text" readOnly rows={14} value={revision.text}
              onSelect={event => setSelection({ start: event.currentTarget.selectionStart, end: event.currentTarget.selectionEnd })} />
            <div className="research-passages preserve" aria-hidden="true">
              {segmentText(revision.text, marked).map((segment, index) => segment.marked ? <mark key={index}>{segment.text}</mark> : <span key={index}>{segment.text}</span>)}
            </div>
            <div className="research-highlight-form">
              <h3>{noteTarget ? "Edit private note" : "Keep a highlight"}</h3>
              {staleNote && <p role="alert">This highlight changed or was removed. Copy your draft before reopening the note.</p>}
              <label>Private note, optional<input disabled={busy} maxLength={NOTE_LIMIT} value={note} onChange={event => setNote(event.target.value)} /></label>
              <div className="button-row">
                <button type="button" className="primary" disabled={readOnly || busy || staleNote || (!noteTarget && !chosen?.ok)} onClick={saveHighlight}>{noteTarget ? "Save note" : "Save highlight"}</button>
                {noteTarget && <button type="button" onClick={() => { setNoteTarget(null); setNote(""); }}>Stop editing note</button>}
              </div>
            </div>
            <h3>Highlights on this revision</h3>
            {highlights.length === 0
              ? <p>No highlights yet. A highlight keeps the exact range and stays on this revision.</p>
              : <ul className="research-highlight-list">{highlights.map(highlight => <li key={highlight.id}>
                <button type="button" className="research-highlight-quote preserve" onClick={() => reveal({ start: highlight.start, end: highlight.end })}>{highlightQuote(revision.text, highlight)}</button>
                {highlight.note && <p className="preserve">{highlight.note}</p>}
                <small>{highlight.start}–{highlight.end} · saved {formatInstant(highlight.createdAt)}</small>
                <div className="button-row">
                  <button type="button" disabled={readOnly} onClick={() => setIdeaPicker({ selection: { start: highlight.start, end: highlight.end } })}>Add to idea</button>
                  <button type="button" onClick={() => addEvidence({ start: highlight.start, end: highlight.end })}>Add to question</button>
                  <button type="button" disabled={readOnly} onClick={() => { setNoteTarget(highlight); setNote(highlight.note); }}>Edit note</button>
                  <button type="button" disabled={readOnly} onClick={() => removeHighlight(highlight.id)}>Remove</button>
                </div>
              </li>)}</ul>}
            {citations.length > 0 && <>
              <h3>Cited in saved answers</h3>
              <ul className="research-citation-list">{citations.map(citation => <li key={`${citation.messageId}:${citation.citation.start}`}>
                <button type="button" className="preserve research-highlight-quote" disabled={!citation.selection} onClick={() => citation.selection && reveal(citation.selection)}>{citation.quote || "Passage range unavailable"}</button>
                <small>{workspace.projects.find(project => project.id === citation.projectId)?.name ?? "Project"} · {formatInstant(citation.createdAt)}</small>
              </li>)}</ul>
            </>}
            <h3>Saved revisions</h3>
            <ul className="research-revision-list">{revisions.map(item => <li key={item.id}>
              <button type="button" className={item.id === revision.id ? "selected" : ""} onClick={() => openRevision(item.sourceId, item.id)}>
                {formatInstant(item.createdAt)} · {item.title}{item.id === head ? " · current" : ""}
              </button>
            </li>)}</ul>
          </>}
        {ideaPicker && entry && <ResearchIdeaPicker workspace={workspace} api={api} session={session} entry={entry} head={head}
          selection={ideaPicker.selection}
          onCancel={() => { setIdeaPicker(null); focusIdea(); }}
          onSaved={message => { setIdeaPicker(null); setNotice(message); focusIdea(); }} />}
        {askOpen && <ResearchProjectPicker workspace={workspace} api={api} session={session} evidence={basket}
          onCancel={() => { setAskOpen(false); askButton.current?.focus(); }}
          onLinked={(projectId, threadId, sourceIds) => {
            setAskOpen(false); setBasket([]); setNotice("Sources linked. Review the Chat context, then send your question.");
            onChat(projectId, threadId, sourceIds);
          }} />}
        <p role="status">{notice}</p>
      </section>
    </div>
  </div>;
}
