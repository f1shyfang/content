import { afterEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
vi.mock("../../../src/electron-main/startup/delivery", () => ({
  deliverApprovedText: async () => true,
}));
import { resourceHandleBrand } from "../../../src/electron-main/persistence/types";
import type { ResourceHandle } from "../../../src/electron-main/persistence/public";
import type { Result } from "../../../src/shared/types/ipc";
import type { CommandContext } from "../../../src/electron-main/ipc/public";
import * as s from "../../../src/shared/schemas/content";
import type { ContentServices } from "../../../src/electron-main/features/content/services";
import { createServices as createServicesInternal } from "../../../src/electron-main/features/content/services";
import { createAccount } from "../../../src/electron-main/features/content/account";
import { validWritingMemory } from "../../../src/electron-main/features/content/writing-memory";
import { createStore } from "../../../src/electron-main/features/content/store";

// E16-B pattern discovery, exercised through the real Content owner and the
// frozen shared schemas: local comparison (WM09, WM10), the optional provider
// analysis with its limits, cancellation and revocation (WM11), and the exact
// outbound payload at the provider boundary.
//
// The provider port is `analyzeWriting(excerpts, signal)`. It returns untrusted
// data shaped `{findings:[{category,instruction,references:[{label,start,end}]}]}`
// where each reference is a half-open UTF-16 span inside one supplied excerpt.

type Analyze = (excerpts: s.PatternExcerpt[], signal: AbortSignal) => Promise<unknown>;
type Services = ContentServices & { analyzeWriting: Analyze };
type Store = Awaited<ReturnType<typeof createStore>>;
type Workspace = s.Workspace;
type SaveInput = Parameters<Store["saveWritingPreference"]>[0];
type StartInput = Parameters<Store["startAssistance"]>[0];

const first: CommandContext = { windowId: 1, isAuthorized: () => true };
const second: CommandContext = { windowId: 2, isAuthorized: () => true };
const code = <T>(result: Result<T>) => (result.ok ? "OK" : result.error.code);
const value = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// A refusal must be safe and must never be an admitted success. Where the
// frozen contract leaves the exact safe code open the set is bounded rather
// than asserted loosely: only these codes can mean "nothing was admitted".
function refused(result: Result<unknown>, codes: string[]) {
  expect(result.ok, `expected one of ${codes.join("/")}`).toBe(false);
  if (!result.ok) expect(codes).toContain(result.error.code);
}

async function waitFor(predicate: () => boolean, name: string) {
  for (let attempt = 0; attempt < 400; attempt++) {
    if (predicate()) return;
    await tick();
  }
  throw new Error(`timed out waiting for ${name}`);
}

const phrase = "Here's the thing.";
const trial = "Our trial lasted six weeks.";
const interviews = "We interviewed eight customers.";
const statisticBefore = "Revenue grew 40% in the pilot.";
const statisticAfter = "Revenue grew 4% in the pilot.";
const quoteBefore = '"We were thrilled," said Ada.';
const quoteAfter = "Ada said the team was pleased.";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((accept) => {
    resolve = accept;
  });
  return { promise, resolve };
}

function fixture() {
  let raw: string | null = null;
  let epoch = 0;
  const changes: s.Change[] = [];
  const generated: s.Request[] = [];
  const analyzed: s.PatternExcerpt[][] = [];
  const signals: AbortSignal[] = [];
  let analyze: Analyze = async () => ({ findings: [] });
  const handle: ResourceHandle<"content.workspace"> = {
    [resourceHandleBrand]: { resource: "content.workspace", invariant: (v) => v },
    read: async () => raw,
    replace: async (text) => {
      raw = text;
    },
  };
  const services: Services = {
    getAccount: () => ({
      epoch,
      configured: false,
      mode: "device" as const,
      email: "",
      aiAvailable: true,
    }),
    signIn: async () => ({ ok: true as const, value: { status: "signedIn" } }),
    signUp: async () => ({ ok: true as const, value: { status: "checkEmail" } }),
    signOut: async () => ({ ok: true as const, value: { status: "signedOut" } }),
    recoverAccount: async () => ({ ok: true as const, value: { status: "checkEmail" } }),
    loadWorkspace: async () => ({ ok: true as const, value: null }),
    saveWorkspace: async () => ({ ok: true as const, value: null }),
    generate: async (request: s.Request) => {
      generated.push(request);
      const change = changes.shift();
      if (!change) throw new Error("AI_UNAVAILABLE");
      return { change, explanation: "Synthetic fixture proposal." };
    },
    analyzeWriting: async (excerpts: s.PatternExcerpt[], signal: AbortSignal) => {
      analyzed.push(excerpts.map((item) => ({ ...item })));
      signals.push(signal);
      return analyze(excerpts, signal);
    },
    dispose: () => {},
  };
  return {
    handle,
    services,
    bytes: () => raw,
    generated,
    analyzed,
    signals,
    seed: (workspace: unknown) => {
      raw = JSON.stringify(workspace);
    },
    setEpoch: (next: number) => {
      epoch = next;
    },
    queue: (change: s.Change) => changes.push(change),
    useAnalyze: (next: Analyze) => {
      analyze = next;
    },
  };
}
type Fixture = ReturnType<typeof fixture>;

const snap = async (store: Store): Promise<Workspace> =>
  value(await store.readWorkspace(null, first));

async function project(store: Store, name = "Patterns"): Promise<string> {
  const w = await snap(store);
  return value(await store.createProject({ expectedRevision: w.revision, name }, first)).id!;
}

async function draft(
  store: Store,
  projectId: string,
  name: string,
  segments: string[],
  channel: "linkedin" | "x" = "linkedin",
): Promise<{ pieceId: string; revisionId: string }> {
  let w = await snap(store);
  const pieceId = value(
    await store.createPiece({ expectedRevision: w.revision, projectId, name, channel }, first),
  ).id!;
  w = await snap(store);
  const revisionId = value(
    await store.savePiece(
      { expectedRevision: w.revision, pieceId, body: { channel, segments } },
      first,
    ),
  ).id!;
  return { pieceId, revisionId };
}

