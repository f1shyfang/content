import { describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { resourceHandleBrand } from "../../../src/electron-main/persistence/types";
import type { ResourceHandle } from "../../../src/electron-main/persistence/public";
import type { Result } from "../../../src/shared/types/ipc";
import * as s from "../../../src/shared/schemas/content";
import type { Body, RepurposeOrigin, RepurposeSet, RepurposeValue, Workspace } from "../../../src/shared/schemas/content";
import type { ContentServices } from "../../../src/electron-main/features/content/services";
vi.mock("../../../src/electron-main/startup/delivery", () => ({
  deliverApprovedText: async () => true,
}));
import { createStore } from "../../../src/electron-main/features/content/store";

// E15-B assisted repurposing: one starting version, one output, one reviewed
// suggestion per attempt. These tests drive the real Main owner with a
// controllable provider port so admission, replay, races, staleness, failures and
// acceptance are decided by owner code rather than by the fixture.
const allowed = { isAuthorized: () => true };
const value = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
};
// An unsafe repurpose mutation must never be acknowledged. The frozen schema and
// the owner may legitimately classify the same refusal as a conflict or as an
// invalid edit, so both safe refusals are accepted.
const rejectedAs = (r: Result<unknown>, codes: string[]) => {
  expect(r.ok, "the owner must not acknowledge an unsafe repurpose mutation").toBe(false);
  if (!r.ok) expect(codes).toContain(r.error.code);
};
const refusal = ["CONFLICT", "INVALID_INPUT"] as const;

type Store = Awaited<ReturnType<typeof createStore>>;
type Suggestion = { body: Body; explanation: string };
type ProviderCall = {
  set: RepurposeSet;
  state: Workspace;
  signal: AbortSignal;
  settled: boolean;
  resolve: (suggestion: Suggestion) => void;
  reject: (error: Error) => void;
};
type RepurposeServices = ContentServices & {
  generateRepurpose: (set: RepurposeSet, state: Workspace, signal: AbortSignal) => Promise<Suggestion>;
};

// The owner must reach the provider through the existing services port only.
// Every call is held open until the test decides its outcome, which keeps the
// start/stop/retry/race assertions deterministic.
function provider() {
  const calls: ProviderCall[] = [];
  const generateRepurpose = vi.fn(
    (set: RepurposeSet, state: Workspace, signal: AbortSignal): Promise<Suggestion> =>
      new Promise<Suggestion>((resolve, reject) => {
        const call: ProviderCall = {
          set,
          state,
          signal,
          settled: false,
          resolve: suggestion => {
            call.settled = true;
            resolve(suggestion);
          },
          reject: error => {
            call.settled = true;
            reject(error);
          },
        };
        signal.addEventListener("abort", () => {
          if (!call.settled) call.reject(new Error("AI_STOPPED"));
        }, { once: true });
        calls.push(call);
      }),
  );
  return { calls, generateRepurpose };
}
type Provider = ReturnType<typeof provider>;

function services(port: Provider): RepurposeServices {
  return {
    generateRepurpose: port.generateRepurpose,
    getAccount: () => ({ epoch: 0, configured: false, mode: "device", email: "", aiAvailable: true }),
    signIn: async () => ({ ok: true, value: { status: "signedIn" } }),
    signUp: async () => ({ ok: true, value: { status: "checkEmail" } }),
    signOut: async () => ({ ok: true, value: { status: "signedOut" } }),
    recoverAccount: async () => ({ ok: true, value: { status: "checkEmail" } }),
    loadWorkspace: async () => ({ ok: true, value: null }),
    saveWorkspace: async () => ({ ok: true, value: null }),
    generate: async () => {
      throw new Error("AI_UNAVAILABLE");
    },
    dispose: () => {},
  };
}

function handleOf(read: () => string | null, replace: (text: string) => void): ResourceHandle<"content.workspace"> {
  return {
    [resourceHandleBrand]: { resource: "content.workspace", invariant: v => v },
    read: async () => read(),
    replace: async text => { replace(text); },
  };
}

const linkedin = (text: string): Body => ({ channel: "linkedin", segments: [text] });
const thread = (...segments: string[]): Body => ({ channel: "x", segments });
const blank = (channel: "linkedin" | "x"): Body => ({ channel, segments: [""] });
const draft = (name: string, body: Body, treatment: RepurposeValue["treatment"] = "adapt", direction = ""): RepurposeValue =>
  ({ name, body, treatment, direction });
const fromPiece = (pieceId: string, revisionId: string, range: RepurposeOrigin["range"] = null): RepurposeOrigin =>
  ({ kind: "piece", pieceId, revisionId, range });
const fromPublication = (publicationId: string, pieceId: string, revisionId: string): RepurposeOrigin =>
  ({ kind: "publication", publicationId, pieceId, revisionId, range: null });
const fromSource = (sourceId: string, revisionId: string, range: RepurposeOrigin["range"] = null): RepurposeOrigin =>
  ({ kind: "source", sourceId, revisionId, range });
type Evidence = { sourceId: string; revisionId: string; range: RepurposeOrigin["range"] };

const snap = async (store: Store): Promise<Workspace> => value(await store.readWorkspace(null, allowed));
const sets = (w: Workspace): RepurposeSet[] => w.repurposeSets ?? [];
const onlySet = async (store: Store, setId: string): Promise<RepurposeSet> => {
  const found = sets(await snap(store)).find(item => item.id === setId);
  if (!found) throw new Error("repurpose set is missing");
  return found;
};

