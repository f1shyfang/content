import { useEffect, useRef, useState } from "react";
import type {
  Idea,
  IdeaChange,
  IdeaDevelopment,
  IdeaValue,
  Workspace,
} from "../../../shared/schemas/content";
import type { ContentApi, Session } from "./session";
import { WebAttribution } from "./web-evidence";
import { Library } from "./library";
import { importedExcerptChoices, acknowledgeIdeaDraft, editCapture, availableSelections, ideaDraftConflicts, ideaLabel } from "./ideas-model";
import type { CaptureDraft, IdeaDraft } from "./ideas-model";

type Field = keyof IdeaDevelopment;
type Preview = {
  version: number;
  heads: { referenceId: string; observedHeadRevisionId: string | null }[];
};
const fields: Field[] = [
  "audience",
  "angle",
  "benefit",
  "takeaway",
  "preferredFormat",
];
const labels: Record<Field, string> = {
  audience: "Audience",
  angle: "Angle",
  benefit: "Benefit",
  takeaway: "Takeaway",
  preferredFormat: "Preferred format",
};
const triageLabels = {
  captured: "Captured",
  exploring: "Exploring",
  ready: "Ready for project",
} as const;
const missingReference = (
  workspace: Workspace,
  source: Idea["sources"][number],
) =>
  !workspace.sources.some((item) => item.id === source.sourceId) ||
  !workspace.sourceRevisions.some(
    (item) =>
      item.sourceId === source.sourceId && item.id === source.sourceRevisionId,
  );
const head = (workspace: Workspace, sourceId: string) =>
  workspace.sources.find((source) => source.id === sourceId)?.revisionId ??
  null;

