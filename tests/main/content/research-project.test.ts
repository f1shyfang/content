import { describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import type { Workspace } from "../../../src/shared/schemas/content";
import { addSelectionToProject, validResearch } from "../../../src/electron-main/features/content/research";
type ResearchWorkspace = Workspace;
import { validWebSources } from "../../../src/electron-main/features/content/web-material";
import { createHash } from "node:crypto";
const digest = (text: string) => createHash("sha256").update(text).digest("hex");
function passagesFromBlocks(parts: string[]) {
  let offset = 0;
  return parts.map((part, ordinal) => {
    const start = offset;
    offset += part.length + 2;
    return { id: randomUUID(), ordinal, start, end: start + part.length };
  });
}

import { resourceHandleBrand } from "../../../src/electron-main/persistence/types";
import type { ResourceHandle } from "../../../src/electron-main/persistence/public";
import type { ContentServices } from "../../../src/electron-main/features/content/services";
import type { Result } from "../../../src/shared/types/ipc";
vi.mock("../../../src/electron-main/startup/delivery", () => ({ deliverApprovedText: async () => true }));
import { createStore } from "../../../src/electron-main/features/content/store";

const at = "2026-11-16T10:00:00.000Z";
const url = "https://example.com/report";
const blocks = ["41 of 80 participants returned.", "Ask why the others left.", "Corrected count: 39."];

function workspace(): ResearchWorkspace & { sourceId: string; revisionId: string; projectId: string } {
  const sourceId = randomUUID(), revisionId = randomUUID(), projectId = randomUUID(), briefRevisionId = randomUUID();
  const text = blocks.join("\n\n");
  const w: Workspace = {
    schemaVersion: 1,
    revision: 7,
    brand: { name: "", description: "", audience: "", tone: "", examples: "", avoid: "" },
    projects: [{ id: projectId, name: "Project", archived: false, sourceIds: [], briefRevisionId, createdAt: at, updatedAt: at }],
    briefs: [{
      id: briefRevisionId, projectId, sourceRevisionIds: [], createdAt: at,
      value: { audience: "", purpose: "", takeaway: "", angle: "", tone: "", supportingMaterial: "", desiredAction: "", excerpt: "", interpretation: "", payoff: "" },
    }],
    pieces: [], pieceRevisions: [], reviews: [], approvals: [], publications: [], learnings: [],
    requests: [], proposals: [], messages: [], deliveries: [],
    sources: [{ id: sourceId, revisionId }],
    sourceRevisions: [{
      id: revisionId, sourceId, title: "Report", kind: "research", text, reference: url, tags: ["research"], createdAt: at,
      web: {
        method: "retrieved", captureId: randomUUID(), savedAt: at, digest: digest(text), passages: passagesFromBlocks(blocks),
        receipt: { submission: digest("submission"), projectId: null }, title: "Report", byline: null, date: "2026-11-01",
        metadataOrigin: "publisher", finalUrl: url, requestedUrl: url, retrievedAt: "2026-11-16T09:00:00.000Z",
        extractorVersion: "1.2.0", coverage: "extracted", limitations: "", selection: null,
      },
    }],
  };
  return { ...w, sourceId, revisionId, projectId };
}

function imported(w: ResearchWorkspace): { sourceId: string; revisionId: string } {
  const sourceId = randomUUID(), revisionId = randomUUID();
  const passages = [
    { id: randomUUID(), text: "Opening line.", startSeconds: null, endSeconds: null, speaker: "", uncertain: false, page: 1 },
    { id: randomUUID(), text: "Middle detail.", startSeconds: null, endSeconds: null, speaker: "", uncertain: false, page: 1 },
    { id: randomUUID(), text: "Closing line.", startSeconds: null, endSeconds: null, speaker: "", uncertain: false, page: 2 },
  ];
  w.sources.push({ id: sourceId, revisionId });
  w.sourceRevisions.push({
    id: revisionId, sourceId, title: "Upload", kind: "research", text: passages.map((item) => item.text).join("\n\n"),
    reference: "", tags: [], createdAt: at,
    imported: { runId: randomUUID(), origin: "automatic", coverage: "complete", limitations: "", passages },
  });
  return { sourceId, revisionId };
}

const input = (projectId: string, items: { sourceId: string; sourceRevisionId: string; expectedHeadId: string; selection: { start: number; end: number } | null }[]) =>
  ({ expectedRevision: 7, expectedAccountEpoch: 0, projectId, items });

describe("research into a project", () => {
  it("links the reviewed head when no range is selected", () => {
    const w = workspace();
    const result = addSelectionToProject(w, input(w.projectId, [{ sourceId: w.sourceId, sourceRevisionId: w.revisionId, expectedHeadId: w.revisionId, selection: null }]), at);
    expect(result).toEqual({ projectId: w.projectId, sourceIds: [w.sourceId], changed: true });
    expect(w.projects[0]?.sourceIds).toEqual([w.sourceId]);
    expect(w.projects[0]?.updatedAt).toBe(at);
    expect(w.sourceRevisions).toHaveLength(1);
    const repeat = addSelectionToProject(w, input(w.projectId, [{ sourceId: w.sourceId, sourceRevisionId: w.revisionId, expectedHeadId: w.revisionId, selection: null }]), at);
    expect(repeat).toEqual({ projectId: w.projectId, sourceIds: [w.sourceId], changed: false });
    expect(w.projects[0]?.sourceIds).toEqual([w.sourceId]);
  });

  it("creates a clipped excerpt snapshot that keeps the root capture and its parent", () => {
    const w = workspace();
    const parent = w.sourceRevisions[0]!;
    const second = parent.web!.passages[1]!;
    const result = addSelectionToProject(w, input(w.projectId, [{ sourceId: w.sourceId, sourceRevisionId: w.revisionId, expectedHeadId: w.revisionId, selection: { start: second.start, end: second.end } }]), at);
    expect(result.changed).toBe(true);
    expect(result.sourceIds).toHaveLength(1);
    const snapshotId = result.sourceIds[0]!;
    expect(snapshotId).not.toBe(w.sourceId);
    expect(w.projects[0]?.sourceIds).toEqual([snapshotId]);
    const snapshot = w.sourceRevisions.find((item) => item.sourceId === snapshotId)!;
    expect(snapshot.text).toBe(blocks[1]);
    expect(snapshot.title).toBe("Excerpt · Report");
    expect(snapshot.reference).toBe(url);
    expect(snapshot.tags).toEqual(["research"]);
    expect(snapshot.web).toMatchObject({ captureId: parent.web!.captureId, digest: digest(blocks[1]!), selection: null,
      parent: { sourceId: w.sourceId, sourceRevisionId: parent.id, start: second.start, end: second.end, parentDigest: parent.web!.digest } });
    expect(snapshot.web!.receipt).toBeUndefined();
    expect(validWebSources(w)).toBe(true);
    const repeat = addSelectionToProject(w, input(w.projectId, [{ sourceId: w.sourceId, sourceRevisionId: w.revisionId, expectedHeadId: w.revisionId, selection: { start: second.start, end: second.end } }]), at);
    expect(repeat.sourceIds).toEqual([snapshotId]);
    expect(w.sourceRevisions).toHaveLength(2);
    expect(validResearch(w)).toBe(true);
  });

  it("keeps even a full-range selection immutable and clips imported passages exactly", () => {
    const w = workspace();
    const parent = w.sourceRevisions[0]!;
    const full = addSelectionToProject(w, input(w.projectId, [{ sourceId: w.sourceId, sourceRevisionId: w.revisionId, expectedHeadId: w.revisionId, selection: { start: 0, end: parent.text.length } }]), at);
    expect(full.sourceIds[0]).not.toBe(w.sourceId);
    const upload = imported(w);
    const uploadRevision = w.sourceRevisions.find((item) => item.id === upload.revisionId)!;
    const from = uploadRevision.text.indexOf("Middle detail.");
    const clipped = addSelectionToProject(w, input(w.projectId, [{ sourceId: upload.sourceId, sourceRevisionId: upload.revisionId, expectedHeadId: upload.revisionId, selection: { start: from, end: from + "Middle detail.".length } }]), at);
    const snapshot = w.sourceRevisions.find((item) => item.sourceId === clipped.sourceIds[0])!;
    expect(snapshot.text).toBe("Middle detail.");
    expect(snapshot.imported?.passages.map((passage) => passage.text)).toEqual(["Middle detail."]);
    expect(snapshot.web).toBeUndefined();
    expect(w.projects[0]?.sourceIds).toEqual([full.sourceIds[0], clipped.sourceIds[0]]);
  });

  it("rejects stale heads, unknown targets, duplicate sources and capacity", () => {
    const w = workspace();
    const item = { sourceId: w.sourceId, sourceRevisionId: w.revisionId, expectedHeadId: w.revisionId, selection: null };
    expect(() => addSelectionToProject(w, input(randomUUID(), [item]), at)).toThrow("NOT_FOUND");
    expect(() => addSelectionToProject(w, input(w.projectId, []), at)).toThrow("INVALID_INPUT");
    expect(() => addSelectionToProject(w, input(w.projectId, [item, item]), at)).toThrow("INVALID_INPUT");
    expect(() => addSelectionToProject(w, input(w.projectId, [{ ...item, expectedHeadId: randomUUID() }]), at)).toThrow("CONFLICT");
    expect(() => addSelectionToProject(w, input(w.projectId, [{ ...item, sourceId: randomUUID() }]), at)).toThrow("NOT_FOUND");
    expect(() => addSelectionToProject(w, input(w.projectId, [{ ...item, sourceRevisionId: randomUUID() }]), at)).toThrow("NOT_FOUND");
    expect(() => addSelectionToProject(w, input(w.projectId, [{ ...item, sourceRevisionId: randomUUID(), selection: { start: 0, end: 3 } }]), at)).toThrow("NOT_FOUND");
    expect(() => addSelectionToProject(w, input(w.projectId, [{ ...item, selection: { start: 2, end: 2 } }]), at)).toThrow("INVALID_INPUT");
    w.projects[0]!.archived = true;
    expect(() => addSelectionToProject(w, input(w.projectId, [item]), at)).toThrow("CONFLICT");
    w.projects[0]!.archived = false;
    w.projects[0]!.sourceIds = Array.from({ length: 100 }, () => randomUUID());
    expect(() => addSelectionToProject(w, input(w.projectId, [item]), at)).toThrow("LIMIT_EXCEEDED");
  });
});

describe("research into a project through the owner", () => {
  it("links the reviewed sources in one commit and refreshes the brief context", async () => {
    const allowed = { isAuthorized: () => true };
    const value = <T>(result: Result<T>): T => { if (!result.ok) throw new Error(result.error.code); return result.value; };
    let raw: string | null = null;
    const handle: ResourceHandle<"content.workspace"> = { [resourceHandleBrand]: { resource: "content.workspace", invariant: (v) => v }, read: async () => raw, replace: async (text) => { raw = text; } };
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
    };
    const store = await createStore(handle, () => {}, services);
    try {
      value(await store.saveSource({ expectedRevision: 0, sourceId: null, title: "Report", kind: "research", text: "Body text here", reference: "https://example.com/report", tags: [] }, allowed));
      const project = value(await store.createProject({ expectedRevision: 1, name: "Project" }, allowed));
      let w = value(await store.readWorkspace(null, allowed));
      const source = w.sources[0]!;
      const original = structuredClone(w);
      const choice = { sourceId: source.id, sourceRevisionId: source.revisionId!, expectedHeadId: source.revisionId!, selection: null };
      for (const attempt of [
        { expectedAccountEpoch: 1, items: [choice] },
        { expectedAccountEpoch: 0, items: [{ ...choice, selection: { start: 1, end: 7 } }, { ...choice, sourceRevisionId: randomUUID() }] },
      ]) {
        expect((await store.addResearchToProject({ expectedRevision: w.revision, projectId: project.id!, ...attempt }, allowed)).ok).toBe(false);
        expect(value(await store.readWorkspace(null, allowed))).toEqual(original);
      }
      const result = value(await store.addResearchToProject({
        expectedRevision: project.revision, expectedAccountEpoch: 0, projectId: project.id!,
        items: [{ sourceId: source.id, sourceRevisionId: source.revisionId!, expectedHeadId: source.revisionId!, selection: null }],
      }, allowed));
      expect(result).toEqual({ revision: project.revision + 1, id: project.id, sourceIds: [source.id] });
      w = value(await store.readWorkspace(null, allowed));
      expect(w.projects.find((item) => item.id === project.id)?.sourceIds).toEqual([source.id]);
      const brief = w.briefs.find((item) => item.id === w.projects.find((candidate) => candidate.id === project.id)?.briefRevisionId)!;
      expect(brief.sourceRevisionIds).toEqual([source.revisionId!]);
      expect((await store.addResearchToProject({
        expectedRevision: project.revision, expectedAccountEpoch: 0, projectId: project.id!,
        items: [{ sourceId: source.id, sourceRevisionId: source.revisionId!, expectedHeadId: source.revisionId!, selection: null }],
      }, allowed)).ok).toBe(false);
      const repeat = value(await store.addResearchToProject({
        expectedRevision: w.revision, expectedAccountEpoch: 0, projectId: project.id!,
        items: [{ sourceId: source.id, sourceRevisionId: source.revisionId!, expectedHeadId: source.revisionId!, selection: null }],
      }, allowed));
      expect(repeat).toEqual({ revision: w.revision, id: project.id, sourceIds: [source.id] });
      const stale = await store.addResearchToProject({
        expectedRevision: project.revision, expectedAccountEpoch: 0, projectId: project.id!,
        items: [{ sourceId: source.id, sourceRevisionId: source.revisionId!, expectedHeadId: source.revisionId!, selection: null }],
      }, allowed);
      expect(stale.ok).toBe(false);
    } finally {
      await store.dispose();
    }
  });
});
