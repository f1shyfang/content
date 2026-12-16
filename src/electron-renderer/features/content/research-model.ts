import { readyPieces } from "./model";
import type { Workspace } from "../../../shared/schemas/content";
import type {
  ResearchCitation,
  ResearchCollection,
  ResearchEvidenceItem,
  ResearchHighlight,

  ResearchSelection,
  ResearchWorkspace,
} from "./research-contract";

export type CaptureMethod = NonNullable<Workspace["sourceRevisions"][number]["web"]>["method"] | "none";

export type ResearchEntry = {
  sourceId: string;
  revisionId: string;
  title: string;
  text: string;
  reference: string;
  tags: string[];
  capturedAt?: string | undefined;
  createdAt: string;
  method: CaptureMethod;
  coverage: "extracted" | "partial" | "selection" | null;
  host: string | null;
  byline: string;
  publisherDate: string;
  limitations: string;
  projectIds: string[];
};

export function referenceHost(reference: string): string | null {
  const host = /^https?:\/\/([^/?#:]+)/i.exec(reference)?.[1];
  return host ? host.toLowerCase() : null;
}

export function formatInstant(value: string | number): string {
  const instant = new Date(value);
  return Number.isNaN(instant.getTime()) ? String(value) : instant.toLocaleString();
}

export function claimLabel(entry: Pick<ResearchEntry, "method" | "coverage" | "reference">): string {
  if (entry.method === "browser") return "Browser selection";
  if (entry.method === "pasted") return "Pasted selection";
  if (entry.method === "retrieved") return entry.coverage === "partial" ? "Partial extraction" : "Extracted article";
  return entry.reference ? "Reference link" : "Saved note";
}

export function entryOf(workspace: Pick<Workspace, "projects">, revision: Workspace["sourceRevisions"][number]): ResearchEntry {
  const web = revision.web;
  return {
    sourceId: revision.sourceId,
    revisionId: revision.id,
    title: revision.title,
    text: revision.text,
    reference: revision.reference,
    tags: revision.tags,
    createdAt: revision.createdAt,
    method: web ? web.method : "none",
    coverage: web ? web.coverage : null,
    capturedAt: web?.savedAt,
    host: web ? referenceHost(web.finalUrl) : null,
    byline: web?.byline ?? "",
    publisherDate: web?.date ?? "",
    limitations: web && web.method === "retrieved" ? web.limitations : "",
    projectIds: workspace.projects.filter(project => project.sourceIds.includes(revision.sourceId)).map(project => project.id),
  };
}

/** Usable library revisions. Sources without a saved revision (pending uploads) never enter text results. */
export function researchEntries(workspace: Pick<Workspace, "sources" | "sourceRevisions" | "projects">): ResearchEntry[] {
  const entries: ResearchEntry[] = [];
  for (const source of workspace.sources) {
    if (!source.revisionId) continue;
    const revision = workspace.sourceRevisions.find(item => item.id === source.revisionId);
    if (!revision) continue;
    entries.push(entryOf(workspace, revision));
  }
  return entries;
}

export type ResearchFilters = {
  method: "all" | "web" | CaptureMethod;
  host: string;
  tag: string;
  project: string;
  from: string;
  to: string;
};

export const blankFilters: ResearchFilters = { method: "all", host: "", tag: "", project: "all", from: "", to: "" };

export function filtersActive(filters: ResearchFilters): boolean {
  return filters.method !== "all" || !!filters.host || !!filters.tag || filters.project !== "all" || !!filters.from || !!filters.to;
}

export function passesFilters(entry: ResearchEntry, filters: ResearchFilters): boolean {
  if (filters.method === "web" ? entry.method === "none" : filters.method !== "all" && entry.method !== filters.method) return false;
  if (filters.host && entry.host !== filters.host.toLowerCase()) return false;
  if (filters.tag && !entry.tags.some(tag => tag.toLowerCase() === filters.tag.toLowerCase())) return false;
  if (filters.project === "library" && entry.projectIds.length > 0) return false;
  if (filters.project !== "all" && filters.project !== "library" && !entry.projectIds.includes(filters.project)) return false;
  if ((filters.from || filters.to) && !entry.capturedAt) return false;
  const day = entry.capturedAt?.slice(0, 10) ?? "";
  if (filters.from && day < filters.from) return false;
  if (filters.to && day > filters.to) return false;
  return true;
}

export function searchTerms(query: string): string[] {
  return query.split(/\s+/).filter(Boolean);
}

const escapeTerm = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Case-insensitive term search that reports offsets in the original text, so a hit opens the exact occurrence. */
export function findTerm(haystack: string, term: string): ResearchSelection | null {
  if (!term) return null;
  const match = new RegExp(escapeTerm(term), "i").exec(haystack);
  return match ? { start: match.index, end: match.index + match[0].length } : null;
}

function snippetAround(text: string, range: ResearchSelection): string {
  const from = Math.max(0, range.start - 60);
  const to = Math.min(text.length, range.end + 60);
  const before = text.slice(from, range.start).replace(/\s+/g, " ");
  const matched = text.slice(range.start, range.end).replace(/\s+/g, " ");
  const after = text.slice(range.end, to).replace(/\s+/g, " ");
  return `${from > 0 ? "…" : ""}${before}${matched}${after}${to < text.length ? "…" : ""}`;
}

export type ResearchHit = { entry: ResearchEntry; titleMatch: boolean; match: ResearchSelection | null; snippet: string };

export function searchEntries(entries: ResearchEntry[], query: string, filters: ResearchFilters): ResearchHit[] {
  const terms = searchTerms(query);
  const candidates = entries.filter(entry => passesFilters(entry, filters));
  const ranked: { hit: ResearchHit; index: number }[] = [];
  candidates.forEach((entry, index) => {
    const fields = [entry.title, entry.text, entry.tags.join(" "), entry.byline, entry.host ?? ""];
    if (!terms.every(term => fields.some(field => findTerm(field, term)))) return;
    const titleMatch = terms.length > 0 && terms.every(term => !!findTerm(entry.title, term));
    let match: ResearchSelection | null = null;
    for (const term of terms) {
      const found = findTerm(entry.text, term);
      if (found && (!match || found.start < match.start)) match = found;
    }
    const snippet = match ? snippetAround(entry.text, match) : entry.byline || entry.tags.join(", ") || entry.title;
    ranked.push({ hit: { entry, titleMatch, match, snippet }, index });
  });
  ranked.sort((left, right) =>
    Number(right.hit.titleMatch) - Number(left.hit.titleMatch) ||
    right.hit.entry.createdAt.localeCompare(left.hit.entry.createdAt) ||
    left.hit.entry.sourceId.localeCompare(right.hit.entry.sourceId) ||
    left.index - right.index);
  return ranked.map(item => item.hit);
}

export function hostsOf(entries: ResearchEntry[]): string[] {
  const hosts = new Set<string>();
  for (const entry of entries) if (entry.host) hosts.add(entry.host);
  return [...hosts].sort((left, right) => left.localeCompare(right));
}

export function tagsOf(entries: ResearchEntry[]): string[] {
  const tags = new Set<string>();
  for (const entry of entries) for (const tag of entry.tags) if (tag.trim()) tags.add(tag.trim());
  return [...tags].sort((left, right) => left.localeCompare(right));
}

export function splitsSurrogatePair(text: string, index: number): boolean {
  if (index <= 0 || index >= text.length) return false;
  const code = text.charCodeAt(index);
  return code >= 0xdc00 && code <= 0xdfff;
}

export type RangeCheck = { ok: true; quote: string; range: ResearchSelection } | { ok: false; reason: string };

/** Half-open UTF-16 range validation. A highlight or excerpt can never split a surrogate pair or be whitespace only. */
export function checkRange(text: string, start: number, end: number): RangeCheck {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start) {
    return { ok: false, reason: "Select a passage in the saved text." };
  }
  if (end > text.length) return { ok: false, reason: "The selection runs past the saved text." };
  if (splitsSurrogatePair(text, start) || splitsSurrogatePair(text, end)) {
    return { ok: false, reason: "The selection splits a character. Adjust it by one position." };
  }
  const quote = text.slice(start, end);
  if (!quote.trim()) return { ok: false, reason: "Select text that is not only whitespace." };
  return { ok: true, quote, range: { start, end } };
}

export function clampRange(text: string, start: number, end: number): ResearchSelection | null {
  let from = Math.max(0, Math.min(Math.trunc(start), text.length));
  let to = Math.max(0, Math.min(Math.trunc(end), text.length));
  if (splitsSurrogatePair(text, from)) from += 1;
  if (splitsSurrogatePair(text, to)) to -= 1;
  return to > from ? { start: from, end: to } : null;
}

export function mergeRanges(text: string, ranges: ResearchSelection[]): ResearchSelection[] {
  const ordered = ranges
    .map(range => clampRange(text, range.start, range.end))
    .filter((range): range is ResearchSelection => range !== null)
    .sort((left, right) => left.start - right.start);
  const merged: ResearchSelection[] = [];
  for (const range of ordered) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else merged.push({ start: range.start, end: range.end });
  }
  return merged;
}

