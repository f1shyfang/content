import { createHash, randomUUID } from "node:crypto";
import type { BrowserCaptureEnvelope } from "../../../shared/schemas/content";
import { parseBrowserCapture, extractorResponse, publicAddress, webMetadata, webPreview } from "../../../shared/schemas/content";
import type { WebMetadata, WebPreview, WebSubmission, Workspace } from "../../../shared/schemas/content";

// Material invariants for Stage A web capture. Transient preview lifecycle, retrieval,
// queueing, commits, account authority and project linking stay in the Content owner.
const maxText = 48000;
const maxPassages = 300;
const maxSources = 500;
const maxRevisions = 2000;
const previewLifetime = 10 * 60 * 1000;
type Passage = WebMetadata["passages"][number];
type Revision = Workspace["sourceRevisions"][number];
type Saved = { id: string; revisionId: string; unchanged: boolean };
type Retained = { text: string; digest: string; passages: Passage[] };
type Selection = { start: number; end: number };
type Receipt = { submission: string; projectId: string | null };

const digestOf = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");
const range = (selection: Selection | null) => (selection ? [selection.start, selection.end] : null);
const conflict = (condition: boolean) => {
  if (condition) throw new Error("CONFLICT");
};

function splitsSurrogate(value: string, offset: number): boolean {
  if (offset <= 0 || offset >= value.length) return false;
  const before = value.charCodeAt(offset - 1), after = value.charCodeAt(offset);
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
}

function wellFormed(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      index++;
    } else if (code >= 0xdc00 && code <= 0xdfff) return false;
  }
  return true;
}

// Fragments are stripped before retrieval and the default port is implicit, so the
// persisted form keeps path case and query order while normalizing scheme and host.
function normalizedAddress(value: string): string {
  if (!publicAddress(value)) throw new Error("INVALID_INPUT");
  const address = new URL(value).href;
  if (!publicAddress(address)) throw new Error("INVALID_INPUT");
  return address;
}

// Blocks are stored with two line feeds between them, so every nonseparator character
// belongs to exactly one passage and no range splits a surrogate pair.
function validPartition(text: string, passages: Passage[]): boolean {
  if (!passages.length || passages.length > maxPassages || text.length > maxText) return false;
  if (!text.trim() || !wellFormed(text)) return false;
  if (new Set(passages.map(passage => passage.id)).size !== passages.length) return false;
  let previous = -1;
  for (const [index, passage] of passages.entries()) {
    if (passage.ordinal !== passages[0]!.ordinal + index || passage.ordinal >= maxPassages || passage.start >= passage.end) return false;
    if (index === 0 ? passage.start !== 0 : passage.start !== previous + 2) return false;
    if (index > 0 && text.slice(previous, passage.start) !== "\n\n") return false;
    if (splitsSurrogate(text, passage.start) || splitsSurrogate(text, passage.end)) return false;
    previous = passage.end;
  }
  return previous === text.length;
}

function retained(text: string, passages: Passage[]): Retained {
  if (!validPartition(text, passages)) throw new Error("INVALID_INPUT");
  return { text, digest: digestOf(text), passages };
}

function retainedFromBlocks(blocks: string[]): Retained {
  if (!blocks.length || blocks.length > maxPassages) throw new Error("LIMIT_EXCEEDED");
  const text = blocks.join("\n\n");
  if (text.length > maxText) throw new Error("LIMIT_EXCEEDED");
  const passages: Passage[] = [];
  let offset = 0;
  for (const [ordinal, block] of blocks.entries()) {
    passages.push({ id: randomUUID(), ordinal, start: offset, end: offset + block.length });
    offset += block.length + 2;
  }
  return retained(text, passages);
}

function retainedFromText(text: string): Retained {
  if (text.length > maxText) throw new Error("LIMIT_EXCEEDED");
  return retained(text, [{ id: randomUUID(), ordinal: 0, start: 0, end: text.length }]);
}

// A selection keeps the retained text only and rebases its locators to that text.
export function clipped(parent: string, passages: Passage[], selection: Selection): Retained {
  const { start, end } = selection;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= end || end > parent.length) throw new Error("INVALID_INPUT");
  if (splitsSurrogate(parent, start) || splitsSurrogate(parent, end)) throw new Error("INVALID_INPUT");
  const text = parent.slice(start, end);
  return retained(text, clippedPassages(passages, start, end).map(passage => ({ ...passage, id: randomUUID() })));
}

