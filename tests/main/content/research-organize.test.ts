import { workspace as workspaceSchema } from "../../../src/shared/schemas/content";
import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { Workspace } from "../../../src/shared/schemas/content";
import {
  ensureResearch, maxCollections, maxHighlights, maxMembers, removeCollection, removeHighlight,
  saveCollection, saveHighlight, validResearch,
} from "../../../src/electron-main/features/content/research";
type ResearchWorkspace = Workspace;
type WebHighlight = NonNullable<Workspace["highlights"]>[number];

const at = "2026-11-16T10:00:00.000Z";
const text = "41 of 80 participants returned.\n\nAsk why the others left.";

function workspace(): ResearchWorkspace {
  const sourceId = randomUUID(), revisionId = randomUUID();
  const base: Workspace = {
    schemaVersion: 1,
    revision: 1,
    brand: { name: "", description: "", audience: "", tone: "", examples: "", avoid: "" },
    projects: [], briefs: [], pieces: [], pieceRevisions: [], reviews: [], approvals: [],
    publications: [], learnings: [], requests: [], proposals: [], messages: [], deliveries: [],
    sources: [{ id: sourceId, revisionId }],
    sourceRevisions: [{
      id: revisionId, sourceId, title: "Report", kind: "research", text, reference: "https://example.com/report",
      tags: [], createdAt: at,
    }],
  };
  return base;
}

function sources(w: ResearchWorkspace, count: number): string[] {
  return Array.from({ length: count }, (_, index) => {
    const id = randomUUID(), revisionId = randomUUID();
    w.sources.push({ id, revisionId });
    w.sourceRevisions.push({
      id: revisionId, sourceId: id, title: `Source ${index}`, kind: "research", text: `Body ${index}`,
      reference: `https://example.com/${index}`, tags: [], createdAt: at,
    });
    return id;
  });
}

describe("research collections", () => {
  it("creates a flat named group and trims its name", () => {
    const w = workspace();
    const [first, second] = sources(w, 2);
    const id = saveCollection(w, { expectedRevision: 1, expectedAccountEpoch: 0, collectionId: null, name: "  Evidence  ", sourceIds: [first!, second!] });
    expect(w.collections).toEqual([{ id, name: "Evidence", sourceIds: [first, second] }]);
    expect(w.highlights).toEqual([]);
    expect(validResearch(w)).toBe(true);
  });

  it("allows one source in several collections and renames without touching membership", () => {
    const w = workspace();
    const [shared] = sources(w, 1);
    const a = saveCollection(w, { expectedRevision: 1, expectedAccountEpoch: 0, collectionId: null, name: "A", sourceIds: [shared!] });
    const b = saveCollection(w, { expectedRevision: 1, expectedAccountEpoch: 0, collectionId: null, name: "B", sourceIds: [shared!] });
    expect(a).not.toBe(b);
    saveCollection(w, { expectedRevision: 1, expectedAccountEpoch: 0, collectionId: a, name: "Renamed", sourceIds: [shared!] });
    expect(w.collections?.map((item) => item.name)).toEqual(["Renamed", "B"]);
    expect(w.collections?.[0]?.sourceIds).toEqual([shared]);
  });

  it("rejects duplicate names, unknown sources, duplicate members and limits", () => {
    const w = workspace();
    const [first] = sources(w, 1);
    saveCollection(w, { expectedRevision: 1, expectedAccountEpoch: 0, collectionId: null, name: "Evidence", sourceIds: [first!] });
    expect(() => saveCollection(w, { expectedRevision: 1, expectedAccountEpoch: 0, collectionId: null, name: "evidence", sourceIds: [] })).toThrow("CONFLICT");
    expect(() => saveCollection(w, { expectedRevision: 1, expectedAccountEpoch: 0, collectionId: null, name: "Other", sourceIds: [randomUUID()] })).toThrow("NOT_FOUND");
    expect(() => saveCollection(w, { expectedRevision: 1, expectedAccountEpoch: 0, collectionId: null, name: "Other", sourceIds: [first!, first!] })).toThrow("INVALID_INPUT");
    expect(() => saveCollection(w, { expectedRevision: 1, expectedAccountEpoch: 0, collectionId: null, name: "   ", sourceIds: [] })).toThrow("INVALID_INPUT");
    const many = sources(w, maxMembers + 1);
    expect(() => saveCollection(w, { expectedRevision: 1, expectedAccountEpoch: 0, collectionId: null, name: "Big", sourceIds: many })).toThrow("LIMIT_EXCEEDED");
    expect(() => saveCollection(w, { expectedRevision: 1, expectedAccountEpoch: 0, collectionId: randomUUID(), name: "Missing", sourceIds: [] })).toThrow("NOT_FOUND");
  });

  it("caps the number of groups and removes one without touching sources or projects", () => {
    const w = workspace();
    const [first] = sources(w, 1);
    for (let index = 0; index < maxCollections; index++)
      saveCollection(w, { expectedRevision: 1, expectedAccountEpoch: 0, collectionId: null, name: `Group ${index}`, sourceIds: [first!] });
    expect(() => saveCollection(w, { expectedRevision: 1, expectedAccountEpoch: 0, collectionId: null, name: "One more", sourceIds: [] })).toThrow("LIMIT_EXCEEDED");
    const removed = removeCollection(w, { expectedRevision: 1, expectedAccountEpoch: 0, collectionId: w.collections![0]!.id });
    expect(w.collections).toHaveLength(maxCollections - 1);
    expect(removed).toBeDefined();
    expect(w.sources).toHaveLength(2);
    expect(validResearch(w)).toBe(true);
    expect(() => removeCollection(w, { expectedRevision: 1, expectedAccountEpoch: 0, collectionId: randomUUID() })).toThrow("NOT_FOUND");
  });
});

