import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { resourceHandleBrand } from "../../../src/electron-main/persistence/types";
import type { ResourceHandle } from "../../../src/electron-main/persistence/public";
import type { Result } from "../../../src/shared/types/ipc";
import * as s from "../../../src/shared/schemas/content";
import type { ContentServices } from "../../../src/electron-main/features/content/services";
import { validWritingMemory, previewWritingMemory } from "../../../src/electron-main/features/content/writing-memory";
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
const refOf = (row: { id: string; version: number }): s.WritingRef => ({
  id: row.id,
  version: row.version,
});

async function newProject(store: Store, name: string): Promise<string> {
  const w = await snap(store);
  return value(
    await store.createProject({ expectedRevision: w.revision, name }, allowed),
  ).id!;
}

async function archiveProject(store: Store, projectId: string) {
  const w = await snap(store);
  return store.archiveProject(
    { expectedRevision: w.revision, projectId },
    allowed,
  );
}

async function addPreference(
  store: Store,
  input: {
    projectId: string;
    instruction: string;
    category?: Category;
    scope?: Scope;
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
      existing: null,
      ...(input.example ? { example: input.example } : {}),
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

async function setMemoryEnabled(store: Store, projectId: string) {
  const w = await snap(store);
  return store.setWritingMemoryEnabled(
    {
      expectedAccountEpoch: 0,
      expectedRevision: w.revision,
      projectId,
      enabled: true,
      settingsVersion: memoryVersion(w, projectId),
    },
    allowed,
  );
}

async function previewOf(store: Store, projectId: string) {
  return store.previewWritingMemory(
    {
      expectedAccountEpoch: 0,
      projectId,
      purpose: "draft",
      channel: "linkedin",
      excluded: [],
    },
    allowed,
  );
}

async function importPreference(
  store: Store,
  input: {
    projectId: string;
    sourceProjectId: string;
    preference: s.WritingRef;
    scope?: Scope;
    epoch?: number;
    expectedRevision?: number;
  },
) {
  const w = await snap(store);
  return store.importWritingPreference(
    {
      expectedAccountEpoch: input.epoch ?? 0,
      expectedRevision: input.expectedRevision ?? w.revision,
      projectId: input.projectId,
      sourceProjectId: input.sourceProjectId,
      preference: input.preference,
      scope: input.scope ?? "linkedin",
    },
    allowed,
  );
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

// Seed recorded preferences directly into the stored workspace. The owner
// validates this snapshot on reopen, so a seeded fixture must stay legal.
async function seedPreferences(
  f: Fixture,
  raw: string,
  rows: { projectId: string; instruction: string }[],
) {
  const w = s.workspace.parse(JSON.parse(raw));
  const at = "2026-12-16T10:00:00.000Z";
  w.writingPreferences = [
    ...(w.writingPreferences ?? []),
    ...rows.map((row) => ({
      id: randomUUID(),
      projectId: row.projectId,
      version: 1,
      category: "opening" as const,
      scope: "linkedin" as const,
      instruction: row.instruction,
      active: false,
      origin: "manual" as const,
      createdAt: at,
      updatedAt: at,
    })),
  ];
  const settings = new Map(
    (w.writingSettings ?? []).map((row) => [row.projectId, row] as const),
  );
  for (const row of rows)
    if (!settings.has(row.projectId))
      settings.set(row.projectId, {
        projectId: row.projectId,
        enabled: false,
        version: 1,
      });
  w.writingSettings = [...settings.values()];
  await f.seed(JSON.stringify(w));
}

describe("E16-C2 importWritingPreference", () => {
  it("copies only the reviewed instruction as an independent paused record", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const alpha = await newProject(store, "Alpha");
    const beta = await newProject(store, "Beta");
    value(
      await addPreference(store, {
        projectId: alpha,
        instruction: opening,
        category: "opening",
        scope: "both",
      }),
    );
    const current = await snap(store);
    const source = preferences(current).find((row) => row.projectId === alpha)!;
    const imported = value(
      await importPreference(store, {
        projectId: beta,
        sourceProjectId: alpha,
        preference: refOf(source),
        scope: "x",
      }),
    ).id!;

    const after = await snap(store);
    expect(validWritingMemory(after)).toBe(true);
    expect(imported).not.toBe(source.id);
    const copy = preferences(after).find((row) => row.id === imported)!;
    expect(Object.keys(copy).sort()).toEqual([
      "active",
      "category",
      "createdAt",
      "id",
      "instruction",
      "origin",
      "projectId",
      "scope",
      "updatedAt",
      "version",
    ]);
    expect(copy).toMatchObject({
      projectId: beta,
      version: 1,
      category: "opening",
      scope: "x",
      instruction: opening,
      active: false,
      origin: "manual",
    });
    // The source record keeps its own state and scope.
    expect(preferences(after).find((row) => row.id === source.id)).toEqual(source);
    // Import never switches the destination setting on, but invalidates old previews.
    expect(memorySetting(after, beta)).toEqual({
      projectId: beta,
      enabled: false,
      version: 1,
    });
    expect(memoryVersion(after, alpha)).toBe(memoryVersion(current, alpha));

    expect(value(await previewOf(store, beta)).effective).toEqual([]);
    value(await setMemoryEnabled(store, beta));
    const enabled = value(await previewOf(store, beta));
    expect(enabled.enabled).toBe(true);
    expect(enabled.effective).toEqual([]);
    expect(enabled.selected).toEqual([]);
    expect(JSON.stringify(enabled)).not.toContain(opening);

    await store.dispose();
  });

  it("requires both projects to be active and distinct", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const alpha = await newProject(store, "Alpha");
    const beta = await newProject(store, "Beta");
    value(await addPreference(store, { projectId: alpha, instruction: opening }));
    const before = await snap(store);
    const source = preferences(before).find((row) => row.projectId === alpha)!;
    const snapshot = JSON.stringify(before);

    expect(
      code(
        await importPreference(store, {
          projectId: alpha,
          sourceProjectId: alpha,
          preference: refOf(source),
        }),
      ),
    ).toBe("INVALID_INPUT");
    expect(
      code(
        await importPreference(store, {
          projectId: beta,
          sourceProjectId: randomUUID(),
          preference: refOf(source),
        }),
      ),
    ).toBe("NOT_FOUND");
    expect(JSON.stringify(await snap(store))).toBe(snapshot);

    value(await archiveProject(store, alpha));
    expect(
      code(
        await importPreference(store, {
          projectId: beta,
          sourceProjectId: alpha,
          preference: refOf(source),
        }),
      ),
    ).toBe("NOT_FOUND");
    value(await archiveProject(store, beta));
    expect(
      code(
        await importPreference(store, {
          projectId: beta,
          sourceProjectId: alpha,
          preference: refOf(source),
        }),
      ),
    ).toBe("NOT_FOUND");
    expect(preferences(await snap(store))).toHaveLength(1);

    await store.dispose();
  });

  it("requires the exact source preference version and its owning project", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const alpha = await newProject(store, "Alpha");
    const beta = await newProject(store, "Beta");
    const gamma = await newProject(store, "Gamma");
    value(await addPreference(store, { projectId: alpha, instruction: opening }));
    const source = preferences(await snap(store)).find(
      (row) => row.projectId === alpha,
    )!;
    const rewrite = await addPreference(store, {
      projectId: alpha,
      instruction: "Open with a concrete observation.",
      category: "opening",
      scope: "x",
    });
    expect(code(rewrite)).toBe("OK");
    const before = JSON.stringify(await snap(store));

    expect(
      code(
        await importPreference(store, {
          projectId: beta,
          sourceProjectId: alpha,
          preference: { id: source.id, version: 2 },
        }),
      ),
    ).toBe("CONFLICT");
    expect(
      code(
        await importPreference(store, {
          projectId: beta,
          sourceProjectId: alpha,
          preference: { id: randomUUID(), version: 1 },
        }),
      ),
    ).toBe("NOT_FOUND");
    // The source project must own the referenced record.
    expect(
      code(
        await importPreference(store, {
          projectId: beta,
          sourceProjectId: gamma,
          preference: refOf(source),
        }),
      ),
    ).toBe("NOT_FOUND");
    expect(JSON.stringify(await snap(store))).toBe(before);
    expect(preferences(await snap(store))).toHaveLength(2);

    await store.dispose();
  });

  it("rejects a duplicate instruction in an overlapping scope but allows another channel", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const alpha = await newProject(store, "Alpha");
    const beta = await newProject(store, "Beta");
    value(
      await addPreference(store, {
        projectId: alpha,
        instruction: opening,
        scope: "both",
      }),
    );
    value(
      await addPreference(store, {
        projectId: beta,
        instruction: "Open with the OBSERVATION. Skip conversational preambles.",
        scope: "linkedin",
      }),
    );
    const before = JSON.stringify(await snap(store));
    const source = preferences(await snap(store)).find(
      (row) => row.projectId === alpha,
    )!;
    const attempt = (scope: Scope) =>
      importPreference(store, {
        projectId: beta,
        sourceProjectId: alpha,
        preference: refOf(source),
        scope,
      });

    expect(code(await attempt("linkedin"))).toBe("CONFLICT");
    expect(code(await attempt("both"))).toBe("CONFLICT");
    expect(JSON.stringify(await snap(store))).toBe(before);

    // A separate channel is not an overlapping scope.
    const imported = value(await attempt("x")).id!;
    const betaRecords = preferences(await snap(store)).filter(
      (row) => row.projectId === beta,
    );
    expect(betaRecords.map((row) => row.id)).toContain(imported);
    expect(betaRecords.find((row) => row.id === imported)?.scope).toBe("x");

    await store.dispose();
  });

  it("lands beside an occupied slot without replacing the active record", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const alpha = await newProject(store, "Alpha");
    const beta = await newProject(store, "Beta");
    value(await addPreference(store, { projectId: alpha, instruction: opening }));
    value(
      await addPreference(store, {
        projectId: beta,
        instruction: "Start with the outcome.",
      }),
    );
    const source = preferences(await snap(store)).find(
      (row) => row.projectId === alpha,
    )!;
    const imported = value(
      await importPreference(store, {
        projectId: beta,
        sourceProjectId: alpha,
        preference: refOf(source),
      }),
    ).id!;

    const after = await snap(store);
    expect(validWritingMemory(after)).toBe(true);
    const betaRows = preferences(after).filter((row) => row.projectId === beta);
    expect(betaRows).toHaveLength(2);
    expect(betaRows.find((row) => row.id === imported)).toMatchObject({
      instruction: opening,
      active: false,
    });
    expect(betaRows.find((row) => row.id !== imported)).toMatchObject({
      instruction: "Start with the outcome.",
      active: true,
    });
    // A paused record does not occupy the slot, but resuming it repeats the check.
    expect(
      code(
        await setPreferenceState(store, beta, { id: imported, version: 1 }, true),
      ),
    ).toBe("CONFLICT");
    expect(
      preferences(await snap(store)).filter((row) => row.active),
    ).toHaveLength(2);

    await store.dispose();
  });

  it("enforces the destination per-project quota", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const alpha = await newProject(store, "Alpha");
    const beta = await newProject(store, "Beta");
    value(await addPreference(store, { projectId: alpha, instruction: opening }));
    const raw = f.bytes()!;
    await store.dispose();

    await seedPreferences(
      f,
      raw,
      Array.from({ length: 30 }, (_, index) => ({
        projectId: beta,
        instruction: `Project rule ${index}`,
      })),
    );
    const capped = await createStore(f.reopen(), () => {}, f.services);
    expect(validWritingMemory(await snap(capped))).toBe(true);
    const source = preferences(await snap(capped)).find(
      (row) => row.projectId === alpha,
    )!;
    const before = JSON.stringify(await snap(capped));
    expect(
      code(
        await importPreference(capped, {
          projectId: beta,
          sourceProjectId: alpha,
          preference: refOf(source),
          scope: "x",
        }),
      ),
    ).toBe("LIMIT_EXCEEDED");
    expect(JSON.stringify(await snap(capped))).toBe(before);
    expect(
      preferences(await snap(capped)).filter((row) => row.projectId === beta),
    ).toHaveLength(30);

    await capped.dispose();
  });

  it("enforces the workspace quota without evicting any record", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projects: string[] = [];
    for (let index = 0; index < 11; index++)
      projects.push(await newProject(store, `Project ${index}`));
    value(await addPreference(store, { projectId: projects[0]!, instruction: opening }));
    const raw = f.bytes()!;
    await store.dispose();

    // 299 extra paused records plus the saved preference make the full 300.
    await seedPreferences(
      f,
      raw,
      Array.from({ length: 299 }, (_, index) => ({
        projectId: projects[(index + 1) % projects.length]!,
        instruction: `Workspace rule ${index}`,
      })),
    );
    const full = await createStore(f.reopen(), () => {}, f.services);
    const loaded = await snap(full);
    expect(validWritingMemory(loaded)).toBe(true);
    expect(preferences(loaded)).toHaveLength(300);
    const source = preferences(loaded).find(
      (row) => row.projectId === projects[0],
    )!;
    const before = JSON.stringify(loaded);
    expect(
      code(
        await importPreference(full, {
          projectId: projects[1]!,
          sourceProjectId: projects[0]!,
          preference: refOf(source),
          scope: "x",
        }),
      ),
    ).toBe("LIMIT_EXCEEDED");
    expect(JSON.stringify(await snap(full))).toBe(before);
    expect(preferences(await snap(full))).toHaveLength(300);

    await full.dispose();
  });

  it("carries no source identity, example pointer or example text", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const alpha = await newProject(store, "Alpha");
    const beta = await newProject(store, "Beta");
    const piece = await pieceWithText(store, alpha, "Hello world, keep this.");
    const instruction = "Use Australian spelling in my own prose.";
    value(
      await addPreference(store, {
        projectId: alpha,
        instruction,
        category: "language",
        example: {
          pieceId: piece.pieceId,
          revisionId: piece.revisionId,
          range: { segment: 0, start: 0, end: 5 },
        },
      }),
    );
    const source = preferences(await snap(store)).find(
      (row) => row.projectId === alpha,
    )!;
    expect(source.origin).toBe("passage");
    expect(source.example).toBeDefined();

    const imported = value(
      await importPreference(store, {
        projectId: beta,
        sourceProjectId: alpha,
        preference: refOf(source),
      }),
    ).id!;
    const copy = preferences(await snap(store)).find(
      (row) => row.id === imported,
    )!;
    expect(copy.example).toBeUndefined();
    expect(copy.origin).toBe("manual");
    const serialized = JSON.stringify(copy);
    expect(serialized).not.toContain(alpha);
    expect(serialized).not.toContain(piece.pieceId);
    expect(serialized).not.toContain(piece.revisionId);
    expect(serialized).not.toContain("Hello world");
    expect(copy.instruction).toBe(instruction);
    // The originating record keeps its example.
    expect(
      preferences(await snap(store)).find((row) => row.id === source.id)?.example,
    ).toEqual(source.example);

    await store.dispose();
  });

  it("WM13 drops every pattern pointer even after the source examples disappear", async () => {
    const f = fixture();
    const setup = await createStore(f.handle, () => {}, f.services);
    const sourceProjectId = await newProject(setup, "Pattern source");
    const projectId = await newProject(setup, "Independent project");
    const instruction = "Keep introductions brief.";
    value(await addPreference(setup, { projectId: sourceProjectId, instruction }));
    const w = await snap(setup);
    await setup.dispose();
    const source = preferences(w)[0]!;
    source.origin = "pattern";
    source.patternExamples = [0, 1].map(() => ({
      pieceId: randomUUID(), revisionId: randomUUID(), approvalId: randomUUID(), proposalId: null,
    }));
    await f.seed(JSON.stringify(w));
    const store = await createStore(f.reopen(), () => {}, f.services);
    const imported = value(await importPreference(store, {
      sourceProjectId, projectId, preference: refOf(source), scope: "x",
    }));
    const records = preferences(await snap(store));
    expect(records.find(item => item.id === source.id)).toEqual(source);
    const copy = records.find(item => item.id === imported.id)!;
    expect(copy).toEqual({
      id: expect.any(String), projectId, instruction, category: source.category, origin: "manual",
      active: false, version: 1, scope: "x", createdAt: expect.any(String), updatedAt: expect.any(String),
    });
    await store.dispose();
  });

  it("keeps the copy and the original independent across edit and forget", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const alpha = await newProject(store, "Alpha");
    const beta = await newProject(store, "Beta");
    const gamma = await newProject(store, "Gamma");
    value(
      await addPreference(store, {
        projectId: alpha,
        instruction: opening,
        scope: "both",
      }),
    );
    const original = preferences(await snap(store)).find(
      (row) => row.projectId === alpha,
    )!;
    const copyId = value(
      await importPreference(store, {
        projectId: beta,
        sourceProjectId: alpha,
        preference: refOf(original),
        scope: "linkedin",
      }),
    ).id!;

    // Editing the copy leaves the original untouched.
    const w = await snap(store);
    value(
      await store.saveWritingPreference(
        {
          expectedAccountEpoch: 0,
          expectedRevision: w.revision,
          projectId: beta,
          category: "opening",
          scope: "linkedin",
          instruction: "Start with the outcome.",
          existing: { id: copyId, version: 1 },
        },
        allowed,
      ),
    );
    const edited = await snap(store);
    expect(preferences(edited).find((row) => row.id === copyId)).toMatchObject({
      instruction: "Start with the outcome.",
      version: 2,
    });
    expect(preferences(edited).find((row) => row.id === original.id)).toEqual(
      original,
    );

    // A copy can be imported again, and it never points back at its source.
    const onward = value(
      await importPreference(store, {
        projectId: gamma,
        sourceProjectId: beta,
        preference: { id: copyId, version: 2 },
        scope: "x",
      }),
    ).id!;
    expect(
      preferences(await snap(store)).find((row) => row.id === onward),
    ).toMatchObject({ instruction: "Start with the outcome.", active: false });

    // Forgetting the original leaves both copies.
    const current = await snap(store);
    expect(
      code(
        await store.forgetWritingPreference(
          {
            expectedAccountEpoch: 0,
            expectedRevision: current.revision,
            projectId: alpha,
            preference: refOf(original),
          },
          allowed,
        ),
      ),
    ).toBe("OK");
    const forgotten = await snap(store);
    expect(preferences(forgotten).map((row) => row.id).sort()).toEqual(
      [copyId, onward].sort(),
    );

    // Forgetting the copy leaves the onward copy.
    const next = await snap(store);
    expect(
      code(
        await store.forgetWritingPreference(
          {
            expectedAccountEpoch: 0,
            expectedRevision: next.revision,
            projectId: beta,
            preference: { id: copyId, version: 2 },
          },
          allowed,
        ),
      ),
    ).toBe("OK");
    expect(preferences(await snap(store)).map((row) => row.id)).toEqual([
      onward,
    ]);

    await store.dispose();
  });

  it("checks the account epoch and refuses account writes until memory is enabled", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const alpha = await newProject(store, "Alpha");
    const beta = await newProject(store, "Beta");
    value(await addPreference(store, { projectId: alpha, instruction: opening }));
    const source = preferences(await snap(store)).find(
      (row) => row.projectId === alpha,
    )!;
    const before = JSON.stringify(await snap(store));
    expect(
      code(
        await importPreference(store, {
          projectId: beta,
          sourceProjectId: alpha,
          preference: refOf(source),
          epoch: 4,
        }),
      ),
    ).toBe("CONFLICT");
    expect(
      code(
        await importPreference(store, {
          projectId: beta,
          sourceProjectId: alpha,
          preference: refOf(source),
          expectedRevision: 1,
        }),
      ),
    ).toBe("CONFLICT");
    expect(JSON.stringify(await snap(store))).toBe(before);
    await store.dispose();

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
    // An account workspace never falls back to the device file.
    const device = f.bytes();
    const account = await createStore(f.reopen(), () => {}, f.services);
    f.services.writingAccountEnabled = true;
    const remoteAlpha = await newProject(account, "Alpha");
    const remoteBeta = await newProject(account, "Beta");
    value(
      await addPreference(account, {
        projectId: remoteAlpha,
        instruction: opening,
        epoch: 1,
      }),
    );
    const remoteSource = preferences(await snap(account)).find(
      (row) => row.projectId === remoteAlpha,
    )!;

    f.services.writingAccountEnabled = false;
    expect(
      code(
        await importPreference(account, {
          projectId: remoteBeta,
          sourceProjectId: remoteAlpha,
          preference: refOf(remoteSource),
          epoch: 1,
        }),
      ),
    ).toBe("FORBIDDEN");
    expect(f.bytes()).toBe(device);
    expect(
      preferences((remote.ok ? remote.value : null)!).filter(
        (row) => row.projectId === remoteBeta,
      ),
    ).toHaveLength(0);

    f.services.writingAccountEnabled = true;
    expect(
      code(
        await importPreference(account, {
          projectId: remoteBeta,
          sourceProjectId: remoteAlpha,
          preference: refOf(remoteSource),
          epoch: 1,
        }),
      ),
    ).toBe("OK");
    const copied = preferences((remote.ok ? remote.value : null)!).filter(
      (row) => row.projectId === remoteBeta,
    );
    expect(copied).toHaveLength(1);
    expect(copied[0]).toMatchObject({
      instruction: opening,
      category: "opening",
      active: false,
      origin: "manual",
    });
    expect(f.bytes()).toBe(device);

    expect(
      code(
        await importPreference(account, {
          projectId: remoteBeta,
          sourceProjectId: remoteAlpha,
          preference: refOf(remoteSource),
          scope: "x",
          epoch: 9,
        }),
      ),
    ).toBe("CONFLICT");

    await account.dispose();
  });

  it("matches the owner resolver for the imported record", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const alpha = await newProject(store, "Alpha");
    const beta = await newProject(store, "Beta");
    value(await addPreference(store, { projectId: alpha, instruction: opening }));
    const source = preferences(await snap(store)).find(
      (row) => row.projectId === alpha,
    )!;
    value(
      await importPreference(store, {
        projectId: beta,
        sourceProjectId: alpha,
        preference: refOf(source),
      }),
    );
    value(await setMemoryEnabled(store, beta));
    const state = await snap(store);
    const copy = preferences(state).find((row) => row.projectId === beta)!;

    // A paused copy is manageable but never included in a request.
    expect(
      previewWritingMemory(state, {
        expectedAccountEpoch: 0,
        projectId: beta,
        purpose: "draft",
        channel: "linkedin",
        excluded: [],
      }).effective,
    ).toEqual([]);

    expect(
      code(
        await setPreferenceState(store, beta, refOf(copy), true),
      ),
    ).toBe("OK");
    const resumed = await snap(store);
    expect(
      previewWritingMemory(resumed, {
        expectedAccountEpoch: 0,
        projectId: beta,
        purpose: "draft",
        channel: "linkedin",
        excluded: [],
      }).effective.map((row) => row.instruction),
    ).toEqual([opening]);

    await store.dispose();
  });
});