async function until(predicate: () => boolean | Promise<boolean>, label: string): Promise<void> {
  for (let attempt = 0; attempt < 1000; attempt++) {
    if (await predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 1));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

const attemptStatus = async (store: Store, setId: string, index = 0): Promise<string> => {
  const found = sets(await snap(store)).find(item => item.id === setId);
  return found?.attempts?.[index]?.status ?? "missing";
};

type Work = {
  port: Provider;
  store: Store;
  projectId: string;
  otherProjectId: string;
  sourceId: string;
  sourceRevisionId: string;
  sourceText: string;
  extraSourceId: string;
  extraRevisionId: string;
  otherSourceId: string;
  otherRevisionId: string;
  pieceId: string;
  pieceRevisionId: string;
  pieceText: string;
  revision: number;
};

// One active project with two linked sources and one saved post. A second project
// holds material that must never enter the first project's set.
async function work(): Promise<Work> {
  const port = provider();
  let raw: string | null = null;
  const store = await createStore(handleOf(() => raw, text => { raw = text; }), () => {}, services(port));
  const projectId = value(await store.createProject({ expectedRevision: 0, name: "Experiment" }, allowed)).id!;
  const otherProjectId = value(await store.createProject({ expectedRevision: 1, name: "Other" }, allowed)).id!;
  const sourceText = "The team tested a reminder.\n41 of 80 participants returned for a second session.";
  const sourceId = value(await store.saveSource({ expectedRevision: 2, sourceId: null, title: "Report", kind: "notes", text: sourceText, reference: "", tags: [] }, allowed)).id!;
  value(await store.linkSource({ expectedRevision: 3, projectId, sourceId, linked: true }, allowed));
  const extraSourceId = value(await store.saveSource({ expectedRevision: 4, sourceId: null, title: "Notes", kind: "notes", text: "An open question: what would we test next?", reference: "", tags: [] }, allowed)).id!;
  value(await store.linkSource({ expectedRevision: 5, projectId, sourceId: extraSourceId, linked: true }, allowed));
  const otherSourceId = value(await store.saveSource({ expectedRevision: 6, sourceId: null, title: "Foreign", kind: "notes", text: "Foreign material only.", reference: "", tags: [] }, allowed)).id!;
  value(await store.linkSource({ expectedRevision: 7, projectId: otherProjectId, sourceId: otherSourceId, linked: true }, allowed));
  const pieceText = "41 of 80 participants returned for a second session. We tested a reminder.";
  const pieceId = value(await store.createPiece({ expectedRevision: 8, projectId, name: "LinkedIn post", channel: "linkedin" }, allowed)).id!;
  value(await store.savePiece({ expectedRevision: 9, pieceId, body: linkedin(pieceText) }, allowed));
  const state = await snap(store);
  return {
    port,
    store,
    projectId,
    otherProjectId,
    sourceId,
    sourceText,
    extraSourceId,
    otherSourceId,
    pieceId,
    pieceText,
    sourceRevisionId: state.sources.find(item => item.id === sourceId)!.revisionId!,
    extraRevisionId: state.sources.find(item => item.id === extraSourceId)!.revisionId!,
    otherRevisionId: state.sources.find(item => item.id === otherSourceId)!.revisionId!,
    pieceRevisionId: state.pieces.find(item => item.id === pieceId)!.revisionId!,
    revision: state.revision,
  };
}

const wholeReport = (w: Work): Evidence => ({ sourceId: w.sourceId, revisionId: w.sourceRevisionId, range: null });
const wholeNotes = (w: Work): Evidence => ({ sourceId: w.extraSourceId, revisionId: w.extraRevisionId, range: null });

// A start request as the Renderer sends it: the editor is still blank, the set
// carries the fixed channel/treatment/direction, and evidence is an explicit list.
function startInput(w: Work, origin: RepurposeOrigin, evidence: Evidence[], options: {
  operationId?: string; value?: RepurposeValue; includeBrief?: boolean; includeBrand?: boolean; revision?: number;
} = {}) {
  return {
    expectedRevision: options.revision ?? w.revision,
    expectedAccountEpoch: 0,
    projectId: w.projectId,
    operationId: options.operationId ?? randomUUID(),
    origin,
    value: options.value ?? draft("Method thread", blank("x"), "explain", "Audience: new creators"),
    evidence,
    includeBrief: options.includeBrief ?? false,
    includeBrand: options.includeBrand ?? false,
    confirmed: true as const,
  };
}

describe("E15-B repurpose assistance: one assisted output", () => {
  it("creates exactly one assisted set on the first start, with a blank editor and a pinned basis", async () => {
    const w = await work();
    value(await w.store.saveBrand({ expectedRevision: w.revision, value: { name: "Studio brand", description: "d", audience: "a", tone: "t", examples: "e", avoid: "x" } }, allowed));
    const state = await snap(w.store);
    const operationId = randomUUID();
    const started = await w.store.startRepurposeGeneration(startInput(w, fromSource(w.sourceId, w.sourceRevisionId), [wholeReport(w), wholeNotes(w)], {
      operationId, revision: state.revision, includeBrief: true, includeBrand: true,
    }), allowed);
    const setId = value(started).id!;

    const after = await snap(w.store);
    expect(sets(after)).toHaveLength(1);
    const set = sets(after)[0]!;
    expect(set).toMatchObject({
      id: setId,
      projectId: w.projectId,
      operationId,
      dismissed: false,
      receipt: null,
      origin: { kind: "source", sourceId: w.sourceId, revisionId: w.sourceRevisionId, range: null },
      context: {
        briefRevisionId: after.projects.find(project => project.id === w.projectId)!.briefRevisionId,
        sourceRevisionIds: [w.sourceRevisionId, w.extraRevisionId],
      },
    });
    // An assisted set starts with an untouched editor; only the fixed fields exist.
    expect(set.value).toEqual(draft("Method thread", blank("x"), "explain", "Audience: new creators"));
    expect(set.value.body.segments).toEqual([""]);
    expect(set.version).toBeGreaterThanOrEqual(1);
    expect(set.creationDigest).toMatch(/^[a-f0-9]{64}$/);
    // Evidence is pinned beside the captured brief/brand decisions, and no reviewed
    // candidate exists yet.
    expect(set.assistance).toEqual({
      evidence: [wholeReport(w), wholeNotes(w)],
      includeBrief: true,
      brand: { name: "Studio brand", description: "d", audience: "a", tone: "t", examples: "e", avoid: "x" },
      candidateId: null,
      pendingId: null,
    });
    expect(set.attempts).toHaveLength(1);
    expect(set.attempts![0]).toMatchObject({
      operationId, predecessorId: null, status: "running", failure: null, suggestion: null,
    });
    expect(Number.isFinite(Date.parse(set.attempts![0]!.startedAt))).toBe(true);
    // The provider sees the set that was just committed, on an unaborted signal.
    expect(w.port.calls).toHaveLength(1);
    expect(w.port.calls[0]!.set.id).toBe(setId);
    expect(w.port.calls[0]!.signal.aborted).toBe(false);
    await w.store.dispose();
  });

  it("omits the brand snapshot and brief flag unless the creator opted in", async () => {
    const w = await work();
    const setId = value(await w.store.startRepurposeGeneration(startInput(w, fromSource(w.sourceId, w.sourceRevisionId), [wholeReport(w)]), allowed)).id!;
    const set = await onlySet(w.store, setId);
    expect(set.assistance).toMatchObject({ includeBrief: false, brand: null });
    expect(set.assistance!.evidence).toEqual([wholeReport(w)]);
    await w.store.dispose();
  });

  it("requires the source origin in evidence with the exact same range, while allowing other evidence", async () => {
    const w = await work();
    const range = { segment: 0, start: 0, end: "The team tested a reminder.".length };
    const origin = fromSource(w.sourceId, w.sourceRevisionId, range);
    // The origin evidence must be present and identical: a different range, a
    // missing origin entry, a foreign-project revision or a superseded revision
    // cannot ground the request.
    const unsafe: [string, Evidence[]][] = [
      ["a missing origin entry", [wholeNotes(w)]],
      ["a different range on the same revision", [{ sourceId: w.sourceId, revisionId: w.sourceRevisionId, range: { ...range, end: range.end - 1 } }]],
      ["a foreign project revision", [{ sourceId: w.otherSourceId, revisionId: w.otherRevisionId, range: null }]],
    ];
    for (const [label, evidence] of unsafe) {
      const before = (await snap(w.store)).revision;
      rejectedAs(await w.store.startRepurposeGeneration(startInput(w, origin, evidence, { revision: before }), allowed), [...refusal]);
      expect(sets(await snap(w.store)), label).toHaveLength(0);
      expect(w.port.calls, label).toHaveLength(0);
      expect((await snap(w.store)).revision, label).toBe(before);
    }

    // A superseded source revision is not current evidence either.
    value(await w.store.saveSource({ expectedRevision: (await snap(w.store)).revision, sourceId: w.sourceId, title: "Report", kind: "notes", text: "Rewritten report.", reference: "", tags: [] }, allowed));
    const changed = await snap(w.store);
    expect(changed.sources.find(item => item.id === w.sourceId)!.revisionId).not.toBe(w.sourceRevisionId);
    rejectedAs(await w.store.startRepurposeGeneration(startInput(w, origin, [wholeReport(w)], { revision: changed.revision }), allowed), [...refusal]);
    expect(sets(await snap(w.store))).toHaveLength(0);
    expect(w.port.calls).toHaveLength(0);

    // The exact pinned range beside another project source is admitted.
    value(await w.store.restoreSource({ expectedRevision: changed.revision, sourceId: w.sourceId, revisionId: w.sourceRevisionId }, allowed));
    const restored = await snap(w.store);
    const restoredId = restored.sources.find(item => item.id === w.sourceId)!.revisionId!;
    expect(restoredId).not.toBe(w.sourceRevisionId);
    const setId = value(await w.store.startRepurposeGeneration(
      startInput(w, { ...origin, revisionId: restoredId }, [{ sourceId: w.sourceId, revisionId: restoredId, range }, wholeNotes(w)], { revision: restored.revision }),
      allowed,
    )).id!;
    const set = await onlySet(w.store, setId);
    expect(set.origin.range).toEqual(range);
    expect(set.assistance!.evidence).toHaveLength(2);
    expect(set.assistance!.evidence).toContainEqual({ sourceId: w.sourceId, revisionId: restoredId, range });
    await w.store.dispose();
  });

  it("fills the blank editor automatically from the first reviewed suggestion and records its candidate", async () => {
    const w = await work();
    const setId = value(await w.store.startRepurposeGeneration(startInput(w, fromSource(w.sourceId, w.sourceRevisionId), [wholeReport(w)]), allowed)).id!;
    const suggestion = {
      body: thread("Setup: the team tested a reminder.", "Observation: 41 of 80 participants returned.", "Open question: why they returned."),
      explanation: "Uses only the selected report.",
    };
    w.port.calls[0]!.resolve(suggestion);
    await until(async () => (await attemptStatus(w.store, setId)) === "ready", "the first suggestion to be recorded");

    const set = await onlySet(w.store, setId);
    const attempt = set.attempts![0]!;
    expect(attempt).toMatchObject({ status: "ready", failure: null, suggestion: suggestion.body, explanation: suggestion.explanation });
    expect(Number.isFinite(Date.parse(attempt.finishedAt ?? ""))).toBe(true);
    expect(set.assistance!.candidateId).toBe(attempt.id);
    expect(set.assistance!.pendingId).toBeNull();
    // A first ready fills the editor and leaves the fixed fields untouched.
    expect(set.value.body).toEqual(suggestion.body);
    expect(set.value).toMatchObject({ name: "Method thread", treatment: "explain", direction: "Audience: new creators" });
    expect(set.receipt).toBeNull();
    expect(sets(await snap(w.store))).toHaveLength(1);
    expect(w.port.calls).toHaveLength(1);
    await w.store.dispose();
  });

  it("keeps only the body and name editable, with channel, treatment and direction fixed", async () => {
    const w = await work();
    const setId = value(await w.store.startRepurposeGeneration(startInput(w, fromSource(w.sourceId, w.sourceRevisionId), [wholeReport(w)]), allowed)).id!;
    w.port.calls[0]!.resolve({ body: thread("First drafted segment."), explanation: "Draft." });
    await until(async () => (await attemptStatus(w.store, setId)) === "ready", "the first suggestion");
    const ready = await onlySet(w.store, setId);

    const fixed: [string, RepurposeValue][] = [
      ["channel", { ...ready.value, body: linkedin("Wrong channel.") }],
      ["treatment", { ...ready.value, treatment: "followUp" }],
      ["direction", { ...ready.value, direction: "Different audience" }],
    ];
    for (const [field, next] of fixed) {
      rejectedAs(await w.store.saveRepurposeOutput({
        expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
        expectedVersion: ready.version, action: { kind: "edit", value: next },
      }, allowed), [...refusal]);
      expect((await onlySet(w.store, setId)).value, field).toEqual(ready.value);
    }

    const saved = value(await w.store.saveRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: ready.version,
      action: { kind: "edit", value: { ...ready.value, name: "Method thread v2", body: thread("Edited opening.", "Edited close.") } },
    }, allowed));
    expect(saved.id).toBe(setId);
    const edited = await onlySet(w.store, setId);
    expect(edited.value).toEqual({
      name: "Method thread v2", body: thread("Edited opening.", "Edited close."), treatment: "explain", direction: "Audience: new creators",
    });
    // The reviewed candidate is retained next to the creator's edits.
    expect(edited.assistance!.candidateId).toBe(edited.attempts![0]!.id);
    expect(edited.attempts![0]!.suggestion).toEqual(thread("First drafted segment."));
    await w.store.dispose();
  });

  it("keeps saved edits and the recorded candidate when a retry succeeds, and holds it as pending", async () => {
    const w = await work();
    const setId = value(await w.store.startRepurposeGeneration(startInput(w, fromSource(w.sourceId, w.sourceRevisionId), [wholeReport(w)]), allowed)).id!;
    w.port.calls[0]!.resolve({ body: thread("Original suggestion."), explanation: "First review." });
    await until(async () => (await attemptStatus(w.store, setId)) === "ready", "the first suggestion");
    let set = await onlySet(w.store, setId);
    const candidateId = set.assistance!.candidateId!;
    value(await w.store.saveRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, action: { kind: "edit", value: { ...set.value, body: thread("Creator edits survive a retry.") } },
    }, allowed));
    set = await onlySet(w.store, setId);

    const retryOperation = randomUUID();
    const retried = value(await w.store.retryRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, attemptId: candidateId, operationId: retryOperation, confirmed: true,
    }, allowed));
    expect(retried.id).toBe(setId);
    // Retry preserves the saved text and the prior candidate while it runs.
    const during = await onlySet(w.store, setId);
    expect(during.value.body).toEqual(thread("Creator edits survive a retry."));
    expect(during.assistance!.candidateId).toBe(candidateId);
    expect(during.assistance!.pendingId).toBeNull();
    expect(during.attempts).toHaveLength(2);
    expect(during.attempts![1]).toMatchObject({ predecessorId: candidateId, status: "running", operationId: retryOperation });
    expect(w.port.calls).toHaveLength(2);

    w.port.calls[1]!.resolve({ body: thread("Reviewed retry."), explanation: "Second review." });
    await until(async () => (await attemptStatus(w.store, setId, 1)) === "ready", "the retry suggestion");
    const after = await onlySet(w.store, setId);
    // A nonblank successful retry waits for an explicit choice instead of
    // overwriting the creator's saved text.
    expect(after.value.body).toEqual(thread("Creator edits survive a retry."));
    expect(after.assistance!.candidateId).toBe(candidateId);
    expect(after.assistance!.pendingId).toBe(after.attempts![1]!.id);
    expect(after.attempts![1]!.suggestion).toEqual(thread("Reviewed retry."));
    await w.store.dispose();
  });

  it("chooses between the pending suggestion and the saved edits only when asked", async () => {
    const w = await work();
    const setId = value(await w.store.startRepurposeGeneration(startInput(w, fromSource(w.sourceId, w.sourceRevisionId), [wholeReport(w)]), allowed)).id!;
    w.port.calls[0]!.resolve({ body: thread("Original suggestion."), explanation: "First review." });
    await until(async () => (await attemptStatus(w.store, setId)) === "ready", "the first suggestion");
    let set = await onlySet(w.store, setId);
    const candidateId = set.assistance!.candidateId!;
    value(await w.store.saveRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, action: { kind: "edit", value: { ...set.value, body: thread("Saved edits.") } },
    }, allowed));
    set = await onlySet(w.store, setId);
    value(await w.store.retryRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, attemptId: candidateId, operationId: randomUUID(), confirmed: true,
    }, allowed));
    w.port.calls[1]!.resolve({ body: thread("Pending suggestion."), explanation: "Second review." });
    await until(async () => (await attemptStatus(w.store, setId, 1)) === "ready", "the retry suggestion");
    const pendingId = (await onlySet(w.store, setId)).assistance!.pendingId!;

    // Keeping the edits clears the pending choice and leaves the text untouched.
    set = await onlySet(w.store, setId);
    value(await w.store.saveRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, action: { kind: "choose", attemptId: pendingId, useSuggestion: false },
    }, allowed));
    set = await onlySet(w.store, setId);
    expect(set.value.body).toEqual(thread("Saved edits."));
    expect(set.assistance!.pendingId).toBeNull();

    // Taking the suggestion replaces the text with that reviewed result.
    value(await w.store.saveRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, action: { kind: "choose", attemptId: pendingId, useSuggestion: true },
    }, allowed));
    set = await onlySet(w.store, setId);
    expect(set.value.body).toEqual(thread("Pending suggestion."));
    expect(set.assistance!.pendingId).toBeNull();

    // Choosing the recorded candidate restores its original suggestion text.
    value(await w.store.saveRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, action: { kind: "edit", value: { ...set.value, body: thread("Later edits.") } },
    }, allowed));
    set = await onlySet(w.store, setId);
    expect(set.value.body).toEqual(thread("Later edits."));
    value(await w.store.saveRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, action: { kind: "choose", attemptId: candidateId, useSuggestion: true },
    }, allowed));
    set = await onlySet(w.store, setId);
    expect(set.value.body).toEqual(thread("Original suggestion."));
    await w.store.dispose();
  });

  it("refuses edits and acceptance while an attempt runs or a reviewed retry is pending", async () => {
    const w = await work();
    const setId = value(await w.store.startRepurposeGeneration(startInput(w, fromSource(w.sourceId, w.sourceRevisionId), [wholeReport(w)]), allowed)).id!;
    let set = await onlySet(w.store, setId);
    let state = await snap(w.store);

    rejectedAs(await w.store.saveRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: state.revision, projectId: w.projectId, setId,
      expectedVersion: set.version, action: { kind: "edit", value: { ...set.value, body: thread("Manual text while running.") } },
    }, allowed), [...refusal]);
    rejectedAs(await w.store.acceptRepurposeOutputs({
      expectedAccountEpoch: 0, expectedRevision: state.revision, projectId: w.projectId, setId,
      expectedVersion: set.version, operationId: randomUUID(), duplicateIds: [],
    }, allowed), [...refusal]);
    expect(await attemptStatus(w.store, setId)).toBe("running");

    w.port.calls[0]!.resolve({ body: thread("First suggestion."), explanation: "First review." });
    await until(async () => (await attemptStatus(w.store, setId)) === "ready", "the first suggestion");
    set = await onlySet(w.store, setId);
    value(await w.store.saveRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, action: { kind: "edit", value: { ...set.value, body: thread("Saved edits.") } },
    }, allowed));
    set = await onlySet(w.store, setId);
    value(await w.store.retryRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, attemptId: set.assistance!.candidateId!, operationId: randomUUID(), confirmed: true,
    }, allowed));
    w.port.calls[1]!.resolve({ body: thread("Retry suggestion."), explanation: "Second review." });
    await until(async () => (await attemptStatus(w.store, setId, 1)) === "ready", "the retry suggestion");

    // An unresolved replacement blocks both editing and creating a draft.
    set = await onlySet(w.store, setId);
    state = await snap(w.store);
    expect(set.assistance!.pendingId).not.toBeNull();
    rejectedAs(await w.store.saveRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: state.revision, projectId: w.projectId, setId,
      expectedVersion: set.version, action: { kind: "edit", value: { ...set.value, body: thread("Blocked edit.") } },
    }, allowed), [...refusal]);
    rejectedAs(await w.store.acceptRepurposeOutputs({
      expectedAccountEpoch: 0, expectedRevision: state.revision, projectId: w.projectId, setId,
      expectedVersion: set.version, operationId: randomUUID(), duplicateIds: [],
    }, allowed), [...refusal]);
    expect((await snap(w.store)).pieces).toHaveLength(1);

    // Resolving the choice unblocks editing.
    value(await w.store.saveRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, action: { kind: "choose", attemptId: set.assistance!.pendingId!, useSuggestion: false },
    }, allowed));
    set = await onlySet(w.store, setId);
    value(await w.store.saveRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, action: { kind: "edit", value: { ...set.value, body: thread("Unblocked edit.") } },
    }, allowed));
    expect((await onlySet(w.store, setId)).value.body).toEqual(thread("Unblocked edit."));
    await w.store.dispose();
  });

  it("records a safe failure without a selectable candidate and still allows manual writing", async () => {
    const w = await work();
    const setId = value(await w.store.startRepurposeGeneration(startInput(w, fromSource(w.sourceId, w.sourceRevisionId), [wholeReport(w)]), allowed)).id!;
    w.port.calls[0]!.reject(new Error("AI_UNAVAILABLE"));
    await until(async () => (await attemptStatus(w.store, setId)) === "failed", "the failed attempt");

    let set = await onlySet(w.store, setId);
    const attempt = set.attempts![0]!;
    expect(attempt).toMatchObject({ status: "failed", failure: "unavailable", suggestion: null });
    expect(attempt.explanation.length).toBeLessThan(500);
    expect(attempt.explanation).not.toContain("AI_UNAVAILABLE");
    expect(attempt.explanation).not.toContain("openai");
    expect(set.assistance!.candidateId).toBeNull();
    expect(set.assistance!.pendingId).toBeNull();
    // The blank editor is untouched, so straight manual writing is still possible.
    expect(set.value.body).toEqual(blank("x"));

    value(await w.store.saveRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, action: { kind: "edit", value: { ...set.value, body: thread("Manual recovery after a failure.") } },
    }, allowed));
    set = await onlySet(w.store, setId);
    const accepted = value(await w.store.acceptRepurposeOutputs({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, operationId: randomUUID(), duplicateIds: [],
    }, allowed));
    const state = await snap(w.store);
    const piece = state.pieces.find(item => item.id === accepted.id)!;
    expect(piece.projectId).toBe(w.projectId);
    expect(state.pieceRevisions.find(item => item.id === piece.revisionId)!.body).toEqual(thread("Manual recovery after a failure."));
    expect((await onlySet(w.store, setId)).attempts![0]!.suggestion).toBeNull();
    await w.store.dispose();
  });

  it.each([
    ["AI_GROUNDING_UNCERTAIN", "grounding"],
    ["AI_TIMEOUT", "timeout"],
    ["AI_LIMIT_EXCEEDED", "limit"],
  ] as const)("stores the safe failure kind for %s as %s", async (error, failure) => {
    const w = await work();
    const setId = value(await w.store.startRepurposeGeneration(startInput(w, fromSource(w.sourceId, w.sourceRevisionId), [wholeReport(w)]), allowed)).id!;
    w.port.calls[0]!.reject(new Error(error));
    await until(async () => (await attemptStatus(w.store, setId)) === "failed", `the ${failure} attempt`);
    const set = await onlySet(w.store, setId);
    expect(set.attempts![0]).toMatchObject({ status: "failed", failure, suggestion: null });
    expect(set.assistance).toMatchObject({ candidateId: null, pendingId: null });
    await w.store.dispose();
  });

  it("stops the identified attempt and refuses a late completion", async () => {
    const w = await work();
    const setId = value(await w.store.startRepurposeGeneration(startInput(w, fromSource(w.sourceId, w.sourceRevisionId), [wholeReport(w)]), allowed)).id!;
    let set = await onlySet(w.store, setId);
    const stopped = value(await w.store.stopRepurposeGeneration({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, attemptId: set.attempts![0]!.id,
    }, allowed));
    expect(stopped.id).toBe(setId);
    await until(() => w.port.calls[0]!.settled, "the cancelled provider call");
    set = await onlySet(w.store, setId);
    expect(set.attempts![0]!.status).toBe("stopped");
    expect(set.attempts![0]!.suggestion).toBeNull();
    expect(set.assistance).toMatchObject({ candidateId: null, pendingId: null });
    expect(set.value.body).toEqual(blank("x"));
    expect(w.port.calls).toHaveLength(1);

    // A stopped row is still writable by hand, and the stop survives.
    value(await w.store.saveRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, action: { kind: "edit", value: { ...set.value, body: thread("Manual text after stop.") } },
    }, allowed));
    const after = await onlySet(w.store, setId);
    expect(after.attempts![0]!.status).toBe("stopped");
    expect(after.value.body).toEqual(thread("Manual text after stop."));
    await w.store.dispose();
  });

  it("replays acknowledged starts, ignores a changed payload, and admits one attempt per double click", async () => {
    const w = await work();
    const operationId = randomUUID();
    const input = startInput(w, fromSource(w.sourceId, w.sourceRevisionId), [wholeReport(w)], { operationId });
    const first = value(await w.store.startRepurposeGeneration(input, allowed)).id!;
    // A replay of the identical payload resolves to the same set, even when the
    // caller resubmits an older aggregate revision.
    const replay = value(await w.store.startRepurposeGeneration({ ...input, expectedRevision: 0 }, allowed)).id!;
    expect(replay).toBe(first);
    expect(sets(await snap(w.store))).toHaveLength(1);
    expect((await onlySet(w.store, first)).attempts).toHaveLength(1);
    expect(w.port.calls).toHaveLength(1);

    // The same operation UUID with a different payload is not a replay.
    rejectedAs(await w.store.startRepurposeGeneration({
      ...input, value: { ...input.value, treatment: "angle" }, expectedRevision: (await snap(w.store)).revision,
    }, allowed), ["CONFLICT"]);
    expect(sets(await snap(w.store))).toHaveLength(1);
    expect(w.port.calls).toHaveLength(1);

    // A double click admits one attempt and reports the same set.
    const doubleClick = startInput(w, fromSource(w.sourceId, w.sourceRevisionId), [wholeReport(w)], {
      operationId: randomUUID(), revision: (await snap(w.store)).revision,
    });
    const [one, two] = await Promise.all([
      w.store.startRepurposeGeneration(doubleClick, allowed),
      w.store.startRepurposeGeneration(doubleClick, allowed),
    ]);
    expect(value(one).id).toBe(value(two).id);
    expect(sets(await snap(w.store))).toHaveLength(2);
    expect((await onlySet(w.store, value(one).id!)).attempts).toHaveLength(1);
    expect(w.port.calls).toHaveLength(2);

    // Two different operations racing on one revision: exactly one commit wins.
    const revision = (await snap(w.store)).revision;
    const race = startInput(w, fromPiece(w.pieceId, w.pieceRevisionId), [wholeReport(w)], { revision });
    const [winner, loser] = await Promise.all([
      w.store.startRepurposeGeneration(race, allowed),
      w.store.startRepurposeGeneration({ ...race, operationId: randomUUID() }, allowed),
    ]);
    expect([winner, loser].filter(result => result.ok)).toHaveLength(1);
    expect(sets(await snap(w.store))).toHaveLength(3);
    expect(w.port.calls).toHaveLength(3);
    await w.store.dispose();
  });

  it("replays a retry once and keeps the original predecessor chain", async () => {
    const w = await work();
    const setId = value(await w.store.startRepurposeGeneration(startInput(w, fromSource(w.sourceId, w.sourceRevisionId), [wholeReport(w)]), allowed)).id!;
    w.port.calls[0]!.resolve({ body: thread("First suggestion."), explanation: "Review." });
    await until(async () => (await attemptStatus(w.store, setId)) === "ready", "the first suggestion");
    let set = await onlySet(w.store, setId);
    const attemptId = set.attempts![0]!.id;
    const request = {
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, attemptId, operationId: randomUUID(), confirmed: true as const,
    };
    expect(value(await w.store.retryRepurposeOutput(request, allowed)).id).toBe(setId);
    expect(value(await w.store.retryRepurposeOutput({ ...request, expectedRevision: 0 }, allowed)).id).toBe(setId);
    set = await onlySet(w.store, setId);
    expect(set.attempts).toHaveLength(2);
    expect(w.port.calls).toHaveLength(2);

    // Stopping the same row twice does not add work or move the set.
    const stop = {
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, attemptId: set.attempts![1]!.id,
    };
    const stopped = await w.store.stopRepurposeGeneration(stop, allowed);
    const again = await w.store.stopRepurposeGeneration({ ...stop, expectedRevision: (await snap(w.store)).revision }, allowed);
    if (stopped.ok) expect(stopped.value.id).toBe(setId);
    if (again.ok) expect(again.value.id).toBe(setId);
    expect((await onlySet(w.store, setId)).attempts).toHaveLength(2);
    expect(w.port.calls).toHaveLength(2);
    await w.store.dispose();
  });

  it("reopens an unresolved attempt after a restart instead of resuming it", async () => {
    const w = await work();
    let raw: string | null = null;
    const firstPort = provider();
    const live = await createStore(handleOf(() => raw, text => { raw = text; }), () => {}, services(firstPort));
    const projectId = value(await live.createProject({ expectedRevision: 0, name: "Restart" }, allowed)).id!;
    const sourceId = value(await live.saveSource({ expectedRevision: 1, sourceId: null, title: "Report", kind: "notes", text: w.sourceText, reference: "", tags: [] }, allowed)).id!;
    value(await live.linkSource({ expectedRevision: 2, projectId, sourceId, linked: true }, allowed));
    const started = await snap(live);
    const revisionId = started.sources.find(item => item.id === sourceId)!.revisionId!;
    const setId = value(await live.startRepurposeGeneration({
      expectedAccountEpoch: 0, expectedRevision: started.revision, projectId, operationId: randomUUID(),
      origin: fromSource(sourceId, revisionId), value: draft("Crash output", blank("linkedin")),
      evidence: [{ sourceId, revisionId, range: null }], includeBrief: false, includeBrand: false, confirmed: true,
    }, allowed)).id!;
    expect(await attemptStatus(live, setId)).toBe("running");
    expect(firstPort.calls).toHaveLength(1);
    // Simulate a crash: the running attempt is already durable when the process
    // disappears, so the next process must show it as unresolved.
    const secondPort = provider();
    const restarted = await createStore(handleOf(() => raw, text => { raw = text; }), () => {}, services(secondPort));
    const reopened = await onlySet(restarted, setId);
    expect(reopened.attempts![0]!.status).not.toBe("running");
    expect(["interrupted", "stopped", "failed"]).toContain(reopened.attempts![0]!.status);
    expect(reopened.assistance!.candidateId).toBeNull();
    expect(reopened.assistance!.pendingId).toBeNull();
    expect(secondPort.calls).toHaveLength(0);

    // The creator can write by hand and then request one explicit retry.
    value(await restarted.saveRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: (await snap(restarted)).revision, projectId, setId,
      expectedVersion: reopened.version, action: { kind: "edit", value: { ...reopened.value, body: linkedin("Manual text after a crash.") } },
    }, allowed));
    const afterEdit = await onlySet(restarted, setId);
    expect(value(await restarted.retryRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: (await snap(restarted)).revision, projectId, setId,
      expectedVersion: afterEdit.version, attemptId: afterEdit.attempts![0]!.id, operationId: randomUUID(), confirmed: true,
    }, allowed)).id).toBe(setId);
    const retried = await onlySet(restarted, setId);
    expect(retried.attempts).toHaveLength(2);
    expect(retried.attempts![1]!.status).toBe("running");
    expect(retried.value.body).toEqual(linkedin("Manual text after a crash."));
    await restarted.dispose();
    await live.dispose();
  });

  it("pins a publication older than its draft and stales only a current-draft origin", async () => {
    const w = await work();
    const recorded = w.pieceText;
    const publicationId = value(await w.store.recordPublication({
      expectedRevision: (await snap(w.store)).revision, pieceId: w.pieceId, revisionId: w.pieceRevisionId,
      publishedAt: "2026-11-20", reference: "", notes: "private note",
    }, allowed)).id!;
    value(await w.store.savePiece({ expectedRevision: (await snap(w.store)).revision, pieceId: w.pieceId, body: linkedin("39 of 80 participants returned for a second session.") }, allowed));
    const state = await snap(w.store);
    expect(state.pieces.find(piece => piece.id === w.pieceId)!.revisionId).not.toBe(w.pieceRevisionId);

    const setId = value(await w.store.startRepurposeGeneration(
      startInput(w, fromPublication(publicationId, w.pieceId, w.pieceRevisionId), [wholeReport(w)], { revision: state.revision }),
      allowed,
    )).id!;
    const set = await onlySet(w.store, setId);
    expect(set.origin).toEqual({ kind: "publication", publicationId, pieceId: w.pieceId, revisionId: w.pieceRevisionId, range: null });
    // The recorded body, not the newer draft, is the writing input.
    expect(s.repurposeOriginal(state, set.origin)!.segments).toEqual([recorded]);
    // A newer parent alone never stales a recorded publication.
    expect(s.repurposeStale(state, set)).toBe("");
    expect(w.port.calls[0]!.set.origin).toEqual(set.origin);
    expect(s.repurposeOriginal(w.port.calls[0]!.state, w.port.calls[0]!.set.origin)!.segments).toEqual([recorded]);
    const publication = state.publications.find(item => item.id === publicationId)!;
    expect(publication.body).toEqual(linkedin(recorded));
    expect(publication.revisionId).toBe(w.pieceRevisionId);

    w.port.calls[0]!.resolve({ body: thread("Published method."), explanation: "Review." });
    await until(async () => (await attemptStatus(w.store, setId)) === "ready", "the publication suggestion");
    const current = await snap(w.store);
    const currentRevisionId = current.pieces.find(piece => piece.id === w.pieceId)!.revisionId;
    const draftSetId = value(await w.store.startRepurposeGeneration(
      startInput(w, fromPiece(w.pieceId, currentRevisionId), [wholeReport(w)], { revision: current.revision }),
      allowed,
    )).id!;
    value(await w.store.savePiece({ expectedRevision: (await snap(w.store)).revision, pieceId: w.pieceId, body: linkedin("Draft moved on again.") }, allowed));
    const changed = await snap(w.store);
    const draftSet = sets(changed).find(item => item.id === draftSetId)!;
    expect(s.repurposeStale(changed, draftSet).length).toBeGreaterThan(0);
    // A stale basis cannot queue another attempt or be accepted.
    rejectedAs(await w.store.retryRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: changed.revision, projectId: w.projectId, setId: draftSetId,
      expectedVersion: draftSet.version, attemptId: draftSet.attempts![0]!.id, operationId: randomUUID(), confirmed: true,
    }, allowed), [...refusal]);
    rejectedAs(await w.store.acceptRepurposeOutputs({
      expectedAccountEpoch: 0, expectedRevision: changed.revision, projectId: w.projectId, setId: draftSetId,
      expectedVersion: draftSet.version, operationId: randomUUID(), duplicateIds: [],
    }, allowed), [...refusal]);
    expect(w.port.calls).toHaveLength(2);
    expect(changed.pieces).toHaveLength(1);
    await w.store.dispose();
  });

  it("accepts the assisted output once, keeps the suggestion, and replays the same receipt", async () => {
    const w = await work();
    const setId = value(await w.store.startRepurposeGeneration(startInput(w, fromSource(w.sourceId, w.sourceRevisionId), [wholeReport(w)]), allowed)).id!;
    const suggestion = {
      body: thread("Setup: the team tested a reminder.", "Open question: why participants returned."),
      explanation: "Uses only the selected report.",
    };
    w.port.calls[0]!.resolve(suggestion);
    await until(async () => (await attemptStatus(w.store, setId)) === "ready", "the reviewed suggestion");
    let set = await onlySet(w.store, setId);
    const acceptedText = thread("Accepted edit: the team tested a reminder.", "Accepted edit: 41 of 80 returned.");
    value(await w.store.saveRepurposeOutput({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, action: { kind: "edit", value: { ...set.value, name: "Method thread", body: acceptedText } },
    }, allowed));
    set = await onlySet(w.store, setId);
    const operationId = randomUUID();
    const accepted = value(await w.store.acceptRepurposeOutputs({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, operationId, duplicateIds: [],
    }, allowed));
    const state = await snap(w.store);
    const created = state.pieces.find(piece => piece.id === accepted.id)!;
    const revision = state.pieceRevisions.find(item => item.id === created.revisionId)!;
    expect(created.name).toBe("Method thread");
    expect(revision.body).toEqual(acceptedText);
    const afterAccept = await onlySet(w.store, setId);
    expect(afterAccept.receipt).toEqual({ operationId, pieceId: created.id, revisionId: created.revisionId, duplicateIds: [], version: set.version });
    // The provider suggestion and the accepted revision stay separate, and the new
    // draft inherits no approval or publication.
    expect(afterAccept.attempts![0]!.suggestion).toEqual(suggestion.body);
    expect(afterAccept.value.body).toEqual(acceptedText);
    expect(afterAccept.dismissed).toBe(false);
    expect(revision.context).toEqual(afterAccept.context);
    expect(state.publications).toHaveLength(0);
    expect(state.approvals).toHaveLength(0);

    // A replay with the lost acknowledgement returns the recorded mapping, even
    // after the child was edited again.
    value(await w.store.savePiece({ expectedRevision: (await snap(w.store)).revision, pieceId: created.id, body: thread("Child edited after acceptance.") }, allowed));
    expect(value(await w.store.acceptRepurposeOutputs({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, operationId, duplicateIds: [],
    }, allowed)).id).toBe(created.id);
    expect((await snap(w.store)).pieces).toHaveLength(2);
    // A changed payload under the same UUID is not a replay.
    rejectedAs(await w.store.acceptRepurposeOutputs({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: set.version, operationId, duplicateIds: [revision.id],
    }, allowed), [...refusal]);
    // A second acceptance of the same row can only reveal the existing mapping.
    rejectedAs(await w.store.acceptRepurposeOutputs({
      expectedAccountEpoch: 0, expectedRevision: (await snap(w.store)).revision, projectId: w.projectId, setId,
      expectedVersion: afterAccept.version, operationId: randomUUID(), duplicateIds: [],
    }, allowed), [...refusal]);
    expect((await snap(w.store)).pieces).toHaveLength(2);
    expect((await snap(w.store)).pieceRevisions.filter(item => item.pieceId === created.id)).toHaveLength(2);
    expect(w.port.calls).toHaveLength(1);
    await w.store.dispose();
  });
});