async function approve(
  store: Store,
  projectId: string,
  name: string,
  segments: string[],
  channel: "linkedin" | "x" = "linkedin",
): Promise<{ pieceId: string; revisionId: string; approvalId: string }> {
  const piece = await draft(store, projectId, name, segments, channel);
  let w = await snap(store);
  value(
    await store.saveReview(
      {
        expectedRevision: w.revision,
        pieceId: piece.pieceId,
        checks: {
          accuracy: true,
          support: true,
          clarity: true,
          voice: true,
          takeaway: true,
          action: true,
          format: true,
        },
        questions: [],
        notes: "Synthetic approval.",
      },
      first,
    ),
  );
  w = await snap(store);
  value(await store.approvePiece({ expectedRevision: w.revision, pieceId: piece.pieceId }, first));
  const approval = (await snap(store)).approvals.find((item) => item.pieceId === piece.pieceId);
  if (!approval) throw new Error("approval missing");
  return { ...piece, approvalId: approval.id };
}

async function start(
  store: Store,
  projectId: string,
  inputs: Partial<StartInput> & { pieceId?: string | null } = {},
) {
  const w = await snap(store);
  const body: StartInput = {
    expectedAccountEpoch: 0,
    expectedRevision: w.revision,
    projectId,
    sourceIds: [],
    includeBrief: false,
    includeBrand: false,
    purpose: "revise",
    prompt: "Tighten the opening.",
    channel: "linkedin",
    selection: null,
    pieceId: null,
    ...inputs,
  };
  return value(await store.startAssistance(body, first));
}

async function settleProposal(store: Store) {
  let w = await snap(store);
  for (let attempt = 0; attempt < 400; attempt++) {
    const open = w.proposals.filter((item) => item.status === "open");
    if (open.length) return { state: w, proposal: open.at(-1)! };
    await tick();
    w = await snap(store);
  }
  throw new Error("proposal did not complete");
}

async function accept(store: Store, proposalId: string, editedChange: s.Change) {
  const w = await snap(store);
  value(
    await store.applyProposal(
      { expectedRevision: w.revision, expectedAccountEpoch: 0, proposalId, editedChange },
      first,
    ),
  );
}

// A whole-body rewrite proposal, applied, so it is an eligible edit example.
async function rewrite(
  store: Store,
  f: Fixture,
  projectId: string,
  name: string,
  before: string[],
  after: string[],
  channel: "linkedin" | "x" = "linkedin",
): Promise<{ pieceId: string; revisionId: string; proposalId: string }> {
  const piece = await draft(store, projectId, name, ["Original draft before the assistant."], channel);
  f.queue({ kind: "piece", body: { channel, segments: before } });
  await start(store, projectId, { pieceId: piece.pieceId, channel });
  const { proposal } = await settleProposal(store);
  await accept(store, proposal.id, {kind: "piece", body: {channel, segments: after}});
  const row = (await snap(store)).pieces.find((item) => item.id === piece.pieceId)!;
  return { pieceId: piece.pieceId, revisionId: row.revisionId, proposalId: proposal.id };
}

// A selected-text proposal, narrowed to the exact affected span.
async function replace(
  store: Store,
  f: Fixture,
  projectId: string,
  name: string,
  before: string,
  after: string,
): Promise<{ pieceId: string; proposalId: string }> {
  const piece = await draft(store, projectId, name, [before]);
  const end = before.indexOf(".") + 1;
  const selected = before.slice(0, end);
  f.queue({ kind: "replaceText", segment: 0, start: 0, end, before: selected, after: "The proposed opening." });
  await start(store, projectId, {
    pieceId: piece.pieceId,
    prompt: "Tighten this sentence.",
    selection: { segment: 0, start: 0, end, text: selected },
  });
  const { proposal } = await settleProposal(store);
  await accept(store, proposal.id, {kind: "replaceText", segment: 0, start: 0, end, before: selected, after});
  return { pieceId: piece.pieceId, proposalId: proposal.id };
}

const examples = async (
  store: Store,
  projectId: string,
  channel: "linkedin" | "x" = "linkedin",
) =>
  value(await store.listWritingExamples({ expectedAccountEpoch: 0, projectId, channel }, first));

const identify = (option: s.PatternOption): s.PatternSelection["examples"][number] => ({
  pieceId: option.pieceId,
  revisionId: option.revisionId,
  proposalId: option.proposalId,
  approvalId: option.approvalId,
  exclusions: [],
});

async function find(
  store: Store,
  projectId: string,
  options: s.PatternOption[],
  channel: "linkedin" | "x" = "linkedin",
) {
  const w = await snap(store);
  return store.findWritingPatterns(
    {
      expectedAccountEpoch: 0,
      projectId,
      expectedRevision: w.revision,
      channel,
      confirmed: true,
      analysisId: randomUUID(),
      examples: options.map(identify),
    },
    first,
  );
}

async function settleAnalysis(
  store: Store,
  projectId: string,
  analysisId: string,
): Promise<s.WritingAnalysis> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const result = await store.getWritingAnalysis(
      { expectedAccountEpoch: 0, projectId, analysisId },
      first,
    );
    if (!result.ok) throw new Error(result.error.code);
    const parsed = s.writingAnalysis.parse(result.value);
    if (parsed.status !== "pending") return parsed;
    await tick();
  }
  throw new Error("analysis did not settle");
}