export type TextSegment = { text: string; marked: boolean };

export function segmentText(text: string, ranges: ResearchSelection[]): TextSegment[] {
  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const range of mergeRanges(text, ranges)) {
    if (range.start > cursor) segments.push({ text: text.slice(cursor, range.start), marked: false });
    segments.push({ text: text.slice(range.start, range.end), marked: true });
    cursor = range.end;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), marked: false });
  return segments;
}

export const MEMBERSHIP_LIMIT = 500;
export const COLLECTION_LIMIT = 100;
export const NOTE_LIMIT = 2000;

export function normalizeCollectionName(name: string): string {
  return name.trim();
}

export function collectionNameProblem(name: string, collections: ResearchCollection[], currentId: string | null): string | null {
  const normalized = normalizeCollectionName(name);
  if (!normalized) return "Give the collection a name.";
  if ([...normalized].length > 100) return "Collection names are limited to 100 characters.";
  if (collections.length >= COLLECTION_LIMIT && currentId === null) return `The library holds at most ${COLLECTION_LIMIT} collections.`;
  const folded = normalized.toLowerCase();
  if (collections.some(item => item.id !== currentId && normalizeCollectionName(item.name).toLowerCase() === folded)) {
    return "Another collection already uses that name.";
  }
  return null;
}