function clippedPassages(passages: Passage[], start: number, end: number): Passage[] {
  const kept: Passage[] = [];
  for (const passage of passages) {
    const from = Math.max(start, passage.start), to = Math.min(end, passage.end);
    if (from < to) kept.push({ id: passage.id, ordinal: passage.ordinal, start: from - start, end: to - start });
  }
  const head = kept[0], tail = kept[kept.length - 1];
  if (!head || !tail) return [];
  head.start = 0;
  tail.end = end - start;
  return kept;
}

function sameFacts(a: WebMetadata, b: WebMetadata): boolean {
  const shared = a.captureId === b.captureId && a.method === b.method && a.metadataOrigin === b.metadataOrigin &&
    a.title === b.title && a.byline === b.byline && a.date === b.date && a.finalUrl === b.finalUrl && a.coverage === b.coverage;
  if (!shared) return false;
  if (a.method === "browser" && b.method === "browser") return a.capturedAt === b.capturedAt;
  if (a.method === "retrieved" && b.method === "retrieved") {
    return a.requestedUrl === b.requestedUrl && a.retrievedAt === b.retrievedAt && a.extractorVersion === b.extractorVersion && a.limitations === b.limitations;
  }
  return a.method === b.method;
}

function checked(metadata: WebMetadata): WebMetadata {
  const parsed = webMetadata.safeParse(metadata);
  if (!parsed.success) throw new Error("INVALID_INPUT");
  return parsed.data;
}

function retrievedMetadata(captureId: string, savedAt: string, receipt: Receipt, preview: Extract<WebPreview, { status: "ready" }>, material: Retained, selection: Selection | null): WebMetadata {
  return checked({
    captureId,
    savedAt,
    digest: material.digest,
    passages: material.passages,
    receipt,
    title: preview.title,
    byline: preview.byline,
    date: preview.date,
    method: "retrieved",
    metadataOrigin: "publisher",
    finalUrl: normalizedAddress(preview.finalUrl),
    requestedUrl: normalizedAddress(preview.requestedUrl),
    retrievedAt: preview.retrievedAt,
    extractorVersion: preview.extractorVersion,
    coverage: preview.coverage,
    limitations: preview.limitations,
    selection: selection ? { start: selection.start, end: selection.end, parentDigest: preview.digest } : null,
  });
}

function pastedMetadata(captureId: string, savedAt: string, receipt: Receipt, url: string, material: Retained, byline: string | null, date: string | null): WebMetadata {
  return checked({
    captureId,
    savedAt,
    digest: material.digest,
    passages: material.passages,
    receipt,
    title: null,
    byline,
    date,
    method: "pasted",
    metadataOrigin: "creator",
    finalUrl: normalizedAddress(url),
    coverage: "selection",
  });
}

function readyMaterial(preview: Extract<WebPreview, { status: "ready" }>, digest: string, acceptPartial: boolean, selection: Selection | null): Retained {
  conflict(digest !== preview.digest);
  if (preview.coverage === "partial" && !acceptPartial) throw new Error("INVALID_INPUT");
  return selection ? clipped(preview.text, preview.passages, selection) : { text: preview.text, digest: preview.digest, passages: preview.passages.map(passage => ({ ...passage })) };
}

function browserSelection(input: string | BrowserCaptureEnvelope) {
  const parsed = parseBrowserCapture(typeof input === "string" ? input : JSON.stringify(input));
  if (!parsed) throw new Error("INVALID_INPUT");
  try { return { ...parsed, url: normalizedAddress(parsed.url) }; }
  catch { throw new Error("INVALID_INPUT"); }
}

// The submission digest covers the immutable choices only: transport identifiers,
// the expected aggregate revision and the account epoch are excluded.
function submissionDigest(i: WebSubmission): string {
  if ("material" in i) {
    const material = i.material;
    return digestOf(JSON.stringify({
      command: "saveWebCapture",
      captureId: i.captureId,
      projectId: i.projectId,
      title: i.title,
      tags: i.tags,
      material: "previewId" in material
        ? { kind: "preview", previewId: material.previewId, digest: material.digest, selection: range(material.selection), acceptPartial: material.acceptPartial }
        : "browserCapture" in material ? browserSelection(material.browserCapture)
        : { kind: "manual", url: material.url, text: material.text, byline: material.byline, date: material.date },
    }));
  }
  return digestOf(JSON.stringify({
    command: "adoptWebUpdate",
    captureId: i.captureId,
    sourceId: i.sourceId,
    expectedHead: i.expectedHead,
    previewId: i.previewId,
    digest: i.digest,
    selection: range(i.selection),
    acceptPartial: i.acceptPartial,
  }));
}