async function save(store: Store, input: Partial<SaveInput> & { projectId: string; instruction: string }) {
  const w = await snap(store);
  const body = {
    expectedAccountEpoch: 0,
    expectedRevision: w.revision,
    category: "opening",
    scope: "linkedin",
    existing: null,
    ...input,
  } satisfies SaveInput;
  return store.saveWritingPreference(body, first);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("E16-B selectable writing examples", () => {
  it("offers approved writing with no proposed side and exact accepted segments", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await project(store);
    const launch = await approve(store, projectId, "Launch", ["We shipped the pilot on Monday."]);
    const hiring = await approve(store, projectId, "Hiring", ["We hired two editors."]);

    const options = s.writingExamples.parse(await examples(store, projectId));
    expect(options.map((item) => item.pieceId).sort()).toEqual(
      [launch.pieceId, hiring.pieceId].sort(),
    );
    expect(options.find((item) => item.pieceId === launch.pieceId)).toMatchObject({
      revisionId: launch.revisionId,
      approvalId: launch.approvalId,
      proposalId: null,
      name: "Launch",
      before: null,
      after: ["We shipped the pilot on Monday."],
    });
  });

  it("shows an edit as proposed then accepted segments and a selected edit as only its affected span", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await project(store);
    const whole = await rewrite(store, f, projectId, "Whole", [`${phrase} ${trial}`], [trial]);
    const span = await replace(
      store,
      f,
      projectId,
      "Span",
      "The launch was smooth. Ask us anything.",
      "The launch went smoothly.",
    );

    const options = await examples(store, projectId);
    expect(options.find((item) => item.pieceId === whole.pieceId)).toMatchObject({
      revisionId: whole.revisionId,
      proposalId: whole.proposalId,
      approvalId: null,
      before: [`${phrase} ${trial}`],
      after: [trial],
    });
    const narrowed = options.find((item) => item.pieceId === span.pieceId)!;
    expect(narrowed.before).toEqual(["The proposed opening."]);
    expect(narrowed.after).toEqual(["The launch went smoothly."]);
    expect(narrowed.before).toHaveLength(1);
    expect(narrowed.after).toHaveLength(1);
  });

  it("lists one project's eligible pieces only and never a stale approval or a dismissed suggestion", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await project(store);
    const other = await project(store, "Other project");
    const kept = await approve(store, projectId, "Kept", [trial]);
    const stale = await approve(store, projectId, "Stale", ["We shipped on Monday."]);
    value(
      await store.savePiece(
        {
          expectedRevision: (await snap(store)).revision,
          pieceId: stale.pieceId,
          body: { channel: "linkedin", segments: ["We shipped on Tuesday instead."] },
        },
        first,
      ),
    );
    await approve(store, other, "Elsewhere", ["Other project writing."]);

    const dismissed = await draft(store, projectId, "Dismissed", ["Our first sentence."]);
    f.queue({ kind: "piece", body: { channel: "linkedin", segments: ["Our changed sentence."] } });
    await start(store, projectId, { pieceId: dismissed.pieceId, prompt: "Rewrite it." });
    const { proposal } = await settleProposal(store);
    value(
      await store.dismissProposal(
        { expectedRevision: (await snap(store)).revision, proposalId: proposal.id },
        first,
      ),
    );

    const options = await examples(store, projectId);
    const offered = options.map((item) => item.pieceId);
    expect(offered).toContain(kept.pieceId);
    expect(offered).not.toContain(stale.pieceId);
    expect(offered).not.toContain(dismissed.pieceId);
    expect(options.some((item) => item.proposalId === proposal.id)).toBe(false);
    expect(options.every((item) => item.after.length >= 1 && item.after.every((text) => text.trim()))).toBe(true);
    const w = await snap(store);
    for (const option of options) {
      expect(w.pieces.some((item) => item.id === option.pieceId && item.projectId === projectId)).toBe(true);
    }
    const elsewhere = await examples(store, other);
    expect(elsewhere.some((item) => item.pieceId === kept.pieceId)).toBe(false);
  });
});

