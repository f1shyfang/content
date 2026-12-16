import { describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { resourceHandleBrand } from "../../../src/electron-main/persistence/types";
import type { ResourceHandle } from "../../../src/electron-main/persistence/public";
import type { Result } from "../../../src/shared/types/ipc";
import * as s from "../../../src/shared/schemas/content";
import type { ContentServices } from "../../../src/electron-main/features/content/services";
import {
  admitWriting,
  previewWritingMemory,
  validWritingMemory,
  writingCurrent,
  writingInstructions,
} from "../../../src/electron-main/features/content/writing-memory";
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
type Store = Awaited<ReturnType<typeof createStore>>;
type Workspace = s.Workspace;
type Preference = s.WritingPreference;
type Category = Preference["category"];
type Scope = Preference["scope"];
type MemoryServices = ContentServices & { writingAccountEnabled?: boolean };

function fixture() {
  let raw: string | null = null;
  const handle: ResourceHandle<"content.workspace"> = {
    [resourceHandleBrand]: { resource: "content.workspace", invariant: (v) => v },
    read: async () => raw,
    replace: async (text) => {
      raw = text;
    },
  };
  const services: MemoryServices = {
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
      throw new Error("AI_UNAVAILABLE");
    },
    dispose: () => {},
  };
  return {
    handle,
    services,
    bytes: () => raw,
    reopen: (): ResourceHandle<"content.workspace"> => ({ ...handle }),
    seed: async (text: string) => {
      raw = text;
    },
  };
}
type Fixture = ReturnType<typeof fixture>;

const snap = async (store: Store): Promise<Workspace> =>
  value(await store.readWorkspace(null, allowed));
const preferences = (w: Workspace): Preference[] => w.writingPreferences ?? [];
const memorySetting = (w: Workspace, projectId: string) =>
  w.writingSettings?.find((row) => row.projectId === projectId);
const memoryVersion = (w: Workspace, projectId: string) =>
  memorySetting(w, projectId)?.version ?? 0;
const refOf = (preference: { id: string; version: number }): s.WritingRef => ({
  id: preference.id,
  version: preference.version,
});
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function newProject(store: Store, name: string): Promise<string> {
  const w = await snap(store);
  return value(
    await store.createProject({ expectedRevision: w.revision, name }, allowed),
  ).id!;
}

async function addPreference(
  store: Store,
  input: {
    projectId: string;
    instruction: string;
    category?: Category;
    scope?: Scope;
    existing?: s.WritingRef | null;
    replace?: s.WritingRef;
    example?: s.WritingExample;
    epoch?: number;
  },
) {
  const w = await snap(store);
  return store.saveWritingPreference(
    {
      expectedAccountEpoch: input.epoch ?? 0,
      expectedRevision: w.revision,
      projectId: input.projectId,
      category: input.category ?? "opening",
      scope: input.scope ?? "linkedin",
      instruction: input.instruction,
      existing: input.existing ?? null,
      ...(input.replace ? { replace: input.replace } : {}),
      ...(input.example ? { example: input.example } : {}),
    },
    allowed,
  );
}

async function setMemoryEnabled(
  store: Store,
  projectId: string,
  enabled = true,
  epoch = 0,
) {
  const w = await snap(store);
  return store.setWritingMemoryEnabled(
    {
      expectedAccountEpoch: epoch,
      expectedRevision: w.revision,
      projectId,
      enabled,
      settingsVersion: memoryVersion(w, projectId),
    },
    allowed,
  );
}

async function setPreferenceState(
  store: Store,
  projectId: string,
  preference: s.WritingRef,
  active: boolean,
) {
  const w = await snap(store);
  return store.setWritingPreferenceState(
    {
      expectedAccountEpoch: 0,
      expectedRevision: w.revision,
      projectId,
      preference,
      active,
    },
    allowed,
  );
}

async function previewOf(
  store: Store,
  projectId: string,
  overrides: {
    purpose?: "draft" | "revise";
    channel?: "linkedin" | "x";
    excluded?: string[];
    epoch?: number;
  } = {},
) {
  return store.previewWritingMemory(
    {
      expectedAccountEpoch: overrides.epoch ?? 0,
      projectId,
      purpose: overrides.purpose ?? "draft",
      channel: overrides.channel ?? "linkedin",
      excluded: overrides.excluded ?? [],
    },
    allowed,
  );
}

async function startAssistance(
  store: Store,
  projectId: string,
  overrides: Partial<Parameters<Store["startAssistance"]>[0]> = {},
) {
  const w = await snap(store);
  return store.startAssistance(
    {
      expectedRevision: w.revision,
      projectId,
      expectedAccountEpoch: 0, pieceId: null,
      sourceIds: [],
      includeBrief: true,
      includeBrand: false,
      purpose: "draft",
      prompt: "Draft it",
      channel: "linkedin",
      selection: null,
      ...overrides,
    },
    allowed,
  );
}

async function applyOpen(
  store: Store,
  proposalId: string,
  overrides: Partial<Parameters<Store["applyProposal"]>[0]> = {},
) {
  const w = await snap(store);
  return store.applyProposal(
    { expectedRevision: w.revision, expectedAccountEpoch: 0, proposalId, editedChange: null, ...overrides },
    allowed,
  );
}

async function waitForOpen(store: Store, count = 1) {
  let state = await snap(store);
  for (let n = 0; n < 200; n++) {
    const open = state.proposals.filter((row) => row.status === "open");
    if (open.length >= count) return { state, proposal: open.at(-1)! };
    await tick();
    state = await snap(store);
  }
  throw new Error("proposal did not complete");
}