describe("web highlights", () => {
  it("saves an exact range with a private note and derives the quote from stored text", () => {
    const w = workspace();
    const revisionId = w.sources[0]!.revisionId!;
    const id = saveHighlight(w, { expectedRevision: 1, expectedAccountEpoch: 0, highlightId: null, sourceId: w.sources[0]!.id, sourceRevisionId: revisionId, start: 0, end: 31, note: "Ask why the others left" }, at);
    expect(w.highlights).toEqual([{ id, sourceId: w.sources[0]!.id, sourceRevisionId: revisionId, start: 0, end: 31, note: "Ask why the others left", createdAt: at }]);
    expect(text.slice(0, 31)).toBe("41 of 80 participants returned.");
    expect(validResearch(w)).toBe(true);
  });

  it("edits only the note of one highlight but never moves it to another revision", () => {
    const w = workspace();
    const sourceId = w.sources[0]!.id, revisionId = w.sources[0]!.revisionId!;
    const id = saveHighlight(w, { expectedRevision: 1, expectedAccountEpoch: 0, highlightId: null, sourceId, sourceRevisionId: revisionId, start: 0, end: 6, note: "" }, at);
    saveHighlight(w, { expectedRevision: 1, expectedAccountEpoch: 0, highlightId: id, sourceId, sourceRevisionId: revisionId, start: 0, end: 6, note: "Private question" }, at);
    expect(w.highlights?.[0]).toMatchObject({ start: 0, end: 6, note: "Private question" });
    expect(() => saveHighlight(w, { expectedRevision: 1, expectedAccountEpoch: 0, highlightId: id, sourceId, sourceRevisionId: revisionId, start: 33, end: 57, note: "Moved" }, at)).toThrow("CONFLICT");
    const newer = randomUUID();
    w.sourceRevisions.push({ ...w.sourceRevisions[0]!, id: newer, text: `${text}\n\nLater edition` });
    w.sources[0]!.revisionId = newer;
    expect(() => saveHighlight(w, { expectedRevision: 1, expectedAccountEpoch: 0, highlightId: id, sourceId, sourceRevisionId: newer, start: 0, end: 6, note: "moved" }, at)).toThrow("CONFLICT");
    // A historical highlight stays readable on its original revision after the head moves.
    expect(validResearch(w)).toBe(true);
    expect(w.highlights?.[0]?.sourceRevisionId).toBe(revisionId);
    expect(text.slice(33, 57)).toBe("Ask why the others left.");
  });

  it("rejects invalid owners, boundaries, blank quotes, split surrogate pairs and long notes", () => {
    const w = workspace();
    const sourceId = w.sources[0]!.id, revisionId = w.sources[0]!.revisionId!;
    const input = { expectedRevision: 1, expectedAccountEpoch: 0, highlightId: null, sourceId, sourceRevisionId: revisionId, start: 0, end: 6, note: "" };
    expect(() => saveHighlight(w, { ...input, sourceRevisionId: randomUUID() }, at)).toThrow("NOT_FOUND");
    expect(() => saveHighlight(w, { ...input, end: 0 }, at)).toThrow("INVALID_INPUT");
    expect(() => saveHighlight(w, { ...input, start: -1 }, at)).toThrow("INVALID_INPUT");
    expect(() => saveHighlight(w, { ...input, start: 0.5 }, at)).toThrow("INVALID_INPUT");
    expect(() => saveHighlight(w, { ...input, end: text.length + 1 }, at)).toThrow("INVALID_INPUT");
    expect(() => saveHighlight(w, { ...input, start: 31, end: 33 }, at)).toThrow("INVALID_INPUT");
    expect(() => saveHighlight(w, { ...input, note: "x".repeat(2001) }, at)).toThrow("INVALID_INPUT");
    const emoji = randomUUID();
    w.sourceRevisions.push({ ...w.sourceRevisions[0]!, id: emoji, text: "A😀B" });
    w.sources[0]!.revisionId = emoji;
    expect(() => saveHighlight(w, { ...input, sourceRevisionId: emoji, start: 1, end: 2 }, at)).toThrow("INVALID_INPUT");
    expect(saveHighlight(w, { ...input, sourceRevisionId: emoji, start: 0, end: 1 }, at)).toBeDefined();
    expect(() => removeHighlight(w, { expectedRevision: 1, expectedAccountEpoch: 0, highlightId: randomUUID() })).toThrow("NOT_FOUND");
    expect(() => saveHighlight(w, { ...input, highlightId: randomUUID(), sourceRevisionId: emoji, start: 0, end: 1 }, at)).toThrow("NOT_FOUND");
  });

  it("caps stored highlights", () => {
    const w = workspace();
    const source = w.sources[0]!;
    const existing: WebHighlight[] = Array.from({ length: maxHighlights }, () => ({
      id: randomUUID(), sourceId: source.id, sourceRevisionId: source.revisionId!, start: 0, end: 6, note: "", createdAt: at,
    }));
    w.highlights = existing;
    expect(validResearch(w)).toBe(true);
    expect(() => saveHighlight(w, { expectedRevision: 1, expectedAccountEpoch: 0, highlightId: null, sourceId: source.id, sourceRevisionId: source.revisionId!, start: 0, end: 6, note: "" }, at)).toThrow("LIMIT_EXCEEDED");
    removeHighlight(w, { expectedRevision: 1, expectedAccountEpoch: 0, highlightId: existing[0]!.id });
    expect(w.highlights).toHaveLength(maxHighlights - 1);
  });
});