describe("E16-B local comparison", () => {
  async function localFixture() {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await project(store);
    const supportA = await rewrite(store, f, projectId, "Trial", [`${phrase} ${trial}`], [trial]);
    const supportB = await rewrite(
      store,
      f,
      projectId,
      "Interviews",
      [`${phrase} ${interviews}`],
      [interviews],
    );
    const contrary = await rewrite(
      store,
      f,
      projectId,
      "Contrary",
      [`${phrase} We launched on Monday.`],
      [`${phrase} We shipped on Monday.`],
    );
    const statistic = await rewrite(store, f, projectId, "Statistic", [statisticBefore], [statisticAfter]);
    const quote = await rewrite(store, f, projectId, "Quote", [quoteBefore], [quoteAfter]);
    const options = await examples(store, projectId);
    const pick = (pieceId: string) => options.find((item) => item.pieceId === pieceId)!;
    return { f, store, projectId, supportA, supportB, contrary, statistic, quote, options, pick };
  }

  it("WM09 counts each supporting piece once and reports a contrary case and the selected total", async () => {
    const fx = await localFixture();
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const before = await snap(fx.store);
    const result = await find(fx.store, fx.projectId, [
      fx.pick(fx.supportA.pieceId),
      fx.pick(fx.supportB.pieceId),
      fx.pick(fx.contrary.pieceId),
    ]);
    const patterns = s.writingPatterns.parse(value(result));
    const after = await snap(fx.store);

    // Local analysis is a read: no workspace mutation and no provider contact.
    expect(after.revision).toBe(before.revision);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(fx.f.analyzed).toHaveLength(0);

    const opening = patterns.findings.find((item) => item.category === "opening");
    expect(opening, "a repeated removed opening must be reported").toBeDefined();
    expect(opening!.support).toHaveLength(2);
    expect(opening!.support.map((item) => item.pieceId).sort()).toEqual(
      [fx.supportA.pieceId, fx.supportB.pieceId].sort(),
    );
    for (const evidence of opening!.support) {
      expect(evidence.before).toContain(phrase);
      expect(evidence.after).not.toContain(phrase);
    }
    expect(opening!.contrary ?? []).toHaveLength(1);
    expect(opening!.contrary![0]!.pieceId).toBe(fx.contrary.pieceId);
    expect(opening!.contrary![0]!.before).toContain(phrase);
    expect(opening!.contrary![0]!.after).toContain(phrase);
    expect(opening!.instruction.length).toBeGreaterThan(0);
    expect(opening!.instruction.length).toBeLessThanOrEqual(240);

    // Nothing activates on analysis and a read stores no example.
    expect(after.writingPreferences ?? []).toHaveLength(0);
  });

  it("WM09 skips an ambiguous legacy application instead of inventing an example", async () => {
    const fx = await localFixture();
    const raw = s.workspace.parse(JSON.parse(fx.f.bytes()!));
    const legacy = raw.proposals.find((item) => item.id === fx.supportA.proposalId)!;
    // A legacy application predates `resultingRevisionId`, so its accepted
    // wording cannot be proven and the pair must stay ineligible.
    delete (legacy as { resultingRevisionId?: string }).resultingRevisionId;

    const reopened = fixture();
    reopened.seed(raw);
    const store = await createStore(reopened.handle, () => {}, reopened.services);
    const options = await examples(store, fx.projectId);
    expect(options.some((item) => item.proposalId === fx.supportA.proposalId)).toBe(false);
    expect(options.some((item) => item.pieceId === fx.supportA.pieceId)).toBe(false);
    expect(options.some((item) => item.pieceId === fx.supportB.pieceId)).toBe(true);

    const synthetic: s.PatternOption = {
      pieceId: fx.supportA.pieceId,
      revisionId: fx.supportA.revisionId,
      proposalId: fx.supportA.proposalId,
      approvalId: null,
      name: "Legacy",
      createdAt: "1970-01-01T00:00:00.000Z",
      before: null,
      after: [trial],
    };
    refused(
      await find(store, fx.projectId, [synthetic, options.find((item) => item.pieceId === fx.supportB.pieceId)!]),
      ["INVALID_INPUT", "CONFLICT"],
    );
    // Manual entry stays available after a refused selection.
    expect(code(await save(store, { projectId: fx.projectId, instruction: trial }))).toBe("OK");
  });

  it("WM10 ignores corrected figures, quotes and rejected suggestions while reporting a stylistic repeat", async () => {
    const fx = await localFixture();
    const result = await find(fx.store, fx.projectId, [
      fx.pick(fx.supportA.pieceId),
      fx.pick(fx.supportB.pieceId),
      fx.pick(fx.contrary.pieceId),
      fx.pick(fx.statistic.pieceId),
      fx.pick(fx.quote.pieceId),
    ]);
    const patterns = s.writingPatterns.parse(value(result));

    for (const finding of patterns.findings) {
      expect(finding.support.length).toBeGreaterThanOrEqual(2);
      expect(new Set(finding.support.map((item) => item.pieceId)).size).toBe(
        finding.support.length,
      );
      expect(finding.support.map((item) => item.pieceId)).not.toContain(fx.statistic.pieceId);
      expect(finding.support.map((item) => item.pieceId)).not.toContain(fx.quote.pieceId);
      expect(finding.instruction).not.toMatch(/40%|4%|thrilled/);
    }
    expect(patterns.findings.some((item) => item.category === "opening")).toBe(true);
    expect(patterns.findings.length).toBeLessThanOrEqual(5);
    expect((await snap(fx.store)).writingPreferences ?? []).toHaveLength(0);
  });

  it("returns the exact outgoing excerpts and a null AI blocker for an admissible selection", async () => {
    const fx = await localFixture();
    const result = await find(fx.store, fx.projectId, [
      fx.pick(fx.supportA.pieceId),
      fx.pick(fx.supportB.pieceId),
    ]);
    const patterns = s.writingPatterns.parse(value(result));
    expect(patterns.aiBlocked).toBeNull();
    const texts = patterns.excerpts.map((item) => item.text);
    expect(texts).toContain(`${phrase} ${trial}`);
    expect(texts).toContain(trial);
    expect(texts).toContain(`${phrase} ${interviews}`);
    expect(texts).toContain(interviews);
    // Labels are opaque per-analysis identifiers, never stored identities.
    const w = await snap(fx.store);
    const identities = new Set([
      fx.projectId,
      ...w.pieces.map((item) => item.id),
      ...w.pieceRevisions.map((item) => item.id),
    ]);
    for (const excerpt of patterns.excerpts) {
      expect(s.id.safeParse(excerpt.label).success).toBe(true);
      expect(identities.has(excerpt.label)).toBe(false);
    }
  });

  it("blocks the optional analysis before any contact when the excerpts exceed the size bound", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await project(store);
    // Ten approved pieces of the largest permitted LinkedIn segment size put
    // the outgoing excerpt text beyond the 24 KiB analysis bound.
    for (let index = 0; index < 10; index++) {
      const text = `Synthetic pattern ${index} `.repeat(160).slice(0, 3000);
      await approve(store, projectId, `Long ${index}`, [text]);
    }
    const options = await examples(store, projectId);
    const patterns = s.writingPatterns.parse(
      value(await find(store, projectId, options)),
    );
    expect(patterns.aiBlocked).toBe("limit");
    expect(f.analyzed).toHaveLength(0);
  });

  it("omits a creator-excluded passage from the excerpts that would leave the device", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await project(store);
    const body = "Our pilot ran for six weeks. A colleague wrote the closing line.";
    await approve(store, projectId, "Mixed", [body]);
    await approve(store, projectId, "Second", [interviews]);
    const options = await examples(store, projectId);
    const mixed = options.find((item) => item.after[0]?.includes("Our pilot ran"))!;
    const other = options.find((item) => item.after[0] === interviews)!;
    expect(mixed, "the mixed piece must be selectable").toBeDefined();
    const excludedFrom = body.indexOf("A colleague");
    const w = await snap(store);
    const patterns = s.writingPatterns.parse(
      value(
        await store.findWritingPatterns(
          {
            expectedAccountEpoch: 0,
            projectId,
            expectedRevision: w.revision,
            channel: "linkedin",
            confirmed: true,
            analysisId: randomUUID(),
            examples: [
              {
                ...identify(mixed!),
                exclusions: [{ side: "after", segment: 0, start: excludedFrom, end: body.length }],
              },
              identify(other!),
            ],
          },
          first,
        ),
      ),
    );
    expect(patterns.excerpts.every((item) => !item.text.includes("A colleague wrote"))).toBe(true);
    expect(patterns.excerpts.some((item) => item.text.includes("Our pilot ran for six weeks."))).toBe(true);
  });

  it("saves a local finding through the ordinary form with a derived example and no example from the client", async () => {
    const fx = await localFixture();
    const analysisId = randomUUID();
    const w = await snap(fx.store);
    const patterns = s.writingPatterns.parse(
      value(
        await fx.store.findWritingPatterns(
          {
            expectedAccountEpoch: 0,
            projectId: fx.projectId,
            expectedRevision: w.revision,
            channel: "linkedin",
            confirmed: true,
            analysisId,
            examples: [
              identify(fx.pick(fx.supportA.pieceId)),
              identify(fx.pick(fx.supportB.pieceId)),
              identify(fx.pick(fx.contrary.pieceId)),
            ],
          },
          first,
        ),
      ),
    );
    const index = patterns.findings.findIndex((item) => item.category === "opening");
    expect(index).toBeGreaterThanOrEqual(0);
    const finding = patterns.findings[index]!;

    const saved = await save(fx.store, {
      projectId: fx.projectId,
      instruction: finding.instruction,
      category: finding.category,
      pattern: { analysisId, kind: "local", index },
    });
    expect(code(saved)).toBe("OK");
    const after = await snap(fx.store);
    expect(validWritingMemory(after)).toBe(true);
    const record = (after.writingPreferences ?? [])[0]!;
    expect(record).toMatchObject({
      projectId: fx.projectId,
      category: finding.category,
      instruction: finding.instruction,
      version: 1,
      active: true,
    });
    expect(record.origin).toBe("pattern");
    expect(record.patternExamples?.map(item => item.pieceId)).toEqual(finding.support.map(item => item.pieceId));
    expect(JSON.stringify(record.patternExamples)).not.toContain(trial);
    const historical = structuredClone(after);
    historical.proposals = [];
    expect(validWritingMemory(historical)).toBe(true);
    const mismatched = structuredClone(after);
    const pointers = mismatched.writingPreferences![0]!.patternExamples!;
    pointers[0]!.revisionId = pointers[1]!.revisionId;
    expect(validWritingMemory(mismatched)).toBe(false);
    // Saving a suggestion never enables the project setting by itself.
    expect(
      after.writingSettings?.find((item) => item.projectId === fx.projectId)?.enabled ?? false,
    ).toBe(false);
  });
});