async function settle(store: Store, requestId: string) {
  let state = await snap(store);
  for (let n = 0; n < 200; n++) {
    const request = state.requests.find((row) => row.id === requestId);
    if (request && request.status !== "pending" && request.status !== "running")
      return { state, request };
    await tick();
    state = await snap(store);
  }
  throw new Error("request did not settle");
}

async function pieceWithText(
  store: Store,
  projectId: string,
  text: string,
): Promise<{ pieceId: string; revisionId: string }> {
  let w = await snap(store);
  const pieceId = value(
    await store.createPiece(
      { expectedRevision: w.revision, projectId, name: "Draft", channel: "linkedin" },
      allowed,
    ),
  ).id!;
  w = await snap(store);
  const revisionId = value(
    await store.savePiece(
      {
        expectedRevision: w.revision,
        pieceId,
        body: { channel: "linkedin", segments: [text] },
      },
      allowed,
    ),
  ).id!;
  return { pieceId, revisionId };
}

const opening = "Open with the observation. Skip conversational preambles.";

describe("E16-A writing memory lifecycle", () => {
  it("keeps memory off until the creator enables it and reflects each saved change exactly", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await newProject(store, "Launch");

    let current = await snap(store);
    expect(validWritingMemory(current)).toBe(true);

    const first = await addPreference(store, { projectId, instruction: opening });
    const savedId = value(first).id;
    if (!savedId) throw new Error("Expected a saved preference ID");

    const previous = current;
    current = await snap(store);
    expect(current.revision).toBe(previous.revision + 1);
    expect(preferences(current)).toHaveLength(1);
    const record = preferences(current)[0]!;
    expect(record).toMatchObject({
      id: savedId,
      projectId,
      category: "opening",
      scope: "linkedin",
      instruction: opening,
      version: 1,
      active: true,
      origin: "manual",
    });
    expect(validWritingMemory(current)).toBe(true);

    // Saving a preference never switches the project setting on.
    expect(memorySetting(current, projectId)?.enabled ?? false).toBe(false);
    const off = value(await previewOf(store, projectId));
    expect(off).toMatchObject({ enabled: false, effective: [], selected: [] });
    expect(off.settingsVersion).toBe(memoryVersion(current, projectId));
    expect(off.settingsVersion).toBeGreaterThanOrEqual(1);

    value(await setMemoryEnabled(store, projectId));
    current = await snap(store);
    expect(memorySetting(current, projectId)).toMatchObject({
      projectId,
      enabled: true,
    });
    const on = value(await previewOf(store, projectId));
    expect(on.enabled).toBe(true);
    expect(on.effective.map((row) => row.instruction)).toEqual([opening]);
    expect(on.effective[0]?.version).toBe(1);
    expect(on.overridden).toEqual([]);
    expect(on.selected).toEqual([{ id: savedId, version: 1 }]);
    expect(on.settingsVersion).toBeGreaterThan(off.settingsVersion);

    const edited = value(
      await addPreference(store, {
        projectId,
        instruction: "Lead with the result when a result is documented.",
        existing: { id: savedId, version: 1 },
      }),
    );
    expect(edited.id).toBe(savedId);
    current = await snap(store);
    expect(preferences(current)).toHaveLength(1);
    expect(preferences(current)[0]).toMatchObject({
      id: savedId,
      version: 2,
      instruction: "Lead with the result when a result is documented.",
    });
    const afterEdit = value(await previewOf(store, projectId));
    expect(afterEdit.effective.map((row) => row.instruction)).toEqual([
      "Lead with the result when a result is documented.",
    ]);
    expect(afterEdit.settingsVersion).toBeGreaterThan(on.settingsVersion);

    const live = preferences(current)[0]!;
    value(await setPreferenceState(store, projectId, refOf(live), false));
    current = await snap(store);
    expect(preferences(current)[0]).toMatchObject({ id: savedId, active: false });
    // A paused preference stays visible and reusable but sends nothing.
    expect(value(await previewOf(store, projectId)).selected).toEqual([]);
    expect(
      value(await previewOf(store, projectId)).effective.some(
        (row) => row.id === savedId,
      ),
    ).toBe(false);

    const paused = preferences(current)[0]!;
    value(await setPreferenceState(store, projectId, refOf(paused), true));
    current = await snap(store);
    expect(preferences(current)[0]?.active).toBe(true);
    expect(value(await previewOf(store, projectId)).selected).toHaveLength(1);

    const resumed = preferences(current)[0]!;
    const beforeForget = value(await previewOf(store, projectId)).settingsVersion;
    value(
      await store.forgetWritingPreference(
        {
          expectedAccountEpoch: 0,
          expectedRevision: current.revision,
          projectId,
          preference: refOf(resumed),
        },
        allowed,
      ),
    );
    current = await snap(store);
    expect(preferences(current)).toHaveLength(0);
    const forgotten = value(await previewOf(store, projectId));
    expect(forgotten.selected).toEqual([]);
    expect(forgotten.effective).toEqual([]);
    expect(forgotten.settingsVersion).toBeGreaterThan(beforeForget);
    expect(memorySetting(current, projectId)?.version).toBe(
      forgotten.settingsVersion,
    );
    expect(validWritingMemory(current)).toBe(true);

    await store.dispose();
  });

  it("pauses all for one project and forgets all only after the reviewed count", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const alpha = await newProject(store, "Alpha");
    const beta = await newProject(store, "Beta");

    value(await addPreference(store, { projectId: alpha, instruction: opening }));
    value(
      await addPreference(store, {
        projectId: beta,
        instruction: "Use Australian spelling outside direct quotations.",
        category: "language",
      }),
    );
    value(await setMemoryEnabled(store, alpha));
    value(await setMemoryEnabled(store, beta));

    value(await setMemoryEnabled(store, alpha, false));
    const paused = await snap(store);
    expect(memorySetting(paused, alpha)?.enabled ?? false).toBe(false);
    expect(value(await previewOf(store, alpha)).enabled).toBe(false);
    expect(value(await previewOf(store, alpha)).effective).toEqual([]);
    expect(value(await previewOf(store, beta)).effective).toHaveLength(1);

    value(await setMemoryEnabled(store, alpha));
    let current = await snap(store);
    const reviewed = memoryVersion(current, alpha);
    const rows = preferences(current).filter((row) => row.projectId === alpha);
    expect(rows).toHaveLength(1);

    const wrongCount = await store.clearWritingMemory(
      {
        expectedAccountEpoch: 0,
        expectedRevision: current.revision,
        projectId: alpha,
        settingsVersion: reviewed,
        count: rows.length + 1,
      },
      allowed,
    );
    expect(code(wrongCount)).toBe("CONFLICT");
    current = await snap(store);
    expect(preferences(current).filter((row) => row.projectId === alpha)).toHaveLength(1);

    const staleVersion = await store.clearWritingMemory(
      {
        expectedAccountEpoch: 0,
        expectedRevision: current.revision,
        projectId: alpha,
        settingsVersion: reviewed - 1,
        count: rows.length,
      },
      allowed,
    );
    expect(code(staleVersion)).toBe("CONFLICT");

    value(
      await store.clearWritingMemory(
        {
          expectedAccountEpoch: 0,
          expectedRevision: current.revision,
          projectId: alpha,
          settingsVersion: reviewed,
          count: rows.length,
        },
        allowed,
      ),
    );
    current = await snap(store);
    expect(preferences(current).filter((row) => row.projectId === alpha)).toEqual([]);
    // Clearing one project forgets its records, disables it and leaves others alone.
    expect(memorySetting(current, alpha)?.enabled ?? false).toBe(false);
    expect(preferences(current).filter((row) => row.projectId === beta)).toHaveLength(1);
    expect(value(await previewOf(store, beta)).selected).toHaveLength(1);
    expect(value(await previewOf(store, alpha)).effective).toEqual([]);

    await store.dispose();
  });

  it("keeps one active preference per category and scope and reports overridden and excluded ones", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await newProject(store, "Launch");

    const general = value(
      await addPreference(store, {
        projectId,
        instruction: opening,
        scope: "both",
      }),
    );
    value(await setMemoryEnabled(store, projectId));

    let current = await snap(store);
    const occupied = await addPreference(store, {
      projectId,
      instruction: "Start with the number that matters.",
      scope: "both",
    });
    expect(code(occupied)).toBe("CONFLICT");
    expect((await snap(store)).revision).toBe(current.revision);

    const specific = value(
      await addPreference(store, {
        projectId,
        instruction: "Lead with the result on X.",
        scope: "x",

      }),
    );
    current = await snap(store);
    const active = preferences(current).filter((row) => row.active);
    expect(active).toHaveLength(2);
    expect(active[1]).toMatchObject({
      id: specific.id,
      scope: "x",
      instruction: "Lead with the result on X.",
    });
    expect(preferences(current).some((row) => row.instruction === opening)).toBe(true);

    const structure = value(
      await addPreference(store, {
        projectId,
        instruction: "Keep each X segment focused on one point.",
        category: "structure",
        scope: "both",
      }),
    );
    const forX = value(await previewOf(store, projectId, { channel: "x" }));
    expect(forX.effective.map((row) => row.instruction)).toEqual([
      "Lead with the result on X.",
      "Keep each X segment focused on one point.",
    ]);
    const forLinkedIn = value(
      await previewOf(store, projectId, { channel: "linkedin" }),
    );
    expect(forLinkedIn.effective.map((row) => row.instruction)).toEqual([opening,
      "Keep each X segment focused on one point.",
    ]);

    // Excluding the selected instruction excludes its category for that request.
    const excluded = value(
      await previewOf(store, projectId, {
        channel: "x",
        excluded: [specific.id!],
      }),
    );
    expect(excluded.effective.map((row) => row.id)).toEqual([specific.id, structure.id]);
    expect(excluded.overridden.map(row => row.id)).toEqual([general.id]);
    expect(excluded.selected.map((row) => row.id)).toEqual([structure.id]);

    const edited = value(
      await addPreference(store, {
        projectId,
        instruction: "Open with the result on X.",
        scope: "x",
        category: "opening",
        existing: { id: specific.id!, version: 1 },
      }),
    );
    expect(edited.id).toBe(specific.id);
    const afterEdit = value(await previewOf(store, projectId, { channel: "x" }));
    expect(afterEdit.effective.map((row) => row.instruction)).toEqual([
      "Open with the result on X.",
      "Keep each X segment focused on one point.",
    ]);

    const pausedSpecific = preferences(await snap(store)).find(
      (row) => row.id === specific.id,
    )!;
    value(await setPreferenceState(store, projectId, refOf(pausedSpecific), false));
    const withFallback = value(await previewOf(store, projectId, { channel: "x" }));
    expect(withFallback.effective.map((row) => row.id)).toEqual([general.id, structure.id]);

    await store.dispose();
  });

  it.each(["create", "rewrite", "selection"] as const)(
    "records the exact resulting revision for a %s application and links its example",
    async (kind) => {
      const f = fixture();
      let pieceId: string | null = null;
      let before: string | null = null;
      let selection: Parameters<Store["startAssistance"]>[0]["selection"] = null;
      let purpose: "draft" | "revise" = "draft";
      if (kind === "create") {
        f.services.generate = async () => ({
          change: {
            kind: "createPiece",
            name: "Created post",
            body: { channel: "linkedin", segments: ["Here's the thing. Our trial lasted six weeks."] },
          },
          explanation: "Suggestion",
        });
      } else if (kind === "rewrite") {
        f.services.generate = async () => ({
          change: {
            kind: "piece",
            body: { channel: "linkedin", segments: ["Our trial lasted six weeks."] },
          },
          explanation: "Suggestion",
        });
        purpose = "revise";
      } else {
        f.services.generate = async () => ({
          change: {
            kind: "replaceText",
            segment: 0,
            start: 6,
            end: 11,
            before: "world",
            after: "reader",
          },
          explanation: "Suggestion",
        });
        purpose = "revise";
      }
      const store = await createStore(f.handle, () => {}, f.services);
      const projectId = await newProject(store, "Launch");
      if (kind !== "create") {
        const piece = await pieceWithText(store, projectId, "Hello world, keep this.");
        pieceId = piece.pieceId;
        before = piece.revisionId;
        if (kind === "selection")
          selection = { segment: 0, start: 6, end: 11, text: "world" };
      }

      value(
        await startAssistance(store, projectId, {
          purpose,
          pieceId,
          selection,
        }),
      );
      const { state, proposal } = await waitForOpen(store);
      const applied = value(await applyOpen(store, proposal.id));
      const after = await snap(store);
      const appliedProposal = after.proposals.find((row) => row.id === proposal.id)!;
      const piece =
        kind === "create"
          ? after.pieces.find((row) => row.name === "Created post")!
          : after.pieces.find((row) => row.id === pieceId)!;
      expect(applied.id).toBe(piece.id);
      expect(appliedProposal.status).toBe("applied");
      expect(appliedProposal.appliedId).toBe(piece.id);
      expect(appliedProposal.change).toEqual(proposal.change);
      expect(appliedProposal.appliedChange).toEqual(proposal.change);
      // The application records the exact revision it produced, not just the piece.
      expect(appliedProposal.resultingRevisionId).toBe(piece.revisionId);
      expect(after.pieceRevisions.find((row) => row.id === piece.revisionId)?.pieceId).toBe(
        piece.id,
      );
      if (before !== null) expect(piece.revisionId).not.toBe(before);
      expect(after.revision).toBe(state.revision + 1);

      const instruction = "Use Australian spelling in my own prose.";
      const example: s.WritingExample = {
        pieceId: piece.id,
        revisionId: appliedProposal.resultingRevisionId!,
        proposalId: proposal.id,
      };
      const saved = value(
        await addPreference(store, {
          projectId,
          instruction,
          category: "language",
          example,
        }),
      );
      const stored = preferences(await snap(store)).find(
        (row) => row.id === saved.id,
      )!;
      expect(stored.example).toEqual(example);
      expect(stored.origin).toBe("edit");
      expect(stored.instruction).toBe(instruction);

      value(await setMemoryEnabled(store, projectId));
      const preview = value(await previewOf(store, projectId));
      expect(preview.effective.map((row) => row.instruction)).toEqual([instruction]);
      expect(JSON.stringify(preview)).not.toContain("Our trial lasted six weeks");
      expect(JSON.stringify(preview)).not.toContain("Hello reader");

      await store.dispose();
    },
  );

  it("rejects an example that is not the verified resulting revision", async () => {
    const f = fixture();
    f.services.generate = async () => ({
      change: {
        kind: "createPiece",
        name: "Created post",
        body: { channel: "linkedin", segments: ["Accepted wording"] },
      },
      explanation: "Suggestion",
    });
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await newProject(store, "Launch");
    value(await startAssistance(store, projectId));
    const { proposal } = await waitForOpen(store);
    value(await applyOpen(store, proposal.id));
    let current = await snap(store);
    const piece = current.pieces[0]!;
    const appliedProposal = current.proposals.find((row) => row.id === proposal.id)!;
    expect(appliedProposal.resultingRevisionId).toBe(piece.revisionId);

    const wrongRevision = await addPreference(store, {
      projectId,
      instruction: opening,
      example: {
        pieceId: piece.id,
        revisionId: randomUUID(),
        proposalId: proposal.id,
      },
    });
    expect(wrongRevision.ok).toBe(false);
    expect(["CONFLICT", "INVALID_INPUT", "NOT_FOUND"]).toContain(
      code(wrongRevision),
    );
    expect(preferences(await snap(store))).toHaveLength(0);

    const wrongPiece = await addPreference(store, {
      projectId,
      instruction: opening,
      example: {
        pieceId: randomUUID(),
        revisionId: appliedProposal.resultingRevisionId!,
      },
    });
    expect(["CONFLICT", "INVALID_INPUT", "NOT_FOUND"]).toContain(code(wrongPiece));
    current = await snap(store);
    expect(preferences(current)).toHaveLength(0);

    await store.dispose();
  });

  it("admits only the reviewed selection and rejects duplicates, foreign ids, stale versions and chat", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await newProject(store, "Launch");
    const otherProject = await newProject(store, "Other");
    value(await addPreference(store, { projectId, instruction: opening }));
    value(
      await addPreference(store, {
        projectId: otherProject,
        instruction: "Start with a concrete observation.",
      }),
    );
    value(await setMemoryEnabled(store, projectId));
    value(await setMemoryEnabled(store, otherProject));

    const preview = value(await previewOf(store, projectId));
    expect(preview.selected).toHaveLength(1);
    const selection = {
      purpose: "draft" as const,
      channel: "linkedin" as const,
      projectId,
      settingsVersion: preview.settingsVersion,
      refs: preview.selected,
    };

    const admitted = await startAssistance(store, projectId, {
      writingSelection: selection,
    });
    expect(code(admitted)).toBe("OK");
    let current = await snap(store);
    const request = current.requests.at(-1)!;
    expect(request.writingRefs).toEqual(preview.selected);
    expect(writingCurrent(current, request)).toBe(true);
    expect(writingInstructions(current, request)).toEqual([opening]);

    const reject = async (
      input: Partial<Parameters<Store["startAssistance"]>[0]>,
      expected: string[],
    ) => {
      const before = await snap(store);
      const result = await startAssistance(store, projectId, input);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(expected).toContain(result.error.code);
      expect((await snap(store)).requests).toHaveLength(before.requests.length);
    };

    const otherRef = value(await previewOf(store, otherProject)).selected[0]!;
    await reject(
      { writingSelection: { ...selection, refs: [otherRef] } },
      ["INVALID_INPUT"],
    );
    await reject(
      {
        writingSelection: {
          ...selection,
          refs: [selection.refs[0]!, selection.refs[0]!],
        },
      },
      ["INVALID_INPUT"],
    );
    await reject(
      {
        writingSelection: {
          ...selection,
          refs: [{ id: randomUUID(), version: 1 }],
        },
      },
      ["INVALID_INPUT", "NOT_FOUND"],
    );
    await reject(
      { writingSelection: { ...selection, channel: "x" } },
      ["INVALID_INPUT"],
    );
    await reject(
      { writingSelection: { ...selection, projectId: otherProject } },
      ["INVALID_INPUT"],
    );
    await reject(
      { writingSelection: { ...selection, settingsVersion: preview.settingsVersion - 1 } },
      ["CONFLICT"],
    );
    await reject({ purpose: "chat", writingSelection: selection }, ["INVALID_INPUT"]);

    value(
      await addPreference(store, {
        projectId,
        instruction: "Lead with the result.",
        existing: selection.refs[0]!,
      }),
    );
    await reject(
      { writingSelection: selection },
      ["CONFLICT", "INVALID_INPUT"],
    );

    const refreshed = value(await previewOf(store, projectId));
    const empty = await startAssistance(store, projectId, {
      writingSelection: { ...selection, settingsVersion: refreshed.settingsVersion, refs: [] },
    });
    expect(code(empty)).toBe("OK");
    current = await snap(store);
    const withoutMemory = current.requests.at(-1)!;
    expect(withoutMemory.writingRefs ?? []).toHaveLength(0);
    expect(writingInstructions(current, withoutMemory)).toEqual([]);
    expect(writingCurrent(current, withoutMemory)).toBe(true);

    // A chat request cannot opt into memory by supplying a purpose-free selection.
    expect(
      s.previewWritingMemoryInput.safeParse({
        expectedAccountEpoch: 0,
        projectId,
        purpose: "chat",
        channel: "linkedin",
        excluded: [],
      }).success,
    ).toBe(false);

    await store.dispose();
  });

  it("requires acknowledgement before applying a proposal whose preferences changed", async () => {
    const f = fixture();
    f.services.generate = async () => ({
      change: {
        kind: "createPiece",
        name: "Suggested post",
        body: { channel: "linkedin", segments: ["Suggested wording"] },
      },
      explanation: "Suggestion",
    });
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await newProject(store, "Launch");
    value(await addPreference(store, { projectId, instruction: opening }));
    value(await setMemoryEnabled(store, projectId));
    const preview = value(await previewOf(store, projectId));

    value(
      await startAssistance(store, projectId, {
        writingSelection: {
          purpose: "draft",
          channel: "linkedin",
          projectId,
          settingsVersion: preview.settingsVersion,
          refs: preview.selected,
        },
      }),
    );
    const { proposal } = await waitForOpen(store);
    expect(proposal.change).toMatchObject({ kind: "createPiece" });

    value(
      await addPreference(store, {
        projectId,
        instruction: "Lead with the result when a result is documented.",
        existing: preview.selected[0]!,
      }),
    );
    let current = await snap(store);
    const request = current.requests.find((row) => row.id === proposal.requestId)!;
    expect(writingCurrent(current, request)).toBe(false);
    expect(() => writingInstructions(current, request)).toThrow(/CONFLICT/);

    const rejected = await applyOpen(store, proposal.id);
    expect(code(rejected)).toBe("CONFLICT");
    current = await snap(store);
    expect(current.pieces).toHaveLength(0);
    expect(current.proposals.find((row) => row.id === proposal.id)?.status).toBe("open");
    expect(preferences(current)[0]?.instruction).toBe(
      "Lead with the result when a result is documented.",
    );

    const applied = await applyOpen(store, proposal.id, {
      acknowledgeWritingChange: true,
    });
    expect(code(applied)).toBe("OK");
    current = await snap(store);
    const appliedProposal = current.proposals.find((row) => row.id === proposal.id)!;
    expect(appliedProposal).toMatchObject({ status: "applied" });
    expect(appliedProposal.change).toEqual(proposal.change);
    expect(appliedProposal.appliedChange).toEqual(proposal.change);
    expect(current.pieces).toHaveLength(1);

    await store.dispose();
  });

  it.each(["pause", "edit", "forget"] as const)(
    "ignores a late result after a preference %s while generating",
    async (action) => {
      const f = fixture();
      let entered!: () => void;
      const started = new Promise<void>((resolve) => {
        entered = resolve;
      });
      type Generated = {
        change: {
          kind: "createPiece";
          name: string;
          body: { channel: "linkedin"; segments: string[] };
        };
        explanation: string;
      };
      let finish!: (value: Generated) => void;
      const answer = new Promise<Generated>((resolve) => {
        finish = resolve;
      });
      let calls = 0;
      f.services.generate = async () => {
        calls++;
        entered();
        return answer;
      };
      const store = await createStore(f.handle, () => {}, f.services);
      const projectId = await newProject(store, "Launch");
      value(await addPreference(store, { projectId, instruction: opening }));
      value(await setMemoryEnabled(store, projectId));
      const preview = value(await previewOf(store, projectId));
      const requestId = value(
        await startAssistance(store, projectId, {
          writingSelection: {
            purpose: "draft",
            channel: "linkedin",
            projectId,
            settingsVersion: preview.settingsVersion,
            refs: preview.selected,
          },
        }),
      ).id!;
      await started;

      let current = await snap(store);
      const record = preferences(current)[0]!;
      if (action === "pause")
        value(await setPreferenceState(store, projectId, refOf(record), false));
      if (action === "edit")
        value(
          await addPreference(store, {
            projectId,
            instruction: "Lead with the result when a result is documented.",
            existing: refOf(record),
          }),
        );
      if (action === "forget")
        value(
          await store.forgetWritingPreference(
            {
              expectedAccountEpoch: 0,
              expectedRevision: current.revision,
              projectId,
              preference: refOf(record),
            },
            allowed,
          ),
        );

      current = await snap(store);
      const running = current.requests.find((row) => row.id === requestId)!;
      expect(writingCurrent(current, running)).toBe(false);

      finish({
        change: {
          kind: "createPiece",
          name: "Late post",
          body: { channel: "linkedin", segments: ["Late wording"] },
        },
        explanation: "Late",
      });
      const { request } = await settle(store, requestId);
      expect(["failed", "stopped"]).toContain(request.status);
      expect(request.writingRevoked).toBe(true);
      expect(request.error.toLowerCase()).toContain("changed");
      expect(calls).toBe(1);
      const after = await snap(store);
      expect(after.proposals).toHaveLength(0);
      expect(after.messages.map((row) => row.role)).toEqual(["user"]);
      expect(after.pieces).toHaveLength(0);
      expect(JSON.stringify(after.messages)).not.toContain("Late wording");

      await store.dispose();
    },
  );

  it("reuses only the original selection on retry or explicitly sends none", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await newProject(store, "Launch");
    value(await addPreference(store, { projectId, instruction: opening }));
    value(await setMemoryEnabled(store, projectId));
    const preview = value(await previewOf(store, projectId));
    const requestId = value(
      await startAssistance(store, projectId, {
        writingSelection: {
          purpose: "draft",
          channel: "linkedin",
          projectId,
          settingsVersion: preview.settingsVersion,
          refs: preview.selected,
        },
      }),
    ).id!;
    const settled = await settle(store, requestId);
    expect(settled.request.status).toBe("failed");

    const retried = value(
      await store.retryAssistance(
        {
          expectedRevision: settled.state.revision,
          expectedAccountEpoch: 0,
          requestId,
        },
        allowed,
      ),
    ).id!;
    let current = await snap(store);
    expect(current.requests.find((row) => row.id === retried)?.writingRefs).toEqual(
      preview.selected,
    );
    await settle(store, retried);

    value(
      await addPreference(store, {
        projectId,
        instruction: "Lead with the result.",
        existing: preview.selected[0]!,
      }),
    );
    current = await snap(store);
    const before = current.requests.length;
    const stale = await store.retryAssistance(
      {
        expectedRevision: current.revision,
        expectedAccountEpoch: 0,
        requestId,
      },
      allowed,
    );
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(["CONFLICT", "INVALID_INPUT"]).toContain(stale.error.code);
    expect((await snap(store)).requests).toHaveLength(before);

    const fresh = value(
      await store.retryAssistance(
        {
          expectedRevision: (await snap(store)).revision,
          expectedAccountEpoch: 0,
          requestId,
          withoutMemory: true,
        },
        allowed,
      ),
    ).id!;
    current = await snap(store);
    const replacement = current.requests.find((row) => row.id === fresh)!;
    expect(replacement.writingRefs ?? []).toHaveLength(0);
    expect(writingInstructions(current, replacement)).toEqual([]);
    // A retry never joins a newly added preference on its own.
    expect(JSON.stringify(replacement)).not.toContain("Lead with the result.");
    await settle(store, fresh);

    await store.dispose();
  });

  it("refuses account writes until memory is enabled for accounts and never writes device storage", async () => {
    const f = fixture();
    f.services.getAccount = () => ({
      epoch: 1,
      configured: true,
      mode: "account",
      email: "creator@example.com",
      aiAvailable: false,
    });
    let remote: Result<Workspace | null> = { ok: true, value: null };
    f.services.loadWorkspace = async () => remote;
    f.services.saveWorkspace = async (workspace) => {
      remote = { ok: true, value: structuredClone(workspace) };
      return { ok: true, value: null };
    };
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await newProject(store, "Launch");

    const blocked = await addPreference(store, {
      projectId,
      instruction: opening,
      epoch: 1,
    });
    expect(code(blocked)).toBe("FORBIDDEN");
    expect(f.bytes()).toBeNull();
    expect(preferences(await snap(store))).toHaveLength(0);

    f.services.writingAccountEnabled = true;
    const saved = await addPreference(store, {
      projectId,
      instruction: opening,
      epoch: 1,
    });
    expect(code(saved)).toBe("OK");
    const stored = await snap(store);
    expect(preferences(stored)).toHaveLength(1);
    expect(preferences(stored)[0]?.instruction).toBe(opening);
    // Account workspaces stay in the account and never fall back to the device file.
    expect(f.bytes()).toBeNull();
    expect(preferences((remote.ok ? remote.value : null)!).length).toBe(1);
    const account = value(await store.getAccount(null, allowed));
    expect(account.mode).toBe("account");
    if (account.writingAccountEnabled !== undefined)
      expect(account.writingAccountEnabled).toBe(true);

    const staleEpoch = await addPreference(store, {
      projectId,
      instruction: "Lead with the result.",
      existing: refOf(preferences(stored)[0]!),
      epoch: 9,
    });
    expect(code(staleEpoch)).toBe("CONFLICT");
    expect(preferences(await snap(store))).toHaveLength(1);

    await store.dispose();
  });

  it("rejects a stale account epoch and clears private memory when the account changes", async () => {
    const f = fixture();
    let mode: "device" | "signedOut" = "device";
    let accountEpoch = 0;
    f.services.getAccount = () => ({
      epoch: accountEpoch,
      configured: false,
      mode,
      email: "",
      aiAvailable: false,
    });
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await newProject(store, "Launch");
    value(await addPreference(store, { projectId, instruction: opening }));
    value(await setMemoryEnabled(store, projectId));
    expect(value(await previewOf(store, projectId)).selected).toHaveLength(1);

    const stale = await addPreference(store, {
      projectId,
      instruction: "Lead with the result.",
      existing: refOf(preferences(await snap(store))[0]!),
      epoch: 3,
    });
    expect(code(stale)).toBe("CONFLICT");

    mode = "signedOut";
    accountEpoch = 1;
    expect(code(await previewOf(store, projectId))).toBe("FORBIDDEN");
    expect(code(await store.readWorkspace(null, allowed))).toBe("FORBIDDEN");

    await store.dispose();
  });

  it("keeps preferences inside their project and channel even when brands match", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const alpha = await newProject(store, "Alpha");
    const beta = await newProject(store, "Beta");
    value(await addPreference(store, { projectId: alpha, instruction: opening }));
    value(
      await addPreference(store, {
        projectId: beta,
        instruction: "Lead with the result on X.",
        scope: "x",
      }),
    );
    value(await setMemoryEnabled(store, alpha));
    value(await setMemoryEnabled(store, beta));

    expect(
      value(await previewOf(store, alpha, { channel: "linkedin" })).effective.map(
        (row) => row.instruction,
      ),
    ).toEqual([opening]);
    expect(value(await previewOf(store, alpha, { channel: "x" })).effective).toEqual([]);
    expect(
      value(await previewOf(store, beta, { channel: "x" })).effective.map(
        (row) => row.instruction,
      ),
    ).toEqual(["Lead with the result on X."]);
    expect(
      value(await previewOf(store, beta, { channel: "linkedin" })).effective,
    ).toEqual([]);

    await store.dispose();
  });

  it("uses exactly the enabled selection after restart and never sends memory to chat", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await newProject(store, "Launch");
    value(await addPreference(store, { projectId, instruction: opening }));
    value(
      await addPreference(store, {
        projectId,
        instruction: "Leave hashtags out of LinkedIn posts.",
        category: "formatting",
      }),
    );
    value(await setMemoryEnabled(store, projectId));
    const paused = preferences(await snap(store)).find(
      (row) => row.category === "opening",
    )!;
    value(await setPreferenceState(store, projectId, refOf(paused), false));
    const before = await snap(store);
    const beforePreview = value(await previewOf(store, projectId));
    expect(beforePreview.effective.map((row) => row.instruction)).toEqual([
      "Leave hashtags out of LinkedIn posts.",
    ]);
    await store.dispose();

    const calls: { request: s.Workspace["requests"][number]; state: Workspace }[] = [];
    f.services.generate = async (request, state) => {
      calls.push({ request: structuredClone(request), state: structuredClone(state) });
      return { change: { kind: "discussion", text: "Reviewed reply" }, explanation: "" };
    };
    const reopened = await createStore(f.reopen(), () => {}, f.services);
    expect(await snap(reopened)).toEqual(before);

    const preview = value(await previewOf(reopened, projectId));
    expect(preview.settingsVersion).toBe(beforePreview.settingsVersion);
    expect(preview.effective.map((row) => row.instruction)).toEqual([
      "Leave hashtags out of LinkedIn posts.",
    ]);
    expect(preview.selected).toEqual(beforePreview.selected);

    value(
      await startAssistance(reopened, projectId, {
        writingSelection: {
          purpose: "draft",
          channel: "linkedin",
          projectId,
          settingsVersion: preview.settingsVersion,
          refs: preview.selected,
        },
      }),
    );
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    const draft = calls[0]!;
    expect(draft.request.writingRefs).toEqual(preview.selected);
    expect(writingInstructions(draft.state, draft.request)).toEqual([
      "Leave hashtags out of LinkedIn posts.",
    ]);
    expect(JSON.stringify(draft.request)).not.toContain(opening);

    value(await startAssistance(reopened, projectId, { purpose: "chat" }));
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    const chat = calls[1]!;
    expect(chat.request.writingRefs ?? []).toHaveLength(0);
    expect(writingInstructions(chat.state, chat.request)).toEqual([]);
    expect(JSON.stringify(chat.request)).not.toContain(
      "Leave hashtags out of LinkedIn posts.",
    );

    await reopened.dispose();
  });

  it("rejects stored preferences that break project, version or scope relationships", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await newProject(store, "Launch");
    value(
      await addPreference(store, {
        projectId,
        instruction: opening,
        category: "opening",
      }),
    );
    const valid = await snap(store);
    expect(validWritingMemory(valid)).toBe(true);

    const duplicated = structuredClone(valid);
    duplicated.writingPreferences!.push({
      ...duplicated.writingPreferences![0]!,
      id: randomUUID(),
    });
    expect(validWritingMemory(duplicated)).toBe(false);

    const foreign = structuredClone(valid);
    foreign.writingPreferences![0]!.projectId = randomUUID();
    expect(validWritingMemory(foreign)).toBe(false);

    const repeatedId = structuredClone(valid);
    repeatedId.writingPreferences!.push({
      ...repeatedId.writingPreferences![0]!,
      category: "language",
      scope: "x",
    });
    expect(validWritingMemory(repeatedId)).toBe(false);

    const saved = f.bytes();
    expect(saved).toBeTruthy();
    await store.dispose();

    const duplicatedRaw = JSON.stringify(duplicated);
    await f.seed(duplicatedRaw);
    const seeded = await createStore(f.reopen(), () => {}, f.services);
    expect(code(await seeded.readWorkspace(null, allowed))).toBe("STORE_UNAVAILABLE");
    expect(f.bytes()).toBe(duplicatedRaw);
    await seeded.dispose();

    await f.seed(saved!);
    const restored = await createStore(f.reopen(), () => {}, f.services);
    expect(code(await restored.readWorkspace(null, allowed))).toBe("OK");
    await restored.dispose();
  });

  it("resolves the same ordered selection from the owner snapshot", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = await newProject(store, "Launch");
    value(
      await addPreference(store, {
        projectId,
        instruction: "Use Australian spelling outside direct quotations.",
        category: "language",
      }),
    );
    value(await addPreference(store, { projectId, instruction: opening }));
    value(await setMemoryEnabled(store, projectId));
    const snapshot = await snap(store);
    const input = {
      expectedAccountEpoch: 0,
      projectId,
      purpose: "draft" as const,
      channel: "linkedin" as const,
      excluded: [],
    };

    const direct = previewWritingMemory(snapshot, input);
    const throughStore = value(await previewOf(store, projectId));
    expect(direct).toEqual(throughStore);
    // Category order, not save order.
    expect(direct.effective.map((row) => row.instruction)).toEqual([
      opening,
      "Use Australian spelling outside direct quotations.",
    ]);

    value(
      await startAssistance(store, projectId, {
        writingSelection: {
          purpose: "draft",
          channel: "linkedin",
          projectId,
          settingsVersion: direct.settingsVersion,
          refs: direct.selected,
        },
      }),
    );
    const current = await snap(store);
    const request = current.requests.at(-1)!;
    expect(admitWriting(current, { expectedAccountEpoch: 0, projectId, purpose: "draft", channel: "linkedin", expectedRevision: current.revision,
      pieceId: null, sourceIds: [], includeBrief: true, includeBrand: false, prompt: "Draft", selection: null,
      writingSelection: { purpose: "draft", channel: "linkedin", projectId, settingsVersion: direct.settingsVersion, refs: direct.selected } })).toEqual(
      direct.selected,
    );
    expect(
      admitWriting(current, {
        expectedRevision: current.revision,
        projectId,
        pieceId: null,
        sourceIds: [],
        includeBrief: true,
        includeBrand: false,
        purpose: "draft",
        prompt: "Draft it",
        channel: "linkedin",
        selection: null,
      }),
    ).toEqual([]);
    expect(writingCurrent(current, request)).toBe(true);
    expect(writingInstructions(current, request)).toEqual([
      opening,
      "Use Australian spelling outside direct quotations.",
    ]);

    value(
      await addPreference(store, {
        projectId,
        instruction: "Lead with the result.",
        existing: direct.selected[0]!,
      }),
    );
    const afterEdit = await snap(store);
    expect(writingCurrent(afterEdit, request)).toBe(false);
    expect(() => writingInstructions(afterEdit, request)).toThrow(/CONFLICT/);
    expect(writingCurrent(afterEdit, { ...request, writingRefs: [] })).toBe(
      true,
    );

    await store.dispose();
  });
});

