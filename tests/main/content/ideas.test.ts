import { describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { resourceHandleBrand } from "../../../src/electron-main/persistence/types";
import { ResourceWriteError } from "../../../src/electron-main/persistence/public";
import type { ResourceHandle } from "../../../src/electron-main/persistence/public";
import type { Result } from "../../../src/shared/types/ipc";
import type { Change } from "../../../src/shared/schemas/content";
import type { ContentServices } from "../../../src/electron-main/features/content/services";
vi.mock("../../../src/electron-main/startup/delivery", () => ({
  deliverApprovedText: async () => true,
}));
import { createStore } from "../../../src/electron-main/features/content/store";
const allowed = { isAuthorized: () => true };
const code = <T>(r: Result<T>) => (r.ok ? "OK" : r.error.code);
const value = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
};
function fixture() {
  let raw: string | null = null;
  const handle: ResourceHandle<"content.workspace"> = {
    [resourceHandleBrand]: {
      resource: "content.workspace",
      invariant: (v) => v,
    },
    read: async () => raw,
    replace: async (text) => {
      raw = text;
    },
  };
  const services: ContentServices = {
    getAccount: () => ({
      epoch: 0,
      configured: false,
      mode: "device",
      email: "",
      aiAvailable: false,
    }),
    signIn: async () => ({ ok: true, value: { status: "signedIn" } }),
    signUp: async () => ({ ok: true, value: { status: "checkEmail" } }),
    signOut: async () => ({ ok: true, value: { status: "signedOut" } }),
    recoverAccount: async () => ({ ok: true, value: { status: "checkEmail" } }),
    loadWorkspace: async () => ({ ok: true, value: null }),
    saveWorkspace: async () => ({ ok: true, value: null }),
    generate: async () => {
      throw new Error("unavailable");
    },
    dispose: () => {},
  };
  return {
    handle, services, bytes: () => raw, setRaw: (text: string) => { raw = text; },
    freshHandle: (): ResourceHandle<"content.workspace"> => ({
      [resourceHandleBrand]: { resource: "content.workspace", invariant: v => v },
      read: async () => raw,
      replace: async text => { raw = text; },
    }),
  };
}
describe("idea backlog", () => {
  it("preserves calendar plans through idea conversion and restart", async () => {
    const f = fixture(), store = await createStore(f.handle, () => {}, f.services);
    const existingProject = value(await store.createProject({ expectedRevision: 0, name: "Existing project" }, allowed)).id!;
    const existingPiece = value(await store.createPiece({ expectedRevision: 1, projectId: existingProject, name: "Planned post", channel: "linkedin" }, allowed)).id!;
    value(await store.savePlan({ expectedRevision: 2, pieceId: existingPiece, expectedPlanVersionId: null, details: { kind: "date", date: "2026-11-20", preparationDate: null } }, allowed));
    let snapshot = value(await store.readWorkspace(null, allowed));
    const previousCalendar = structuredClone(snapshot.calendar);
    const captured = value(await store.captureIdea({ expectedRevision: snapshot.revision, expectedAccountEpoch: 0, captureId: randomUUID(), text: "A separate thought", title: "" }, allowed));
    const converted = value(await store.convertIdea({ expectedRevision: captured.revision, expectedAccountEpoch: 0, ideaId: captured.id!, expectedIdeaVersion: 0, name: "Converted idea", sourceSelections: [], fields: [] }, allowed));
    snapshot = value(await store.readWorkspace(null, allowed));
    expect(snapshot.calendar).toEqual(previousCalendar);
    expect(snapshot.pieces.filter(piece => piece.projectId === converted.id)).toHaveLength(0);
    expect(Object.values(snapshot.briefs.find(brief => brief.projectId === converted.id)!.value).every(field => field === "")).toBe(true);
    const created = value(await store.createPiece({ expectedRevision: snapshot.revision, projectId: converted.id!, name: "First output", channel: "x" }, allowed));
    value(await store.savePlan({ expectedRevision: created.revision, pieceId: created.id!, expectedPlanVersionId: null, details: { kind: "date", date: "2026-11-21", preparationDate: null } }, allowed));
    snapshot = value(await store.readWorkspace(null, allowed));
    await store.dispose();
    const reopened = await createStore(f.freshHandle(), () => {}, f.services);
    try {
      const restored = value(await reopened.readWorkspace(null, allowed));
      expect(restored).toEqual(snapshot);
      expect(restored.ideas![0]!.projectId).toBe(converted.id);
      expect(restored.calendar!.plans.map(plan => plan.pieceId)).toEqual([existingPiece, created.id]);
      expect(restored.publications).toHaveLength(0);
    } finally { await reopened.dispose(); }
  });
  it("records conversation activity without invalidating its proposal version", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-15T00:00:00.000Z"));
    const f = fixture();
    f.services.generateIdea = async () => ({ change: { kind: "note", text: "A question to investigate" }, explanation: "A proposal" });
    const store = await createStore(f.handle, () => {}, f.services);
    try {
      const captured = value(await store.captureIdea({ expectedRevision: 0, expectedAccountEpoch: 0, captureId: randomUUID(), text: "A thought", title: "" }, allowed));
      vi.setSystemTime(new Date("2026-11-16T00:00:00.000Z"));
      value(await store.startIdeaAssistance({ expectedRevision: captured.revision, expectedAccountEpoch: 0, ideaId: captured.id!, expectedIdeaVersion: 0, sourceReferenceIds: [], includeHistory: false, purpose: "chat", prompt: "Suggest a question" }, allowed));
      let snapshot = value(await store.readWorkspace(null, allowed));
      for (let n = 0; n < 20 && snapshot.ideaProposals?.length === 0; n++) snapshot = value(await store.readWorkspace(null, allowed));
      expect(snapshot.ideas![0]!.updatedAt).toBe("2026-11-16T00:00:00.000Z");
      expect(snapshot.ideas![0]!.version).toBe(0);
      expect(snapshot.ideaProposals![0]!.ideaVersion).toBe(0);
    } finally {
      await store.dispose();
      vi.useRealTimers();
    }
  });
  it("replays capture before revision checks and keeps account scope", async () => {
    const f = fixture(), store = await createStore(f.handle, () => {}, f.services), captureId = randomUUID();
    const input = { expectedRevision: 0, expectedAccountEpoch: 0, captureId, text: "Original thought", title: "Title" };
    const first = value(await store.captureIdea(input, allowed));
    expect(value(await store.captureIdea(input, allowed))).toEqual(first);
    expect(code(await store.captureIdea({ ...input, text: "Different" }, allowed))).toBe("CONFLICT");
    expect(code(await store.captureIdea({ ...input, expectedAccountEpoch: 1 }, allowed))).toBe("CONFLICT");
    const state = value(await store.readWorkspace(null, allowed));
    expect(state.ideas).toHaveLength(1);
    await store.dispose();
  });
  it("copies selected snapshots once and rejects stale versions and heads", async () => {
    const f = fixture(), store = await createStore(f.handle, () => {}, f.services);
    const ideaId = value(await store.captureIdea({ expectedRevision: 0, expectedAccountEpoch: 0, captureId: randomUUID(), text: "Thought", title: "Idea" }, allowed)).id!;
    const sourceId = value(await store.saveSource({ expectedRevision: 1, sourceId: null, title: "Source", kind: "notes", text: "Full source excerpt here", reference: "", tags: [] }, allowed)).id!;
    let state = value(await store.readWorkspace(null, allowed));
    const sourceRevisionId = state.sources.find(x => x.id === sourceId)!.revisionId;
    const ref = value(await store.linkIdeaSource({ expectedRevision: state.revision, expectedAccountEpoch: 0, ideaId, expectedIdeaVersion: 0, sourceId, sourceRevisionId, excerpt: "excerpt" }, allowed)).id!;
    state = value(await store.readWorkspace(null, allowed));
    expect(code(await store.saveIdea({ expectedRevision: state.revision, expectedAccountEpoch: 0, ideaId, expectedIdeaVersion: 0, value: state.ideas![0]!.value }, allowed))).toBe("CONFLICT");
    const input = { expectedRevision: state.revision, expectedAccountEpoch: 0, ideaId, expectedIdeaVersion: 1, name: "Project", sourceSelections: [{ referenceId: ref, observedHeadRevisionId: randomUUID() }], fields: [] };
    expect(code(await store.convertIdea(input, allowed))).toBe("CONFLICT");
    const result = value(await store.convertIdea({ ...input, sourceSelections: [{ referenceId: ref, observedHeadRevisionId: sourceRevisionId }] }, allowed));
    state = value(await store.readWorkspace(null, allowed));
    expect(state.projects).toHaveLength(1);
    expect(state.sourceRevisions.find(x => x.provenance?.referenceId === ref)).toMatchObject({ text: "excerpt", provenance: { sourceRevisionId, excerpt: "excerpt" } });
    expect(value(await store.convertIdea(input, allowed)).id).toBe(result.id);
    expect(value(await store.readWorkspace(null, allowed)).projects).toHaveLength(1);
    await store.dispose();
  });
  it("keeps delayed assistance attached to its idea and rejects stale apply", async () => {
    const f = fixture();
    let resolve!: (value: { change: { kind: "note"; text: string }; explanation: string }) => void;
    f.services.generateIdea = () => new Promise(r => { resolve = r; });
    const store = await createStore(f.handle, () => {}, f.services);
    const id = value(await store.captureIdea({ expectedRevision: 0, expectedAccountEpoch: 0, captureId: randomUUID(), text: "Thought", title: "Idea" }, allowed)).id!;
    value(await store.startIdeaAssistance({ expectedRevision: 1, expectedAccountEpoch: 0, ideaId: id, expectedIdeaVersion: 0, sourceReferenceIds: [], includeHistory: false, purpose: "chat", prompt: "Help" }, allowed));
    let state = value(await store.readWorkspace(null, allowed));
    while (!resolve) { await new Promise(r => setTimeout(r, 0)); }
    state = value(await store.readWorkspace(null, allowed));
    const current = state.ideas![0]!;
    value(await store.saveIdea({ expectedRevision: state.revision, expectedAccountEpoch: 0, ideaId: id, expectedIdeaVersion: 0, value: { ...current.value, notes: "Newer wording" } }, allowed));
    resolve({ change: { kind: "note", text: "AI wording" }, explanation: "Suggestion" });
    for (let n = 0; n < 100; n++) { state = value(await store.readWorkspace(null, allowed)); if (state.ideaProposals!.length) break; await new Promise(r => setTimeout(r, 0)); }
    const proposal = state.ideaProposals![0]!;
    expect(proposal.ideaId).toBe(id);
    expect(code(await store.applyIdeaProposal({ expectedRevision: state.revision, expectedAccountEpoch: 0, proposalId: proposal.id, editedChange: null }, allowed))).toBe("CONFLICT");
    expect(value(await store.readWorkspace(null, allowed)).ideas![0]!.value.notes).toBe("Newer wording");
    await store.dispose();
  });
  it("retains archived ideas and rejects removed source references", async () => {
    const f = fixture(), store = await createStore(f.handle, () => {}, f.services);
    const id = value(await store.captureIdea({ expectedRevision: 0, expectedAccountEpoch: 0, captureId: randomUUID(), text: "Thought", title: "Idea" }, allowed)).id!;
    const sid = value(await store.saveSource({ expectedRevision: 1, sourceId: null, title: "Source", kind: "notes", text: "Source text", reference: "", tags: [] }, allowed)).id!;
    let state = value(await store.readWorkspace(null, allowed));
    const rid = state.sources[0]!.revisionId;
    const ref = value(await store.linkIdeaSource({ expectedRevision: 2, expectedAccountEpoch: 0, ideaId: id, expectedIdeaVersion: 0, sourceId: sid, sourceRevisionId: rid, excerpt: "Source" }, allowed)).id!;
    value(await store.removeIdeaSource({ expectedRevision: 3, expectedAccountEpoch: 0, ideaId: id, expectedIdeaVersion: 1, referenceId: ref }, allowed));
    value(await store.setIdeaArchived({ expectedRevision: 4, expectedAccountEpoch: 0, ideaId: id, expectedIdeaVersion: 2, archived: true }, allowed));
    state = value(await store.readWorkspace(null, allowed));
    expect(state.ideas![0]!.archived).toBe(true);
    expect(code(await store.convertIdea({ expectedRevision: state.revision, expectedAccountEpoch: 0, ideaId: id, expectedIdeaVersion: 3, name: "Project", sourceSelections: [{ referenceId: ref, observedHeadRevisionId: rid }], fields: [] }, allowed))).toBe("NOT_FOUND");
    await store.dispose();
  });
  it.each([false, true])("reconciles conversion after replacement failure committed=%s", async committed => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const ideaId = value(await store.captureIdea({ expectedRevision: 0, expectedAccountEpoch: 0, captureId: randomUUID(), text: "Thought", title: "Idea" }, allowed)).id!;
    const replace = f.handle.replace;
    f.handle.replace = async text => { if (committed) await replace(text); throw new ResourceWriteError(committed); };
    const input = { expectedRevision: 1, expectedAccountEpoch: 0, ideaId, expectedIdeaVersion: 0, name: "Project", sourceSelections: [], fields: [] };
    expect(code(await store.convertIdea(input, allowed))).toBe("STORE_UNAVAILABLE");
    await store.dispose();
    const reopened = await createStore(f.freshHandle(), () => {}, f.services);
    const snapshot = value(await reopened.readWorkspace(null, allowed));
    expect(snapshot.projects).toHaveLength(committed ? 1 : 0);
    const converted = value(await reopened.convertIdea(input, allowed));
    expect(value(await reopened.readWorkspace(null, allowed)).projects).toHaveLength(1);
    if (committed) expect(converted.id).toBe(snapshot.projects[0]!.id);
    await reopened.dispose();
  });
  it("serializes concurrent conversion attempts into one project", async () => {
    const f = fixture(), store = await createStore(f.handle, () => {}, f.services);
    const ideaId = value(await store.captureIdea({ expectedRevision: 0, expectedAccountEpoch: 0, captureId: randomUUID(), text: "Thought", title: "Idea" }, allowed)).id!;
    const input = { expectedRevision: 1, expectedAccountEpoch: 0, ideaId, expectedIdeaVersion: 0, name: "Project", sourceSelections: [], fields: [] };
    const [first, second] = await Promise.all([store.convertIdea(input, allowed), store.convertIdea(input, allowed)]);
    expect(value(first).id).toBe(value(second).id);
    expect(value(await store.readWorkspace(null, allowed)).projects).toHaveLength(1);
    await store.dispose();
  });
  it("appends edited note proposals without changing triage or priority", async () => {
    const f = fixture();
    f.services.generateIdea = async () => ({ change: { kind: "note", text: "Proposed" }, explanation: "Suggestion" });
    const store = await createStore(f.handle, () => {}, f.services);
    const id = value(await store.captureIdea({ expectedRevision: 0, expectedAccountEpoch: 0, captureId: randomUUID(), text: "Thought", title: "Idea" }, allowed)).id!;
    let state = value(await store.readWorkspace(null, allowed));
    value(await store.saveIdea({ expectedRevision: state.revision, expectedAccountEpoch: 0, ideaId: id, expectedIdeaVersion: 0, value: { ...state.ideas![0]!.value, notes: "Existing", starred: true, triage: "ready" } }, allowed));
    value(await store.startIdeaAssistance({ expectedRevision: 2, expectedAccountEpoch: 0, ideaId: id, expectedIdeaVersion: 1, sourceReferenceIds: [], includeHistory: false, purpose: "chat", prompt: "Help" }, allowed));
    await vi.waitFor(async () => { state = value(await store.readWorkspace(null, allowed)); expect(state.ideaProposals).toHaveLength(1); });
    value(await store.applyIdeaProposal({ expectedRevision: state.revision, expectedAccountEpoch: 0, proposalId: state.ideaProposals![0]!.id, editedChange: { kind: "note", text: "Edited" } }, allowed));
    state = value(await store.readWorkspace(null, allowed));
    expect(state.ideas![0]!.value).toMatchObject({ notes: "Existing\n\nEdited", starred: true, triage: "ready" });
    await store.dispose();
  });
  it.each(["missing source", "missing revision", "changed snapshot"])('rejects %s as conversion evidence', async mode => {
    const f = fixture(), store = await createStore(f.handle, () => {}, f.services);
    const ideaId = value(await store.captureIdea({ expectedRevision: 0, expectedAccountEpoch: 0, captureId: randomUUID(), text: "Thought", title: "Idea" }, allowed)).id!;
    const sourceId = value(await store.saveSource({ expectedRevision: 1, sourceId: null, title: "Source", kind: "notes", text: "Original source", reference: "", tags: [] }, allowed)).id!;
    let state = value(await store.readWorkspace(null, allowed));
    const revisionId = state.sources[0]!.revisionId;
    const referenceId = value(await store.linkIdeaSource({ expectedRevision: 2, expectedAccountEpoch: 0, ideaId, expectedIdeaVersion: 0, sourceId, sourceRevisionId: revisionId, excerpt: "Original" }, allowed)).id!;
    value(await store.saveSource({ expectedRevision: 3, sourceId, title: "New", kind: "notes", text: "New source", reference: "", tags: [] }, allowed));
    state = value(await store.readWorkspace(null, allowed));
    await store.dispose();
    if (mode === "missing source") { state.sources = []; state.sourceRevisions = []; }
    if (mode === "missing revision") state.sourceRevisions = state.sourceRevisions.filter(r => r.id !== revisionId);
    if (mode === "changed snapshot") state.sourceRevisions.find(r => r.id === revisionId)!.text = "Altered source";
    f.setRaw(JSON.stringify(state));
    const reopened = await createStore(f.freshHandle(), () => {}, f.services);
    const observedHeadRevisionId = state.sources[0]?.revisionId ?? null;
    const result = await reopened.convertIdea({ expectedRevision: state.revision, expectedAccountEpoch: 0, ideaId, expectedIdeaVersion: 1, name: "Project", sourceSelections: [{ referenceId, observedHeadRevisionId }], fields: [] }, allowed);
    expect(code(result)).toBe(mode === "changed snapshot" ? "CONFLICT" : "NOT_FOUND");
    expect(value(await reopened.readWorkspace(null, allowed)).ideas![0]!.sources).toHaveLength(1);
    await reopened.dispose();
  });
  it('rejects applying a proposal when its historical source disappears', async () => {
    const f = fixture();
    f.services.generateIdea = async () => ({ change: { kind: "note", text: "Suggestion" }, explanation: "Suggestion" });
    const store = await createStore(f.handle, () => {}, f.services);
    const ideaId = value(await store.captureIdea({ expectedRevision: 0, expectedAccountEpoch: 0, captureId: randomUUID(), text: "Thought", title: "Idea" }, allowed)).id!;
    const sourceId = value(await store.saveSource({ expectedRevision: 1, sourceId: null, title: "Source", kind: "notes", text: "Original source", reference: "", tags: [] }, allowed)).id!;
    let state = value(await store.readWorkspace(null, allowed));
    const revisionId = state.sources[0]!.revisionId;
    const referenceId = value(await store.linkIdeaSource({ expectedRevision: 2, expectedAccountEpoch: 0, ideaId, expectedIdeaVersion: 0, sourceId, sourceRevisionId: revisionId, excerpt: "Original" }, allowed)).id!;
    value(await store.startIdeaAssistance({ expectedRevision: 3, expectedAccountEpoch: 0, ideaId, expectedIdeaVersion: 1, sourceReferenceIds: [referenceId], includeHistory: false, purpose: "chat", prompt: "Help" }, allowed));
    await vi.waitFor(async () => { state = value(await store.readWorkspace(null, allowed)); expect(state.ideaProposals).toHaveLength(1); });
    await store.dispose();
    state.sources = []; state.sourceRevisions = [];
    f.setRaw(JSON.stringify(state));
    const reopened = await createStore(f.freshHandle(), () => {}, f.services);
    expect(code(await reopened.applyIdeaProposal({ expectedRevision: state.revision, expectedAccountEpoch: 0, proposalId: state.ideaProposals![0]!.id, editedChange: null }, allowed))).toBe("NOT_FOUND");
    expect(value(await reopened.readWorkspace(null, allowed)).ideas![0]!.value.notes).toBe("");
    await reopened.dispose();
  });
});