describe("research invariants", () => {
  it("rejects dangling memberships, folded duplicate names and mismatched highlight owners", () => {
    const w = workspace();
    const [first] = sources(w, 1);
    saveCollection(w, { expectedRevision: 1, expectedAccountEpoch: 0, collectionId: null, name: "Evidence", sourceIds: [first!] });
    saveHighlight(w, { expectedRevision: 1, expectedAccountEpoch: 0, highlightId: null, sourceId: w.sources[0]!.id, sourceRevisionId: w.sources[0]!.revisionId!, start: 0, end: 6, note: "" }, at);
    expect(validResearch(w)).toBe(true);
    expect(validResearch({ ...w, collections: [{ id: randomUUID(), name: "Evidence", sourceIds: [randomUUID()] }] })).toBe(false);
    expect(validResearch({ ...w, collections: [
      { id: randomUUID(), name: "Evidence", sourceIds: [] },
      { id: randomUUID(), name: "evidence", sourceIds: [] },
    ] })).toBe(false);
    expect(validResearch({ ...w, collections: [{ id: randomUUID(), name: " Padded ", sourceIds: [] }] })).toBe(false);
    expect(validResearch({ ...w, highlights: [{ ...w.highlights![0]!, sourceId: randomUUID() }] })).toBe(false);
    expect(workspaceSchema.safeParse({ ...w, highlights: [{ ...w.highlights![0]!, createdAt: "not-a-date" }] }).success).toBe(false);
    expect(validResearch({ ...w, highlights: [{ ...w.highlights![0]!, end: 0 }] })).toBe(false);
    expect(validResearch({ ...w, highlights: [{ ...w.highlights![0]!, note: "x".repeat(2001) }] })).toBe(false);
  });

  it("treats absent research arrays as empty and initialises both together", () => {
    const w = workspace();
    expect(validResearch(w)).toBe(true);
    expect(w.collections).toBeUndefined();
    ensureResearch(w);
    expect(w.collections).toEqual([]);
    expect(w.highlights).toEqual([]);
  });
});