export function makePreview(requestedUrl: string, response: unknown): WebPreview {
  const requested = normalizedAddress(requestedUrl);
  const parsed = extractorResponse.safeParse(response);
  if (!parsed.success) throw new Error("INVALID_INPUT");
  if ("error" in parsed.data) return { status: "failed", error: parsed.data.error };
  if (parsed.data.coverage === "partial" && !parsed.data.limitations.trim()) throw new Error("INVALID_INPUT");
  const { blocks, title, date, byline, limitations, extractorVersion } = parsed.data;
  const fields = [...blocks, title, date, byline, limitations, extractorVersion];
  if (fields.some(field => field && (!wellFormed(field) || /<\/?[a-z][^<>]*>|<!doctype\s|<!--/i.test(field)))) throw new Error("INVALID_INPUT");
  if (blocks.length === 1 && (blocks[0] === title || /^https?:\/\/\S+$/i.test(blocks[0]!))) throw new Error("INVALID_INPUT");
  if (parsed.data.blocks.join("\n\n").length > maxText) return { status: "failed", error: "limit" };
  const material = retainedFromBlocks(parsed.data.blocks);
  const ready = webPreview.safeParse({
    status: "ready",
    requestedUrl: requested,
    finalUrl: normalizedAddress(parsed.data.finalUrl),
    title: parsed.data.title,
    byline: parsed.data.byline,
    date: parsed.data.date,
    retrievedAt: parsed.data.retrievedAt,
    extractorVersion: parsed.data.extractorVersion,
    coverage: parsed.data.coverage,
    limitations: parsed.data.limitations,
    text: material.text,
    digest: material.digest,
    passages: material.passages,
    // Retention counts from completion of this call, not from the publisher-reported instant.
    expiresAt: new Date(Date.now() + previewLifetime).toISOString(),
  });
  if (!ready.success) throw new Error("INVALID_INPUT");
  return ready.data;
}

export function validWebSources(w: Workspace): boolean {
  const sources = new Map(w.sources.map(source => [source.id, source]));
  const revisions = new Map(w.sourceRevisions.map(revision => [revision.id, revision]));
  const originals = new Map(w.sourceRevisions.flatMap(r => r.web?.receipt ? [[r.web.captureId, r] as const] : []));
  const submissions = new Set<string>(), captures = new Set<string>();
  const earlier = new Set<string>();
  for (const revision of w.sourceRevisions) {
    const web = revision.web;
    if (!web) continue;
    const source = sources.get(revision.sourceId);
    if (!source || revision.kind !== "research" || revision.imported || source.import) return false;
    if (!publicAddress(web.finalUrl) || normalizedAddress(web.finalUrl) !== web.finalUrl || revision.reference !== web.finalUrl) return false;
    if (web.digest !== digestOf(revision.text) || !validPartition(revision.text, web.passages)) return false;
    if (web.method === "retrieved") {
      if (!publicAddress(web.requestedUrl) || normalizedAddress(web.requestedUrl) !== web.requestedUrl || (web.coverage === "partial" && !web.limitations.trim())) return false;
      const selection = web.selection;
      if (selection && (selection.start >= selection.end || selection.end > maxText || (!web.parent && revision.text.length !== selection.end - selection.start))) return false;
    }
    if (!web.parent && (web.method !== "retrieved" || !web.selection) && web.passages[0]?.ordinal !== 0) return false;
    const receipt = web.receipt;
    if (web.parent) {
      const parent = web.parent, original = revisions.get(parent.sourceRevisionId);
      if (receipt || !earlier.has(parent.sourceRevisionId) || parent.sourceId === revision.sourceId || !original?.web || original.sourceId !== parent.sourceId ||
          parent.end > original.text.length || parent.start >= parent.end || original.web.digest !== parent.parentDigest || original.text.slice(parent.start, parent.end) !== revision.text ||
          !sameFacts(original.web, web) || original.web.savedAt !== web.savedAt ||
          (web.method === "retrieved" && original.web.method === "retrieved" && JSON.stringify(web.selection) !== JSON.stringify(original.web.selection))) return false;
      if (revision.provenance && (revision.provenance.sourceRevisionId !== parent.sourceRevisionId ||
          revision.provenance.sourceId !== parent.sourceId || revision.provenance.selection?.start !== parent.start ||
          revision.provenance.selection.end !== parent.end || (revision.provenance.excerpt || original.text) !== revision.text)) return false;
      const ranges = clippedPassages(original.web.passages, parent.start, parent.end);
      if (ranges.length !== web.passages.length || ranges.some((range, index) => {
        const saved = web.passages[index];
        return !saved || saved.ordinal !== range.ordinal || saved.start !== range.start || saved.end !== range.end;
      })) return false;
    } else if (revision.provenance) return false;
    else if (!receipt) {
      const original = originals.get(web.captureId);
      if (!original?.web || original.sourceId !== revision.sourceId ||
          JSON.stringify({ ...original.web, receipt: undefined }) !== JSON.stringify(web)) return false;
    }
    if (receipt) {
      if (submissions.has(receipt.submission) || captures.has(web.captureId)) return false;
      if (receipt.projectId !== null && !w.projects.some(project => project.id === receipt.projectId)) return false;
      submissions.add(receipt.submission);
      captures.add(web.captureId);
    }
    earlier.add(revision.id);
  }
  return true;
}