describe("E15-B account and provider races", () => {
  async function clients() {
    const w = await work();
    let remote = await snap(w.store);
    await w.store.dispose();
    let epoch = 0;
    let signedIn = true;
    const writes = vi.fn();
    const device = vi.fn();
    const open = async () => {
      const port = provider();
      const svc: ContentServices = {
        ...services(port),
        repurposeAccountEnabled: true,
        getAccount: () => ({ epoch, mode: signedIn ? "account" : "signedOut", configured: true, aiAvailable: true, email: "" }),
        loadWorkspace: async () => ({ ok: true, value: structuredClone(remote) }),
        saveWorkspace: async (next, revision) => {
          if (remote.revision !== revision) return { ok: false, error: { code: "CONFLICT", message: "Changed", requestId: "test" } };
          writes(epoch);
          remote = structuredClone(next);
          return { ok: true, value: null };
        },
      };
      const store = await createStore(handleOf(() => null, device), () => {}, svc);
      return { store, port, svc };
    };
    const input = startInput(w, fromSource(w.sourceId, w.sourceRevisionId), [wholeReport(w)]);
    return { open, input, writes, device, remote: () => remote,
      change: (active: boolean) => { epoch++; signedIn = active; remote = { ...remote, repurposeSets: [] }; } };
  }

  it.each([true, false])("respects another client stopping an attempt (refresh before completion = %s)", async refresh => {
    const c = await clients();
    const a = await c.open();
    a.svc.repurposeAccountEnabled = false;
    rejectedAs(await a.store.startRepurposeGeneration(c.input, allowed), ["FORBIDDEN"]);
    expect(a.port.calls).toHaveLength(0);
    a.svc.repurposeAccountEnabled = true;
    const setId = value(await a.store.startRepurposeGeneration(c.input, allowed)).id!;
    const b = await c.open();
    const row = await onlySet(b.store, setId);
    expect(b.port.calls).toHaveLength(0);
    value(await b.store.stopRepurposeGeneration({
      projectId: row.projectId, setId, expectedVersion: row.version, attemptId: row.attempts![0]!.id,
      expectedRevision: c.remote().revision, expectedAccountEpoch: 0,
    }, allowed));
    if (refresh) {
      await snap(a.store);
      expect(a.port.calls[0]!.signal.aborted).toBe(true);
    }
    a.port.calls[0]!.resolve({ body: thread("Late"), explanation: "Late result" });
    await new Promise(resolve => setImmediate(resolve));
    expect((await onlySet(a.store, setId)).attempts?.[0]).toMatchObject({ status: "stopped", suggestion: null });
    expect(c.writes).toHaveBeenCalledTimes(2);
    expect(c.device).not.toHaveBeenCalled();
    await b.store.dispose();
    await a.store.dispose();
  });

  it.each([true, false])("drops a completion after an epoch change (signed in = %s)", async active => {
    const c = await clients();
    const a = await c.open();
    value(await a.store.startRepurposeGeneration(c.input, allowed));
    c.change(active);
    a.port.calls[0]!.resolve({ body: thread("Account A"), explanation: "Private" });
    await new Promise(resolve => setImmediate(resolve));
    expect(a.port.calls[0]!.signal.aborted).toBe(true);
    expect(c.remote().repurposeSets).toEqual([]);
    expect(c.writes).toHaveBeenCalledTimes(1);
    expect(c.device).not.toHaveBeenCalled();
    rejectedAs(await a.store.startRepurposeGeneration(c.input, allowed), ["CONFLICT", "FORBIDDEN"]);
    await a.store.dispose();
  });

  it("interrupts only the closing client's unfinished generation", async () => {
    const c = await clients();
    const a = await c.open();
    value(await a.store.startRepurposeGeneration(c.input, allowed));
    const b = await c.open();
    value(await b.store.startRepurposeGeneration({ ...c.input, operationId: randomUUID(), expectedRevision: c.remote().revision }, allowed));
    await a.store.dispose();
    expect(c.remote().repurposeSets?.map(row => row.attempts?.[0]?.status)).toEqual(["interrupted", "running"]);
    await b.store.dispose();
    expect(c.remote().repurposeSets?.map(row => row.attempts?.[0]?.status)).toEqual(["interrupted", "interrupted"]);
    expect(c.device).not.toHaveBeenCalled();
  });
});