/** Distinct, existing source IDs only. Memberships are independent of editorial revision identity. */
export function normalizeMembership(sourceIds: string[], exists: (id: string) => boolean): string[] {
  const seen = new Set<string>();
  const members: string[] = [];
  for (const id of sourceIds) {
    if (seen.has(id) || !exists(id)) continue;
    seen.add(id);
    members.push(id);
    if (members.length === MEMBERSHIP_LIMIT) break;
  }
  return members;
}

export function collectionsOfSource(collections: ResearchCollection[], sourceId: string): ResearchCollection[] {
  return collections.filter(item => item.sourceIds.includes(sourceId));
}

export function researchEditIsCurrent(
  original: ResearchCollection | ResearchHighlight,
  workspace: Pick<ResearchWorkspace, "collections" | "highlights">,
): boolean {
  if ("sourceIds" in original) {
    const current = workspace.collections?.find(item => item.id === original.id);
    return current?.name === original.name && current.sourceIds.length === original.sourceIds.length &&
      current.sourceIds.every((id, index) => id === original.sourceIds[index]);
  }
  const current = workspace.highlights?.find(item => item.id === original.id);
  return current?.note === original.note && current.sourceRevisionId === original.sourceRevisionId &&
    current.start === original.start && current.end === original.end;
}

export function highlightsFor(highlights: ResearchHighlight[], sourceId: string, revisionId: string): ResearchHighlight[] {
  return highlights
    .filter(item => item.sourceId === sourceId && item.sourceRevisionId === revisionId)
    .sort((left, right) => left.start - right.start || left.id.localeCompare(right.id));
}

export function newerRevisionAvailable(sourceHead: string | null, revisionId: string): boolean {
  return sourceHead !== null && sourceHead !== revisionId;
}

export function highlightQuote(text: string, highlight: Pick<ResearchHighlight, "start" | "end">): string {
  return text.slice(highlight.start, highlight.end);
}

export function sourceHead(workspace: Pick<Workspace, "sources">, sourceId: string): string | null {
  return workspace.sources.find(source => source.id === sourceId)?.revisionId ?? null;
}

export function sourceRevision(workspace: Pick<Workspace, "sourceRevisions">, revisionId: string) {
  return workspace.sourceRevisions.find(revision => revision.id === revisionId);
}

export type RevisionSummary = { title: string; createdAt: string; method: CaptureMethod; coverage: "extracted" | "partial" | "selection" | null; reference: string };

/** Historical revisions are not in the current-entry list, so evidence rows resolve them directly. */
export function revisionSummary(workspace: Pick<Workspace, "sourceRevisions">, revisionId: string): RevisionSummary | null {
  const revision = workspace.sourceRevisions.find(item => item.id === revisionId);
  if (!revision) return null;
  return {
    title: revision.title,
    createdAt: revision.createdAt,
    method: revision.web ? revision.web.method : "none",
    coverage: revision.web ? revision.web.coverage : null,
    reference: revision.reference,
  };
}

export type CitedAnswer = { messageId: string; projectId: string; createdAt: string; citation: ResearchCitation; quote: string; selection: ResearchSelection | null };