describe("E16-B optional provider analysis", () => {
  async function aiFixture() {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await project(store);
    const alpha = await approve(store, projectId, "Alpha", ["We shipped the pilot on Monday."]);
    const beta = await approve(store, projectId, "Beta", ["We interviewed eight customers."]);
    const gamma = await approve(store, projectId, "Gamma", ["We closed the office on Friday."]);
    const delta = await approve(store, projectId, "Delta", ["We hired two editors."]);
    const options = await examples(store, projectId);
    const analysisId = randomUUID();
    const w = await snap(store);
    expect(
      code(
        await store.findWritingPatterns(
          {
            expectedAccountEpoch: 0,
            projectId,
            expectedRevision: w.revision,
            channel: "linkedin",
            confirmed: true,
            analysisId,
            examples: options.map(identify),
          },
          first,
        ),
      ),
    ).toBe("OK");
    return { f, store, projectId, options, analysisId, pieces: { alpha, beta, gamma, delta } };
  }

  const span = (excerpt: s.PatternExcerpt | undefined, needle: string) => {
    if (!excerpt) throw new Error("excerpt missing");
    const at = excerpt.text.indexOf(needle);
    if (at < 0) throw new Error("needle missing");
    return { label: excerpt.label, start: at, end: at + needle.length };
  };

  async function startAnalysis(store: Store, projectId: string, analysisId: string) {
    return store.startWritingAnalysis(
      { expectedAccountEpoch: 0, projectId, analysisId, consent: true },
      first,
    );
  }

  it("sends only labelled excerpts, validates exact spans and saves the referenced original index", async () => {
    const fx = await aiFixture();
    fx.f.useAnalyze(async (excerpts) => {
      const afters = excerpts.filter((item) => item.side === "after");
      return {
        findings: [
          {
            category: "opening",
            instruction: "Open with the observation instead of a preamble.",
            references: [
              span(afters.find((item) => item.text.includes("shipped")), "We shipped"),
              span(afters.find((item) => item.text.includes("interviewed")), "We interviewed"),
            ],
          },
          {
            category: "ending",
            instruction: "Finish with a practical next step.",
            references: [
              span(afters.find((item) => item.text.includes("closed")), "We closed"),
              span(afters.find((item) => item.text.includes("hired")), "We hired"),
            ],
          },
        ],
      };
    });

    const started = await startAnalysis(fx.store, fx.projectId, fx.analysisId);
    expect(code(started)).toBe("OK");
    expect(["pending", "ready"]).toContain(s.writingAnalysis.parse(value(started)).status);

    const analysis = await settleAnalysis(fx.store, fx.projectId, fx.analysisId);
    expect(analysis.status).toBe("ready");
    const findings = analysis.status === "ready" ? analysis.findings : [];
    expect(findings.map((item) => item.category)).toEqual(["opening", "ending"]);

    // The provider received labelled excerpt text only.
    expect(fx.f.analyzed).toHaveLength(1);
    const outbound = JSON.stringify(fx.f.analyzed[0]);
    expect(outbound).toContain("We shipped the pilot on Monday.");
    for (const identity of [
      fx.projectId,
      fx.pieces.alpha.pieceId,
      fx.pieces.beta.pieceId,
      fx.pieces.alpha.revisionId,
    ]) {
      expect(outbound).not.toContain(identity);
    }

    // Each index is the original result index: index 1 saves the second
    // finding with its own support, not the first.
    const saved = await save(fx.store, {
      projectId: fx.projectId,
      instruction: findings[1]!.instruction,
      category: findings[1]!.category,
      pattern: { analysisId: fx.analysisId, kind: "ai", index: 1 },
    });
    expect(code(saved)).toBe("OK");
    const after = await snap(fx.store);
    expect(validWritingMemory(after)).toBe(true);
    const record = (after.writingPreferences ?? [])[0]!;
    expect(record.category).toBe("ending");
    expect(validWritingMemory({ ...after, approvals: [] })).toBe(true);
    const mismatched = structuredClone(after);
    const pointers = mismatched.writingPreferences![0]!.patternExamples!;
    pointers[0]!.approvalId = pointers[1]!.approvalId;
    expect(validWritingMemory(mismatched)).toBe(false);
    expect(record.instruction).toBe("Finish with a practical next step.");
    // A preference may carry a local pointer to the reviewed example, but it
    // never stores a second copy of the writing. Any pointer must resolve to
    // one of this suggestion's own supporting pieces.
    expect(record.patternExamples?.map(item => item.pieceId)).toEqual(findings[1]!.support.map(item => item.pieceId));
    expect(findings[1]!.support.map(item => item.after)).toEqual(["We closed", "We hired"]);
  });

  it("WM11 discards fabricated references and rejects an index the result never had", async () => {
    const fx = await aiFixture();
    fx.f.useAnalyze(async (excerpts) => {
      const excerpt = excerpts[0];
      if (!excerpt) throw new Error("excerpt missing");
      return {
        findings: [
          {
            category: "words",
            instruction: "Avoid the fabricated phrase.",
            references: [
              { label: excerpt.label, start: excerpt.text.length + 5, end: excerpt.text.length + 20 },
              { label: randomUUID(), start: 0, end: 4 },
            ],
          },
        ],
      };
    });
    value(await startAnalysis(fx.store, fx.projectId, fx.analysisId));
    const analysis = await settleAnalysis(fx.store, fx.projectId, fx.analysisId);
    expect(analysis.status).not.toBe("pending");
    const findings = analysis.status === "ready" ? analysis.findings : [];
    expect(findings.some((item) => item.instruction.includes("fabricated"))).toBe(false);
    expect(findings).toHaveLength(0);

    const before = await snap(fx.store);
    refused(
      await save(fx.store, {
        projectId: fx.projectId,
        instruction: "Avoid the fabricated phrase.",
        category: "words",
        pattern: { analysisId: fx.analysisId, kind: "ai", index: 0 },
      }),
      ["INVALID_INPUT", "NOT_FOUND", "CONFLICT"],
    );
    const after = await snap(fx.store);
    expect(after.revision).toBe(before.revision);
    expect(after.writingPreferences ?? []).toHaveLength(0);
  });

  it("WM11 refuses to start without consent, a reviewed selection, or the right project, window and epoch", async () => {
    const fx = await aiFixture();
    expect(
      s.startWritingAnalysisInput.safeParse({
        expectedAccountEpoch: 0,
        projectId: fx.projectId,
        analysisId: fx.analysisId,
      }).success,
    ).toBe(false);

    const elsewhere = await project(fx.store, "Unrelated");
    refused(
      await fx.store.startWritingAnalysis(
        { expectedAccountEpoch: 0, projectId: elsewhere, analysisId: fx.analysisId, consent: true },
        first,
      ),
      ["NOT_FOUND", "INVALID_INPUT", "CONFLICT"],
    );
    refused(
      await startAnalysis(fx.store, fx.projectId, randomUUID()),
      ["NOT_FOUND", "INVALID_INPUT", "CONFLICT"],
    );
    refused(
      await fx.store.startWritingAnalysis(
        { expectedAccountEpoch: 0, projectId: fx.projectId, analysisId: fx.analysisId, consent: true },
        second,
      ),
      ["NOT_FOUND", "FORBIDDEN"],
    );
    expect(fx.f.analyzed).toHaveLength(0);
    refused(
      await fx.store.startWritingAnalysis(
        { expectedAccountEpoch: 9, projectId: fx.projectId, analysisId: fx.analysisId, consent: true },
        first,
      ),
      ["CONFLICT", "FORBIDDEN"],
    );
    // Manual entry still works with the provider untouched.
    expect(code(await save(fx.store, { projectId: fx.projectId, instruction: trial }))).toBe("OK");
    expect(fx.f.analyzed).toHaveLength(0);
  });

  it("WM11 invalidates a running analysis on cancel and a ready analysis on account change", async () => {
    const fx = await aiFixture();
    const gate = deferred<unknown>();
    fx.f.useAnalyze(() => gate.promise);
    value(await startAnalysis(fx.store, fx.projectId, fx.analysisId));
    await waitFor(() => fx.f.signals.length > 0, "provider dispatch");
    const signal = fx.f.signals[0]!;
    expect(
      code(
        await fx.store.discardWritingAnalysis(
          { expectedAccountEpoch: 0, projectId: fx.projectId, analysisId: fx.analysisId },
          first,
        ),
      ),
    ).toBe("OK");
    gate.resolve({ findings: [] });
    await waitFor(() => signal.aborted, "cancelled provider call");
    refused(
      await fx.store.getWritingAnalysis(
        { expectedAccountEpoch: 0, projectId: fx.projectId, analysisId: fx.analysisId },
        first,
      ),
      ["NOT_FOUND"],
    );

    // A second analysis completes, then an account change removes it.
    const later = randomUUID();
    const w = await snap(fx.store);
    value(
      await fx.store.findWritingPatterns(
        {
          expectedAccountEpoch: 0,
          projectId: fx.projectId,
          expectedRevision: w.revision,
          channel: "linkedin",
          confirmed: true,
          analysisId: later,
          examples: fx.options.map(identify),
        },
        first,
      ),
    );
    fx.f.useAnalyze(async () => ({ findings: [] }));
    value(await startAnalysis(fx.store, fx.projectId, later));
    expect((await settleAnalysis(fx.store, fx.projectId, later)).status).toBe("ready");
    fx.f.setEpoch(1);
    refused(
      await fx.store.getWritingAnalysis(
        { expectedAccountEpoch: 1, projectId: fx.projectId, analysisId: later },
        first,
      ),
      ["NOT_FOUND", "FORBIDDEN"],
    );
  });

  it("WM11 fails closed on timeout and on a changed selection without saving anything", async () => {
    const fx = await aiFixture();
    fx.f.useAnalyze(async () => {
      throw new Error("AI_TIMEOUT");
    });
    value(await startAnalysis(fx.store, fx.projectId, fx.analysisId));
    expect((await settleAnalysis(fx.store, fx.projectId, fx.analysisId)).status).toBe("failed");
    refused(
      await save(fx.store, {
        projectId: fx.projectId,
        instruction: "Finish with a practical next step.",
        category: "ending",
        pattern: { analysisId: fx.analysisId, kind: "ai", index: 0 },
      }),
      ["INVALID_INPUT", "NOT_FOUND", "CONFLICT"],
    );
    expect((await snap(fx.store)).writingPreferences ?? []).toHaveLength(0);

    // A reviewed selection stays bound to the exact revisions it displayed.
    const fresh = randomUUID();
    const w = await snap(fx.store);
    value(
      await fx.store.findWritingPatterns(
        {
          expectedAccountEpoch: 0,
          projectId: fx.projectId,
          expectedRevision: w.revision,
          channel: "linkedin",
          confirmed: true,
          analysisId: fresh,
          examples: fx.options.map(identify),
        },
        first,
      ),
    );
    value(
      await fx.store.savePiece(
        {
          expectedRevision: (await snap(fx.store)).revision,
          pieceId: fx.pieces.alpha.pieceId,
          body: { channel: "linkedin", segments: ["We shipped the pilot on Tuesday."] },
        },
        first,
      ),
    );
    refused(await startAnalysis(fx.store, fx.projectId, fresh), [
      "CONFLICT",
      "NOT_FOUND",
      "INVALID_INPUT",
    ]);
    expect(fx.f.analyzed).toHaveLength(1);
    // Manual entry remains available after the refusal.
    expect(
      code(await save(fx.store, { projectId: fx.projectId, instruction: "Keep posts short." })),
    ).toBe("OK");
  });
});