it.each([true, false])("only included brand changes stale a result (includeBrand = %s)", async includeBrand => {
  const w = await work();
  const input = startInput(w, fromSource(w.sourceId, w.sourceRevisionId), [wholeReport(w)], { includeBrand });
  const setId = value(await w.store.startRepurposeGeneration(input, allowed)).id!;
  const before = await snap(w.store);
  value(await w.store.saveBrand({ expectedRevision: before.revision, value: { ...before.brand, name: "Changed brand" } }, allowed));
  w.port.calls[0]!.resolve({ body: thread("Question?"), explanation: "Editorial question" });
  await until(async () => (await attemptStatus(w.store, setId)) !== "running", "terminal attempt");
  const row = await onlySet(w.store, setId);
  expect(row.attempts?.[0]?.status).toBe(includeBrand ? "stale" : "ready");
  expect(row.attempts?.[0]?.suggestion).toEqual(includeBrand ? null : thread("Question?"));
  await w.store.dispose();
});

it.each([true, false])("reserves the terminal state and refuses oversized suggestions (active import = %s)", async importing => {
  const w = await work();
  if (importing) {
    const result = value(await w.store.beginImport({ expectedRevision: w.revision, importId: randomUUID(),
      projectId: null, title: "Upload", filename: "notes.txt", format: "txt", byteLength: 10 }, allowed));
    w.revision = result.revision;
  }
  const workspace = await snap(w.store);
  const other = workspace.sourceRevisions.find(r => r.sourceId === w.otherSourceId)!;
  const limit = 4 * 1024 * 1024 - (importing ? 640 * 1024 + 16 : 0);
  const size = () => Buffer.byteLength(JSON.stringify({ ok: true, value: workspace }));
  while (size() < limit - 53000) workspace.sourceRevisions.push({ ...other, id: randomUUID(), text: "s".repeat(48000) });
  other.text += "a".repeat(limit - 6000 - size());
  const port = provider();
  let raw = JSON.stringify(workspace);
  const store = await createStore(handleOf(() => raw, text => { raw = text; }), () => {}, services(port));
  const input = startInput(w, fromPiece(w.pieceId, w.pieceRevisionId), [wholeReport(w)]);
  const { id } = value(await store.startRepurposeGeneration(input, allowed));
  port.calls[0]!.resolve({ body: thread("A short question?"), explanation: "s".repeat(48000) });
  await until(async () => await attemptStatus(store, id!) === "failed", "safe failure at capacity");
  const row = await onlySet(store, id!);
  expect(row.attempts?.[0]).toMatchObject({ failure: "limit", suggestion: null, explanation: "" });
  expect((await snap(store)).pieceRevisions).toEqual(workspace.pieceRevisions);
  expect(Buffer.byteLength(raw)).toBeLessThan(limit);
}, 30000);