export function replayCapture(w: Workspace, i: WebSubmission): Saved | undefined {
  const submission = submissionDigest(i);
  const existing = w.sourceRevisions.filter(revision => revision.web?.captureId === i.captureId);
  const receipt = existing.find(revision => revision.web?.receipt?.submission === submission);
  if (receipt) return { id: receipt.sourceId, revisionId: receipt.id, unchanged: false };
  conflict(existing.length > 0);
  return undefined;
}

export function applyCapture(w: Workspace, i: WebSubmission, preview: Extract<WebPreview, { status: "ready" }> | undefined): Saved {
  const savedAt = new Date().toISOString(), submission = submissionDigest(i);
  if ("material" in i) {
    if (w.sources.length >= maxSources || w.sourceRevisions.length >= maxRevisions) throw new Error("LIMIT_EXCEEDED");
    if (i.projectId !== null && !w.projects.some(project => project.id === i.projectId && !project.archived)) throw new Error("NOT_FOUND");
    const receipt: Receipt = { submission, projectId: i.projectId }, choice = i.material;
    let capture: Retained, web: WebMetadata;
    if ("previewId" in choice) {
      if (!preview) throw new Error("NOT_FOUND");
      capture = readyMaterial(preview, choice.digest, choice.acceptPartial, choice.selection);
      web = retrievedMetadata(i.captureId, savedAt, receipt, preview, capture, choice.selection);
    } else if ("browserCapture" in choice) {
      const selection = browserSelection(choice.browserCapture);
      capture = retainedFromText(selection.text);
      web = checked({
        captureId: i.captureId, savedAt, receipt, digest: capture.digest, passages: capture.passages,
        method: "browser", metadataOrigin: "browser", coverage: "selection",
        finalUrl: selection.url, title: selection.title ?? null, capturedAt: selection.capturedAt ?? null,
        byline: null, date: null
      });
    } else {
      capture = retainedFromText(choice.text);
      web = pastedMetadata(i.captureId, savedAt, receipt, choice.url, capture, choice.byline, choice.date);
    }
    const id = randomUUID(), revisionId = randomUUID();
    w.sources.push({ id, revisionId });
    w.sourceRevisions.push({ id: revisionId, sourceId: id, title: i.title, kind: "research", text: capture.text, reference: web.finalUrl, tags: [...i.tags], createdAt: savedAt, web });
    return { id, revisionId, unchanged: false };
  }
  const source = w.sources.find(item => item.id === i.sourceId);
  if (!source) throw new Error("NOT_FOUND");
  const head = source.revisionId === null ? undefined : w.sourceRevisions.find(revision => revision.id === source.revisionId && revision.sourceId === source.id);
  // Only an original retrieved article can be refreshed; a historical snapshot cannot.
  if (!head || !head.web || head.web.method !== "retrieved" || head.provenance || head.web.parent) throw new Error("INVALID_INPUT");
  if (!preview) throw new Error("NOT_FOUND");
  conflict(source.revisionId !== i.expectedHead || head.web.requestedUrl !== preview.requestedUrl);
  if (head.web.selection && !i.selection) throw new Error("INVALID_INPUT");
  const material = readyMaterial(preview, i.digest, i.acceptPartial, i.selection);
  const finalUrl = normalizedAddress(preview.finalUrl);
  if (head.web.selection?.start === i.selection?.start && head.web.selection?.end === i.selection?.end &&
      material.text === head.text && head.web.finalUrl === finalUrl && head.web.coverage === preview.coverage &&
      head.web.limitations === preview.limitations && head.web.title === preview.title &&
      head.web.byline === preview.byline && head.web.date === preview.date) {
    return { id: source.id, revisionId: head.id, unchanged: true };
  }
  if (w.sourceRevisions.length >= maxRevisions) throw new Error("LIMIT_EXCEEDED");
  const revisionId = randomUUID();
  const web = retrievedMetadata(i.captureId, savedAt, { submission, projectId: null }, preview, material, i.selection);
  w.sourceRevisions.push({ id: revisionId, sourceId: source.id, title: head.title, kind: "research", text: material.text, reference: web.finalUrl, tags: [...head.tags], createdAt: savedAt, web });
  source.revisionId = revisionId;
  return { id: source.id, revisionId, unchanged: false };
}
