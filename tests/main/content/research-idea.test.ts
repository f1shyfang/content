import { describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { resourceHandleBrand } from "../../../src/electron-main/persistence/types";
import type { ResourceHandle } from "../../../src/electron-main/persistence/public";
import type { ContentServices } from "../../../src/electron-main/features/content/services";
import type { Passage, WebPreview, Workspace } from "../../../src/shared/schemas/content";
import type { Result } from "../../../src/shared/types/ipc";
import { createHash } from "node:crypto";
const digest = (text: string) => createHash("sha256").update(text).digest("hex");
import { ideaReference, newIdea, replayIdeaCapture } from "../../../src/electron-main/features/content/research-idea";
vi.mock("../../../src/electron-main/startup/delivery", () => ({ deliverApprovedText: async () => true }));
import { createStore } from "../../../src/electron-main/features/content/store";

const allowed = { isAuthorized: () => true };
const value = <T>(result: Result<T>): T => { if (!result.ok) throw new Error(result.error.code); return result.value; };
const at = "2026-11-16T10:00:00.000Z";
const blocks = ["41 of 80 participants returned.", "Ask why the others left.", "Corrected count: 39."];
const url = "https://example.com/report";

function workspace(): Workspace {
  return {
    schemaVersion: 1, revision: 0,
    brand: { name: "", description: "", audience: "", tone: "", examples: "", avoid: "" },
    projects: [], sources: [], sourceRevisions: [], briefs: [], pieces: [], pieceRevisions: [],
    reviews: [], approvals: [], publications: [], learnings: [], requests: [], proposals: [],
    messages: [], deliveries: [],
  };
}

function fixture(passages: Passage[]) {
  let raw: string | null = null;
  const handle: ResourceHandle<"content.workspace"> = {
    [resourceHandleBrand]: { resource: "content.workspace", invariant: (v) => v },
    read: async () => raw,
    replace: async (text) => { raw = text; },
  };
  const services: ContentServices = {
    getAccount: () => ({ epoch: 0, configured: false, mode: "device", email: "", aiAvailable: false }),
    signIn: async () => ({ ok: true, value: { status: "signedIn" } }),
    signUp: async () => ({ ok: true, value: { status: "checkEmail" } }),
    signOut: async () => ({ ok: true, value: { status: "signedOut" } }),
    recoverAccount: async () => ({ ok: true, value: { status: "checkEmail" } }),
    loadWorkspace: async () => ({ ok: true, value: null }),
    saveWorkspace: async () => ({ ok: true, value: null }),
    generate: async () => { throw new Error("unavailable"); },
    dispose: () => {},
    webAccountEnabled: true,
    extractArticle: async (target) => ({
      version: 1, title: "Report", byline: null, date: "2026-11-01", finalUrl: target,
      retrievedAt: new Date(Date.now() - 1000).toISOString(), extractorVersion: "1.2.0", coverage: "extracted", limitations: "",
      blocks,
    }),
    processImport: async () => ({ passages, coverage: "complete", limitations: "", durationSeconds: null }),
  };
  return { handle, services };
}

async function captured(store: Awaited<ReturnType<typeof createStore>>) {
  const previewId = randomUUID();
  value(await store.startWebPreview({ expectedAccountEpoch: 0, previewId, selector: { url } }, allowed));
  let status: WebPreview = { status: "pending" };
  for (let attempt = 0; attempt < 200 && status.status === "pending"; attempt++) {
    status = value(await store.getWebPreview({ expectedAccountEpoch: 0, previewId }, allowed));
    if (status.status === "pending") await new Promise((resolve) => setTimeout(resolve, 5));
  }
  if (status.status !== "ready") throw new Error("preview failed");
  const saved = value(await store.saveWebCapture({
    expectedRevision: 0, expectedAccountEpoch: 0, captureId: randomUUID(), projectId: null, title: "Report", tags: [],
    material: { previewId, digest: status.digest, selection: null, acceptPartial: false },
  }, allowed));
  return { preview: status, saved };
}

describe("idea reference resolution", () => {
  it("derives capture defaults", () => {
    const idea = newIdea({ expectedRevision: 0, expectedAccountEpoch: 0, captureId: randomUUID(), text: "Thought", title: "Idea" }, at);
    expect(idea).toMatchObject({ captureTitle: "Idea", originalThought: "Thought", version: 0, archived: false, projectId: null });
    expect(idea.value).toEqual({ title: "Idea", notes: "", development: { audience: "", angle: "", benefit: "", takeaway: "", preferredFormat: "" }, triage: "captured", starred: false, tags: [] });
  });

  it("requires an explicit range for repeated text and rejects a stale observed head", () => {
    const w = workspace();
    const sourceId = randomUUID(), revisionId = randomUUID();
    w.sources.push({ id: sourceId, revisionId });
    w.sourceRevisions.push({ id: revisionId, sourceId, title: "Report", kind: "research", text: "repeat\n\nrepeat", reference: url, tags: [], createdAt: at });
    const base = { expectedRevision: 0, expectedAccountEpoch: 0, ideaId: randomUUID(), expectedIdeaVersion: 0, sourceId, sourceRevisionId: revisionId, excerpt: "repeat" };
    expect(() => ideaReference(w, base)).toThrow("INVALID_INPUT");
    expect(ideaReference(w, { ...base, selection: { start: 8, end: 14 } }).selection).toEqual({ start: 8, end: 14 });
    expect(ideaReference(w, { ...base, selection: { start: 8, end: 14 }, expectedHeadId: revisionId }).sourceRevisionId).toBe(revisionId);
    expect(() => ideaReference(w, { ...base, selection: { start: 8, end: 14 }, expectedHeadId: randomUUID() })).toThrow("CONFLICT");
    expect(() => ideaReference(w, { ...base, sourceId: randomUUID() })).toThrow("NOT_FOUND");
    expect(() => ideaReference(w, { ...base, sourceRevisionId: randomUUID() })).toThrow("NOT_FOUND");
    expect(() => ideaReference(w, { ...base, excerpt: "absent", selection: undefined })).toThrow("INVALID_INPUT");
  });

  it("replays only an identical create-with-reference submission", () => {
    const w = workspace();
    const sourceId = randomUUID(), revisionId = randomUUID();
    w.sources.push({ id: sourceId, revisionId });
    w.sourceRevisions.push({ id: revisionId, sourceId, title: "Report", kind: "research", text: "Body", reference: url, tags: [], createdAt: at });
    const captureId = randomUUID(), ideaId = randomUUID();
    w.ideas = [{
      ...newIdea({ expectedRevision: 0, expectedAccountEpoch: 0, captureId, text: "Thought", title: "Idea" }, at), id: ideaId, sources: [{
        id: randomUUID(), sourceId, sourceRevisionId: revisionId, title: "Report", kind: "research", sourceText: "Body",
        reference: url, excerpt: "Body", selection: { start: 0, end: 4 }, createdAt: at,
      }],
    }];
    const input = { expectedRevision: 0, expectedAccountEpoch: 0, captureId, text: "Thought", title: "Idea", sourceId, sourceRevisionId: revisionId, excerpt: "Body", expectedHeadId: revisionId };
    expect(replayIdeaCapture(w, input)).toEqual({ id: ideaId });
    expect(() => replayIdeaCapture(w, { ...input, text: "Other" })).toThrow("CONFLICT");
    expect(() => replayIdeaCapture(w, { ...input, excerpt: "Bod" })).toThrow("CONFLICT");
    expect(() => replayIdeaCapture(w, { ...input, selection: { start: 0, end: 2 } })).toThrow("CONFLICT");
  });
});

describe("idea integration through the owner", () => {
  it("captures a thought with the exact web passage and replays it", async () => {
    const f = fixture([]);
    const store = await createStore(f.handle, () => {}, f.services);
    try {
      const { preview, saved } = await captured(store);
      const second = preview.passages[1]!;
      const input = {
        expectedAccountEpoch: 0, captureId: randomUUID(), text: "Ask why", title: "Finding",
        sourceId: saved.id, sourceRevisionId: saved.revisionId, excerpt: blocks[1]!, selection: { start: second.start, end: second.end },
        expectedHeadId: saved.revisionId,
      };
      const created = value(await store.captureIdeaWithSource({ expectedRevision: saved.revision, ...input }, allowed));
      expect(created.revision).toBe(saved.revision + 1);
      let w = value(await store.readWorkspace(null, allowed));
      const idea = w.ideas!.find((item) => item.id === created.id)!;
      expect(idea.sources).toHaveLength(1);
      expect(idea.sources[0]).toMatchObject({ sourceId: saved.id, sourceRevisionId: saved.revisionId, excerpt: blocks[1]!, selection: { start: second.start, end: second.end } });
      expect(idea.sources[0]!.sourceText).toBe(blocks.join("\n\n"));
      const replay = value(await store.captureIdeaWithSource({ expectedRevision: 0, ...input }, allowed));
      expect(replay.id).toBe(created.id);
      w = value(await store.readWorkspace(null, allowed));
      expect(w.ideas).toHaveLength(1);
      const changed = await store.captureIdeaWithSource({ expectedRevision: w.revision, ...input, excerpt: blocks[0]!, selection: { start: preview.passages[0]!.start, end: preview.passages[0]!.end } }, allowed);
      expect(changed.ok).toBe(false);
      const stale = await store.captureIdeaWithSource({ expectedRevision: w.revision, ...input, captureId: randomUUID(), expectedHeadId: randomUUID() }, allowed);
      expect(stale.ok).toBe(false);
    } finally {
      await store.dispose();
    }
  });

  it("checks an optional observed head when linking a source to an existing idea", async () => {
    const f = fixture([]);
    const store = await createStore(f.handle, () => {}, f.services);
    try {
      const { preview, saved } = await captured(store);
      const idea = value(await store.captureIdea({ expectedRevision: 1, expectedAccountEpoch: 0, captureId: randomUUID(), text: "Thought", title: "" }, allowed));
      const second = preview.passages[1]!;
      const link = { expectedAccountEpoch: 0, ideaId: idea.id!, expectedIdeaVersion: 0, sourceId: saved.id, sourceRevisionId: saved.revisionId, excerpt: blocks[1]!, selection: { start: second.start, end: second.end } };
      expect((await store.linkIdeaSource({ expectedRevision: idea.revision, ...link, expectedHeadId: randomUUID() } as Parameters<typeof store.linkIdeaSource>[0], allowed)).ok).toBe(false);
      const linked = value(await store.linkIdeaSource({ expectedRevision: idea.revision, ...link, expectedHeadId: saved.revisionId } as Parameters<typeof store.linkIdeaSource>[0], allowed));
      let w = value(await store.readWorkspace(null, allowed));
      expect(w.ideas![0]!.sources[0]!.selection).toEqual({ start: second.start, end: second.end });
      const renamed = value(await store.saveSource({
        expectedRevision: linked.revision, sourceId: saved.id, title: "Renamed", kind: "research",
        text: blocks.join("\n\n"), reference: url, tags: [],
      }, allowed));
      w = value(await store.readWorkspace(null, allowed));
      const head = w.sources.find((item) => item.id === saved.id)!.revisionId!;
      expect(head).not.toBe(saved.revisionId);
      expect((await store.linkIdeaSource({ expectedRevision: renamed.revision, ...link, ideaId: idea.id!, expectedIdeaVersion: 1, expectedHeadId: saved.revisionId } as Parameters<typeof store.linkIdeaSource>[0], allowed)).ok).toBe(false);
      // The historical revision stays linkable without an observed head.
      value(await store.linkIdeaSource({ expectedRevision: renamed.revision, ...link, ideaId: idea.id!, expectedIdeaVersion: 1, sourceRevisionId: saved.revisionId }, allowed));
      w = value(await store.readWorkspace(null, allowed));
      expect(w.ideas![0]!.sources).toHaveLength(2);
      expect(w.ideas![0]!.sources[1]!.sourceRevisionId).toBe(saved.revisionId);
    } finally {
      await store.dispose();
    }
  });

  it("converts only the selected web evidence and keeps the root capture", async () => {
    const f = fixture([]);
    const store = await createStore(f.handle, () => {}, f.services);
    try {
      const { saved } = await captured(store);
      const idea = value(await store.captureIdea({ expectedRevision: 1, expectedAccountEpoch: 0, captureId: randomUUID(), text: "Thought", title: "" }, allowed));
      const whole = blocks.join("\n\n");
      const linked = value(await store.linkIdeaSource({
        expectedRevision: idea.revision, expectedAccountEpoch: 0, ideaId: idea.id!, expectedIdeaVersion: 0,
        sourceId: saved.id, sourceRevisionId: saved.revisionId, excerpt: whole,
      }, allowed));
      const converted = value(await store.convertIdea({
        expectedRevision: linked.revision, expectedAccountEpoch: 0, ideaId: idea.id!, expectedIdeaVersion: 1,
        name: "Project", sourceSelections: [{ referenceId: linked.id!, observedHeadRevisionId: saved.revisionId }], fields: [],
      }, allowed));
      const w = value(await store.readWorkspace(null, allowed));
      const derived = w.sourceRevisions.find((item) => item.provenance?.referenceId === linked.id)!;
      expect(derived.text).toBe(whole);
      expect(derived.web).toMatchObject({ method: "retrieved", finalUrl: url, digest: digest(whole), coverage: "extracted" });
      expect(derived.web!.captureId).toBe(w.sourceRevisions.find((item) => item.id === saved.revisionId)!.web!.captureId);
      expect(derived.web!.receipt).toBeUndefined();
      expect(derived.provenance).toMatchObject({ ideaId: idea.id!, sourceId: saved.id, sourceRevisionId: saved.revisionId, excerpt: whole, selection: { start: 0, end: whole.length } });
      expect(w.projects.some((project) => project.id === converted.id)).toBe(true);
    } finally {
      await store.dispose();
    }
  });

  it("clips an imported passage through conversion without duplicating the original", async () => {
    const passages: Passage[] = [
      { id: randomUUID(), text: "Opening line.", startSeconds: null, endSeconds: null, speaker: "", uncertain: false, page: 1 },
      { id: randomUUID(), text: "prefix selected middle suffix", startSeconds: null, endSeconds: null, speaker: "", uncertain: true, page: 2 },
      { id: randomUUID(), text: "Closing line.", startSeconds: null, endSeconds: null, speaker: "", uncertain: false, page: 3 },
    ];
    const f = fixture(passages);
    const store = await createStore(f.handle, () => {}, f.services);
    try {
      const importId = randomUUID();
      value(await store.beginImport({ expectedRevision: 0, importId, projectId: null, title: "Interview", filename: "a.wav", format: "wav", byteLength: 3 }, allowed));
      value(await store.uploadImportChunk({ expectedRevision: 1, importId, offset: 0, base64: "YWJj" }, allowed));
      value(await store.processImport({ expectedRevision: 2, importId }, allowed));
      let w = value(await store.readWorkspace(null, allowed));
      for (let attempt = 0; attempt < 100 && w.sources[0]!.import!.status === "processing"; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 1));
        w = value(await store.readWorkspace(null, allowed));
      }
      expect(w.sources[0]!.import!.status).toBe("completed");
      const sourceRevisionId = w.sources[0]!.revisionId!;
      const idea = value(await store.captureIdea({ expectedRevision: w.revision, expectedAccountEpoch: 0, captureId: randomUUID(), text: "Thought", title: "" }, allowed));
      const linked = value(await store.linkIdeaSource({
        expectedRevision: idea.revision, expectedAccountEpoch: 0, ideaId: idea.id!, expectedIdeaVersion: 0,
        sourceId: importId, sourceRevisionId, excerpt: "selected middle",
      }, allowed));
      value(await store.convertIdea({
        expectedRevision: linked.revision, expectedAccountEpoch: 0, ideaId: idea.id!, expectedIdeaVersion: 1,
        name: "Project", sourceSelections: [{ referenceId: linked.id!, observedHeadRevisionId: sourceRevisionId }], fields: [],
      }, allowed));
      w = value(await store.readWorkspace(null, allowed));
      const derived = w.sourceRevisions.find((item) => item.provenance?.referenceId === linked.id)!;
      expect(derived.text).toBe("selected middle");
      expect(derived.imported?.passages).toHaveLength(1);
      expect(derived.imported?.passages[0]).toMatchObject({ id: passages[1]!.id, page: 2, uncertain: true });
      expect(derived.imported?.passages[0]!.text).toBe("selected middle");
      expect(derived.provenance?.selection).toEqual({ start: 22, end: 37 });
      expect(w.sources.filter((source) => source.import?.retained)).toHaveLength(1);
    } finally {
      await store.dispose();
    }
  });
});