it.each(["brief", "excluded source", "unlink", "parent", "included brand"])(
  "blocks changed %s during generation and after review without losing the earlier suggestion", async change => {
    const w = await work();
    const request = startInput(w, fromPiece(w.pieceId, w.pieceRevisionId), [wholeReport(w)], { includeBrand: true });
    const first = value(await w.store.startRepurposeGeneration(request, allowed)).id!;
    w.port.calls[0]!.resolve({ body: thread("What was the method?"), explanation: "A question." });
    await until(async () => await attemptStatus(w.store, first) === "ready", "first review");
    const ready = await onlySet(w.store, first);
    const second = value(await w.store.startRepurposeGeneration({
      ...request, operationId: randomUUID(), expectedRevision: (await snap(w.store)).revision,
    }, allowed)).id!;
    const state = await snap(w.store);
    const expectedRevision = state.revision;
    const projectId = w.projectId;
    if (change === "brief") {
      const brief = state.briefs.find(b => b.projectId === projectId)!;
      value(await w.store.saveBrief({ expectedRevision, projectId, value: { ...brief.value, takeaway: "Changed" } }, allowed));
    } else if (change === "excluded source") {
      value(await w.store.saveSource({ expectedRevision, sourceId: w.extraSourceId, title: "Revised", kind: "notes",
        text: "A new experiment.", reference: "", tags: [] }, allowed));
    } else if (change === "unlink") {
      value(await w.store.linkSource({ expectedRevision, projectId, sourceId: w.sourceId, linked: false }, allowed));
    } else if (change === "parent") {
      value(await w.store.savePiece({ expectedRevision, pieceId: w.pieceId, body: linkedin("Later text") }, allowed));
    } else {
      value(await w.store.saveBrand({ expectedRevision, value: { ...state.brand, name: "Revised voice" } }, allowed));
    }
    expect(w.port.calls[1]!.signal.aborted).toBe(true);
    await until(async () => await attemptStatus(w.store, second) === "stale", "basis change");
    const current = await snap(w.store);
    expect(s.repurposeStale(current, ready)).not.toBe("");
    expect((await onlySet(w.store, second)).attempts![0]!.suggestion).toBeNull();
    expect((await onlySet(w.store, first)).attempts).toEqual(ready.attempts);
    rejectedAs(await w.store.acceptRepurposeOutputs({
      expectedAccountEpoch: 0, expectedRevision: current.revision, projectId, setId: first,
      expectedVersion: ready.version, operationId: randomUUID(), duplicateIds: [],
    }, allowed), ["CONFLICT"]);
    expect((await snap(w.store)).pieces).toHaveLength(1);
    await w.store.dispose();
  },
);