export function Ideas({
  workspace,
  api,
  session,
  openProject,
  selectedId,
  selectIdea,
  focusCapture,
}: {
  focusCapture: number;
  workspace: Workspace;
  api: ContentApi;
  session: Session;
  openProject: (id: string) => void;
  selectedId: string | null;
  selectIdea: (id: string | null) => void;
}) {
  const captureInput = useRef<HTMLTextAreaElement>(null);
  const selectionRef = useRef(selectedId);
  selectionRef.current = selectedId;
  useEffect(() => {
    if (focusCapture) captureInput.current?.focus();
  }, [focusCapture]);
  const [capture, setCapture] = useState<CaptureDraft>({
    id: crypto.randomUUID(),
    title: "",
    text: "",
  });
  const captureRef = useRef(capture);
  captureRef.current = capture;
  const [captureStatus, setCaptureStatus] = useState("");
  const [capturing, setCapturing] = useState(false);
  const [recovery, setRecovery] = useState<typeof capture | null>(null);
  const [drafts, setDrafts] = useState<Record<string, IdeaDraft>>({});
  const [query, setQuery] = useState("");
  const [triage, setTriage] = useState("all");
  const [star, setStar] = useState("all");
  const [tag, setTag] = useState("");
  const [conversion, setConversion] = useState("unconverted");
  const [archive, setArchive] = useState("active");
  const [notice, setNotice] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [excerpt, setExcerpt] = useState("");
  const [excerptStart, setExcerptStart] = useState("");
  const sourceRevision = workspace.sourceRevisions.find(item => item.id === head(workspace, sourceId));
  const excerptChoices = importedExcerptChoices(sourceRevision, excerpt);
  const chosenExcerpt = excerptChoices.length === 1 ? excerptChoices[0] : excerptChoices.find(item => String(item.start) === excerptStart);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [projectName, setProjectName] = useState("");
  const [selectedFields, setSelectedFields] = useState<Field[]>(fields);
  const [selectedSources, setSelectedSources] = useState<string[]>([]);
  const [prompts, setPrompts] = useState<Record<string, string>>({});
  const promptsRef = useRef(prompts);
  promptsRef.current = prompts;
  const [purpose, setPurpose] = useState<"chat" | "angles">("chat");
  const [history, setHistory] = useState(true);
  const [chatSources, setChatSources] = useState<string[]>([]);
  useEffect(() => {
    setPreview(null);
    setProjectName("");
    setSelectedFields(fields);
    setSelectedSources([]);
    setSourceId("");
    setExcerpt("");
    setChatSources([]);
  }, [selectedId]);
  const epoch = session.accountEpoch;
  const ideas = workspace.ideas ?? [];
  const idea = ideas.find((item) => item.id === selectedId);
  const draft = idea
    ? (drafts[idea.id] ?? {
        value: idea.value,
        base: idea.version,
        dirty: false,
        saving: false,
      })
    : null;
  const value =
    draft &&
    idea &&
    !draft.dirty &&
    !draft.saving &&
    draft.base !== idea.version
      ? idea.value
      : draft?.value;
  const choose = (item: Idea | null) => {
    window.scrollTo(0, 0);
    selectIdea(item?.id ?? null);
    setNotice("");
    setPreview(null);
    setSourceId("");
    setExcerpt("");
    setChatSources(item?.sources.map((source) => source.id) ?? []);
  };
  const edit = (next: IdeaValue) => {
    if (!idea || !draft) return;
    setDrafts((previous) => ({
      ...previous,
      [idea.id]: {
        ...draft,
        value: next,
        base: draft.dirty || draft.saving ? draft.base : idea.version,
        dirty: true,
      },
    }));
  };
  const save = (replace = false) => {
    if (!idea || !draft || !value || epoch === null) return;
    if (ideaDraftConflicts(draft.base, idea.version, replace)) {
      setNotice(
        "This idea changed elsewhere. Your draft is retained. Review the saved version before editing again.",
      );
      return;
    }
    const submitted = value;
    const base = replace ? idea.version : draft.base;
    setDrafts((previous) => ({
      ...previous,
      [idea.id]: { ...draft, saving: true },
    }));
    void session
      .mutate((expectedRevision) =>
        api.saveIdea({
          expectedRevision,
          expectedAccountEpoch: epoch,
          ideaId: idea.id,
          expectedIdeaVersion: base,
          value: submitted,
        }),
      )
      .then((result) => {
        setDrafts((previous) => {
          const current = previous[idea.id] ?? draft;
          return {
            ...previous,
            [idea.id]: acknowledgeIdeaDraft(current, submitted, base, !!result),
          };
        });
        setNotice(
          result
            ? "Idea saved."
            : "Save was not acknowledged. Your draft is retained; check the latest saved version.",
        );
      });
  };
  const captureIdea = (open: boolean, retry?: CaptureDraft) => {
    const submitted = retry ?? capture;
    if (recovery && !retry) return;
    if (!submitted.text.trim() || capturing || epoch === null) return;
    setCapturing(true);
    setCaptureStatus("Saving");
    void session
      .mutate((expectedRevision) =>
        api.captureIdea({
          expectedRevision,
          expectedAccountEpoch: epoch,
          captureId: submitted.id,
          text: submitted.text,
          title: submitted.title,
        }),
      )
      .then((result) => {
        setCapturing(false);
        const current = captureRef.current;
        const unchanged =
          current.id === submitted.id &&
          current.text === submitted.text &&
          current.title === submitted.title;
        if (result) {
          if (unchanged)
            setCapture({ id: crypto.randomUUID(), text: "", title: "" });
          else if (current.id === submitted.id)
            setCapture((value) => ({ ...value, id: crypto.randomUUID() }));
          setRecovery((previous) =>
            previous?.id === submitted.id ? null : previous,
          );
          setCaptureStatus("Saved");
          if (open && result.id) selectIdea(result.id);
        } else {
          setRecovery(submitted);
          if (!unchanged && current.id === submitted.id) {
            setCapture((value) => ({ ...value, id: crypto.randomUUID() }));
          }
          setCaptureStatus(
            "Save was not acknowledged. Your capture is retained; check the backlog before retrying.",
          );
        }
      });
  };
  const startPreview = () => {
    if (!idea) return;
    setPreview({
      version: idea.version,
      heads: idea.sources.map((source) => ({
        referenceId: source.id,
        observedHeadRevisionId: head(workspace, source.sourceId),
      })),
    });
    setProjectName(
      (previous) =>
        previous || ideaLabel(idea),
    );
    setSelectedSources((previous) =>
      preview
        ? previous.filter((id) =>
            idea.sources.some(
              (source) =>
                source.id === id && !missingReference(workspace, source),
            ),
          )
        : idea.sources
            .filter((source) => !missingReference(workspace, source))
            .map((source) => source.id),
    );
  };
  const stalePreview =
    !!idea &&
    !!preview &&
    (preview.version !== idea.version ||
      preview.heads
        .filter((item) => selectedSources.includes(item.referenceId))
        .some((item) => {
          const source = idea.sources.find(
            (ref) => ref.id === item.referenceId,
          );
          return (
            !source ||
            missingReference(workspace, source) ||
            head(workspace, source.sourceId) !== item.observedHeadRevisionId
          );
        }));
  const matching = ideas
    .filter(
      (item) =>
        `${item.value.title} ${item.originalThought} ${item.value.notes}`
          .toLowerCase()
          .includes(query.toLowerCase()) &&
        (triage === "all" || item.value.triage === triage) &&
        (star === "all" || item.value.starred === (star === "starred")) &&
        (!tag.trim() ||
          item.value.tags.some((t) =>
            t.toLowerCase().includes(tag.toLowerCase()),
          )) &&
        (conversion === "all" ||
          !!item.projectId === (conversion === "converted")) &&
        (archive === "all" || item.archived === (archive === "archived")),
    )
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return (
    <div className="content-page ideas-page">
      <div className="content-heading">
        <div>
          <p className="content-kicker">Your ideas</p>
          <h1>Idea backlog</h1>
          <p>Capture a thought now and develop it when you are ready.</p>
        </div>
        {idea && <button onClick={() => choose(null)}>Back to ideas</button>}
      </div>
      <section className="content-panel">
        <h2>Capture idea</h2>
        <label>
          Original thought
          <textarea
            ref={captureInput}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                event.preventDefault();
                captureIdea(false);
              }
            }}
            rows={3}
            value={capture.text}
            onChange={(event) =>
              setCapture(editCapture(capture, { text: event.target.value }, recovery, crypto.randomUUID()))
            }
          />
        </label>
        <label>
          Title (optional)
          <input
            value={capture.title}
            onChange={(event) =>
              setCapture(editCapture(capture, { title: event.target.value }, recovery, crypto.randomUUID()))
            }
          />
        </label>
        <div className="button-row">
          <button
            className="primary"
            disabled={!capture.text.trim() || capturing || !!recovery}
            onClick={() => captureIdea(false)}
          >
            Save and continue
          </button>
          <button
            disabled={!capture.text.trim() || capturing || !!recovery}
            onClick={() => captureIdea(true)}
          >
            Save and open
          </button>
          <span role="status">{captureStatus}</span>
          <small>Press Ctrl+Enter to save and continue.</small>
        </div>
        {recovery && (
          <div>
            <p>
              A previous capture has an uncertain outcome and is retained for
              reconciliation.
            </p>
            <p className="preserve">{recovery.text}</p>
            <button
              disabled={capturing}
              onClick={() => captureIdea(false, recovery)}
            >
              Retry previous capture
            </button>
          </div>
        )}
      </section>
      {!idea ? (
        <>
          <div className="content-toolbar ideas-filters">
            <label>
              Search ideas
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <label>
              Triage
              <select
                value={triage}
                onChange={(event) => setTriage(event.target.value)}
              >
                <option value="all">All</option>
                {(["captured", "exploring", "ready"] as const).map((v) => (
                  <option key={v} value={v}>
                    {triageLabels[v]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Star
              <select
                value={star}
                onChange={(event) => setStar(event.target.value)}
              >
                <option value="all">All</option>
                <option value="starred">Starred</option>
                <option value="unstarred">Unstarred</option>
              </select>
            </label>
            <label>
              Tag
              <input
                value={tag}
                onChange={(event) => setTag(event.target.value)}
              />
            </label>
            <label>
              Conversion
              <select
                value={conversion}
                onChange={(event) => setConversion(event.target.value)}
              >
                <option value="unconverted">Unconverted</option>
                <option value="converted">Converted</option>
                <option value="all">All</option>
              </select>
            </label>
            <label>
              Archive
              <select
                value={archive}
                onChange={(event) => setArchive(event.target.value)}
              >
                <option value="active">Active</option>
                <option value="archived">Archived</option>
                <option value="all">All</option>
              </select>
            </label>
            <button
              onClick={() => {
                setQuery("");
                setTriage("all");
                setStar("all");
                setTag("");
                setConversion("all");
                setArchive("all");
              }}
            >
              Clear filters
            </button>
          </div>
          <div className="project-list">
            {matching.map((item) => (
              <button
                className="project-row"
                key={item.id}
                onClick={() => choose(item)}
              >
                <span>
                  <strong>
                    {item.value.starred ? "★ " : ""}
                    {ideaLabel(item)}
                  </strong>
                  <small>{item.originalThought.slice(0, 140)}</small>
                  <small>
                    {triageLabels[item.value.triage]} · {item.sources.length}{" "}
                    sources ·{" "}
                    {item.projectId
                      ? `Project: ${workspace.projects.find((project) => project.id === item.projectId)?.name ?? "Missing project"}`
                      : "Unconverted"}
                    {item.archived ? " · Archived" : ""} ·{" "}
                    {new Date(item.updatedAt).toLocaleDateString()}
                  </small>
                </span>
                <span>Open ↗</span>
              </button>
            ))}
          </div>
          {!matching.length && (
            <div className="content-empty">
              <h2>
                {ideas.length
                  ? "No ideas match these filters"
                  : "Your backlog is empty"}
              </h2>
              <p>
                {ideas.length
                  ? "Clear the filters to see your ideas."
                  : "Capture your first thought above."}
              </p>
              {ideas.length ? (
                <button
                  onClick={() => {
                    setQuery("");
                    setTriage("all");
                    setStar("all");
                    setTag("");
                    setConversion("all");
                    setArchive("all");
                  }}
                >
                  Clear filters
                </button>
              ) : (
                <button onClick={() => captureInput.current?.focus()}>
                  Capture idea
                </button>
              )}
            </div>
          )}
        </>
      ) : (
        value &&
        draft && (
          <>
            <section className="content-panel">
              <h2>Original thought</h2>
              <p className="preserve">{idea.originalThought}</p>
              <label>
                Title
                <input
                  value={value.title}
                  onChange={(event) =>
                    edit({ ...value, title: event.target.value })
                  }
                />
              </label>
              <label>
                Notes
                <textarea
                  rows={4}
                  value={value.notes}
                  onChange={(event) =>
                    edit({ ...value, notes: event.target.value })
                  }
                />
              </label>
              <details>
                <summary>Develop idea</summary>
                {fields.map((field) => (
                  <label key={field}>
                    {labels[field]}
                    {field === "preferredFormat" ? (
                      <select
                        value={value.development[field]}
                        onChange={(event) =>
                          edit({
                            ...value,
                            development: {
                              ...value.development,
                              preferredFormat:
                                event.target.value === "linkedin" ||
                                event.target.value === "x"
                                  ? event.target.value
                                  : "",
                            },
                          })
                        }
                      >
                        <option value="">Undecided</option>
                        <option value="linkedin">LinkedIn</option>
                        <option value="x">X</option>
                      </select>
                    ) : (
                      <textarea
                        rows={2}
                        value={value.development[field]}
                        onChange={(event) =>
                          edit({
                            ...value,
                            development: {
                              ...value.development,
                              [field]: event.target.value,
                            },
                          })
                        }
                      />
                    )}
                  </label>
                ))}
              </details>
              <label>
                Triage
                <select
                  value={value.triage}
                  onChange={(event) =>
                    edit({
                      ...value,
                      triage:
                        event.target.value === "ready" ||
                        event.target.value === "exploring"
                          ? event.target.value
                          : "captured",
                    })
                  }
                >
                  <option value="captured">Captured</option>
                  <option value="exploring">Exploring</option>
                  <option value="ready">Ready for project</option>
                </select>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={value.starred}
                  onChange={(event) =>
                    edit({ ...value, starred: event.target.checked })
                  }
                />
                Starred
              </label>
              <Tags
                key={`${idea.id}:${!draft.dirty ? idea.version : draft.base}`}
                tags={value.tags}
                onChange={(tags) => edit({ ...value, tags })}
              />
              <div className="button-row">
                <button
                  className="primary"
                  disabled={draft.saving || !draft.dirty}
                  onClick={() => save()}
                >
                  Save idea
                </button>
                <span>
                  {draft.saving ? "Saving" : draft.dirty ? "Unsaved" : "Saved"}
                </span>
                {draft.dirty && draft.base !== idea.version && (
                  <>
                    <details>
                      <summary>Compare saved version</summary>
                      <pre>{JSON.stringify(idea.value, null, 2)}</pre>
                    </details>
                    <button disabled={draft.saving} onClick={() => save(true)}>
                      Save my version
                    </button>
                    <button
                      onClick={() =>
                        setDrafts((previous) => ({
                          ...previous,
                          [idea.id]: {
                            value: idea.value,
                            base: idea.version,
                            dirty: false,
                            saving: false,
                          },
                        }))
                      }
                    >
                      Discard draft and load saved version
                    </button>
                  </>
                )}
                <button
                  disabled={epoch === null}
                  onClick={() =>
                    epoch !== null &&
                    void session.mutate((expectedRevision) =>
                      api.setIdeaArchived({
                        expectedRevision,
                        expectedAccountEpoch: epoch,
                        ideaId: idea.id,
                        expectedIdeaVersion: idea.version,
                        archived: !idea.archived,
                      }),
                    )
                  }
                >
                  {idea.archived ? "Restore idea" : "Archive idea"}
                </button>
              </div>
              <p role="status">{notice}</p>
            </section>
            <section className="content-panel">
              <h2>Sources</h2>
              <p>
                References retain the exact source revision and excerpt you
                chose.
              </p>
              {idea.sources.map((ref) => (
                <IdeaSourceReference
                  key={ref.id}
                  reference={ref}
                  idea={idea}
                  workspace={workspace}
                  api={api}
                  session={session}
                />
              ))}
              <label>
                Source from library
                <select
                  value={sourceId}
                  onChange={(event) => { setSourceId(event.target.value); setExcerptStart(""); }}
                >
                  <option value="">Choose a source</option>
                  {workspace.sources.map((source) => {
                    const rev = workspace.sourceRevisions.find(
                      (item) => item.id === source.revisionId,
                    );
                    return (
                      <option key={source.id} value={source.id} disabled={!rev}>
                        {rev?.title}
                      </option>
                    );
                  })}
                </select>
              </label>
              <label>
                Excerpt (optional)
                <textarea
                  value={excerpt}
                  onChange={(event) => { setExcerpt(event.target.value); setExcerptStart(""); }}
                />
              </label>
              {excerptChoices.length > 1 && excerptChoices.length <= 300 && <label>Excerpt location<select value={excerptStart} onChange={event => setExcerptStart(event.target.value)}><option value="">Choose the intended passage</option>{excerptChoices.map(choice => <option key={choice.start} value={choice.start}>{choice.label}</option>)}</select></label>}
              {excerptChoices.length > 300 && <p>Choose a longer excerpt to identify the intended passage.</p>}
              <button
                disabled={!sourceId || !sourceRevision || (!!excerpt && !chosenExcerpt) || excerptChoices.length > 300}
                onClick={() => {
                  const revisionId = head(workspace, sourceId);
                  if (epoch !== null && revisionId) {
                    const revision = workspace.sourceRevisions.find(
                      (item) => item.id === revisionId,
                    );
                    if (!revision?.text.includes(excerpt)) {
                      setNotice(
                        "The excerpt must appear exactly in the selected source.",
                      );
                      return;
                    }
                    void session
                      .mutate((expectedRevision) =>
                        api.linkIdeaSource({
                          expectedRevision,
                          expectedAccountEpoch: epoch,
                          ideaId: idea.id,
                          expectedIdeaVersion: idea.version,
                          sourceId,
                          sourceRevisionId: revisionId,
                          excerpt,
                          ...(chosenExcerpt ? { selection: { start: chosenExcerpt.start, end: chosenExcerpt.end } } : {}),
                        }),
                      )
                      .then((result) =>
                        setNotice(
                          result
                            ? "Source linked."
                            : "Source was not linked. Refresh and try again.",
                        ),
                      );
                  }
                }}
              >
                Link source
              </button>
              <details>
                <summary>Capture pasted source</summary>
                <Library
                  workspace={workspace}
                  api={api}
                  session={session}
                  projectId={null}
                  onSaved={(id) => {
                    if (selectionRef.current === idea.id) setSourceId(id);
                  }}
                />
              </details>
            </section>
            <section className="content-panel">
              <h2>Project</h2>
              {idea.projectId ? (
                <button onClick={() => openProject(idea.projectId!)}>
                  Open project
                  {workspace.projects.find((p) => p.id === idea.projectId)
                    ?.archived
                    ? " (archived)"
                    : ""}
                </button>
              ) : (
                <>
                  <p>
                    Conversion copies the selected saved fields and source
                    snapshots into a new project. Later edits here do not change
                    that project.
                  </p>
                  {!preview ? (
                    <button onClick={startPreview}>Preview conversion</button>
                  ) : (
                    <>
                      <label>
                        Project name
                        <input
                          value={projectName}
                          onChange={(event) =>
                            setProjectName(event.target.value)
                          }
                        />
                      </label>
                      <h3>Saved development fields</h3>
                      {fields.map((field) => (
                        <label className="check" key={field}>
                          <input
                            type="checkbox"
                            checked={selectedFields.includes(field)}
                            onChange={(event) =>
                              setSelectedFields(
                                event.target.checked
                                  ? [...selectedFields, field]
                                  : selectedFields.filter((v) => v !== field),
                              )
                            }
                          />
                          {labels[field]}:{" "}
                          {idea.value.development[field] || "Empty"}
                        </label>
                      ))}
                      <h3>Source snapshots</h3>
                      {idea.sources.map((source) => (
                        <div key={source.id}>
                          <label className="check">
                            <input
                              type="checkbox"
                              disabled={missingReference(workspace, source) && !selectedSources.includes(source.id)}
                              checked={selectedSources.includes(source.id)}
                              onChange={(event) =>
                                setSelectedSources(
                                  event.target.checked
                                    ? [...selectedSources, source.id]
                                    : selectedSources.filter(
                                        (v) => v !== source.id,
                                      ),
                                )
                              }
                            />
                            {source.title} · revision {source.sourceRevisionId}{" "}
                            · {new Date(source.createdAt).toLocaleDateString()}
                            {missingReference(workspace, source)
                              ? " · Missing revision"
                              : ""}
                          </label>
                          <details>
                            <summary>Inspect snapshot</summary>
                            <p className="preserve">
                              {source.excerpt || source.sourceText}
                            </p>
                            <p>
                              {source.excerpt
                                ? "Selected excerpt"
                                : "Full source"}
                            </p>
                          </details>
                        </div>
                      ))}
                      {(stalePreview || draft.dirty) && (
                        <p>
                          Saved idea or sources changed, or you have unsaved
                          edits. Save and refresh the preview before converting.
                        </p>
                      )}
                      <div className="button-row">
                        <button onClick={startPreview}>Refresh preview</button>
                        <button
                          className="primary"
                          disabled={
                            stalePreview ||
                            draft.dirty ||
                            !projectName.trim() ||
                            epoch === null
                          }
                          onClick={() => {
                            if (epoch !== null)
                              void session
                                .mutate((expectedRevision) =>
                                  api.convertIdea({
                                    expectedRevision,
                                    expectedAccountEpoch: epoch,
                                    ideaId: idea.id,
                                    expectedIdeaVersion: preview.version,
                                    name: projectName,
                                    fields: selectedFields,
                                    sourceSelections: availableSelections(preview.heads, selectedSources, id => {
                                      const source = idea.sources.find(item => item.id === id);
                                      return !!source && !missingReference(workspace, source);
                                    }),
                                  }),
                                )
                                .then((result) => {
                                  if (result?.id) openProject(result.id);
                                  else
                                    setNotice(
                                      "Conversion was not acknowledged. Refresh the workspace before retrying.",
                                    );
                                });
                          }}
                        >
                          Create project
                        </button>
                      </div>
                    </>
                  )}
                </>
              )}
            </section>
            <IdeaChat
              key={idea.id}
              idea={idea}
              workspace={workspace}
              api={api}
              session={session}
              dirty={draft.dirty}
              prompt={prompts[idea.id] ?? ""}
              setPrompt={(text) =>
                setPrompts((previous) => ({ ...previous, [idea.id]: text }))
              }
              currentPrompt={() => promptsRef.current[idea.id] ?? ""}
              purpose={purpose}
              setPurpose={setPurpose}
              history={history}
              setHistory={setHistory}
              selected={chatSources}
              setSelected={setChatSources}
            />
          </>
        )
      )}
    </div>
  );
}

type ChatProps = {
  idea: Idea;
  workspace: Workspace;
  api: ContentApi;
  session: Session;
  dirty: boolean;
  prompt: string;
  setPrompt: (value: string) => void;
  currentPrompt: () => string;
  purpose: "chat" | "angles";
  setPurpose: (value: "chat" | "angles") => void;
  history: boolean;
  setHistory: (value: boolean) => void;
  selected: string[];
  setSelected: (value: string[]) => void;
};
function IdeaChat({
  idea,
  workspace,
  api,
  session,
  dirty,
  prompt,
  setPrompt,
  currentPrompt,
  purpose,
  setPurpose,
  history,
  setHistory,
  selected,
  setSelected,
}: ChatProps) {
  const [notice, setNotice] = useState("");
  const epoch = session.accountEpoch;
  const send = () => {
    if (!prompt.trim() || epoch === null || dirty) return;
    const submitted = prompt;
    void session
      .mutate((expectedRevision) =>
        api.startIdeaAssistance({
          expectedRevision,
          expectedAccountEpoch: epoch,
          ideaId: idea.id,
          expectedIdeaVersion: idea.version,
          sourceReferenceIds: selected.filter((id) =>
            idea.sources.some(
              (source) =>
                source.id === id && !missingReference(workspace, source),
            ),
          ),
          includeHistory: history,
          purpose,
          prompt: submitted,
        }),
      )
      .then((result) => {
        if (result && currentPrompt() === submitted) setPrompt("");
        setNotice(
          result
            ? "Request sent."
            : "Request was not acknowledged. Your message is retained.",
        );
      });
  };
  return (
    <section className="content-panel">
      <h2>Idea assistant</h2>
      <p>
        Context: {ideaLabel(idea)}.
        Nothing changes until you apply a proposal.
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={history}
          onChange={(event) => setHistory(event.target.checked)}
        />
        Include idea conversation history
      </label>
      {idea.sources.map((source) => (
        <label className="check" key={source.id}>
          <input
            type="checkbox"
            disabled={missingReference(workspace, source) && !selected.includes(source.id)}
            checked={selected.includes(source.id)}
            onChange={(event) =>
              setSelected(
                event.target.checked
                  ? [...selected, source.id]
                  : selected.filter((id) => id !== source.id),
              )
            }
          />
          {source.title}
          {missingReference(workspace, source) ? " · Missing revision" : ""}
        </label>
      ))}
      {(workspace.ideaMessages ?? [])
        .filter((message) => message.ideaId === idea.id)
        .map((message) => (
          <div className="chat-message" key={message.id}>
            <strong>{message.role === "user" ? "You" : "Assistant"}</strong>
            <p className="preserve">{message.text}</p>
          </div>
        ))}
      {(workspace.ideaRequests ?? [])
        .filter((request) => request.ideaId === idea.id)
        .map((request) => (
          <div className="request-row" key={request.id}>
            {request.purpose} · {request.status} {request.error}
            {(request.status === "pending" || request.status === "running") && (
              <button
                onClick={() =>
                  epoch !== null &&
                  void session.mutate((expectedRevision) =>
                    api.stopIdeaAssistance({
                      expectedRevision,
                      expectedAccountEpoch: epoch,
                      requestId: request.id,
                    }),
                  )
                }
              >
                Stop
              </button>
            )}
            {(request.status === "failed" || request.status === "stopped") && (
              <button
                onClick={() =>
                  epoch !== null &&
                  void session.mutate((expectedRevision) =>
                    api.retryIdeaAssistance({
                      expectedRevision,
                      expectedAccountEpoch: epoch,
                      requestId: request.id,
                    }),
                  )
                }
              >
                Retry
              </button>
            )}
          </div>
        ))}
      {(workspace.ideaProposals ?? [])
        .filter((proposal) => proposal.ideaId === idea.id)
        .map((proposal) => {
          const request = (workspace.ideaRequests ?? []).find(
            (item) => item.id === proposal.requestId,
          );
          const stale =
            dirty ||
            idea.version !== proposal.ideaVersion ||
            !request ||
            request.sourceHeads.some(
              (source) =>
                head(workspace, source.sourceId) !== source.revisionId,
            ) ||
            request.sourceReferenceIds.some((id) => {
              const source = idea.sources.find((item) => item.id === id);
              return !source || missingReference(workspace, source);
            });
          return (
            <IdeaProposalCard
              key={proposal.id}
              proposal={proposal}
              stale={stale}
              api={api}
              session={session}
              idea={idea}
            />
          );
        })}
      <label>
        Request type
        <select
          value={purpose}
          onChange={(event) =>
            setPurpose(event.target.value === "angles" ? "angles" : "chat")
          }
        >
          <option value="chat">Discuss</option>
          <option value="angles">Find angles</option>
        </select>
      </label>
      <label>
        Message
        <textarea
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          rows={4}
        />
      </label>
      <button
        className="primary"
        disabled={!prompt.trim() || dirty}
        onClick={send}
      >
        Send request
      </button>
      {dirty && <p>Save the idea before requesting assistance.</p>}
      <p role="status">{notice}</p>
    </section>
  );
}
function IdeaProposalCard({
  proposal,
  stale,
  api,
  session,
  idea,
}: {
  proposal: NonNullable<Workspace["ideaProposals"]>[number];
  stale: boolean;
  api: ContentApi;
  session: Session;
  idea: Idea;
}) {
  const [draftChange, setChange] = useState<IdeaChange>(proposal.change);
  const change =
    proposal.status === "open"
      ? draftChange
      : (proposal.appliedChange ?? proposal.change);
  const [editing, setEditing] = useState(false);
  const epoch = session.accountEpoch;
  const apply = (editedChange: IdeaChange | null) => {
    if (epoch !== null)
      void session.mutate((expectedRevision) =>
        api.applyIdeaProposal({
          expectedRevision,
          expectedAccountEpoch: epoch,
          proposalId: proposal.id,
          editedChange,
        }),
      );
  };
  return (
    <div className="proposal">
      <strong>Proposal · {proposal.status}</strong>
      <p>{proposal.explanation}</p>
      {stale && proposal.status === "open" && (
        <p>Idea or source context changed. Request a fresh proposal.</p>
      )}
      {change.kind === "note" && (
        <p>This note will be appended to existing notes.</p>
      )}
      {(change.kind === "note" || change.kind === "discussion") && (
        <label>
          Text
          <textarea
            readOnly={!editing}
            value={change.text}
            onChange={(event) =>
              setChange({ ...change, text: event.target.value })
            }
          />
        </label>
      )}
      {change.kind === "development" &&
        fields.map((field) => (
          <label key={field}>
            {labels[field]}
            {field === "preferredFormat" ? (
              <select
                disabled={!editing}
                value={change.value.preferredFormat}
                onChange={(event) =>
                  setChange({
                    ...change,
                    value: {
                      ...change.value,
                      preferredFormat:
                        event.target.value === "linkedin" ||
                        event.target.value === "x"
                          ? event.target.value
                          : "",
                    },
                  })
                }
              >
                <option value="">Undecided</option>
                <option value="linkedin">LinkedIn</option>
                <option value="x">X</option>
              </select>
            ) : (
              <textarea
                readOnly={!editing}
                value={change.value[field]}
                onChange={(event) =>
                  setChange({
                    ...change,
                    value: { ...change.value, [field]: event.target.value },
                  })
                }
              />
            )}
          </label>
        ))}
      {change.kind === "angles" &&
        change.angles.map((angle, index) => (
          <div key={index}>
            {(["angle", "benefit", "support", "gaps"] as const).map((field) => (
              <label key={field}>
                {field}
                <textarea
                  readOnly={!editing}
                  value={angle[field]}
                  onChange={(event) =>
                    setChange({
                      ...change,
                      angles: change.angles.map((item, i) =>
                        i === index
                          ? { ...item, [field]: event.target.value }
                          : item,
                      ),
                    })
                  }
                />
              </label>
            ))}
            {proposal.status === "open" && (
              <button
                disabled={stale}
                onClick={() =>
                  apply({
                    kind: "development",
                    value: {
                      ...idea.value.development,
                      angle: angle.angle,
                      benefit: angle.benefit,
                    },
                  })
                }
              >
                Use this angle
              </button>
            )}
          </div>
        ))}
      {proposal.status === "open" && (
        <div className="button-row">
          <button onClick={() => setEditing(!editing)}>
            {editing ? "Done editing" : "Edit"}
          </button>
          {(change.kind === "note" || change.kind === "development") && (
            <button disabled={stale} onClick={() => apply(change)}>
              {change.kind === "note" ? "Append note" : "Apply"}
            </button>
          )}
          {change.kind === "discussion" && (
            <button
              disabled={stale}
              onClick={() => apply({ kind: "note", text: change.text })}
            >
              Save as note
            </button>
          )}
          <button
            onClick={() =>
              epoch !== null &&
              void session.mutate((expectedRevision) =>
                api.dismissIdeaProposal({
                  expectedRevision,
                  expectedAccountEpoch: epoch,
                  proposalId: proposal.id,
                }),
              )
            }
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}

function Tags({
  tags,
  onChange,
}: {
  tags: string[];
  onChange: (tags: string[]) => void;
}) {
  const [text, setText] = useState(tags.join(", "));
  return (
    <label>
      Tags, separated by commas
      <input
        value={text}
        onChange={(event) => {
          const value = event.target.value;
          setText(value);
          onChange(
            value
              .split(",")
              .map((tag) => tag.trim())
              .filter(Boolean),
          );
        }}
      />
    </label>
  );
}

function IdeaSourceReference({
  reference,
  idea,
  workspace,
  api,
  session,
}: {
  reference: Idea["sources"][number];
  idea: Idea;
  workspace: Workspace;
  api: ContentApi;
  session: Session;
}) {
  const [excerpt, setExcerpt] = useState("");
  const [notice, setNotice] = useState("");
  const latest = workspace.sourceRevisions.find(
    (item) => item.id === head(workspace, reference.sourceId),
  );
  const saved = workspace.sourceRevisions.find(item => item.id === reference.sourceRevisionId);
  const [location, setLocation] = useState("");
  const choices = importedExcerptChoices(latest, excerpt);
  const chosen = choices.length === 1 ? choices[0] : choices.find(item => String(item.start) === location);
  const missing = missingReference(workspace, reference);
  const add = () => {
    if (!latest || session.accountEpoch === null) return;
    if (excerpt && !latest.text.includes(excerpt)) {
      setNotice("The excerpt must appear exactly in the latest source.");
      return;
    }
    const epoch = session.accountEpoch;
    void session
      .mutate((expectedRevision) =>
        api.linkIdeaSource({
          expectedRevision,
          expectedAccountEpoch: epoch,
          ideaId: idea.id,
          expectedIdeaVersion: idea.version,
          sourceId: reference.sourceId,
          sourceRevisionId: latest.id,
          ...(chosen ? { selection: { start: chosen.start, end: chosen.end } } : {}),
          excerpt,
        }),
      )
      .then((result) =>
        setNotice(
          result
            ? "Latest revision added as a separate reference."
            : "Source was not added. Refresh and try again.",
        ),
      );
  };
  return (
    <details>
      <summary>
        {reference.title} ·{" "}
        {missing
          ? "Missing revision"
          : latest?.id !== reference.sourceRevisionId
            ? "Updated"
            : "Current"}
      </summary>
      <p>
        Saved revision {reference.sourceRevisionId} ·{" "}
        {new Date(reference.createdAt).toLocaleString()}
      </p>
      <strong>Saved source</strong>
      {saved?.web && <WebAttribution revision={saved} />}
      <p className="preserve">{reference.selection && reference.excerpt ? <>
        {reference.sourceText.slice(0, reference.selection.start)}
        <mark>{reference.sourceText.slice(reference.selection.start, reference.selection.end)}</mark>
        {reference.sourceText.slice(reference.selection.end)}
      </> : reference.sourceText}</p>
      <strong>Excerpt</strong>
      <p className="preserve">{reference.excerpt || "Full source selected"}</p>
      {latest && latest.id !== reference.sourceRevisionId && (
        <>
          <strong>Latest source</strong>
          <p className="preserve">{latest.text}</p>
          <label>
            New excerpt (leave blank for full latest source)
            <textarea
              value={excerpt}
              onChange={(event) => setExcerpt(event.target.value)}
            />
          </label>
          {choices.length > 1 && choices.length <= 300 && <label>New excerpt location
            <select value={location} onChange={event => setLocation(event.target.value)}>
              <option value="">Choose the occurrence</option>
              {choices.map(item => <option key={item.start} value={item.start}>{item.label}</option>)}
            </select>
          </label>}
          {choices.length > 300 && <p>Choose a longer excerpt to identify the intended passage.</p>}
          <button disabled={choices.length > 300 || (choices.length > 1 && !chosen)} onClick={add}>Add latest as another reference</button>
          <p role="status">{notice}</p>
        </>
      )}
      <button
        onClick={() =>
          session.accountEpoch !== null &&
          void session.mutate((expectedRevision) =>
            api.removeIdeaSource({
              expectedRevision,
              expectedAccountEpoch: session.accountEpoch!,
              ideaId: idea.id,
              expectedIdeaVersion: idea.version,
              referenceId: reference.id,
            }),
          )
        }
      >
        Remove reference
      </button>
    </details>
  );
}