export function citedAnswers(workspace: ResearchWorkspace, sourceId: string, revisionId: string): CitedAnswer[] {
  const answers: CitedAnswer[] = [];
  const target = sourceRevision(workspace, revisionId);
  if (!target || target.sourceId !== sourceId) return answers;
  for (const message of workspace.messages) {
    if (message.role !== "assistant" || !message.citations) continue;
    for (const citation of message.citations) {
      if (citation.sourceRevisionId !== revisionId) continue;
      const selection = clampRange(target.text, citation.start, citation.end);
      answers.push({
        messageId: message.id,
        projectId: message.projectId,
        createdAt: message.createdAt,
        citation,
        quote: selection ? target.text.slice(selection.start, selection.end) : "",
        selection,
      });
    }
  }
  return answers;
}

export type IdeaCaptureReceipt = { id: string; text: string; title: string };

/** A retry after an unacknowledged capture keeps the identity only while the submitted thought is unchanged. */
export function captureReceipt(current: IdeaCaptureReceipt, submitted: IdeaCaptureReceipt, freshId: string): IdeaCaptureReceipt {
  const changed = current.text !== submitted.text || current.title !== submitted.title;
  return changed ? { ...current, id: freshId } : current;
}

export function evidenceKey(sourceRevisionId: string, range: ResearchSelection | null): string {
  return range ? `${sourceRevisionId}:${range.start}-${range.end}` : `${sourceRevisionId}:whole`;
}

export function evidenceFor(entry: ResearchEntry, observedHeadId: string | null, range: ResearchSelection | null): ResearchEvidenceItem {
  const excerpt = range ? entry.text.slice(range.start, range.end) : entry.text;
  return {
    key: evidenceKey(entry.revisionId, range),
    sourceId: entry.sourceId,
    sourceRevisionId: entry.revisionId,
    observedHeadId,
    start: range ? range.start : null,
    end: range ? range.end : null,
    excerpt,
  };
}

export function mergeEvidence(list: ResearchEvidenceItem[], next: ResearchEvidenceItem): ResearchEvidenceItem[] {
  return list.some(item => item.key === next.key) ? list : [...list, next];
}

export function staleEvidence(list: ResearchEvidenceItem[], head: (sourceId: string) => string | null): ResearchEvidenceItem[] {
  return list.filter(item => head(item.sourceId) !== item.observedHeadId);
}

export function projectItems(list: ResearchEvidenceItem[]) {
  return list.map(item => ({
    sourceId: item.sourceId,
    sourceRevisionId: item.sourceRevisionId,
    expectedHeadId: item.observedHeadId ?? "",
    selection: item.start === null || item.end === null ? null : { start: item.start, end: item.end },
  }));
}

export type LinkSummary = { reused: number; snapshots: number; historical: number };

/** A full link is reused only when the project already holds the observed head and no excerpt is selected. */
export function alreadyLinked(workspace: Pick<Workspace, "sources" | "sourceRevisions">, links: string[], item: ResearchEvidenceItem) {
  if (item.start === null) return sourceHead(workspace, item.sourceId) === item.sourceRevisionId && links.includes(item.sourceId);
  return workspace.sourceRevisions.some(revision => {
    const parent = revision.web?.parent ?? revision.excerptOf;
    return parent?.sourceRevisionId === item.sourceRevisionId && parent.start === item.start && parent.end === item.end &&
      links.includes(revision.sourceId) && sourceHead(workspace, revision.sourceId) === revision.id;
  });
}

export function linkSummary(workspace: Pick<Workspace, "projects" | "sources" | "sourceRevisions">, projectId: string, list: ResearchEvidenceItem[]): LinkSummary {
  const project = workspace.projects.find(item => item.id === projectId);
  let reused = 0;
  let snapshots = 0;
  let historical = 0;
  for (const item of list) {
    const head = sourceHead(workspace, item.sourceId);
    if (head !== item.sourceRevisionId) historical += 1;
    if (project && alreadyLinked(workspace, project.sourceIds, item)) reused += 1;
    else snapshots += 1;
  }
  return { reused, snapshots, historical };
}

export function approvalImpact(workspace: Workspace, projectId: string): number {
  return readyPieces(workspace).filter(piece => piece.projectId === projectId).length;
}

export function projectThreads(workspace: Pick<Workspace, "chat">, projectId: string): { id: string; name: string }[] {
  return (workspace.chat?.threads ?? []).filter(thread => thread.projectId === projectId && !thread.archived).map(thread => ({ id: thread.id, name: thread.name }));
}
