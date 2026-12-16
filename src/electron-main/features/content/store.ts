import { createWritingAnalysis } from "./writing-analysis";
import { detectPatterns, listWritingExamples, resolvePatterns } from "./writing-patterns";
import * as memory from "./writing-memory";
import { applyCapture, makePreview, replayCapture, validWebSources } from './web-material';
import { selectedMaterial } from './research-material';
import { validImportedSources } from './imported-snapshot';
import { validMessageCitations } from './research-citations';
import { addSelectionToProject, removeCollection, removeHighlight, saveCollection, saveHighlight, validResearch } from './research';
import { ideaReference, newIdea, replayIdeaCapture } from './research-idea';
import { createHash, randomUUID } from "node:crypto";
import { isWire } from "../../../shared/contracts/wire";
import * as s from "../../../shared/schemas/content";
import type {
  Workspace,
  BriefValue,
  Body,
  Change,
  Request,
} from "../../../shared/schemas/content";
import type { ErrorCode, Result } from "../../../shared/types/ipc";
import type { ResourceHandle } from "../../persistence/public";
import { ResourceWriteError } from "../../persistence/public";
import type { CommandContext } from "../../ipc/public";
import { activeChatProject, assistanceThread, captureDrafts, chatFolderForProject, ensureChat, validChat } from "./chat";
import { currentContext, passageReviewValid, ready, same, validFormat } from "./editorial";
import { answer, checkScope, ensureCalendar, latest, requirePiece, save, validCalendar } from "./calendar";
import { validDetails, validZone } from "./calendar-time";
import { acceptOutputs, createSet, replayAccept, replayCreate, replayRetry, replayStart, retryAttempt, saveOutput, startSet, stopAttempt, validRepurpose } from "./repurpose";
import { createBatch, changeBatch, acceptBatch, replayBatchCreate, replayBatchAccept } from "./repurpose-batch";
import { nextQueued, providerWideFailure, queueBatch, replayGenerateBatch, unfinished } from "./repurpose-queue";
import { deliverApprovedText, saveRetainedOriginal } from "../../startup/delivery";
import type { ContentServices } from "./services";
import type { Account } from "./account-types";
import type { ContentHandlers } from "./handlers";
const maxBytes = 4 * 1024 * 1024;
const claimed = new WeakSet<ResourceHandle<"content.workspace">>();
const fail = (code: ErrorCode): Result<never> => ({
  ok: false,
  error: { code, message: "Operation unavailable", requestId: "owner" },
});
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const now = () => new Date().toISOString();
const emptyBrief = (): BriefValue => ({
  audience: "",
  purpose: "",
  takeaway: "",
  angle: "",
  tone: "",
  supportingMaterial: "",
  desiredAction: "",
  excerpt: "",
  interpretation: "",
  payoff: "",
});
const emptyBrand = () => ({ name: "", description: "", audience: "", tone: "", examples: "", avoid: "" });
const empty = (): Workspace => ({
  schemaVersion: 1,
  revision: 0,
  brand: emptyBrand(),
  projects: [],
  sources: [],
  sourceRevisions: [],
  briefs: [],
  pieces: [],
  pieceRevisions: [],
  reviews: [],
  approvals: [],
  publications: [],
  learnings: [],
  requests: [],
  proposals: [],
  messages: [],
  deliveries: [],
});
function validReferences(w: Workspace): boolean {
  const collections = [
    w.projects,
    w.sources,
    w.sourceRevisions,
    w.briefs,
    w.pieces,
    w.pieceRevisions,
    w.reviews,
    w.approvals,
    w.publications,
    w.requests,
    w.proposals,
    w.messages,
    w.deliveries,
    w.ideas ?? [], w.ideaRequests ?? [], w.ideaProposals ?? [], w.ideaMessages ?? [],
    w.repurposeSets ?? [],
  ];
  if (
    collections.some(
      (items) => new Set(items.map((item) => item.id)).size !== items.length,
    )
  )
    return false;
  if (
    new Set(w.learnings.map((item) => item.publicationId)).size !==
    w.learnings.length
  )
    return false;
  const ideas = w.ideas ?? [], requests = w.ideaRequests ?? [], proposals = w.ideaProposals ?? [], messages = w.ideaMessages ?? [];
  if (new Set(ideas.map(x => x.captureId)).size !== ideas.length ||
      ideas.some(x => new Set(x.sources.map(r => r.id)).size !== x.sources.length || x.sources.some(r => !r.sourceText.includes(r.excerpt)) || (x.projectId !== null && !w.projects.some(p => p.id === x.projectId))) ||
      new Set(ideas.flatMap(x => x.projectId === null ? [] : [x.projectId])).size !== ideas.filter(x => x.projectId !== null).length ||
      requests.some(x => !ideas.some(i => i.id === x.ideaId)) ||
      proposals.some(x => !requests.some(r => r.id === x.requestId && r.ideaId === x.ideaId)) ||
      messages.some(x => !requests.some(r => r.id === x.requestId && r.ideaId === x.ideaId))) return false;
  return (
    validCalendar(w) && validWebSources(w) && validImportedSources(w) &&
    validResearch(w) &&
    memory.validWritingMemory(w) && validChat(w) && validRepurpose(w) &&
    w.messages.every(message => {
      if (!message.citations) return true;
      const basis = w.requests.find(request => request.id === message.requestId && request.target.projectId === message.projectId);
      return basis?.status === "completed" && validMessageCitations(message, w.sourceRevisions.filter(r => basis.sourceRevisionIds.includes(r.id)));
    }) &&
    w.sources.every((source) =>
      (source.revisionId === null && !!source.import) || w.sourceRevisions.some(
        (revision) =>
          revision.id === source.revisionId && revision.sourceId === source.id,
      ),
    ) &&
    w.projects.every(
      (project) =>
        new Set(project.sourceIds).size === project.sourceIds.length &&
        project.sourceIds.every((id) =>
          w.sources.some((source) => source.id === id && source.revisionId !== null),
        ) &&
        w.briefs.some(
          (brief) =>
            brief.id === project.briefRevisionId &&
            brief.projectId === project.id,
        ),
    ) &&
    w.pieces.every(
      (piece) =>
        w.projects.some((project) => project.id === piece.projectId) &&
        w.pieceRevisions.some(
          (revision) =>
            revision.id === piece.revisionId && revision.pieceId === piece.id,
        ),
    ) &&
    w.sourceRevisions.every((revision) =>
      w.sources.some((source) => source.id === revision.sourceId) &&
      (!revision.imported || (new Set(revision.imported.passages.map(p => p.id)).size === revision.imported.passages.length && revision.text === revision.imported.passages.map(p => p.text).join("\n\n"))),
    ) &&
    w.sources.every(source => {
      const imp = source.import; if (!imp) return source.revisionId !== null;
      const bytes = Buffer.from(imp.base64, "base64");
      if (bytes.toString("base64") !== imp.base64 || bytes.length > imp.byteLength || (imp.retained && (bytes.length !== imp.byteLength || createHash("sha256").update(bytes).digest("hex") !== imp.sha256)) || (!imp.retained && imp.sha256 !== "")) return false;
      if (!imp.attempts.some(attempt => attempt.id === imp.runId) || new Set(imp.attempts.map(attempt => attempt.id)).size !== imp.attempts.length) return false;
      return !imp.candidateRevisionId || w.sourceRevisions.some(revision => revision.id === imp.candidateRevisionId && revision.sourceId === source.id && !!revision.imported);
    }) &&
    w.briefs.every((brief) =>
      w.projects.some((project) => project.id === brief.projectId),
    ) &&
    w.pieceRevisions.every((revision) =>
      w.pieces.some((piece) => piece.id === revision.pieceId),
    ) &&
    w.learnings.every((learning) =>
      w.publications.some(
        (publication) => publication.id === learning.publicationId,
      ),
    )
  );
}
function requireValue<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("NOT_FOUND");
  return value;
}
function conflict(condition: boolean): void {
  if (condition) throw new Error("CONFLICT");
}
export async function createStore(
  handle: ResourceHandle<"content.workspace">,
  publish: (event: string, value: unknown) => void,
  services: ContentServices & { processImport?: (input: { bytes: Uint8Array; format: s.ImportFormat; signal: AbortSignal }) => Promise<{ passages: s.Passage[]; coverage: "complete" | "partial"; limitations: string; durationSeconds: number | null }> },
  deliver: typeof deliverApprovedText = deliverApprovedText,
  resumeAccount?: Account,
  saveOriginalFile: typeof saveRetainedOriginal = (filename, bytes, write) => saveRetainedOriginal(filename, bytes, write),
) {
  if (claimed.has(handle)) throw new Error("Duplicate content owner");
  claimed.add(handle);
  let state = empty(),
    available = true,
    accepting = true,
    pending = 0,
    tail = Promise.resolve(),
    epoch = 0;
  type PreviewEntry = { context: CommandContext; selector: s.WebStart["selector"]; controller: AbortController;
    value: s.WebPreview; expires: number; watch: ReturnType<typeof setInterval> };
  const previews = new Map<string, PreviewEntry>();
  const controllers = new Map<string, AbortController>();
  // One serial dispatcher per batch. A batch keeps generating one row at a time.
  const batched = new Map<string, Promise<void>>();
  const importControllers = new Map<string, AbortController>();
  let audioCache: { sourceId: string; digest: string; audio: Uint8Array; mime: "audio/mp4" | "audio/mpeg" | "audio/wav"; sha256: string } | null = null;
  const ownedImports = new Map<string, string>();
  const unresolvedImports = new Map<string, string>();
  const ownedRequests = new Set<string>();
  const ownedAttempts = new Set<string>();
  const exports = new Map<string, { selector: DeliveryInput | { sourceId: string }; status: s.ExportStatus }>();
  let exportActive = false;
  await services.initialize?.();
  const account = () => services.getAccount();
  const initialAccount = account();
  const analysis = createWritingAnalysis();
  let accountEpoch = initialAccount.epoch;
  let accountMode = initialAccount.mode;
  let operationAccount: { epoch: number; mode: typeof accountMode } | undefined;
  function syncAccount() {
    const current = account();
    if (current.epoch !== accountEpoch || current.mode !== accountMode) {
      accountEpoch = current.epoch;
      accountMode = current.mode;
      epoch++;
      analysis.clear();
      for (const id of previews.keys()) releasePreview(id);
      for (const controller of controllers.values()) controller.abort();
      controllers.clear();
      for (const controller of importControllers.values()) controller.abort();
      importControllers.clear();
      audioCache = null;
      ownedImports.clear();
      unresolvedImports.clear();
      ownedRequests.clear();
      ownedAttempts.clear();
      exports.clear();
      state = empty();
      available = true;
      try {
        publish("changed", { revision: 0, accountEpoch });
      } catch {}
    }
  }
  resumeAccount?.onChange(syncAccount);
  function operationAuthorized(): boolean {
    const current = account();
    const scope = operationAccount;
    if (
      !scope ||
      current.epoch !== scope.epoch ||
      current.mode !== scope.mode ||
      current.mode === "signedOut"
    ) {
      syncAccount();
      return false;
    }
    return true;
  }
  async function load(): Promise<void> {
    try {
      if (account().mode === "signedOut") {
        state = empty();
        return;
      }
      if (account().mode === "account") {
        const result = await services.loadWorkspace();
        if (!result.ok) throw new Error();
        state = result.value ?? empty();
      } else {
        const raw = await handle.read();
        if (raw !== null) {
          if (Buffer.byteLength(raw, "utf8") > maxBytes) throw new Error();
          const value: unknown = JSON.parse(raw);
          if (!isWire({ ok: true, value }, maxBytes)) throw new Error();
          state = s.workspace.parse(value);
        } else state = empty();
      }
      if (
        !isWire({ ok: true, value: state }, maxBytes) ||
        !s.workspace.safeParse(state).success ||
        !validReferences(state)
      )
        throw new Error();
    } catch {
      available = false;
    }
  }
  await load();
  function enqueue<T>(
    ctx: CommandContext,
    fn: () => Promise<Result<T>> | Result<T>,
    allowSignedOut = false,
    allowUnavailable = false,
  ): Promise<Result<T>> {
    if (!accepting) return Promise.resolve(fail("STORE_UNAVAILABLE"));
    if (pending >= 256) return Promise.resolve(fail("BUSY"));
    pending++;
    const task = tail.then(async () => {
      syncAccount();
      if (!ctx.isAuthorized()) return fail("FORBIDDEN");
      if (!allowSignedOut && account().mode === "signedOut")
        return fail("FORBIDDEN");
      if (!available && !allowSignedOut && !allowUnavailable) return fail("STORE_UNAVAILABLE");
      try {
        const startingEpoch = accountEpoch;
        operationAccount = { epoch: accountEpoch, mode: accountMode };
        const result = await fn();
        syncAccount();
        if (!allowSignedOut && startingEpoch !== accountEpoch)
          return fail("FORBIDDEN");
        return result;
      } catch (e) {
        const code = e instanceof Error ? e.message : "";
        return fail(
          code === "BUSY" ||
          code === "NOT_FOUND" ||
            code === "CONFLICT" ||
            code === "INVALID_INPUT" ||
            code === "LIMIT_EXCEEDED"
            ? code
            : "INTERNAL",
        );
      } finally {
        operationAccount = undefined;
      }
    });
    tail = task.then(
      () => {
        pending--;
      },
      () => {
        pending--;
      },
    );
    return task;
  }
  function reconcileAttempts() {
    for (const request of state.requests) {
      if (request.writingRefs?.length && (request.status !== "running" || !memory.writingCurrent(state, request)))
        controllers.get(request.id)?.abort();
    }
    if (!ownedAttempts.size) return;
    for (const id of ownedAttempts) {
      const row = state.repurposeSets?.find(item => item.attempts?.at(-1)?.id === id);
      const open = row?.attempts?.at(-1);
      const active = unfinished(open);
      if (!active) ownedAttempts.delete(id);
      // A refreshed account snapshot may acknowledge another device's stop.
      // Abort subsequent provider calls as soon as the owner observes that stop,
      // a changed basis or a changed writing selection. Settlement still checks the
      // winning version, so a late result cannot write anything.
      if (
        !active ||
        !row || !open ||
        s.repurposeStale(state, row) !== "" ||
        !memory.attemptWritingCurrent(state, row, open)
      )
        controllers.get(id)?.abort();
    }
  }
  async function commit(next: Workspace): Promise<Result<null>> {
    const scope = operationAccount ?? {
      epoch: accountEpoch,
      mode: accountMode,
    };
    const current = account();
    if (
      current.epoch !== scope.epoch ||
      current.mode !== scope.mode ||
      scope.mode === "signedOut"
    ) {
      syncAccount();
      return fail("FORBIDDEN");
    }
    if (state.revision >= Number.MAX_SAFE_INTEGER)
      return fail("LIMIT_EXCEEDED");
    next.revision = state.revision + 1;
    const normalized: unknown = JSON.parse(JSON.stringify(next));
    const parsed = s.workspace.safeParse(normalized);
    if (!parsed.success || !isWire({ ok: true, value: normalized }, maxBytes))
      return fail("LIMIT_EXCEEDED");
    next = parsed.data;
    if (!validReferences(next)) return fail("INVALID_INPUT");
    // Queued rows wait for the serial batch dispatcher, so both unresolved states
    // need room for their eventual terminal record.
    const active = next.repurposeSets?.filter(row => unfinished(row.attempts?.at(-1))).length ?? 0;
    // Keep room for a timestamp, failure code and version increments, including
    // when other edits consume the remaining capacity during the provider wait.
    const queued = next.repurposeSets?.filter(row => row.attempts?.at(-1)?.status === "queued").length ?? 0;
    const terminalReserve = active * 128 + queued;
    if (active && (next.revision > Number.MAX_SAFE_INTEGER - active - queued ||
        !isWire({ ok: true, value: normalized }, maxBytes - terminalReserve))) return fail("LIMIT_EXCEEDED");
    const imports = next.sources.flatMap(source => source.import ? [source.import] : []);
    if (imports.length) {
      const reserved = imports.reduce((total, imp) => total + (["uploading", "queued", "processing"].includes(imp.status) ? 512 * 1024 + (imp.status === "uploading" ? Math.ceil((imp.byteLength - Buffer.from(imp.base64, "base64").length) / 3) * 4 : 0) : 0), 128 * 1024);
      if (Buffer.byteLength(JSON.stringify(next)) + reserved + terminalReserve > maxBytes) return fail("LIMIT_EXCEEDED");
    }
    if (scope.mode === "account") {
      if (!services.webAccountEnabled && (next.collections || next.highlights ||
          next.messages.some(message => message.citations) || next.sourceRevisions.some(r => r.excerptOf || r.web?.parent))) return fail("FORBIDDEN");
      const saved = await services.saveWorkspace(next, state.revision);
      if (!saved.ok) return saved;
    } else if (scope.mode === "device") {
      try {
        await handle.replace(JSON.stringify(next));
      } catch (e) {
        if (!(e instanceof ResourceWriteError) || e.committed)
          available = false;
        return fail("STORE_UNAVAILABLE");
      }
    }
    const after = account();
    if (after.epoch !== scope.epoch || after.mode !== scope.mode) {
      syncAccount();
      return fail("FORBIDDEN");
    }
    analysis.clear();
    state = next;
    reconcileAttempts();
    for (const id of ownedRequests)
      if (![...state.requests, ...(state.ideaRequests ?? [])].some(request => request.id === id && (request.status === "pending" || request.status === "running")))
        ownedRequests.delete(id);
    try {
      publish("changed", { revision: state.revision, accountEpoch });
    } catch {}
    return ok(null);
  }
  type MutationInput = {
    expectedRevision: number;
  };
  const canWriteMemory = () => accountMode === "device" || services.writingAccountEnabled === true;
  const canRepurpose = () => accountMode === "device" || services.repurposeAccountEnabled === true;
  function mutate<I extends MutationInput>(
    fn: (w: Workspace, i: I, context: CommandContext) => string | null,
    prior?: (
      w: Workspace,
      i: I,
    ) =>
      | {
          id: string | null;
        }
      | undefined,
    canWrite?: () => boolean,
  ) {
    return (i: I, c: CommandContext) =>
      enqueue(c, async () => {
        if ("expectedAccountEpoch" in i && i.expectedAccountEpoch !== accountEpoch) return fail("CONFLICT");
        if ("expectedHeadId" in i && accountMode === "account" && !services.webAccountEnabled) return fail("FORBIDDEN");
        const existing = prior?.(state, i);
        if (existing) return ok({ revision: state.revision, id: existing.id });
        if (canWrite && !canWrite()) return fail("FORBIDDEN");
        if (i.expectedRevision !== state.revision) return fail("CONFLICT");
        const next = structuredClone(state);
        const id = fn(next, i, c);
        const result = await commit(next);
        return result.ok ? ok({ revision: state.revision, id }) : result;
      });
  }
  const brief = (w: Workspace, projectId: string, value: BriefValue) => {
    const p = requireValue(w.projects.find((x) => x.id === projectId));
    const id = randomUUID();
    const sourceRevisionIds = currentContext(w, projectId).sourceRevisionIds;
    w.briefs.push({
      id,
      projectId,
      value,
      sourceRevisionIds,
      createdAt: now(),
    });
    p.briefRevisionId = id;
    p.updatedAt = now();
    return id;
  };
  const pieceRevision = (w: Workspace, pieceId: string, body: Body) => {
    const p = requireValue(w.pieces.find((x) => x.id === pieceId));
    const id = randomUUID();
    w.pieceRevisions.push({
      id,
      pieceId,
      body,
      context: currentContext(w, p.projectId),
      createdAt: now(),
    });
    p.revisionId = id;
    requireValue(w.projects.find(project => project.id === p.projectId)).updatedAt = now();
    return id;
  };
  const createPiece = (
    w: Workspace,
    projectId: string,
    name: string,
    body: Body,
  ) => {
    requireValue(w.projects.find((x) => x.id === projectId)).updatedAt = now();
    const id = randomUUID(),
      revisionId = randomUUID();
    w.pieces.push({ id, projectId, name, revisionId });
    w.pieceRevisions.push({
      id: revisionId,
      pieceId: id,
      body,
      context: currentContext(w, projectId),
      createdAt: now(),
    });
    return id;
  };
  type DeliveryInput = {
    projectId: string | null;
    pieceId: string | null;
  };
  function selectDelivery(i: DeliveryInput) {
    if (i.pieceId) requireValue(state.pieces.find((p) => p.id === i.pieceId));
    if (i.projectId)
      requireValue(state.projects.find((p) => p.id === i.projectId));
    const selected = state.pieces.filter((p) =>
      i.pieceId ? p.id === i.pieceId : p.projectId === i.projectId,
    );
    if (selected.length > 100) throw new Error("LIMIT_EXCEEDED");
    const pieces: {
      pieceId: string;
      revisionId: string;
      name: string;
      body: Body;
      text: string;
    }[] = [];
    const excluded: {
      pieceId: string;
      name: string;
      reason: string;
    }[] = [];
    for (const p of selected) {
      if (!ready(state, p.id)) {
        excluded.push({
          pieceId: p.id,
          name: p.name,
          reason: "Not currently approved or already published",
        });
        continue;
      }
      const r = requireValue(
        state.pieceRevisions.find(
          (x) => x.id === p.revisionId && x.pieceId === p.id,
        ),
      );
      pieces.push({
        pieceId: p.id,
        revisionId: r.id,
        name: p.name,
        body: structuredClone(r.body),
        text: r.body.segments.join("\n\n"),
      });
    }
    return { pieces, excluded };
  }
  function deliverSelection(i: DeliveryInput, c: CommandContext) {
    return enqueue(c, async () => {
      const selection = selectDelivery(i);
      if (selection.pieces.length === 0)
        return ok({ cancelled: false, count: 0, excluded: selection.excluded });
      if (!operationAuthorized() || !c.isAuthorized()) return fail("FORBIDDEN");
      const delivered = await deliver("copy", selection.pieces.map((piece) => piece.text).join("\n\n"));
      if (!operationAuthorized() || !c.isAuthorized()) return fail("FORBIDDEN");
      if (!delivered) return ok({ cancelled: true, count: 0, excluded: selection.excluded });
      const next = structuredClone(state);
      next.deliveries.push({ id: randomUUID(), pieceIds: selection.pieces.map(p => p.pieceId), revisionIds: selection.pieces.map(p => p.revisionId), method: "copy", createdAt: now() });
      const saved = await commit(next);
      return saved.ok ? ok({ cancelled: false, count: selection.pieces.length, excluded: selection.excluded }) : saved;
    });
  }
  function startExport(i: DeliveryInput & { exportId: string }, c: CommandContext) {
    return enqueue(c, () => {
      const selector = { projectId: i.projectId, pieceId: i.pieceId };
      const prior = exports.get(i.exportId);
      if (prior) return same(prior.selector, selector) ? ok(prior.status) : fail("CONFLICT");
      if (exportActive) return fail("BUSY");
      if (exports.size >= 32) {
        const oldest = exports.keys().next().value;
        if (oldest !== undefined) exports.delete(oldest);
      }
      const selection = selectDelivery(selector);
      const job: { selector: DeliveryInput; status: s.ExportStatus } = { selector, status: { status: "pending" } };
      exports.set(i.exportId, job);
      if (!selection.pieces.length) {
        job.status = { status: "completed", receipt: { cancelled: false, count: 0, excluded: selection.excluded } };
        return ok(job.status);
      }
      const scope = { epoch: accountEpoch, mode: accountMode };
      // Adaptation names may refer to private sources. Export only the approved
      // public body for these pieces, keeping the existing format for other pieces.
      const adapted = new Set(state.repurposeSets?.map(set => set.receipt?.pieceId));
      const text = JSON.stringify({ pieces: selection.pieces.map(piece =>
        adapted.has(piece.pieceId) ? piece.body :
          { name: piece.name, channel: piece.body.channel, segments: piece.body.segments, revisionId: piece.revisionId }
      ) }, null, 2);
      exportActive = true;
      let fileSaved = false;
      void deliver("export", text, async write => {
        const result = await enqueue(c, async () => {
          if (accountEpoch !== scope.epoch || accountMode !== scope.mode || !operationAuthorized() || !c.isAuthorized()) return fail("FORBIDDEN");
          if (!same(selection, selectDelivery(selector))) return fail("CONFLICT");
          await write();
          fileSaved = true;
          if (!operationAuthorized()) return fail("FORBIDDEN");
          const next = structuredClone(state);
          next.deliveries.push({ id: randomUUID(), pieceIds: selection.pieces.map(p => p.pieceId), revisionIds: selection.pieces.map(p => p.revisionId), method: "export", createdAt: now() });
          return commit(next);
        });
        if (!result.ok) throw new Error(result.error.code);
      }).then(delivered => {
        job.status = { status: "completed", receipt: { cancelled: !delivered, count: delivered ? selection.pieces.length : 0, excluded: selection.excluded } };
      }).catch((error: unknown) => {
        const code = error instanceof Error ? error.message : "";
        job.status = { status: "failed", code: code === "FORBIDDEN" || code === "CONFLICT" || code === "STORE_UNAVAILABLE" || code === "BUSY" || code === "LIMIT_EXCEEDED" ? code : "INTERNAL", fileSaved };
      }).finally(() => { exportActive = false; });
      return ok(job.status);
    });
  }
  function ideaArrays(w: Workspace) {
    w.ideas ??= [];
    w.ideaRequests ??= [];
    w.ideaProposals ??= [];
    w.ideaMessages ??= [];
    return {
      ideas: w.ideas,
      requests: w.ideaRequests,
      proposals: w.ideaProposals,
      messages: w.ideaMessages,
    };
  }
  function getIdea(w: Workspace, id: string, version?: number) {
    const idea = requireValue((w.ideas ?? []).find((x) => x.id === id));
    if (version !== undefined) conflict(idea.version !== version);
    return idea;
  }
  function touchIdea(idea: s.Idea) {
    idea.version++;
    idea.updatedAt = now();
  }
  function requireIdeaEvidence(w: Workspace, ref: s.IdeaSource) {
    const source = requireValue(
      w.sources.find((item) => item.id === ref.sourceId),
    );
    const revision = requireValue(
      w.sourceRevisions.find(
        (item) =>
          item.id === ref.sourceRevisionId && item.sourceId === source.id,
      ),
    );
    conflict(
      revision.title !== ref.title ||
        revision.kind !== ref.kind ||
        revision.text !== ref.sourceText ||
        revision.reference !== ref.reference ||
        !revision.text.includes(ref.excerpt),
    );
    return source;
  }
  function heads(w: Workspace, idea: s.Idea, ids: string[]) {
    if (new Set(ids).size !== ids.length) throw new Error("INVALID_INPUT");
    return ids.map((id) => {
      const ref = requireValue(idea.sources.find((x) => x.id === id));
      return {
        sourceId: ref.sourceId,
        revisionId: requireIdeaEvidence(w, ref).revisionId,
      };
    });
  }
  function guardIdeaRequest(w: Workspace, request: s.IdeaRequest) {
    const idea = getIdea(w, request.ideaId, request.ideaVersion);
    conflict(
      !same(heads(w, idea, request.sourceReferenceIds), request.sourceHeads),
    );
    return idea;
  }
  function releasePreview(id: string) {
    const entry = previews.get(id);
    previews.delete(id);
    entry?.controller.abort();
    if (entry) clearInterval(entry.watch);
  }
  function prunePreviews() {
    for (const [id, entry] of previews) {
      if (!entry.context.isAuthorized()) releasePreview(id);
      else if (Date.now() >= entry.expires) {
        if (entry.value.status !== "pending") releasePreview(id);
        else {
          entry.controller.abort();
          entry.value = { status: "failed", error: "timeout" };
          entry.expires = Date.now() + 600000;
        }
      }
    }
  }
  function previewFor(id: string, context: CommandContext) {
    prunePreviews();
    const entry = previews.get(id);
    if (entry && entry.context.windowId !== context.windowId) throw new Error("NOT_FOUND");
    return entry;
  }
  function startPreview(i: s.WebStart, c: CommandContext) {
    return enqueue<s.WebPreview>(c, () => {
      if (i.expectedAccountEpoch !== accountEpoch) return fail("CONFLICT");
      const retained = previewFor(i.previewId, c);
      if (retained) return same(retained.selector, i.selector) ? ok(retained.value) : fail("CONFLICT");
      let url: string;
      const selector = i.selector;
      if ("url" in selector) url = selector.url;
      else {
        const source = state.sources.find(item => item.id === selector.sourceId);
        if (!source || source.revisionId !== selector.expectedHead) return fail("CONFLICT");
        const current = state.sourceRevisions.find(item => item.id === source.revisionId);
        if (current?.web?.method !== "retrieved" || current.provenance || current.web.parent) return fail("INVALID_INPUT");
        url = current.web.requestedUrl;
      }
      if (!s.publicAddress(url) || new URL(url).href !== url) return fail("INVALID_INPUT");
      if (previews.size >= 8 || [...previews.values()].filter(x => x.value.status === "pending").length >= 2)
        return fail("BUSY");
      const controller = new AbortController();
      const watch = setInterval(() => {
        void enqueue(internal, () => { prunePreviews(); return ok(null); }, true, true);
      }, 1000);
      watch.unref();
      const entry: PreviewEntry = { context: c, controller, selector, value: { status: "pending" }, expires: Date.now() + 31000, watch };
      previews.set(i.previewId, entry);
      // Yield before dispatch so an immediate cancellation can release the slot.
      setTimeout(() => {
        void enqueue(c, () => {
          if (previews.get(i.previewId) === entry && entry.value.status === "pending" && i.expectedAccountEpoch === accountEpoch)
            void retrieve(i.previewId, entry, url);
          return ok(null);
        });
      }, 25);
      return ok(entry.value);
    });
  }
  async function retrieve(id: string, entry: PreviewEntry, url: string) {
    let result: unknown;
    try {
      result = services.extractArticle ? await services.extractArticle(url, entry.controller.signal) : { error: "disabled" };
    } catch { result = { error: "offline" }; }
    await enqueue(internal, () => {
      if (previews.get(id) !== entry || entry.value.status !== "pending") return ok(null);
      if (!entry.context.isAuthorized()) { releasePreview(id); return ok(null); }
      try { entry.value = makePreview(url, result); }
      catch { entry.value = { status: "failed", error: "unreadable" }; }
      entry.expires = entry.value.status === "ready" ? Date.parse(entry.value.expiresAt) : Date.now() + 600000;
      return ok(null);
    }, true, true);
  }
  function submitWeb(i: s.WebSubmission, c: CommandContext) {
    return enqueue(c, async () => {
      if (i.expectedAccountEpoch !== accountEpoch) return fail("CONFLICT");
      const prior = replayCapture(state, i);
      if (prior) return ok({ revision: state.revision, ...prior });
      if (accountMode === "account" && !services.webAccountEnabled) return fail("FORBIDDEN");
      if (i.expectedRevision !== state.revision) return fail("CONFLICT");
      const choice = "material" in i ? i.material : i;
      let preview: Extract<s.WebPreview, { status: "ready" }> | undefined;
      if ("previewId" in choice) {
        const entry = previewFor(choice.previewId, c);
        if (!entry || entry.value.status !== "ready") return fail("NOT_FOUND");
        if ("sourceId" in i && (!("sourceId" in entry.selector) || entry.selector.sourceId !== i.sourceId ||
            entry.selector.expectedHead !== i.expectedHead)) return fail("CONFLICT");
        preview = entry.value;
      }
      const next = structuredClone(state);
      const output = applyCapture(next, i, preview);
      if (output.unchanged) return ok({ revision: state.revision, ...output });
      if ("projectId" in i && i.projectId) {
        const project = requireValue(next.projects.find(item => item.id === i.projectId));
        if (project.archived) return fail("CONFLICT");
        if (project.sourceIds.length >= 100) return fail("LIMIT_EXCEEDED");
        project.sourceIds.push(output.id);
        brief(next, project.id, requireValue(next.briefs.find(item => item.id === project.briefRevisionId)).value);
      }
      const saved = await commit(next);
      if (!saved.ok) {
        if (accountMode === "account" && saved.error.code === "CONFLICT" && operationAuthorized()) {
          const winner = await services.loadWorkspace();
          if (!operationAuthorized()) return fail("FORBIDDEN");
          if (!winner.ok || !winner.value || !s.workspace.safeParse(winner.value).success ||
              !isWire({ ok: true, value: winner.value }, maxBytes) || !validReferences(winner.value)) return fail("STORE_UNAVAILABLE");
          state = winner.value;
          const receipt = replayCapture(state, i);
          if (receipt) return ok({ revision: state.revision, ...receipt });
        }
        return saved;
      }
      if ("previewId" in choice) releasePreview(choice.previewId);
      return ok({ revision: state.revision, ...output });
    });
  }
  type AnalysisKey = Pick<s.PatternSelection, "analysisId" | "projectId" | "expectedAccountEpoch">;
  function reviewedSelection(key: AnalysisKey, context: CommandContext) {
    const selection = analysis.selection(key, context);
    if (selection.expectedRevision !== state.revision) throw new Error("CONFLICT");
    return resolvePatterns(state, selection);
  }
  const handlers: ContentHandlers = {
    listWritingExamples: (input, context) => enqueue(context, () => {
      if (input.expectedAccountEpoch !== accountEpoch) return fail("CONFLICT");
      const options = listWritingExamples(state, input.projectId, input.channel);
      if (!isWire({ ok: true, value: options }, maxBytes)) return fail("LIMIT_EXCEEDED");
      return ok(options);
    }),
    findWritingPatterns: (input, context) => enqueue(context, () => {
      if (input.expectedAccountEpoch !== accountEpoch || input.expectedRevision !== state.revision)
        return fail("CONFLICT");
      const examples = resolvePatterns(state, input);
      return ok(analysis.prepare(input, context, examples, detectPatterns(examples)));
    }),
    startWritingAnalysis: (input, context) => enqueue(context, async () => {
      if (input.expectedAccountEpoch !== accountEpoch) return fail("CONFLICT");
      if (input.consent !== true) return fail("INVALID_INPUT");
      if (!services.analyzeWriting) return fail("NOT_FOUND");
      if (accountMode === "account") {
        const loaded = await services.loadWorkspace();
        if (!operationAuthorized() || !context.isAuthorized() || !accepting) return fail("FORBIDDEN");
        if (!loaded.ok) return loaded;
        const latest = loaded.value;
        if (!latest || !s.workspace.safeParse(latest).success || !isWire({ok:true,value:latest}, maxBytes) ||
            !validReferences(latest)) return fail("STORE_UNAVAILABLE");
        if (latest.revision !== state.revision) return fail("CONFLICT");
        const selection = analysis.selection(input, context);
        if (!same(resolvePatterns(latest, selection), resolvePatterns(state, selection))) return fail("CONFLICT");
      }
      reviewedSelection(input, context);
      return ok(analysis.start(input, context, services.analyzeWriting));
    }),
    getWritingAnalysis: (input, context) => enqueue(context, () => {
      if (input.expectedAccountEpoch !== accountEpoch) return fail("CONFLICT");
      reviewedSelection(input, context);
      return ok(analysis.get(input, context));
    }),
    discardWritingAnalysis: (input, context) => enqueue(context, () => {
      if (input.expectedAccountEpoch !== accountEpoch) return fail("CONFLICT");
      analysis.discard(input, context);
      return ok(null);
    }),
    saveWritingPreference: mutate<Parameters<typeof memory.saveWritingPreference>[1]>((w, input, context) => {
      if (!input.pattern) return memory.saveWritingPreference(w, input);
      if (input.existing || input.example) throw new Error("INVALID_INPUT");
      const key = { projectId: input.projectId, expectedAccountEpoch: input.expectedAccountEpoch, analysisId: input.pattern.analysisId };
      const examples = reviewedSelection(key, context);
      const finding = analysis.finding(key, context, input.pattern);
      const pointers = finding.support.map(({ pieceId }) => {
        const { option } = requireValue(examples.find(item => item.option.pieceId === pieceId));
        return { pieceId, revisionId: option.revisionId, approvalId: option.approvalId, proposalId: option.proposalId };
      });
      return memory.saveWritingPreference(w, input, pointers);
    }, undefined, canWriteMemory),

    importWritingPreference: mutate(memory.importWritingPreference, undefined, canWriteMemory),
    setWritingPreferenceState: mutate(memory.setWritingPreferenceState, undefined, canWriteMemory),
    setWritingMemoryEnabled: mutate(memory.setWritingMemoryEnabled, undefined, canWriteMemory),
    forgetWritingPreference: mutate(memory.forgetWritingPreference, undefined, canWriteMemory),
    clearWritingMemory: mutate(memory.clearWritingMemory, undefined, canWriteMemory),
    previewWritingMemory: (input, context) => enqueue(context, () => {
      if (input.expectedAccountEpoch !== accountEpoch) return fail("CONFLICT");
      if (!canWriteMemory()) return fail("FORBIDDEN");
      return ok(memory.previewWritingMemory(state, input));
    }),
    startWebPreview: startPreview,
    getWebPreview: (i, c) => enqueue(c, () => {
      if (i.expectedAccountEpoch !== accountEpoch) return fail("CONFLICT");
      return ok(requireValue(previewFor(i.previewId, c)).value);
    }),
    discardWebPreview: (i, c) => enqueue(c, () => {
      if (i.expectedAccountEpoch !== accountEpoch) return fail("CONFLICT");
      if (previewFor(i.previewId, c)) releasePreview(i.previewId);
      return ok(null);
    }),
    saveWebCapture: submitWeb,
    adoptWebUpdate: submitWeb,
    saveResearchCollection: mutate((w, i) => saveCollection(w, i)),
    removeResearchCollection: mutate((w, i) => removeCollection(w, i)),
    saveWebHighlight: mutate((w, i) => saveHighlight(w, i, now())),
    removeWebHighlight: mutate((w, i) => removeHighlight(w, i)),
    addResearchToProject: (i, c) =>
      enqueue(c, async () => {
        if (i.expectedAccountEpoch !== accountEpoch) return fail("CONFLICT");
        if (accountMode === "account" && !services.webAccountEnabled) return fail("FORBIDDEN");
        if (i.expectedRevision !== state.revision) return fail("CONFLICT");
        const next = structuredClone(state);
        const result = addSelectionToProject(next, i, now());
        if (!result.changed) return ok({ revision: state.revision, id: result.projectId, sourceIds: result.sourceIds });
        const project = requireValue(next.projects.find((item) => item.id === result.projectId));
        brief(next, project.id, requireValue(next.briefs.find((item) => item.id === project.briefRevisionId)).value);
        const saved = await commit(next);
        return saved.ok ? ok({ revision: state.revision, id: result.projectId, sourceIds: result.sourceIds }) : saved;
      }),
    readWorkspace: (_i, c) =>
      enqueue(c, async () => {
        if (account().mode === "account") {
          const result = await services.loadWorkspace();
          if (!result.ok) return result;
          const candidate = result.value ?? empty();
          if (
            !s.workspace.safeParse(candidate).success ||
            !isWire({ ok: true, value: candidate }, maxBytes) ||
            !validReferences(candidate)
          )
            return fail("STORE_UNAVAILABLE");
          if (candidate.revision !== state.revision) analysis.clear();
          state = candidate;
          reconcileAttempts();
          available = true;
        } else if (!available) return fail("STORE_UNAVAILABLE");
        const snapshot = structuredClone(state);
        for (const source of snapshot.sources) {
          const imp = source.import;
          if (imp && imp.status === "processing" && unresolvedImports.get(source.id) === imp.runId) {
            imp.status = "interrupted"; imp.error = "interrupted";
            const attempt = imp.attempts.find(item => item.id === imp.runId);
            if (attempt) { attempt.status = "interrupted"; attempt.error = "interrupted"; }
          }
        }
        return ok(snapshot);
      }, false, true),
    captureIdea: mutate(
      (w, i) => {
        const at = now(),
          id = randomUUID();
        ideaArrays(w).ideas.push({ ...newIdea(i, at), id, sources: [] });
        return id;
      },
      (w, i) => {
        const existing = (w.ideas ?? []).find((x) => x.captureId === i.captureId);
        if (!existing) return undefined;
        conflict(
          existing.originalThought !== i.text ||
            existing.captureTitle !== i.title,
        );
        return { id: existing.id };
      },
    ),
    captureIdeaWithSource: mutate(
      (w, i) => {
        const at = now(),
          id = randomUUID();
        const reference = ideaReference(w, i);
        ideaArrays(w).ideas.push({ ...newIdea(i, at), id, sources: [{ ...reference, id: randomUUID(), createdAt: at }] });
        return id;
      },
      replayIdeaCapture,
    ),
    saveIdea: mutate((w, i) => {
      const idea = getIdea(w, i.ideaId, i.expectedIdeaVersion);
      idea.value = i.value;
      touchIdea(idea);
      ideaArrays(w);
      return idea.id;
    }),
    setIdeaArchived: mutate((w, i) => {
      const idea = getIdea(w, i.ideaId, i.expectedIdeaVersion);
      idea.archived = i.archived;
      touchIdea(idea);
      ideaArrays(w);
      return idea.id;
    }),
    linkIdeaSource: mutate((w, i) => {
      const idea = getIdea(w, i.ideaId, i.expectedIdeaVersion);
      if (i.expectedHeadId && (idea.archived || idea.projectId)) throw new Error("CONFLICT");
      const reference = ideaReference(w, i);
      const id = randomUUID();
      idea.sources.push({ ...reference, id, createdAt: now() });
      touchIdea(idea);
      ideaArrays(w);
      return id;
    }),
    removeIdeaSource: mutate((w, i) => {
      const idea = getIdea(w, i.ideaId, i.expectedIdeaVersion);
      requireValue(idea.sources.find((x) => x.id === i.referenceId));
      idea.sources = idea.sources.filter((x) => x.id !== i.referenceId);
      touchIdea(idea);
      ideaArrays(w);
      return idea.id;
    }),
    convertIdea: mutate(
      (w, i) => {
        const idea = getIdea(w, i.ideaId, i.expectedIdeaVersion);
        if (
          new Set(i.sourceSelections.map((x) => x.referenceId)).size !==
            i.sourceSelections.length ||
          new Set(i.fields).size !== i.fields.length
        )
          throw new Error("INVALID_INPUT");
        const selected = i.sourceSelections.map((selection) => {
          const ref = requireValue(
            idea.sources.find((x) => x.id === selection.referenceId),
          );
          conflict(
            requireIdeaEvidence(w, ref).revisionId !==
              selection.observedHeadRevisionId,
          );
          return ref;
        });
        const id = randomUUID(),
          bid = randomUUID(),
          at = now(),
          value = emptyBrief(),
          development = idea.value.development;
        if (i.fields.includes("audience")) value.audience = development.audience;
        if (i.fields.includes("angle")) value.angle = development.angle;
        if (i.fields.includes("benefit")) value.payoff = development.benefit;
        if (i.fields.includes("takeaway")) value.takeaway = development.takeaway;
        const sourceIds: string[] = [],
          sourceRevisionIds: string[] = [];
        for (const ref of selected) {
          const sid = randomUUID(),
            rid = randomUUID();
          const original = requireValue(w.sourceRevisions.find(item => item.id === ref.sourceRevisionId));
          // Only the selected passage crosses into the project snapshot.
          const material = selectedMaterial(original, ref.excerpt, ref.selection);
          sourceIds.push(sid);
          sourceRevisionIds.push(rid);
          w.sources.push({ id: sid, revisionId: rid });
          w.sourceRevisions.push({
            id: rid,
            sourceId: sid,
            title: ref.title,
            kind: ref.kind,
            text: material.text,
            ...(material.imported ? { imported: material.imported } : {}),
            ...(material.web ? { web: material.web } : {}),
            reference: ref.reference,
            tags: [],
            createdAt: at,
            provenance: {
              ideaId: idea.id,
              referenceId: ref.id,
              sourceId: ref.sourceId,
              sourceRevisionId: ref.sourceRevisionId,
              excerpt: ref.excerpt,
              selection: material.selection,
            },
          });
        }
        w.projects.push({
          id,
          name: i.name,
          archived: false,
          sourceIds,
          briefRevisionId: bid,
          createdAt: at,
          updatedAt: at,
          ...(i.fields.includes("preferredFormat") && development.preferredFormat
            ? { preferredFormat: development.preferredFormat }
            : {}),
        });
        w.briefs.push({
          id: bid,
          projectId: id,
          value,
          sourceRevisionIds,
          createdAt: at,
        });
        idea.projectId = id;
        touchIdea(idea);
        ideaArrays(w);
        return id;
      },
      (w, i) => {
        const idea = getIdea(w, i.ideaId);
        return idea.projectId ? { id: idea.projectId } : undefined;
      },
    ),
    startIdeaAssistance: async (i, c) => {
      const result = await mutate((w, input: typeof i) => {
        const idea = getIdea(w, input.ideaId, input.expectedIdeaVersion),
          arrays = ideaArrays(w),
          id = randomUUID();
        arrays.requests.push({
          id,
          retryOf: null,
          ideaId: idea.id,
          ideaVersion: idea.version,
          sourceReferenceIds: input.sourceReferenceIds,
          sourceHeads: heads(w, idea, input.sourceReferenceIds),
          includeHistory: input.includeHistory,
          purpose: input.purpose,
          prompt: input.prompt,
          status: "pending",
          error: "",
          createdAt: now(),
        });
        idea.updatedAt = now();
        arrays.messages.push({
          id: randomUUID(),
          ideaId: idea.id,
          requestId: id,
          role: "user",
          text: input.prompt,
          createdAt: now(),
        });
        ownedRequests.add(id);
        return id;
      })(i, c);
      if (result.ok && result.value.id) void launchIdea(result.value.id, epoch);
      return result;
    },
    stopIdeaAssistance: async (i, c) => {
      const result = await mutate((w, input: typeof i) => {
        const r = requireValue(
          ideaArrays(w).requests.find((x) => x.id === input.requestId),
        );
        conflict(r.status !== "pending" && r.status !== "running");
        r.status = "stopped";
        getIdea(w, r.ideaId).updatedAt = now();
        return r.id;
      })(i, c);
      if (result.ok) controllers.get(i.requestId)?.abort();
      return result;
    },
    retryIdeaAssistance: async (i, c) => {
      const result = await mutate((w, input: typeof i) => {
        const arrays = ideaArrays(w),
          old = requireValue(
            arrays.requests.find((x) => x.id === input.requestId),
          );
        conflict(old.status !== "failed" && old.status !== "stopped");
        const idea = getIdea(w, old.ideaId),
          id = randomUUID();
        idea.updatedAt = now();
        arrays.requests.push({
          ...old,
          id,
          retryOf: old.id,
          ideaVersion: idea.version,
          sourceHeads: heads(w, idea, old.sourceReferenceIds),
          status: "pending",
          error: "",
          createdAt: now(),
        });
        ownedRequests.add(id);
        return id;
      })(i, c);
      if (result.ok && result.value.id) void launchIdea(result.value.id, epoch);
      return result;
    },
    applyIdeaProposal: mutate(
      (w, i) => {
        const proposal = requireValue(
          ideaArrays(w).proposals.find((x) => x.id === i.proposalId),
        );
        if (proposal.status === "applied") return proposal.ideaId;
        conflict(proposal.status !== "open");
        const request = requireValue(
          (w.ideaRequests ?? []).find((x) => x.id === proposal.requestId),
        );
        const idea = guardIdeaRequest(w, request);
        const change = i.editedChange ?? proposal.change;
        if (change.kind === "note")
          idea.value.notes = [idea.value.notes, change.text]
            .filter(Boolean)
            .join("\n\n");
        else if (change.kind === "development")
          idea.value.development = change.value;
        else throw new Error("INVALID_INPUT");
        touchIdea(idea);
        proposal.status = "applied";
        proposal.appliedChange = change;
        proposal.appliedVersion = idea.version;
        return idea.id;
      },
      (w, i) => {
        const p = (w.ideaProposals ?? []).find((x) => x.id === i.proposalId);
        return p?.status === "applied" ? { id: p.ideaId } : undefined;
      },
    ),
    dismissIdeaProposal: mutate((w, i) => {
      const p = requireValue(
        ideaArrays(w).proposals.find((x) => x.id === i.proposalId),
      );
      conflict(p.status !== "open");
      p.status = "dismissed";
      getIdea(w, p.ideaId).updatedAt = now();
      return p.id;
    }),
    createProject: mutate((w, i) => {
      const id = randomUUID(),
        bid = randomUUID(),
        at = now();
      w.projects.push({
        id,
        name: i.name,
        archived: false,
        ...(i.independentBrand ? { brand: { ...emptyBrand(), name: i.name } } : {}),
        sourceIds: [],
        briefRevisionId: bid,
        createdAt: at,
        updatedAt: at,
      });
      w.briefs.push({
        id: bid,
        projectId: id,
        value: {
          ...emptyBrief(),
          audience: i.independentBrand ? "" : w.brand.audience,
          tone: i.independentBrand ? "" : w.brand.tone,
        },
        sourceRevisionIds: [],
        createdAt: at,
      });
      return id;
    }),
    renameProject: mutate((w, i) => {
      const p = requireValue(w.projects.find((x) => x.id === i.projectId));
      p.name = i.name;
      p.updatedAt = now();
      return p.id;
    }),
    archiveProject: mutate((w, i) => {
      const p = requireValue(w.projects.find((x) => x.id === i.projectId));
      p.archived = true;
      p.updatedAt = now();
      return p.id;
    }),
    restoreProject: mutate((w, i) => {
      const p = requireValue(w.projects.find((x) => x.id === i.projectId));
      p.archived = false;
      p.updatedAt = now();
      return p.id;
    }),
    saveProjectBrand: mutate((w, i) => {
      const project = activeChatProject(w, i.projectId);
      project.brand = i.value;
      return project.id;
    }),
    saveBrand: mutate((w, i) => {
      w.brand = i.value;
      return null;
    }),
    adoptBrand: mutate((w, i) => {
      const p = requireValue(w.projects.find((x) => x.id === i.projectId));
      const old = requireValue(
        w.briefs.find((x) => x.id === p.briefRevisionId),
      );
      return brief(w, p.id, {
        ...old.value,
        audience: (p.brand ?? w.brand).audience,
        tone: (p.brand ?? w.brand).tone,
      });
    }),
    saveSource: mutate((w, i) => {
      const id = i.sourceId ?? randomUUID(),
        rid = randomUUID();
      const source = i.sourceId ? requireValue(w.sources.find((x) => x.id === id)) : undefined;
      const previous = source?.revisionId ? requireValue(w.sourceRevisions.find(x => x.id === source.revisionId)) : undefined;
      if ((source?.import && !previous?.imported) || (previous?.imported && previous.text !== i.text)) throw new Error("INVALID_INPUT");
      if (previous?.excerptOf && (previous.text !== i.text || previous.reference !== i.reference || previous.kind !== i.kind)) throw new Error("INVALID_INPUT");
      if (previous?.web && (previous.text !== i.text || i.kind !== "research" || previous.reference !== i.reference)) throw new Error("INVALID_INPUT");
      if (source) source.revisionId = rid;
      else w.sources.push({ id, revisionId: rid });
      w.sourceRevisions.push({
        ...(previous?.web ? { web: { ...previous.web, receipt: undefined } } : {}),
        ...(previous?.imported ? { imported: previous.imported } : {}),
        ...(previous?.excerptOf ? { excerptOf: previous.excerptOf } : {}),
        ...(previous?.provenance ? { provenance: previous.provenance } : {}),
        id: rid,
        sourceId: id,
        title: i.title,
        kind: i.kind,
        text: i.text,
        reference: i.reference,
        tags: i.tags,
        createdAt: now(),
      });
      return id;
    }),
    restoreSource: mutate((w, i) => {
      const source = requireValue(w.sources.find((x) => x.id === i.sourceId));
      const previous = requireValue(
        w.sourceRevisions.find(
          (x) => x.id === i.revisionId && x.sourceId === source.id,
        ),
      );
      const id = randomUUID();
      w.sourceRevisions.push({ ...previous, ...(previous.web ? { web: { ...previous.web, receipt: undefined } } : {}), id, createdAt: now() });
      source.revisionId = id;
      return id;
    }),
    beginImport: mutate((w, i) => {
      if (w.sources.some(x => x.id === i.importId)) throw new Error("CONFLICT");
      if (i.projectId && !w.projects.some(p => p.id === i.projectId && !p.archived)) throw new Error("NOT_FOUND");
      if (Buffer.byteLength(JSON.stringify(w)) + Math.ceil(i.byteLength / 3) * 4 + 640 * 1024 > maxBytes) throw new Error("LIMIT_EXCEEDED");
      const runId = randomUUID();
      w.sources.push({ id: i.importId, revisionId: null, import: { filename: i.filename, format: i.format, byteLength: i.byteLength, base64: "", sha256: "", retained: false, destinationProjectId: i.projectId, title: i.title, status: "uploading", stage: "upload", error: "", runId, candidateRevisionId: null, durationSeconds: null, attempts: [{ id: runId, status: "uploading", error: "", createdAt: now(), baseRevisionId: null, resultRevisionId: null }] } });
      return i.importId;
    }, (w, i) => { const source = w.sources.find(x => x.id === i.importId); if (!source) return undefined; const imp = source.import; if (!imp || imp.destinationProjectId !== i.projectId || imp.title !== i.title || imp.filename !== i.filename || imp.format !== i.format || imp.byteLength !== i.byteLength) throw new Error("CONFLICT"); return { id: source.id }; }),
    uploadImportChunk: mutate((w, i) => {
      const imp = requireValue(requireValue(w.sources.find(x => x.id === i.importId)).import);
      const bytes = Buffer.from(i.base64, "base64");
      const current = Buffer.from(imp.base64, "base64");
      if (bytes.length === 0 || bytes.length > 49152 || bytes.toString("base64") !== i.base64 || i.offset !== current.length || imp.status !== "uploading" || current.length + bytes.length > imp.byteLength) throw new Error("INVALID_INPUT");
      const combined = Buffer.concat([current, bytes]);
      imp.base64 = combined.toString("base64");
      if (combined.length === imp.byteLength) { imp.retained = true; imp.sha256 = createHash("sha256").update(combined).digest("hex"); imp.status = "queued"; imp.stage = ["txt", "docx", "pdf"].includes(imp.format) ? "extraction" : "transcription"; imp.attempts[imp.attempts.length - 1]!.status = "queued"; }
      return i.importId;
    }, (w, i) => {
      const imp = w.sources.find(x => x.id === i.importId)?.import; if (!imp) return undefined;
      const current = Buffer.from(imp.base64, "base64"), bytes = Buffer.from(i.base64, "base64");
      if (bytes.length && bytes.length <= 49152 && bytes.toString("base64") === i.base64 && i.offset + bytes.length <= current.length && current.subarray(i.offset, i.offset + bytes.length).equals(bytes)) return { id: i.importId };
      return undefined;
    }),
    processImport: async (i, c) => startImport(i, c, "process"),
    retryImport: async (i, c) => startImport(i, c, "retry"),
    reprocessImport: async (i, c) => startImport(i, c, "reprocess"),
    cancelImport: async (i, c) => {
      const result = await mutate((w, input: typeof i) => {
        const imp = requireValue(requireValue(w.sources.find(x => x.id === input.importId)).import);
        if (!["uploading", "queued", "processing", "interrupted", "failed"].includes(imp.status)) throw new Error("CONFLICT");
        imp.status = "cancelled"; imp.error = ""; imp.attempts[imp.attempts.length - 1]!.status = "cancelled"; return input.importId;
      })(i, c);
      if (result.ok) importControllers.get(i.importId)?.abort();
      return result;
    },
    adoptImportResult: mutate((w, i) => {
      const source = requireValue(w.sources.find(x => x.id === i.importId)); const imp = requireValue(source.import);
      conflict(source.revisionId !== i.expectedSourceRevisionId || imp.candidateRevisionId !== i.candidateRevisionId);
      requireValue(w.sourceRevisions.find(x => x.id === i.candidateRevisionId && x.sourceId === source.id && x.imported));
      source.revisionId = i.candidateRevisionId; imp.candidateRevisionId = null; imp.status = w.sourceRevisions.find(x => x.id === source.revisionId)?.imported?.coverage === "partial" ? "partial" : "completed"; return source.id;
    }),
    correctImportPassage: mutate((w, i) => {
      const source = requireValue(w.sources.find(x => x.id === i.sourceId));
      const previous = requireValue(w.sourceRevisions.find(x => x.id === source.revisionId && x.sourceId === source.id));
      if (previous.excerptOf) throw new Error("INVALID_INPUT");
      const imported = structuredClone(requireValue(previous.imported)); const passage = requireValue(imported.passages.find(x => x.id === i.passageId));
      passage.text = i.text; passage.speaker = i.speaker; passage.uncertain = i.uncertain;
      const id = randomUUID(); const text = imported.passages.map(x => x.text).join("\n\n");
      if (text.length > 48000) throw new Error("LIMIT_EXCEEDED");
      w.sourceRevisions.push({ ...previous, id, text, imported: { ...imported, origin: "correction" }, createdAt: now() }); source.revisionId = id; return id;
    }),
    saveOriginal: (i, c) => enqueue(c, () => {
      const selector = { sourceId: i.sourceId }; const prior = exports.get(i.exportId);
      if (prior) return same(prior.selector, selector) ? ok(prior.status) : fail("CONFLICT");
      if (exportActive) return fail("BUSY");
      const imp = requireValue(requireValue(state.sources.find(x => x.id === i.sourceId)).import);
      if (!imp.retained) return fail("CONFLICT");
      const bytes = Buffer.from(imp.base64, "base64");
      if (bytes.length !== imp.byteLength || createHash("sha256").update(bytes).digest("hex") !== imp.sha256) return fail("CONFLICT");
      if (exports.size >= 32) { const oldest = exports.keys().next().value; if (oldest !== undefined) exports.delete(oldest); }
      const job: { selector: { sourceId: string }; status: s.ExportStatus } = { selector, status: { status: "pending" } }; exports.set(i.exportId, job);
      const scope = { epoch: accountEpoch, mode: accountMode }; const digest = imp.sha256; exportActive = true; let fileSaved = false;
      void saveOriginalFile(imp.filename, bytes, async write => {
        const result = await enqueue(c, async () => {
          if (accountEpoch !== scope.epoch || accountMode !== scope.mode || !operationAuthorized() || !c.isAuthorized()) return fail("FORBIDDEN");
          const current = state.sources.find(x => x.id === i.sourceId)?.import;
          if (!current?.retained || current.sha256 !== digest || createHash("sha256").update(Buffer.from(current.base64, "base64")).digest("hex") !== digest) return fail("CONFLICT");
          await write(); fileSaved = true; return ok(null);
        });
        if (!result.ok) throw new Error(result.error.code);
      }).then(saved => { job.status = { status: "completed", receipt: { cancelled: !saved, count: saved ? 1 : 0, excluded: [] } }; }).catch((error: unknown) => {
        const code = error instanceof Error ? error.message : ""; job.status = { status: "failed", code: code === "FORBIDDEN" || code === "CONFLICT" || code === "STORE_UNAVAILABLE" || code === "BUSY" || code === "LIMIT_EXCEEDED" ? code : "INTERNAL", fileSaved };
      }).finally(() => { exportActive = false; });
      return ok(job.status);
    }),
    readImportAudioChunk: (i, c) => enqueue(c, async () => {
      const imp = requireValue(requireValue(state.sources.find(x => x.id === i.sourceId)).import);
      if (!imp.retained || !["mp3", "m4a", "wav", "mp4", "mov"].includes(imp.format)) return fail("INVALID_INPUT");
      const original = Buffer.from(imp.base64, "base64");
      if (original.length !== imp.byteLength || createHash("sha256").update(original).digest("hex") !== imp.sha256) return fail("CONFLICT");
      const digest = imp.sha256;
      let cached = audioCache;
      if (!cached || cached.sourceId !== i.sourceId || cached.digest !== digest) {
        if (!services.prepareImportAudio) return fail("UNAVAILABLE");
        const controller = new AbortController(); const key = `audio:${i.sourceId}`; importControllers.set(key, controller);
        try {
          const result = await services.prepareImportAudio(original, imp.format, controller.signal);
          if (!operationAuthorized() || !c.isAuthorized()) return fail("FORBIDDEN");
          const current = state.sources.find(x => x.id === i.sourceId)?.import;
          if (!current?.retained || current.sha256 !== digest) return fail("CONFLICT");
          if (!(result.audio instanceof Uint8Array) || result.audio.byteLength === 0 || result.audio.byteLength > 1048576 || !Number.isFinite(result.durationSeconds) || result.durationSeconds <= 0 || result.durationSeconds > 60 || (result.mime !== "audio/mp4" && result.mime !== "audio/mpeg" && result.mime !== "audio/wav")) return fail("UNAVAILABLE");
          cached = { sourceId: i.sourceId, digest, audio: result.audio, mime: result.mime, sha256: createHash("sha256").update(result.audio).digest("hex") }; audioCache = cached;
        } catch { return fail("UNAVAILABLE"); }
        finally { if (importControllers.get(key) === controller) importControllers.delete(key); }
      }
      if (i.offset >= cached.audio.byteLength) return fail("INVALID_INPUT");
      return ok({ base64: Buffer.from(cached.audio.subarray(i.offset, i.offset + 49152)).toString("base64"), totalBytes: cached.audio.byteLength, mime: cached.mime, sha256: cached.sha256 });
    }),
    readOriginalChunk: (i, c) => enqueue(c, () => {
      const imp = requireValue(requireValue(state.sources.find(x => x.id === i.sourceId)).import);
      if (!imp.retained || i.offset >= imp.byteLength) throw new Error("INVALID_INPUT");
      const bytes = Buffer.from(imp.base64, "base64");
      if (bytes.length !== imp.byteLength || createHash("sha256").update(bytes).digest("hex") !== imp.sha256) throw new Error("INVALID_INPUT");
      return ok({ base64: bytes.subarray(i.offset, i.offset + 49152).toString("base64"), totalBytes: imp.byteLength, filename: imp.filename, format: imp.format, sha256: imp.sha256 });
    }),
    linkSource: mutate((w, i) => {
      const p = requireValue(w.projects.find((x) => x.id === i.projectId));
      const source = requireValue(w.sources.find((x) => x.id === i.sourceId));
      if (!source.revisionId) throw new Error("CONFLICT");
      const had = p.sourceIds.includes(i.sourceId);
      if (had !== i.linked) {
        p.sourceIds = i.linked
          ? [...p.sourceIds, i.sourceId]
          : p.sourceIds.filter((x) => x !== i.sourceId);
        const previous = requireValue(
          w.briefs.find((x) => x.id === p.briefRevisionId),
        );
        brief(w, p.id, previous.value);
      }
      return p.id;
    }),
    saveBrief: mutate((w, i) => {
      if (
        i.value.excerpt &&
        !currentContext(w, i.projectId).sourceRevisionIds.some((id) =>
          w.sourceRevisions.some(
            (r) => r.id === id && r.text.includes(i.value.excerpt),
          ),
        )
      )
        throw new Error("INVALID_INPUT");
      return brief(w, i.projectId, i.value);
    }),
    createPiece: mutate((w, i) =>
      createPiece(w, i.projectId, i.name, {
        channel: i.channel,
        segments: [""],
      }),
    ),
    // Piece saves return the acknowledged revision ID for concurrent editor reconciliation.
    savePiece: mutate((w, i) => pieceRevision(w, i.pieceId, i.body)),
    restorePiece: mutate((w, i) => {
      const revision = requireValue(
        w.pieceRevisions.find(
          (x) => x.id === i.revisionId && x.pieceId === i.pieceId,
        ),
      );
      return pieceRevision(w, i.pieceId, revision.body);
    }),
    saveReview: mutate((w, i) => {
      const p = requireValue(w.pieces.find((x) => x.id === i.pieceId));
      const context = currentContext(w, p.projectId);
      const selected = i.supportingPassages ?? [];
      const keys = selected.map(x => `${x.sourceRevisionId}:${x.passageId}`);
      if (new Set(keys).size !== keys.length || selected.some(x => !context.sourceRevisionIds.includes(x.sourceRevisionId) || !w.sourceRevisions.some(r => r.id === x.sourceRevisionId && (r.imported ?? r.web)?.passages.some(passage => passage.id === x.passageId)))) throw new Error("INVALID_INPUT");
      const id = randomUUID();
      w.reviews.push({
        id,
        pieceId: p.id,
        revisionId: p.revisionId,
        context: currentContext(w, p.projectId),
        checks: i.checks,
        questions: i.questions,
        notes: i.notes,
        ...(i.supportingPassages ? { supportingPassages: i.supportingPassages } : {}),
      });
      return id;
    }),
    approvePiece: mutate((w, i) => {
      const p = requireValue(w.pieces.find((x) => x.id === i.pieceId));
      const context = currentContext(w, p.projectId);
      const review = [...w.reviews]
        .reverse()
        .find(
          (r) =>
            r.pieceId === p.id &&
            r.revisionId === p.revisionId &&
            same(r.context, context),
        );
      if (
        !review ||
        !passageReviewValid(w, context, review) ||
        !Object.values(review.checks).every(Boolean) ||
        review.questions.some((q) => q.blocking && !q.resolved)
      )
        throw new Error("CONFLICT");
      const revision = requireValue(
        w.pieceRevisions.find(
          (r) => r.id === p.revisionId && r.pieceId === p.id,
        ),
      );
      if (!validFormat(revision.body)) throw new Error("CONFLICT");
      const id = randomUUID();
      w.approvals.push({
        id,
        pieceId: p.id,
        revisionId: p.revisionId,
        context,
        reviewId: review.id,
        approvedBy:
          account().mode === "account" ? account().email : "Local owner",
        createdAt: now(),
      });
      return id;
    }),
    getDelivery: (i, c) => enqueue(c, () => ok(selectDelivery(i))),
    copyDelivery: (i, c) => deliverSelection(i, c),
    exportDelivery: startExport,
    getExportStatus: (i, c) => enqueue(c, () => {
      const job = exports.get(i.exportId);
      return job ? ok(job.status) : fail("NOT_FOUND");
    }, false, true),
    recordDelivery: mutate((w, i) => {
      if (i.pieceIds.length !== i.revisionIds.length)
        throw new Error("INVALID_INPUT");
      i.pieceIds.forEach((id, n) => {
        const p = requireValue(w.pieces.find((x) => x.id === id));
        conflict(p.revisionId !== i.revisionIds[n] || !ready(w, id));
      });
      const id = randomUUID();
      w.deliveries.push({
        id,
        pieceIds: i.pieceIds,
        revisionIds: i.revisionIds,
        method: i.method,
        createdAt: now(),
      });
      return id;
    }),
    recordPublication: mutate((w, i) => {
      requireValue(w.pieces.find((x) => x.id === i.pieceId));
      const r = requireValue(
        w.pieceRevisions.find(
          (x) => x.id === i.revisionId && x.pieceId === i.pieceId,
        ),
      );
      const id = randomUUID();
      if (i.plan) {
        requirePiece(w, i.pieceId);
        const current = latest(w, i.pieceId);
        conflict(!current || current.plan.id !== i.plan.planId || current.version.id !== i.plan.expectedPlanVersionId || current.version.outcome.kind !== 'active');
        current!.plan.versions.push({ id: randomUUID(), details: structuredClone(current!.version.details), outcome: { kind: 'fulfilled', publicationId: id }, createdAt: now() });
      }
      w.publications.push({
        id,
        pieceId: i.pieceId,
        revisionId: r.id,
        body: structuredClone(r.body),
        publishedAt: i.publishedAt,
        reference: i.reference,
        notes: i.notes,
        recordedAt: now(),
      });
      return id;
    }),
    savePlan: mutate((w, i) => save(w, i.pieceId, i.expectedPlanVersionId, i.details, now())),
    removePlan: mutate((w, i) => {
      requirePiece(w, i.pieceId);
      const current = latest(w, i.pieceId);
      conflict(!current || current.version.id !== i.expectedPlanVersionId || current.version.outcome.kind !== 'active');
      const id = randomUUID();
      current!.plan.versions.push({ id, details: structuredClone(current!.version.details), outcome: { kind: 'removed' }, createdAt: now() });
      return id;
    }),
    saveCalendarPreferences: mutate((w, i) => {
      if (!validZone(i.displayTimeZone)) throw new Error('INVALID_INPUT');
      ensureCalendar(w).displayTimeZone = i.displayTimeZone;
      return null;
    }),
    askCalendar: mutate((w, i) => {
      const at = now();
      const result = answer(w, i.scope, i.pieceIds, i.prompt, at);
      const id = randomUUID();
      ensureCalendar(w).conversations.push({ id, scope: structuredClone(i.scope), prompt: i.prompt, answer: result.answer, changes: result.changes, status: result.changes.length ? 'open' : 'answer', createdAt: at });
      return id;
    }),
    applyCalendarProposal: mutate((w, i) => {
      const conversation = requireValue(w.calendar?.conversations.find(x => x.id === i.conversationId));
      conflict(conversation.status !== 'open');
      checkScope(w, conversation.scope);
      const edits = i.edits ?? conversation.changes.map(x => ({ pieceId: x.pieceId, next: x.next }));
      if (edits.length !== conversation.changes.length || new Set(edits.map(x => x.pieceId)).size !== edits.length || edits.some(x => !conversation.changes.some(y => y.pieceId === x.pieceId) || !validDetails(x.next))) throw new Error('INVALID_INPUT');
      for (const change of conversation.changes) {
        requirePiece(w, change.pieceId, conversation.scope);
        conflict((latest(w, change.pieceId)?.version.id ?? null) !== change.expectedPlanVersionId);
      }
      const at = now();
      for (const edit of edits) save(w, edit.pieceId, conversation.changes.find(x => x.pieceId === edit.pieceId)!.expectedPlanVersionId, edit.next, at);
      conversation.status = 'applied';
      conversation.appliedChanges = structuredClone(edits);
      return conversation.id;
    }),
    dismissCalendarProposal: mutate((w, i) => {
      const conversation = requireValue(w.calendar?.conversations.find(x => x.id === i.conversationId));
      conflict(conversation.status !== 'open');
      conversation.status = 'dismissed';
      return conversation.id;
    }),
    saveLearning: mutate((w, i) => {
      requireValue(w.publications.find((x) => x.id === i.value.publicationId));
      w.learnings = w.learnings.filter(
        (x) => x.publicationId !== i.value.publicationId,
      );
      w.learnings.push(i.value);
      return i.value.publicationId;
    }),
    startRepurposeGeneration: (i, c) => enqueue(c, () => beginGeneration(i)),
    retryRepurposeOutput: (i, c) => enqueue(c, () => beginGeneration(i)),
    createRepurposeBatch: mutate(createBatch, replayBatchCreate, canRepurpose),
    changeRepurposeBatch: mutate(changeBatch, undefined, canRepurpose),
    acceptRepurposeBatch: (i, c) => enqueue(c, async () => {
      if (i.expectedAccountEpoch !== accountEpoch) return fail("CONFLICT");
      if (!replayBatchAccept(state, i)) {
        if (!canRepurpose()) return fail("FORBIDDEN");
        if (i.expectedRevision !== state.revision) return fail("CONFLICT");
        const next = structuredClone(state);
        acceptBatch(next, i, createPiece);
        const saved = await commit(next);
        if (!saved.ok) return saved;
      }
      const mappings = i.rows.map(({ id: setId }) => {
        const receipt = requireValue(state.repurposeSets?.find(row => row.id === setId)?.receipt ?? undefined);
        return { setId, pieceId: receipt.pieceId, revisionId: receipt.revisionId };
      });
      return ok({ id: i.batchId, revision: state.revision, mappings });
    }),
    generateRepurposeBatch: (i, c) => enqueue(c, () => beginBatchGeneration(i)),
    stopRepurposeGeneration: mutate(stopAttempt, undefined, canRepurpose),
    createRepurposeSet: mutate(createSet, replayCreate, canRepurpose),
    saveRepurposeOutput: mutate(saveOutput, undefined, canRepurpose),
    acceptRepurposeOutputs: mutate((w, i) => acceptOutputs(w, i, createPiece), replayAccept, canRepurpose),
    createChatFolder: mutate((w, input) => {
      activeChatProject(w, input.projectId);
      const id = randomUUID();
      ensureChat(w).folders.push({ id, projectId: input.projectId, name: input.name, channel: input.channel });
      return id;
    }),
    createChatThread: mutate((w, input) => {
      activeChatProject(w, input.projectId);
      chatFolderForProject(w, input.projectId, input.folderId);
      const id = randomUUID();
      ensureChat(w).threads.push({ id, projectId: input.projectId, folderId: input.folderId, name: input.name, archived: false });
      return id;
    }),
    updateChatThread: mutate((w, input) => {
      const thread = requireValue(ensureChat(w).threads.find(item => item.id === input.threadId));
      activeChatProject(w, thread.projectId);
      if (input.folderId !== undefined) {
        chatFolderForProject(w, thread.projectId, input.folderId);
        thread.folderId = input.folderId;
      }
      if (input.name !== undefined) thread.name = input.name;
      if (input.archived !== undefined) thread.archived = input.archived;
      return thread.id;
    }),
    startAssistance: async (i, c) => {
      const result = await mutate((w, input: typeof i) => {
        const project = requireValue(
          w.projects.find((p) => p.id === input.projectId),
        );
        const piece = input.pieceId
          ? requireValue(
              w.pieces.find(
                (p) => p.id === input.pieceId && p.projectId === project.id,
              ),
            )
          : null;
        conflict(input.expectedPieceRevisionId !== undefined && piece?.revisionId !== input.expectedPieceRevisionId);
        const draftRevisionIds = input.includeDrafts ? captureDrafts(w, project.id) : undefined;
        if (new Set(input.sourceIds).size !== input.sourceIds.length) throw new Error("INVALID_INPUT");
        const sourceRevisionIds = input.sourceIds.map((id) => {
          if (!project.sourceIds.includes(id)) throw new Error("INVALID_INPUT");
          return requireValue(requireValue(w.sources.find((x) => x.id === id)).revisionId ?? undefined);
        });
        if (input.selection) {
          if (!piece) throw new Error("INVALID_INPUT");
          const r = requireValue(
            w.pieceRevisions.find((x) => x.id === piece.revisionId),
          );
          const segment = r.body.segments[input.selection.segment];
          if (
            segment === undefined ||
            input.selection.start > input.selection.end ||
            segment.slice(input.selection.start, input.selection.end) !==
              input.selection.text
          )
            throw new Error("CONFLICT");
        }
        if (input.writingSelection && !canWriteMemory()) throw new Error("CONFLICT");
        const writingRefs = memory.admitWriting(w, input);
        const id = randomUUID();
        const threadId = assistanceThread(w, project.id, input.threadId);
        w.requests.push({
          id,
          retryOf: null,
          ...(writingRefs.length ? { writingRefs } : {}),
          ...(threadId ? { threadId } : {}),
          ...(draftRevisionIds ? { draftRevisionIds } : {}),
          target: {
            projectId: project.id,
            pieceId: piece?.id ?? null,
            revisionId: piece?.revisionId ?? null,
          },
          context: currentContext(w, project.id),
          sourceRevisionIds,
          includeBrief: input.includeBrief,
          includeBrand: input.includeBrand,
          includeHistory: input.includeHistory ?? true,
          includeReview: input.includeReview ?? true,
          purpose: input.purpose,
          prompt: input.prompt,
          channel: input.channel,
          selection: input.selection,
          status: "pending",
          error: "",
          createdAt: now(),
        });
        w.messages.push({
          id: randomUUID(),
          projectId: project.id,
          requestId: id,
          role: "user",
          text: input.prompt,
          createdAt: now(),
        });
        ownedRequests.add(id);
        return id;
      })(i, c);
      if (result.ok && result.value.id) launch(result.value.id, epoch);
      return result;
    },
    stopAssistance: async (i, c) => {
      const result = await mutate((w, input: typeof i) => {
        const r = requireValue(
          w.requests.find((x) => x.id === input.requestId),
        );
        conflict(r.status !== "pending" && r.status !== "running");
        r.status = "stopped";
        return r.id;
      })(i, c);
      if (result.ok) controllers.get(i.requestId)?.abort();
      return result;
    },
    retryAssistance: async (i, c) => {
      const result = await mutate((w, input: typeof i) => {
        const old = requireValue(
          w.requests.find((x) => x.id === input.requestId),
        );
        if (old.writingRefs?.length && input.expectedAccountEpoch === undefined) throw new Error("INVALID_INPUT");
        if (!input.withoutMemory && old.writingRefs?.length && !canWriteMemory()) throw new Error("CONFLICT");
        // A completed request repeats only as an explicit fresh request without
        // memory; otherwise only a failure or a stop may be retried.
        conflict(
          old.status !== "failed" &&
            old.status !== "stopped" &&
            !(input.withoutMemory === true && old.status === "completed" && old.writingRefs?.length),
        );
        // The original selection is reused only while it is still current. Any
        // change needs a fresh preview or an explicit without-memory retry, so a
        // newly added or revoked preference never joins a retry silently.
        const writingRefs =
          input.withoutMemory === true ? [] : old.writingRefs ?? [];
        if (writingRefs.length) conflict(!memory.writingCurrent(w, old));
        if (old.threadId) assistanceThread(w, old.target.projectId, old.threadId);
        const p = requireValue(
          w.projects.find((x) => x.id === old.target.projectId),
        );
        const piece = old.target.pieceId
          ? requireValue(
              w.pieces.find(
                (x) => x.id === old.target.pieceId && x.projectId === p.id,
              ),
            )
          : null;
        if (old.selection && piece?.revisionId !== old.target.revisionId) conflict(true);
        const id = randomUUID();
        const copy: Request = {
          ...old,
          id,
          retryOf: old.id,
          target: {
            projectId: p.id,
            pieceId: piece?.id ?? null,
            revisionId: piece?.revisionId ?? null,
          },
          context: currentContext(w, p.id),
          sourceRevisionIds: old.sourceRevisionIds.map((rid) => {
            const rev = requireValue(
              w.sourceRevisions.find((x) => x.id === rid),
            );
            conflict(!p.sourceIds.includes(rev.sourceId));
            return requireValue(requireValue(w.sources.find((x) => x.id === rev.sourceId)).revisionId ?? undefined);
          }),
          status: "pending",
          error: "",
          createdAt: now(),
        };
        if (writingRefs.length) copy.writingRefs = writingRefs;
        else delete copy.writingRefs;
        delete copy.writingRevoked;
        w.requests.push(copy);
        ownedRequests.add(id);
        return id;
      })(i, c);
      if (result.ok && result.value.id) launch(result.value.id, epoch);
      return result;
    },
    applyProposal: mutate(
      (w, i) => {
        const proposal = requireValue(
          w.proposals.find((x) => x.id === i.proposalId),
        );
        if (proposal.status === "applied") return proposal.appliedId;
        conflict(proposal.status !== "open");
        const target = proposal.target;
        conflict(!same(proposal.context, currentContext(w, target.projectId)));
        const p = target.pieceId
          ? requireValue(
              w.pieces.find(
                (x) =>
                  x.id === target.pieceId && x.projectId === target.projectId,
              ),
            )
          : null;
        conflict((p?.revisionId ?? null) !== target.revisionId);
        const change: Change = i.editedChange ?? proposal.change;
        const request = requireValue(w.requests.find(item => item.id === proposal.requestId));
        if (request.writingRefs?.length && i.expectedAccountEpoch === undefined) throw new Error("INVALID_INPUT");
        // A saved proposal is never silently re-baselined onto changed
        // preferences: applying one needs explicit acknowledgement first.
        conflict(
          !!request.writingRefs?.length &&
            !memory.writingCurrent(w, request) &&
            i.acknowledgeWritingChange !== true,
        );
        if (request.threadId) assistanceThread(w, target.projectId, request.threadId);
        const selection = request.selection;
        if (
          selection &&
          (change.kind !== "replaceText" ||
            change.segment !== selection.segment ||
            change.start !== selection.start ||
            change.end !== selection.end ||
            change.before !== selection.text)
        )
          throw new Error("INVALID_INPUT");
        let id: string | null = null;
        // The accepted edit names the exact revision it produced so a later
        // memory example can point at it instead of comparing today's draft.
        let resultingRevisionId: string | null = null;
        switch (change.kind) {
          case "brief":
            if (
              change.value.excerpt &&
              !currentContext(w, target.projectId).sourceRevisionIds.some(
                (rid) =>
                  w.sourceRevisions.some(
                    (r) =>
                      r.id === rid && r.text.includes(change.value.excerpt),
                  ),
              )
            )
              throw new Error("INVALID_INPUT");
            id = brief(w, target.projectId, change.value);
            break;
          case "createPiece":
            id = createPiece(w, target.projectId, change.name, change.body);
            resultingRevisionId = requireValue(
              w.pieces.find((x) => x.id === id),
            ).revisionId;
            break;
          case "piece":
            if (!p) throw new Error("INVALID_INPUT");
            pieceRevision(w, p.id, change.body);
            id = p.id;
            resultingRevisionId = p.revisionId;
            break;
          case "replaceText": {
            if (!p) throw new Error("INVALID_INPUT");
            const r = requireValue(
              w.pieceRevisions.find((x) => x.id === p.revisionId),
            );
            const segments = [...r.body.segments],
              segment = segments[change.segment];
            if (
              segment === undefined ||
              change.start > change.end ||
              segment.slice(change.start, change.end) !== change.before
            )
              throw new Error("CONFLICT");
            segments[change.segment] =
              segment.slice(0, change.start) +
              change.after +
              segment.slice(change.end);
            pieceRevision(w, p.id, { ...r.body, segments });
            id = p.id;
            resultingRevisionId = p.revisionId;
            break;
          }
          case "discussion":
          case "angles":
            throw new Error("INVALID_INPUT");
        }
        proposal.status = "applied";
        proposal.appliedId = id;
        proposal.appliedChange = change;
        if (resultingRevisionId && canWriteMemory()) proposal.resultingRevisionId = resultingRevisionId;
        return id;
      },
      (w, i) => {
        const proposal = w.proposals.find((p) => p.id === i.proposalId);
        return proposal?.status === "applied"
          ? { id: proposal.appliedId }
          : undefined;
      },
    ),
    dismissProposal: mutate((w, i) => {
      const p = requireValue(w.proposals.find((x) => x.id === i.proposalId));
      const request = w.requests.find(item => item.id === p.requestId);
      if (request?.threadId) assistanceThread(w, p.target.projectId, request.threadId);
      conflict(p.status !== "open");
      p.status = "dismissed";
      return p.id;
    }),
    getAccount: (_i, c) => enqueue(c, async () => {
      const before = account();
      await services.retryAccount?.();
      const after = account();
      if (before.mode !== 'account' && after.mode === 'account') { syncAccount(); await load(); }
      return ok(after.mode === "account" ? { ...after, writingAccountEnabled: canWriteMemory(), repurposeAccountEnabled: canRepurpose(), webAccountEnabled: services.webAccountEnabled === true } : after);
    }, true),
    getResume: (_i, c) => enqueue(c, () => {
      const cursor = resumeAccount?.getCursor() ?? null;
      const valid = cursor && state.projects.some(project => project.id === cursor.projectId && !project.archived) ? cursor : null;
      return ok({ accountEpoch, cursor: valid });
    }),
    saveResume: (i, c) => enqueue(c, async () => {
      if (i.accountEpoch !== accountEpoch) return fail('CONFLICT');
      if (i.cursor && !state.projects.some(project => project.id === i.cursor!.projectId && !project.archived)) return fail('NOT_FOUND');
      if (accountMode !== 'device' && (!resumeAccount || !await resumeAccount.setCursor(i.cursor))) return fail('STORE_UNAVAILABLE');
      return ok({ accountEpoch, cursor: i.cursor });
    }),
    signIn: (i, c) =>
      enqueue(
        c,
        async () => {
          const result = await services.signIn(i);
          syncAccount();
          if (result.ok && result.value.status === "signedIn") {
            await load();
            if (!available) return fail("STORE_UNAVAILABLE");
          }
          return result;
        },
        true,
      ),
    signUp: (i, c) =>
      enqueue(
        c,
        async () => {
          const result = await services.signUp(i);
          syncAccount();
          if (result.ok && result.value.status === "signedIn") {
            await load();
            if (!available) return fail("STORE_UNAVAILABLE");
          }
          return result;
        },
        true,
      ),
    signOut: (_i, c) =>
      enqueue(
        c,
        async () => {
          const result = await services.signOut();
          syncAccount();
          return result;
        },
        true,
      ),
    recoverAccount: (i, c) =>
      enqueue(c, () => services.recoverAccount(i), true),
  };
  const internal: CommandContext = { isAuthorized: () => true };
  async function startImport(i: { expectedRevision: number; importId: string }, c: CommandContext, mode: "process" | "retry" | "reprocess") {
    const result = await enqueue<{ revision: number; id: string; runId: string | null; digest: string | null }>(c, async () => {
      const source = requireValue(state.sources.find(x => x.id === i.importId)); const imp = requireValue(source.import);
      if ((mode === "process" && ["processing", "completed", "partial", "candidate"].includes(imp.status)) || (mode === "retry" && ["completed", "partial"].includes(imp.status))) return ok({ revision: state.revision, id: source.id, runId: null, digest: null });
      if (i.expectedRevision !== state.revision) return fail("CONFLICT");
      if (!imp.retained || !services.processImport) return fail("STORE_UNAVAILABLE");
      if (mode === "process" && imp.status !== "queued") return fail("CONFLICT");
      if (mode === "retry" && !["failed", "interrupted", "cancelled"].includes(imp.status) && !(imp.status === "processing" && !importControllers.has(i.importId))) return fail("CONFLICT");
      if (mode === "reprocess" && (!source.revisionId || !["completed", "partial", "candidate", "failed", "interrupted", "cancelled"].includes(imp.status))) return fail("CONFLICT");
      const next = structuredClone(state); const target = requireValue(next.sources.find(x => x.id === i.importId)); const item = requireValue(target.import);
      if (mode !== "process") { if (item.attempts.length >= 20) return fail("LIMIT_EXCEEDED"); item.runId = randomUUID(); item.attempts.push({ id: item.runId, status: "processing", error: "", createdAt: now(), baseRevisionId: target.revisionId, resultRevisionId: null }); }
      item.status = "processing"; item.error = ""; item.attempts[item.attempts.length - 1]!.status = "processing";
      const saved = await commit(next); return saved.ok ? ok({ revision: state.revision, id: target.id, runId: item.runId, digest: item.sha256 }) : saved;
    });
    if (result.ok && result.value.runId && result.value.digest) { unresolvedImports.delete(i.importId); ownedImports.set(i.importId, result.value.runId); void launchImport(i.importId, result.value.runId, result.value.digest, epoch); }
    return result.ok ? ok({ revision: result.value.revision, id: result.value.id }) : result;
  }
  async function updateImportRun(id: string, runId: string, digest: string, runEpoch: number, apply: (next: Workspace, target: Workspace["sources"][number], item: s.SourceImport) => void): Promise<Result<null>> {
    for (let n = 0; n < 3; n++) {
      if (epoch !== runEpoch || !operationAuthorized()) return fail("FORBIDDEN");
      const next = structuredClone(state); const target = next.sources.find(x => x.id === id); const item = target?.import;
      if (!target || !item || item.runId !== runId || item.sha256 !== digest || item.status !== "processing") return fail("CONFLICT");
      apply(next, target, item);
      const saved = await commit(next);
      if (saved.ok || saved.error.code !== "CONFLICT" || accountMode !== "account") return saved;
      const loaded = await services.loadWorkspace();
      if (!loaded.ok) return loaded;
      if (epoch !== runEpoch || !operationAuthorized()) return fail("FORBIDDEN");
      const latest = loaded.value ?? empty();
      if (!s.workspace.safeParse(latest).success || !isWire({ ok: true, value: latest }, maxBytes) || !validReferences(latest)) return fail("STORE_UNAVAILABLE");
      state = latest;
    }
    return fail("CONFLICT");
  }
  async function launchImport(id: string, runId: string, digest: string, runEpoch: number): Promise<void> {
    const source = state.sources.find(x => x.id === id); const imp = source?.import;
    if (!imp || !services.processImport) return;
    const controller = new AbortController(); importControllers.set(id, controller);
    try {
      const result = await services.processImport({ bytes: Buffer.from(imp.base64, "base64"), format: imp.format, signal: controller.signal });
      const completion = await enqueue(internal, async () => {
        return updateImportRun(id, runId, digest, runEpoch, (next, target, item) => {
        const imported = s.importedRevision.safeParse({ runId, origin: "automatic", coverage: result.coverage, limitations: result.limitations, passages: result.passages });
        const text = result.passages.map(x => x.text).join("\n\n");
        if (!imported.success || !text.trim() || text.length > 48000 || (result.durationSeconds !== null && (!Number.isFinite(result.durationSeconds) || result.durationSeconds <= 0 || result.durationSeconds > 60))) throw new Error("unreadable");
        const revisionId = randomUUID(); const previous = next.sourceRevisions.find(x => x.id === target.revisionId);
        next.sourceRevisions.push({ id: revisionId, sourceId: id, title: previous?.title ?? item.title, kind: ["txt", "docx", "pdf"].includes(item.format) ? "research" : "transcript", text, reference: previous?.reference ?? "", tags: previous?.tags ?? [], createdAt: now(), imported: imported.data });
        item.durationSeconds = result.durationSeconds; const attempt = requireValue(item.attempts.find(x => x.id === runId)); attempt.resultRevisionId = revisionId;
        if (target.revisionId) { item.candidateRevisionId = revisionId; item.status = "candidate"; attempt.status = "candidate"; }
        else { target.revisionId = revisionId; item.status = result.coverage === "partial" ? "partial" : "completed"; attempt.status = item.status; if (item.destinationProjectId) { const project = requireValue(next.projects.find(x => x.id === item.destinationProjectId)); if (!project.sourceIds.includes(id)) { project.sourceIds.push(id); const old = requireValue(next.briefs.find(x => x.id === project.briefRevisionId)); brief(next, project.id, old.value); } } }
        });
      });
      if (!completion.ok && completion.error.code !== "FORBIDDEN") throw new Error("provider");
    } catch (error) {
      const failure = await enqueue(internal, () => updateImportRun(id, runId, digest, runEpoch, (_next, _target, item) => {
        const code = error instanceof Error ? error.message : "provider";
        const allowed = ["unsupported", "unreadable", "protected", "limit", "language", "noText", "noSpeech", "noAudio", "provider"] as const;
        const safe = allowed.find(x => x === code) ?? "provider"; item.status = "failed"; item.error = safe; const attempt = requireValue(item.attempts.find(x => x.id === runId)); attempt.status = "failed"; attempt.error = safe;
      }));
      if (!failure.ok && epoch === runEpoch) {
        const item = state.sources.find(x => x.id === id)?.import;
        if (item?.runId === runId && item.sha256 === digest && item.status === "processing") unresolvedImports.set(id, runId);
      }
    } finally { if (importControllers.get(id) === controller) { importControllers.delete(id); if (accepting && ownedImports.get(id) === runId) ownedImports.delete(id); } }
  }

  async function markRequestFailed(
    id: string,
    runEpoch: number,
    message: string,
    reconcile: boolean,
  ): Promise<void> {
    const result = await enqueue(internal, async () => {
      if (epoch !== runEpoch) return fail("FORBIDDEN");
      if (reconcile && account().mode === "account") {
        const loaded = await services.loadWorkspace();
        if (!loaded.ok) return loaded;
        const candidate = loaded.value ?? empty();
        if (
          !s.workspace.safeParse(candidate).success ||
          !isWire({ ok: true, value: candidate }, maxBytes) ||
          !validReferences(candidate)
        )
          return fail("STORE_UNAVAILABLE");
        if (!operationAuthorized()) return fail("FORBIDDEN");
        state = candidate;
        reconcileAttempts();
      }
      const request = state.requests.find((item) => item.id === id);
      if (
        !request ||
        (request.status !== "pending" && request.status !== "running")
      )
        return ok(null);
      const next = structuredClone(state);
      const updated = requireValue(
        next.requests.find((item) => item.id === id),
      );
      updated.status = "failed";
      updated.error = message;
      return commit(next);
    });
    if (!result.ok && epoch === runEpoch && account().mode !== "signedOut")
      available = false;
  }
  // Re-checks the memory basis against the latest authorized workspace before
  // every provider call. The queue is free while the provider waits; this only
  // enqueues a short read and validation step, and a false result aborts the
  // remaining calls so a revoked instruction is never dispatched again.
  function dispatchGuard(runEpoch: number, current: () => boolean): () => Promise<boolean> {
    return async () => {
      const result = await enqueue(internal, async () => {
        if (epoch !== runEpoch) return fail("CONFLICT");
        if (account().mode === "account") {
          const loaded = await services.loadWorkspace();
          if (!loaded.ok) return fail("STORE_UNAVAILABLE");
          if (!operationAuthorized()) return fail("FORBIDDEN");
          const candidate = loaded.value ?? empty();
          if (
            !s.workspace.safeParse(candidate).success ||
            !isWire({ ok: true, value: candidate }, maxBytes) ||
            !validReferences(candidate)
          )
            return fail("STORE_UNAVAILABLE");
          if (candidate.revision !== state.revision) analysis.clear();
          state = candidate;
          reconcileAttempts();
        }
        return current() ? ok(null) : fail("CONFLICT");
      });
      return result.ok;
    };
  }
  function writingGuard(original: Request, runEpoch: number): () => Promise<boolean> {
    return dispatchGuard(runEpoch, () => {
      const request = state.requests.find(item => item.id === original.id);
      return !!request && request.status === "running" && canWriteMemory() &&
        same(request.writingRefs, original.writingRefs) && same(request.target, original.target) &&
        request.channel === original.channel && request.purpose === original.purpose &&
        memory.writingCurrent(state, request);
    });
  }
  function repurposeGuard(original: s.RepurposeSet, attemptId: string, runEpoch: number) {
    const sent = original.attempts?.at(-1);
    if (!sent?.writingRefs?.length && accountMode === "device") return undefined;
    return dispatchGuard(runEpoch, () => {
      const row = state.repurposeSets?.find(item => item.id === original.id);
      const open = row?.attempts?.at(-1);
      return !!row && !!open && ownedAttempts.has(attemptId) && open.id === attemptId &&
        open.status === "running" && row.version === original.version &&
        row.projectId === original.projectId && row.value.body.channel === original.value.body.channel &&
        (!open.writingRefs?.length || canWriteMemory()) && same(open.writingRefs ?? [], sent?.writingRefs ?? []) &&
        !s.repurposeStale(state, row) && memory.attemptWritingCurrent(state, row, open);
    });
  }
  async function launch(id: string, runEpoch: number): Promise<void> {
    const running = await enqueue(internal, async () => {
      if (epoch !== runEpoch) return fail("CONFLICT");
      const request = state.requests.find((x) => x.id === id);
      if (!request || request.status !== "pending") return fail("CONFLICT");
      const next = structuredClone(state);
      requireValue(next.requests.find((x) => x.id === id)).status = "running";
      const result = await commit(next);
      return result.ok
        ? ok({
            request: structuredClone(
              requireValue(next.requests.find((x) => x.id === id)),
            ),
            snapshot: structuredClone(next),
          })
        : result;
    });
    if (!running.ok) {
      if (epoch === runEpoch)
        await markRequestFailed(
          id,
          runEpoch,
          "Assistance could not start. Try again.",
          running.error.code === "CONFLICT",
        );
      return;
    }
    if (
      epoch !== runEpoch ||
      account().epoch !== accountEpoch ||
      state.requests.find((r) => r.id === id)?.status !== "running"
    )
      return;
    const controller = new AbortController();
    controllers.set(id, controller);
    try {
      const generated = await services.generate(
        running.value.request,
        running.value.snapshot,
        controller.signal,
        running.value.request.writingRefs?.length
          ? writingGuard(running.value.request, runEpoch)
          : undefined,
      );
      const completed = await enqueue(internal, async () => {
        if (epoch !== runEpoch) return fail("CONFLICT");
        const request = state.requests.find((x) => x.id === id);
        if (!request || request.status !== "running") return fail("CONFLICT");
        // Reviewer-accepted evidence is revalidated against the current revisions and
        // saved in the same commit as the answer, so a citation never outlives its range.
        const citations = accountMode === "account" && !services.webAccountEnabled ? undefined : generated.citations;
        const next = structuredClone(state);
        if (!memory.writingCurrent(next, request)) return fail("CONFLICT");
        if (request.writingRefs?.length && (generated.change.kind === "piece" || generated.change.kind === "createPiece") &&
            generated.change.body.channel !== request.channel) return fail("INVALID_INPUT");
        requireValue(next.requests.find(x => x.id === id)).status = "completed";
        next.proposals.push({
          id: randomUUID(),
          requestId: id,
          target: request.target,
          context: request.context,
          change: generated.change,
          explanation: generated.explanation,
          status: "open",
          appliedId: null,
          createdAt: now(),
        });
        next.messages.push({
          ...(citations ? { citations } : {}),
          id: randomUUID(),
          projectId: request.target.projectId,
          requestId: id,
          role: "assistant",
          text: generated.change.kind === "discussion" ? generated.change.text : generated.explanation,
          createdAt: now(),
        });
        return commit(next);
      });
      if (!completed.ok && epoch === runEpoch)
        await markRequestFailed(
          id,
          runEpoch,
          "Assistance could not be saved. Try again.",
          completed.error.code === "CONFLICT",
        );
    } catch (error) {
      const messages: Record<string, string> = {
        AI_STOPPED: "Assistance was stopped.",
        AI_TIMEOUT: "Assistance timed out. Try again.",
        AI_LIMIT_EXCEEDED:
          "Assistance reached a usage or size limit. Wait and retry, or use less material.",
        AI_UNAVAILABLE: "Assistance is unavailable. Try again later.",
        AI_INVALID_SELECTION: "The selected text changed. Select it again.",
        AI_WRITING_CHANGED:
          "Writing preferences changed. Review and send again.",
        AI_GROUNDING_UNCERTAIN:
          "The suggestion could not be supported by the selected sources. Add supporting material or request a cautious rewrite.",
      };
      const safeMessage =
        error instanceof Error ? messages[error.message] : undefined;
      await markRequestFailed(
        id,
        runEpoch,
        safeMessage ?? "Assistance failed. Try again.",
        false,
      );
    } finally {
      controllers.delete(id);
    }
  }
  async function markIdeaRequestFailed(
    id: string,
    runEpoch: number,
    message: string,
    reconcile: boolean,
  ): Promise<void> {
    const result = await enqueue(internal, async () => {
      if (epoch !== runEpoch || !ownedRequests.has(id)) return ok(null);
      for (let attempt = 0; attempt < 2; attempt++) {
        if ((reconcile || attempt > 0) && account().mode === "account") {
          const loaded = await services.loadWorkspace();
          if (!loaded.ok) return loaded;
          if (!operationAuthorized()) return fail("FORBIDDEN");
          const candidate = loaded.value ?? empty();
          if (
            !s.workspace.safeParse(candidate).success ||
            !isWire({ ok: true, value: candidate }, maxBytes) ||
            !validReferences(candidate)
          ) return fail("STORE_UNAVAILABLE");
          state = candidate;
        }
        const request = (state.ideaRequests ?? []).find((item) => item.id === id);
        if (!request || (request.status !== "pending" && request.status !== "running")) return ok(null);
        const next = structuredClone(state);
        const updated = requireValue(ideaArrays(next).requests.find((item) => item.id === id));
        updated.status = "failed";
        updated.error = message;
        const saved = await commit(next);
        if (saved.ok || saved.error.code !== "CONFLICT" || account().mode !== "account") return saved;
      }
      return fail("CONFLICT");
    });
    if (!result.ok && epoch === runEpoch && account().mode !== "signedOut") available = false;
  }
  async function launchIdea(id: string, runEpoch: number): Promise<void> {
    const running = await enqueue(internal, async () => {
      if (epoch !== runEpoch) return fail("CONFLICT");
      const request = requireValue(
        (state.ideaRequests ?? []).find((x) => x.id === id),
      );
      if (request.status !== "pending") return fail("CONFLICT");
      const next = structuredClone(state);
      requireValue(ideaArrays(next).requests.find((x) => x.id === id)).status =
        "running";
      const result = await commit(next);
      return result.ok
        ? ok({
            request: structuredClone(
              requireValue((next.ideaRequests ?? []).find((x) => x.id === id)),
            ),
            snapshot: structuredClone(next),
          })
        : result;
    });
    if (!running.ok) {
      if (epoch === runEpoch) await markIdeaRequestFailed(
        id, runEpoch, "Assistance could not start. Try again.",
        running.error.code === "CONFLICT",
      );
      return;
    }
    if (
      epoch !== runEpoch ||
      account().epoch !== accountEpoch ||
      (state.ideaRequests ?? []).find((r) => r.id === id)?.status !== "running"
    )
      return;
    const controller = new AbortController();
    controllers.set(id, controller);
    try {
      if (!services.generateIdea) throw new Error("AI_UNAVAILABLE");
      const generated = await services.generateIdea(
        running.value.request,
        running.value.snapshot,
        controller.signal,
      );
      const completed = await enqueue(internal, async () => {
        if (epoch !== runEpoch) return fail("CONFLICT");
        const current = (state.ideaRequests ?? []).find((x) => x.id === id);
        if (!current || current.status !== "running") return fail("CONFLICT");
        const next = structuredClone(state),
          arrays = ideaArrays(next),
          request = requireValue(arrays.requests.find((x) => x.id === id));
        request.status = "completed";
        getIdea(next, request.ideaId).updatedAt = now();
        arrays.proposals.push({
          id: randomUUID(),
          ideaId: request.ideaId,
          requestId: id,
          ideaVersion: request.ideaVersion,
          change: generated.change,
          explanation: generated.explanation,
          status: "open",
          appliedVersion: null,
          createdAt: now(),
        });
        arrays.messages.push({
          id: randomUUID(),
          ideaId: request.ideaId,
          requestId: id,
          role: "assistant",
          text:
            generated.change.kind === "discussion"
              ? generated.change.text
              : generated.explanation,
          createdAt: now(),
        });
        return commit(next);
      });
      if (!completed.ok && epoch === runEpoch) await markIdeaRequestFailed(
        id, runEpoch, "Assistance could not be saved. Try again.",
        completed.error.code === "CONFLICT",
      );
    } catch (error) {
      const messages: Record<string, string> = {
        AI_STOPPED: "Assistance was stopped.",
        AI_TIMEOUT: "Assistance timed out. Try again.",
        AI_LIMIT_EXCEEDED: "Assistance reached a usage or size limit. Try again with less material.",
        AI_UNAVAILABLE: "Assistance is unavailable. Try again later.",
        AI_INVALID_SELECTION: "The selected source changed. Select it again.",
        AI_GROUNDING_UNCERTAIN: "The suggestion could not be supported by the selected sources.",
      };
      const message = error instanceof Error ? messages[error.message] : undefined;
      await markIdeaRequestFailed(id, runEpoch, message ?? "Assistance failed. Try again.", false);
    } finally {
      controllers.delete(id);
    }
  }
  async function beginGeneration(input: Parameters<ContentHandlers["startRepurposeGeneration" | "retryRepurposeOutput"]>[0]) {
    if (input.expectedAccountEpoch !== accountEpoch) return fail("CONFLICT");
    const replay = "setId" in input ? replayRetry(state, input) : replayStart(state, input);
    if (replay) return ok({ revision: state.revision, id: replay.id });
    if (!canRepurpose()) return fail("FORBIDDEN");
    if (input.writingSelection && !canWriteMemory()) return fail("CONFLICT");
    if (input.expectedRevision !== state.revision) return fail("CONFLICT");
    const next = structuredClone(state);
    const { setId, attemptId } = "setId" in input
      ? { setId: input.setId, attemptId: retryAttempt(next, input) } : startSet(next, input);
    const saved = await commit(next);
    if (!saved.ok) return saved;
    ownedAttempts.add(attemptId);
    if (accepting && operationAuthorized()) {
      const set = requireValue(state.repurposeSets?.find(row => row.id === setId));
      // A batch row always waits for its batch's serial dispatcher, which claims
      // queued attempts only. Legacy single outputs start immediately.
      if (set.batchId) launchBatch(set.batchId, epoch);
      else void launchRepurpose(set, attemptId, epoch);
    }
    return ok({ revision: state.revision, id: setId });
  }
  // Commit the queued attempts first, then start the batch. A replayed generate
  // returns its batch without dispatching anything, and nothing else starts work.
  async function beginBatchGeneration(input: Parameters<ContentHandlers["generateRepurposeBatch"]>[0]) {
    if (!canRepurpose()) return fail("FORBIDDEN");
    if (input.expectedAccountEpoch !== accountEpoch) return fail("CONFLICT");
    if (input.rows.some(row => row.writingSelection) && !canWriteMemory()) return fail("CONFLICT");
    const replay = replayGenerateBatch(state, input);
    if (replay) {
      const attempts = input.rows.map(({ id: setId }) => {
        const row = requireValue(state.repurposeSets?.find(item => item.id === setId));
        const attempt = requireValue(row.attempts?.find(item => item.batchOperationId === input.operationId));
        return { setId, attemptId: attempt.id };
      });
      return ok({ revision: state.revision, id: replay.id, attempts });
    }
    if (input.expectedRevision !== state.revision) return fail("CONFLICT");
    const next = structuredClone(state);
    const queued = queueBatch(next, input);
    const saved = await commit(next);
    if (!saved.ok) return saved;
    for (const item of queued) ownedAttempts.add(item.attemptId);
    if (accepting && operationAuthorized()) launchBatch(input.batchId, epoch);
    return ok({ revision: state.revision, id: input.batchId, attempts: queued });
  }
  type RepurposeOutcome = {
    status: "ready" | "failed" | "stale" | "stopped";
    failure: s.RepurposeAttempt["failure"];
    suggestion: Body | null;
    support?: s.RepurposeAttempt["support"];
    explanation: string;
  };
  // A result is selectable only when it is the requested channel, passes the app
  // format checks and carries a bounded explanation. Everything else is a safe,
  // bounded failure beside the creator's preserved work.
  function reviewedRepurpose(set: s.RepurposeSet, generated: { body: Body; explanation: string; support?: s.RepurposeAttempt["support"] }): RepurposeOutcome {
    const rejected: RepurposeOutcome = { status: "failed", failure: "unavailable", suggestion: null, explanation: "" };
    const parsed = s.body.safeParse(generated.body);
    if (!parsed.success || typeof generated.explanation !== "string" || !generated.explanation.trim() || generated.explanation.length > 48000) return rejected;
    if (parsed.data.channel !== set.value.body.channel) return rejected;
    if (!validFormat(parsed.data)) return { status: "failed", failure: "limit", suggestion: null, explanation: "" };
    return { status: "ready", failure: null, suggestion: parsed.data, explanation: generated.explanation, support: generated.support };
  }
  function failedRepurpose(error: unknown): RepurposeOutcome {
    const code = error instanceof Error ? error.message : "";
    if (code === "AI_STOPPED" || code === "AI_WRITING_CHANGED") return { status: "stopped", failure: null, suggestion: null, explanation: "" };
    return {
      status: "failed",
      failure: code === "AI_TIMEOUT" ? "timeout"
        : code === "AI_LIMIT_EXCEEDED" ? "limit"
        : code === "AI_GROUNDING_UNCERTAIN" || code === "AI_INVALID_SELECTION" ? "grounding"
        : "unavailable",
      suggestion: null,
      explanation: "",
    };
  }
  // Serialize a completion against the active attempt, captured row version, basis,
  // account and stop status. A stopped, superseded or wrong-account result cannot
  // write anything.
  async function settleRepurpose(setId: string, attemptId: string, runEpoch: number, outcome: RepurposeOutcome): Promise<void> {
    await enqueue(internal, async () => {
      if (epoch !== runEpoch || !ownedAttempts.has(attemptId)) return ok(null);
      for (let pass = 0; pass < 2; pass++) {
        if (pass > 0 && account().mode === "account") {
          const loaded = await services.loadWorkspace();
          if (!loaded.ok) return loaded;
          if (!operationAuthorized()) return fail("FORBIDDEN");
          const candidate = loaded.value ?? empty();
          if (!s.workspace.safeParse(candidate).success ||
              !isWire({ ok: true, value: candidate }, maxBytes) ||
              !validReferences(candidate)) return fail("STORE_UNAVAILABLE");
          state = candidate;
        }
        const current = (state.repurposeSets ?? []).find(item => item.id === setId);
        const open = current?.attempts?.find(item => item.id === attemptId);
        if (!current || !open || open.status !== "running" || current.version !== open.version || current.receipt !== null)
          return ok(null);
        const next = structuredClone(state);
        const set = requireValue((next.repurposeSets ?? []).find(item => item.id === setId));
        const attempt = requireValue((set.attempts ?? []).find(item => item.id === attemptId));
        const changedBasis = s.repurposeStale(next, set) !== "";
        // A late result written under revoked or changed instructions is never
        // recorded as usable; the row is stopped and the change stays visible.
        const changedWriting = !!attempt.writingRefs?.length && !memory.attemptWritingCurrent(next, set, attempt);
        const invalid = changedBasis || changedWriting;
        attempt.status = invalid ? "stale" : outcome.status;
        attempt.failure = invalid ? null : outcome.failure;
        attempt.suggestion = !invalid && outcome.suggestion ? structuredClone(outcome.suggestion) : null;
        attempt.explanation = invalid ? "" : outcome.explanation;
        if (changedWriting) attempt.writingRevoked = true;
        attempt.finishedAt = now();
        if (attempt.status === "ready" && attempt.suggestion && set.assistance) {
          attempt.support = outcome.support ?? [];
          // A first suggestion fills the blank editor; anything later waits beside
          // the saved text until the creator chooses.
          const blank = set.value.body.segments.every(segment => !segment.trim());
          if (blank && set.assistance.candidateId === null) {
            set.value.body = structuredClone(attempt.suggestion);
            set.assistance.candidateId = attempt.id;
          } else set.assistance.pendingId = attempt.id;
        }
        set.version += 1;
        set.updatedAt = now();
        let saved = await commit(next);
        if (!saved.ok && saved.error.code === "LIMIT_EXCEEDED" && attempt.status === "ready") {
          const fallback = structuredClone(state);
          const row = requireValue(fallback.repurposeSets?.find(item => item.id === setId));
          const failed = requireValue(row.attempts?.find(item => item.id === attemptId));
          failed.status = "failed";
          failed.failure = "limit";
          failed.finishedAt = now();
          row.version++;
          row.updatedAt = failed.finishedAt;
          saved = await commit(fallback);
        }
        if (saved.ok || saved.error.code !== "CONFLICT" || account().mode !== "account") return saved;
      }
      return fail("CONFLICT");
    });
  }
  // Provider waits stay outside the owner queue and the ten-second IPC deadline.
  async function launchRepurpose(set: s.RepurposeSet, attemptId: string, runEpoch: number): Promise<void> {
    const setId = set.id;
    const controller = new AbortController();
    controllers.set(attemptId, controller);
    try {
      // Re-read the latest account immediately before the provider call. An
      // authority change during the wait has already reset state and aborted this
      // controller, so nothing is dispatched under the previous account.
      syncAccount();
      if (epoch !== runEpoch || controller.signal.aborted) return;
      if (!services.generateRepurpose) throw new Error("AI_UNAVAILABLE");
      const generated = await services.generateRepurpose(set, state, controller.signal, repurposeGuard(set, attemptId, runEpoch));
      await settleRepurpose(setId, attemptId, runEpoch, reviewedRepurpose(set, generated));
    } catch (error) {
      await settleRepurpose(setId, attemptId, runEpoch, failedRepurpose(error));
    } finally {
      controllers.delete(attemptId);
    }
  }
  // E15-C batch dispatch. Only the acknowledged enqueue commit starts a batch, and
  // only one driver runs per batch, so siblings generate serially.
  function launchBatch(batchId: string, runEpoch: number): void {
    const previous = batched.get(batchId);
    // A new acknowledged retry may arrive as the previous driver exits.
    const task = (previous ?? Promise.resolve()).then(() => drainBatch(batchId, runEpoch)).catch(() => {});
    batched.set(batchId, task);
    void task.finally(() => {
      if (batched.get(batchId) === task) batched.delete(batchId);
    });
  }
  type ClaimedRow = { setId: string; attemptId: string; stale: boolean; set: s.RepurposeSet; snapshot: Workspace };
  // Each dispatch reloads and validates the current workspace, then claims one
  // queued row by committing it running. Readback never calls this.
  async function claimRow(batchId: string, runEpoch: number): Promise<Result<ClaimedRow | null>> {
    return enqueue(internal, async () => {
      if (epoch !== runEpoch) return fail("CONFLICT");
      for (let pass = 0; pass < 2; pass++) {
        if (account().mode === "account") {
          const loaded = await services.loadWorkspace();
          if (!loaded.ok) return loaded;
          if (!operationAuthorized()) return fail("FORBIDDEN");
          const candidate = loaded.value ?? empty();
          if (!s.workspace.safeParse(candidate).success ||
              !isWire({ ok: true, value: candidate }, maxBytes) ||
              !validReferences(candidate)) return fail("STORE_UNAVAILABLE");
          state = candidate;
        }
        if (!operationAuthorized()) return fail("FORBIDDEN");
        const target = nextQueued(state, batchId, id => ownedAttempts.has(id));
        if (!target) return ok(null);
        const next = structuredClone(state);
        const set = requireValue((next.repurposeSets ?? []).find(row => row.id === target.setId));
        const attempt = requireValue((set.attempts ?? []).find(row => row.id === target.attemptId));
        attempt.status = "running";
        const saved = await commit(next);
        if (!saved.ok) {
          if (saved.error.code === "CONFLICT" && account().mode === "account") continue;
          return saved;
        }
        const claimed = requireValue((state.repurposeSets ?? []).find(row => row.id === target.setId));
        return ok({
          setId: claimed.id,
          attemptId: target.attemptId,
          stale: s.repurposeStale(state, claimed) !== "",
          set: structuredClone(claimed),
          snapshot: structuredClone(state),
        });
      }
      return fail("CONFLICT");
    });
  }
  // The provider wait stays outside the owner queue and the IPC deadline. A row
  // failure leaves its queued siblings untouched; a provider-wide outage ends them.
  async function drainBatch(batchId: string, runEpoch: number): Promise<void> {
    for (;;) {
      if (!accepting || epoch !== runEpoch) return;
      const claimed = await claimRow(batchId, runEpoch);
      // An account change, shutdown or storage fault stops dispatching. The queued
      // rows stay visible for an explicit resume.
      if (!claimed.ok || !claimed.value) return;
      const { setId, attemptId, stale, set, snapshot } = claimed.value;
      const open = set.attempts?.find(item => item.id === attemptId);
      // A changed basis or a changed writing selection settles without a provider
      // call. Continue with unaffected siblings.
      if (stale || !open || !memory.attemptWritingCurrent(snapshot, set, open)) {
        await settleRepurpose(setId, attemptId, runEpoch, { status: "stale", failure: null, suggestion: null, explanation: "" });
        continue;
      }
      const controller = new AbortController();
      controllers.set(attemptId, controller);
      let outcome: RepurposeOutcome;
      let outage = false;
      try {
        if (!services.generateRepurpose) throw new Error("AI_UNAVAILABLE");
        const generated = await services.generateRepurpose(set, snapshot, controller.signal, repurposeGuard(set, attemptId, runEpoch));
        outcome = reviewedRepurpose(set, generated);
      } catch (error) {
        outcome = failedRepurpose(error);
        outage = providerWideFailure(error);
      } finally {
        controllers.delete(attemptId);
      }
      await settleRepurpose(setId, attemptId, runEpoch, outcome);
      if (outage) {
        await haltBatch(batchId, runEpoch);
        return;
      }
    }
  }
  // Provider-wide failure: terminate only the queued attempts this instance owns so
  // the creator resumes explicitly. Saved text and previous candidates stay intact.
  async function haltBatch(batchId: string, runEpoch: number): Promise<void> {
    await enqueue(internal, async () => {
      if (epoch !== runEpoch) return ok(null);
      for (let pass = 0; pass < 2; pass++) {
        if (pass > 0 && account().mode === "account") {
          const loaded = await services.loadWorkspace();
          if (!loaded.ok) return loaded;
          if (!operationAuthorized()) return fail("FORBIDDEN");
          const candidate = loaded.value ?? empty();
          if (!s.workspace.safeParse(candidate).success ||
              !isWire({ ok: true, value: candidate }, maxBytes) ||
              !validReferences(candidate)) return fail("STORE_UNAVAILABLE");
          state = candidate;
        }
        const next = structuredClone(state);
        let changed = false;
        for (const row of next.repurposeSets ?? []) {
          if (row.batchId !== batchId) continue;
          const attempt = row.attempts?.at(-1);
          if (!attempt || attempt.status !== "queued" || !ownedAttempts.has(attempt.id)) continue;
          const at = now();
          attempt.status = "failed";
          attempt.failure = "unavailable";
          attempt.finishedAt = at;
          row.version += 1;
          row.updatedAt = at;
          changed = true;
        }
        if (!changed) return ok(null);
        const saved = await commit(next);
        if (saved.ok || saved.error.code !== "CONFLICT" || account().mode !== "account") return saved;
      }
      return fail("CONFLICT");
    });
  }
  if (available && account().mode === "device" && state.sources.some(source => source.import && ["queued", "processing"].includes(source.import.status))) {
    const next = structuredClone(state);
    for (const source of next.sources) if (source.import && ["queued", "processing"].includes(source.import.status)) {
      source.import.status = "interrupted"; source.import.error = "interrupted";
      const attempt = source.import.attempts.find(item => item.id === source.import!.runId);
      if (attempt) { attempt.status = "interrupted"; attempt.error = "interrupted"; }
    }
    if (!(await commit(next)).ok) available = false;
  }
  if (
    available &&
    account().mode === "device" &&
    ([...state.requests, ...(state.ideaRequests ?? [])].some((r) => r.status === "pending" || r.status === "running") ||
      (state.repurposeSets ?? []).some(set => (set.attempts ?? []).some(attempt => unfinished(attempt))))
  ) {
    const next = structuredClone(state);
    for (const r of [...next.requests, ...(next.ideaRequests ?? [])])
      if (r.status === "pending" || r.status === "running") {
        r.status = "failed";
        r.error = "Assistance was interrupted";
      }
    // A single device process leaves no live owner for an attempt it admitted, so
    // an unresolved attempt, queued batch work included, is reported as interrupted
    // rather than still pending or running.
    for (const set of next.repurposeSets ?? [])
      for (const attempt of set.attempts ?? [])
        if (unfinished(attempt)) {
          attempt.status = "interrupted";
          set.version++;
          set.updatedAt = attempt.finishedAt = now();
        }
    const interrupted = await commit(next);
    if (!interrupted.ok) available = false;
  }
  return {
    ...handlers,
    async dispose() {
      const scope = { epoch: accountEpoch, mode: accountMode };
      accepting = false;
      epoch++;
      analysis.clear();
      for (const id of previews.keys()) releasePreview(id);
      for (const controller of controllers.values()) controller.abort();
      for (const controller of importControllers.values()) controller.abort();
      audioCache = null;
      try {
        await tail;
        if (scope.mode === "device" && ownedAttempts.size) {
          const next = structuredClone(state);
          for (const set of next.repurposeSets ?? []) {
            const attempt = set.attempts?.at(-1);
            if (attempt && unfinished(attempt) && ownedAttempts.has(attempt.id)) {
              attempt.status = "interrupted";
              set.version++;
              set.updatedAt = attempt.finishedAt = now();
            }
          }
          if (!(await commit(next)).ok) throw new Error("Interrupted adaptation could not be saved");
        }
        if (scope.mode !== "account" || (ownedRequests.size === 0 && ownedImports.size === 0 && ownedAttempts.size === 0)) return;
        operationAccount = scope;
        if (!operationAuthorized()) throw new Error("Account changed during shutdown");
        const loaded = await services.loadWorkspace();
        if (!loaded.ok) throw new Error("Account workspace could not be read during shutdown");
        const latest = loaded.value ?? empty();
        if (!s.workspace.safeParse(latest).success || !isWire({ ok: true, value: latest }, maxBytes) || !validReferences(latest))
          throw new Error("Account workspace is invalid during shutdown");
        if (!operationAuthorized()) throw new Error("Account changed during shutdown");
        state = latest;
        const next = structuredClone(latest);
        let interrupted = false;
        for (const request of [...next.requests, ...(next.ideaRequests ?? [])])
          if (ownedRequests.has(request.id) && (request.status === "pending" || request.status === "running")) {
            request.status = "failed";
            request.error = "Assistance was interrupted when Content closed. Try again.";
            interrupted = true;
          }
        for (const source of next.sources) if (source.import?.status === "processing" && ownedImports.get(source.id) === source.import.runId) {
          source.import.status = "interrupted"; source.import.error = "interrupted";
          const attempt = source.import.attempts.find(item => item.id === source.import!.runId);
          if (attempt) { attempt.status = "interrupted"; attempt.error = "interrupted"; }
          interrupted = true;
        }
        // Only attempts this instance admitted are interrupted; another device may
        // still own an attempt it cannot see here.
        for (const set of next.repurposeSets ?? [])
          for (const attempt of set.attempts ?? [])
            if (ownedAttempts.has(attempt.id) && unfinished(attempt)) {
              attempt.status = "interrupted";
              set.version++;
              set.updatedAt = attempt.finishedAt = now();
              interrupted = true;
            }
        if (interrupted && !(await commit(next)).ok)
          throw new Error("Interrupted assistance could not be saved during shutdown");
      } finally {
        operationAccount = undefined;
        await services.dispose();
      }
    },
  };
}