describe("Research workspace authority and recovery", () => {
  it("checks epoch, revision, sender and collection capacity before replacing any state", async () => {
    const f = fixture([]);
    const store = await createStore(f.handle, () => {}, f.services);
    try {
      const command = { expectedRevision: 0, expectedAccountEpoch: 0, collectionId: null, name: "Reports", sourceIds: [] };
      expect(await store.saveResearchCollection({ ...command, expectedAccountEpoch: 1 }, allowed)).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
      expect(await store.saveResearchCollection(command, { isAuthorized: () => false })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
      const pair = await Promise.all([store.saveResearchCollection(command, allowed), store.saveResearchCollection({ ...command, name: "Other" }, allowed)]);
      expect(pair.filter(r => r.ok)).toHaveLength(1);
      expect(pair.find(r => !r.ok)).toMatchObject({ error: { code: "CONFLICT" } });
      for (let i = 1; i < 100; i++) value(await store.saveResearchCollection({ ...command, expectedRevision: i, name: "Report " + i }, allowed));
      const full = await f.handle.read();
      expect(await store.saveResearchCollection({ ...command, expectedRevision: 100, name: "Overflow" }, allowed)).toMatchObject({ ok: false, error: { code: "LIMIT_EXCEEDED" } });
      expect(await f.handle.read()).toEqual(full);
    } finally { await store.dispose(); }
  });

  it("keeps the second occurrence and the capture identity through nested historical excerpts and restart", async () => {
    const f = fixture([]);
    let store = await createStore(f.handle, () => {}, f.services);
    try {
      const quote = "🙂 café";
      const text = quote + " and " + quote + "   ";
      const saved = value(await store.saveWebCapture({ expectedRevision: 0, expectedAccountEpoch: 0, captureId: randomUUID(),
        title: "Repeated report", tags: [], projectId: null, material: { text, url, byline: null, date: null } }, allowed));
      const selection = { start: text.lastIndexOf(quote), end: text.length };
      const highlight = value(await store.saveWebHighlight({ expectedRevision: 1, expectedAccountEpoch: 0, highlightId: null, sourceId: saved.id,
        sourceRevisionId: saved.revisionId, ...selection, note: "Do not disclose" }, allowed));
      value(await store.saveSource({ expectedRevision: highlight.revision, sourceId: saved.id, title: "New title", kind: "research", tags: [], text, reference: url }, allowed));
      const project = value(await store.createProject({ expectedRevision: 3, name: "Research" }, allowed));
      const head = value(await store.readWorkspace(null, allowed)).sources[0]!.revisionId!;
      const link = value(await store.addResearchToProject({ expectedRevision: 4, expectedAccountEpoch: 0, projectId: project.id!,
        items: [{ sourceId: saved.id, sourceRevisionId: saved.revisionId, expectedHeadId: head, selection }] }, allowed));
      const first = value(await store.readWorkspace(null, allowed)).sourceRevisions.at(-1)!;
      expect(first.text).toBe(quote + "   ");
      expect(first.web?.parent).toMatchObject({ ...selection, sourceRevisionId: saved.revisionId });
      const nested = value(await store.addResearchToProject({ expectedRevision: link.revision, expectedAccountEpoch: 0, projectId: project.id!,
        items: [{ sourceId: first.sourceId, sourceRevisionId: first.id, expectedHeadId: first.id, selection: { start: 0, end: quote.length } }] }, allowed));
      expect(nested.sourceIds[0]).not.toBe(first.sourceId);
      await store.dispose();
      store = await createStore({ ...f.handle }, () => {}, f.services);
      const reopened = value(await store.readWorkspace(null, allowed));
      expect(reopened.highlights?.[0]).toMatchObject({ sourceRevisionId: saved.revisionId, ...selection, note: "Do not disclose" });
      expect(reopened.sourceRevisions.at(-1)).toMatchObject({ text: quote, web: { captureId: first.web!.captureId, parent: { sourceRevisionId: first.id } } });
      expect(reopened.sourceRevisions.filter(r => r.web?.receipt)).toHaveLength(1);
      const bad = structuredClone(reopened);
      bad.sourceRevisions.at(-1)!.web!.parent!.start++;
      await store.dispose();
      const broken = { ...f.handle, read: async () => JSON.stringify(bad) };
      store = await createStore(broken, () => {}, f.services);
      expect(await store.readWorkspace(null, allowed)).toMatchObject({ ok: false, error: { code: "STORE_UNAVAILABLE" } });
    } finally { await store.dispose(); }
  });
});

it("rejects oversized Idea reuse atomically while an admitted import can still complete", async () => {
  const f = fixture([{ id: randomUUID(), text: "Finished", startSeconds: null, endSeconds: null, speaker: "", uncertain: false, page: 1 }]);
  const store = await createStore(f.handle, () => {}, f.services);
  try {
    const importId = randomUUID();
    let revision = 0;
    for (const byteLength of [1048576, 620000, 3]) {
      revision = value(await store.beginImport({ expectedRevision: revision, importId: byteLength === 3 ? importId : randomUUID(),
        projectId: null, title: "Pending", filename: "pending.txt", format: "txt", byteLength }, allowed)).revision;
    }
    const text = "x".repeat(48000);
    while (revision < 12) {
      const result = await store.saveSource({ expectedRevision: revision, sourceId: null, title: "Saved material",
        text, kind: "notes", reference: "", tags: [] }, allowed);
      if (!result.ok) {
        expect(result.error.code).toBe("LIMIT_EXCEEDED");
        break;
      }
      revision = result.value.revision;
    }
    expect(revision).toBeLessThan(12);
    const snapshot = value(await store.readWorkspace(null, allowed));
    const source = snapshot.sourceRevisions[0]!;
    const before = await f.handle.read();
    expect(await store.captureIdeaWithSource({ expectedRevision: revision, expectedAccountEpoch: 0, captureId: randomUUID(),
      title: "Review", text: "Keep this passage", sourceId: source.sourceId, sourceRevisionId: source.id,
      expectedHeadId: source.id, excerpt: "", selection: { start: 0, end: text.length } }, allowed))
      .toMatchObject({ ok: false, error: { code: "LIMIT_EXCEEDED" } });
    expect(await f.handle.read()).toEqual(before);
    const uploaded = value(await store.uploadImportChunk({ expectedRevision: revision, importId, offset: 0, base64: "YWJj" }, allowed));
    value(await store.processImport({ expectedRevision: uploaded.revision, importId }, allowed));
    await vi.waitFor(async () => {
      const after = value(await store.readWorkspace(null, allowed));
      expect(after.sources.find(item => item.id === importId)?.import?.status).toBe("completed");
      expect(after.ideas ?? []).toHaveLength(0);
    });
  } finally { await store.dispose(); }
});

it("converts a legacy plain quote without inventing which occurrence was selected", async () => {
  const f = fixture([]);
  const w = workspace();
  const sourceId = randomUUID(), sourceRevisionId = randomUUID(), referenceId = randomUUID(), ideaId = randomUUID();
  const text = "repeat repeat";
  w.sources.push({ id: sourceId, revisionId: sourceRevisionId });
  w.sourceRevisions.push({ id: sourceRevisionId, sourceId, title: "Report", kind: "notes", reference: "", text, tags: [], createdAt: at });
  w.ideas = [{
    ...newIdea({ expectedRevision: 0, expectedAccountEpoch: 0, captureId: randomUUID(), title: "", text: "Thought" }, at),
    id: ideaId, sources: [{ id: referenceId, sourceId, sourceRevisionId, sourceText: text, excerpt: "repeat",
      title: "Report", kind: "notes", reference: "", createdAt: at }],
  }];
  w.ideaMessages = []; w.ideaRequests = []; w.ideaProposals = [];
  await f.handle.replace(JSON.stringify(w));
  const store = await createStore(f.handle, () => {}, f.services);
  try {
    value(await store.convertIdea({ expectedRevision: 0, expectedAccountEpoch: 0, ideaId, expectedIdeaVersion: 0,
      name: "Project", sourceSelections: [{ referenceId, observedHeadRevisionId: sourceRevisionId }], fields: [] }, allowed));
    const copy = value(await store.readWorkspace(null, allowed)).sourceRevisions.at(-1);
    expect(copy).toMatchObject({ text: "repeat", provenance: { sourceRevisionId, referenceId, excerpt: "repeat" } });
    expect(copy?.provenance).not.toHaveProperty("selection");
  } finally { await store.dispose(); }
});

it("rejects duplicate whole-revision references while allowing a different passage", async () => {
  const f = fixture([]);
  const store = await createStore(f.handle, () => {}, f.services);
  try {
    const { saved, preview } = await captured(store);
    const base = { sourceId: saved.id, sourceRevisionId: saved.revisionId, expectedHeadId: saved.revisionId, expectedAccountEpoch: 0 };
    const created = value(await store.captureIdeaWithSource({ ...base, expectedRevision: saved.revision, captureId: randomUUID(),
      text: "Thought", title: "", excerpt: "" }, allowed));
    const link = { ...base, expectedRevision: created.revision, ideaId: created.id!, expectedIdeaVersion: 0 };
    for (const excerpt of ["", preview.text]) {
      expect(await store.linkIdeaSource({ ...link, excerpt }, allowed)).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
    }
    value(await store.linkIdeaSource({ ...link, excerpt: blocks[0]! }, allowed));
    expect(value(await store.readWorkspace(null, allowed)).ideas?.[0]?.sources).toHaveLength(2);
  } finally { await store.dispose(); }
});