describe("E16-B provider payload", () => {
  it("sends one bounded request carrying the labelled excerpts and nothing else", async () => {
    const handle: ResourceHandle<"content.account"> = {
      [resourceHandleBrand]: { resource: "content.account", invariant: (v) => v },
      read: async () => null,
      replace: async () => {},
    };
    vi.stubEnv("OPENAI_API_KEY", "synthetic-pattern-key");
    vi.stubEnv("CONTENT_SUPABASE_URL", "");
    vi.stubEnv("CONTENT_SUPABASE_ANON_KEY", "");
    vi.stubEnv("CONTENT_OPENAI_MODEL", "synthetic-test-model");

    const services = createServicesInternal(
      createAccount(handle, { available: () => false, encrypt: () => "", decrypt: () => "" }),
    );
    const group = randomUUID();
    const excerpts: s.PatternExcerpt[] = [
      { group, label: randomUUID(), side: "before", text: `${phrase} ${trial}` },
      { group, label: randomUUID(), side: "after", text: trial },
    ];
    const after = excerpts[1]!;
    const at = after.text.indexOf("six weeks");
    expect(at).toBeGreaterThanOrEqual(0);
    const payload = {
      findings: [
        {
          category: "opening",
          instruction: "Open with the observation.",
          references: [{ label: after.label, start: at, end: at + "six weeks".length }],
        },
      ],
    };
    const sent: { url: string; body: string }[] = [];
    const fetchMock = vi.fn(async (url: unknown, init: RequestInit) => {
      sent.push({ url: String(url), body: String(init.body) });
      return new Response(
        JSON.stringify({
          status: "completed",
          output: [
            { type: "message", content: [{ type: "output_text", text: JSON.stringify(payload) }] },
          ],
        }),
        { headers: { "content-type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await services.analyzeWriting!(excerpts, new AbortController().signal);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(sent[0]!.body);
    expect(body.store).toBe(false);
    expect(body.input).toHaveLength(2);
    expect(JSON.parse(body.input[1].content)).toEqual({ excerpts });
    const returned = JSON.stringify(result);
    expect(returned).toContain("Open with the observation.");
    expect(returned).toContain(after.label);

    const serialized = JSON.stringify(JSON.parse(sent[0]!.body));
    expect(serialized).toContain(`${phrase} ${trial}`);
    expect(serialized).toContain(trial);
    expect(serialized).toContain(excerpts[0]!.label);
    expect(serialized).toContain(after.label);
    expect(serialized).not.toContain("writingMemory");
    expect(Buffer.byteLength(sent[0]!.body, "utf8")).toBeLessThanOrEqual(128 * 1024);
  });
});

describe("Pattern safeguards", () => {
  it.each([
    ["Thanks for reading.", "A point. Thanks for reading.", "A point.", "ending"],
    ["use", "We utilize the tool.", "We use the tool.", "language"],
    ["hashtags", "A point.\n#news #writing", "A point.", "formatting"],
    ["date", "We met on Monday.", "We met on Friday.", null],
    ["name", "Ask Ada Lovelace.", "Ask Grace Hopper.", null],
    ["claim", "Revenue doubled. A point.", "A point.", null],
    ["negation", "We cannot agree.", "We can agree.", null],
    ["attribution", "Ada said we agree.", "We agree.", null],
  ] as const)("WM10 classifies %s conservatively", async (_, before, after, category) => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await project(store);
    for (const name of ["One", "Two"]) await rewrite(store, f, projectId, name, [before], [after]);
    const options = await examples(store, projectId);
    const result = value(await find(store, projectId, options));
    expect(result.findings.map(item => item.category)).toEqual(category ? [category] : []);
    expect(f.analyzed).toEqual([]);
    await store.dispose();
  });

  it("WM09 enforces two to ten distinct selections and suppresses tied evidence", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await project(store);
    for (let index = 0; index < 11; index++) {
      await approve(store, projectId, "Piece " + index, [index < 5 ? "What happened?" : "It worked."]);
    }
    const options = await examples(store, projectId);
    const questions = options.filter(option => option.after[0]?.endsWith("?"));
    const statements = options.filter(option => !option.after[0]?.endsWith("?"));
    expect(questions).toHaveLength(5);
    expect(statements).toHaveLength(6);
    expect(code(await find(store, projectId, questions.slice(0, 1)))).toBe("INVALID_INPUT");
    expect(code(await find(store, projectId, options))).toBe("INVALID_INPUT");
    const tied = value(await find(store, projectId, [...questions, ...statements.slice(0, 5)]));
    expect(tied.findings).toEqual([]);
    const repeated = value(await find(store, projectId, [...questions, ...statements.slice(0, 4)]));
    expect(repeated.findings[0]?.support).toHaveLength(5);
    expect(repeated.findings[0]?.contrary).toHaveLength(4);
    expect(f.analyzed).toEqual([]);
    await store.dispose();
  });

  it("WM09 removes multiline single quotations from both preview and provider excerpts", async () => {
    const f = fixture();
    f.useAnalyze(async () => ({ findings: [] }));
    const store = await createStore(f.handle, () => {}, f.services);
    try {
      const projectId = await project(store);
      await approve(store, projectId, "Curly", ["‘Private opening\nPrivate continuation’\nWhat's next?"]);
      await approve(store, projectId, "Straight", ["'Private opening\r\nIt's private too.'\nWhat's next?"]);
      await approve(store, projectId, "Unclosed", ["What's next?\n‘Private opening\nPrivate continuation"]);
      const key = { expectedAccountEpoch: 0, projectId, analysisId: randomUUID() };
      const result = value(await store.findWritingPatterns({
        ...key, expectedRevision: (await snap(store)).revision, confirmed: true,
        channel: "linkedin", examples: (await examples(store, projectId)).map(identify),
      }, first));
      expect(result.excerpts.map(item => item.text.trim())).toEqual(Array(3).fill("What's next?"));
      expect(f.analyzed).toHaveLength(0);
      value(await store.startWritingAnalysis({ ...key, consent: true }, first));
      await settleAnalysis(store, projectId, key.analysisId);
      expect(f.analyzed).toEqual([result.excerpts]);
    } finally {
      await store.dispose();
    }
  });

  it("WM09 rejects duplicate pieces and excludes links and quotations before any preview", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await project(store);
    for (const name of ["One", "Two"]) await approve(store, projectId, name, [
      '“Private quote” https://private.example/a\n> Private passage\nWhat would you change?'
    ]);
    const options = await examples(store, projectId);
    expect(code(await find(store, projectId, [options[0]!, options[0]!]))).toBe("INVALID_INPUT");
    const result = value(await find(store, projectId, options));
    expect(result.excerpts.map(item => item.text.trim())).toEqual(["What would you change?", "What would you change?"]);
    expect(new Set(result.excerpts.map(item => item.group)).size).toBe(2);
    expect((await snap(store)).writingPreferences).toBeUndefined();
    await store.dispose();
  });

  it("WM11 isolates windows, limits concurrent provider calls, drops late completions and expires results", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await project(store);
    for (const name of ["One", "Two"]) await approve(store, projectId, name, ["What happened?"]);
    const options = await examples(store, projectId);
    const expectedRevision = (await snap(store)).revision;
    const prepare = async (ctx: CommandContext) => {
      const key = { expectedAccountEpoch: 0, projectId, analysisId: randomUUID() };
      value(await store.findWritingPatterns({ ...key, channel: "linkedin", confirmed: true, expectedRevision,
        examples: options.map(identify) }, ctx));
      return { ...key, consent: true as const };
    };
    vi.useFakeTimers();
    let authorized = true;
    const third = { windowId: 3, isAuthorized: () => authorized };
    const pending = deferred<unknown>();
    f.useAnalyze(() => pending.promise);
    const a = await prepare(first), b = await prepare(second), c = await prepare(third);
    expect((await store.startWritingAnalysis(a, second)).ok).toBe(false);
    value(await store.startWritingAnalysis(a, first));
    value(await store.startWritingAnalysis(b, second));
    expect((await store.startWritingAnalysis(c, third)).ok).toBe(false);
    expect(f.analyzed).toHaveLength(2);
    value(await store.discardWritingAnalysis(a, first));
    expect(f.signals[0]?.aborted).toBe(true);
    value(await store.startWritingAnalysis(c, third));
    authorized = false;
    await vi.advanceTimersByTimeAsync(300);
    expect(f.signals[2]?.aborted).toBe(true);
    pending.resolve({findings: []});
    await vi.advanceTimersByTimeAsync(1);
    expect((await store.getWritingAnalysis(a, first)).ok).toBe(false);
    expect(value(await store.getWritingAnalysis(b, second)).status).toBe("ready");
    await vi.advanceTimersByTimeAsync(600000);
    expect((await store.getWritingAnalysis(b, second)).ok).toBe(false);
    await store.dispose();
  });
});

it("WM11 rechecks the cloud approval before dispatch and the reviewed selection before saving", async () => {
  const f = fixture();
  const device = await createStore(f.handle, () => {}, f.services);
  const projectId = await project(device);
  for (const name of ["One", "Two"]) await approve(device, projectId, name, ["What would you try?"]);
  const approved = await snap(device);
  await device.dispose();
  let remote = structuredClone(approved);
  const cloud = await createStore({ ...f.handle }, () => {}, {
    ...f.services, writingAccountEnabled: true,
    getAccount: () => ({ ...f.services.getAccount(), mode: "account", configured: true }),
    loadWorkspace: async () => ({ok: true, value: structuredClone(remote)}),
  });
  const options = await examples(cloud, projectId);
  const key = { projectId, analysisId: randomUUID(), expectedAccountEpoch: 0 };
  const patterns = value(await cloud.findWritingPatterns({
    ...key, expectedRevision: approved.revision, confirmed: true, channel: "linkedin", examples: options.map(identify)
  }, first));
  expect(patterns.findings[0]?.category).toBe("ending");
  remote = { ...approved, revision: approved.revision + 1, approvals: [] };
  expect(code(await cloud.startWritingAnalysis({...key, consent: true}, first))).toBe("CONFLICT");
  expect(f.analyzed).toHaveLength(0);
  await snap(cloud);
  expect((await save(cloud, { projectId, instruction: "Close with a question.",
    pattern: { analysisId: key.analysisId, kind: "local", index: 0 } })).ok).toBe(false);
  expect((await snap(cloud)).writingPreferences ?? []).toHaveLength(0);
  await cloud.dispose();
});

it("WM11 aborts a stalled request at 30 seconds without a second dispatch", async () => {
  const f = fixture();
  const store = await createStore(f.handle, () => {}, f.services);
  const projectId = await project(store);
  for (const name of ["One", "Two"]) await approve(store, projectId, name, ["Which question?"]);
  const options = await examples(store, projectId);
  const key = { projectId, analysisId: randomUUID(), expectedAccountEpoch: 0 };
  vi.useFakeTimers();
  const pending = deferred<unknown>();
  f.useAnalyze(() => pending.promise);
  value(await store.findWritingPatterns({ ...key, channel: "linkedin", confirmed: true,
    expectedRevision: (await snap(store)).revision, examples: options.map(identify) }, first));
  value(await store.startWritingAnalysis({...key, consent: true}, first));
  await vi.advanceTimersByTimeAsync(30000);
  pending.resolve({findings: []});
  expect(f.signals[0]?.aborted).toBe(true);
  expect(value(await store.getWritingAnalysis(key, first)).status).toBe("failed");
  expect((await store.startWritingAnalysis({...key, consent: true}, first)).ok).toBe(false);
  expect(f.analyzed).toHaveLength(1);
  await store.dispose();
});