it('reconciles a lost account acknowledgement and sees a remote forget before the next dispatch', async () => {
  const f = fixture();
  let remote: Workspace | null = null;
  let loseAck = false;
  let writes = 0;
  f.services.writingAccountEnabled = true;
  f.services.getAccount = () => ({ configured: true, mode: 'account', email: 'a@example.invalid', epoch: 0, aiAvailable: true });
  f.services.loadWorkspace = async () => ({ ok: true, value: structuredClone(remote) });
  f.services.saveWorkspace = async (candidate, expected) => {
    writes++;
    if (expected !== (remote?.revision ?? 0)) return { ok: false, error: { code: 'CONFLICT', requestId: 'fixture', message: 'Changed' } };
    remote = structuredClone(candidate);
    if (loseAck) return { ok: false, error: { code: 'STORE_UNAVAILABLE', requestId: 'fixture', message: 'Unknown' } };
    return { ok: true, value: null };
  };
  const first = await createStore(f.handle, () => {}, f.services);
  const projectId = await newProject(first, 'Shared project');
  loseAck = true;
  expect(code(await addPreference(first, { projectId, instruction: opening }))).toBe('STORE_UNAVAILABLE');
  loseAck = false;
  const reconciled = await snap(first);
  expect(writes).toBe(2);
  expect(reconciled.writingPreferences).toHaveLength(1);
  const pref = reconciled.writingPreferences![0]!;
  value(await setMemoryEnabled(first, projectId));
  const second = await createStore(f.reopen(), () => {}, f.services);
  const preview = value(await previewOf(first, projectId));
  const gate = Promise.withResolvers<boolean>();
  f.services.generate = async (_request, _workspace, _signal, guard) => {
    try {
      expect(await guard?.()).toBe(true);
      const latest = await snap(second);
      value(await second.forgetWritingPreference({ expectedRevision: latest.revision, expectedAccountEpoch: 0,
        projectId, preference: refOf(pref) }, allowed));
      gate.resolve(await guard!());
    } catch (error) { gate.reject(error); }
    throw new Error('AI_WRITING_CHANGED');
  };
  const id = value(await startAssistance(first, projectId, { writingSelection: {
    projectId, purpose: 'draft', channel: 'linkedin', settingsVersion: preview.settingsVersion, refs: preview.selected,
  } })).id!;
  expect(await gate.promise).toBe(false);
  const final = await settle(first, id);
  expect(final.request.writingRevoked).toBe(true);
  expect(final.request.status).toBe('failed');
  expect(JSON.stringify(final.state)).not.toContain(opening);
  expect(final.state.proposals).toEqual([]);
  expect(f.bytes()).toBeNull();
  await first.dispose();
  await second.dispose();
});
