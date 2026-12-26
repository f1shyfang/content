import { describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { resourceHandleBrand } from "../../../src/electron-main/persistence/types";
import type { ResourceHandle } from "../../../src/electron-main/persistence/public";
import type { Result } from "../../../src/shared/types/ipc";
import type { Change, Workspace } from "../../../src/shared/schemas/content";
import type { ContentServices } from "../../../src/electron-main/features/content/services";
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
function fixture() {
  let raw: string | null = null;
  const handle: ResourceHandle<"content.workspace"> = {
    [resourceHandleBrand]: {
      resource: "content.workspace",
      invariant: (v) => v,
    },
    read: async () => raw,
    replace: async (text) => {
      raw = text;
    },
  };
  const services: ContentServices = {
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
      throw new Error("unavailable");
    },
    dispose: () => {},
  };
  return { handle, services, bytes: () => raw };
}
const checks = {
  accuracy: true,
  support: true,
  clarity: true,
  voice: true,
  takeaway: true,
  action: true,
  format: true,
};
describe("content owner", () => {
  it.each(["piece", "angle"] as const)(
    "retains the original and edited accepted %s after restart without reapplying it",
    async (kind) => {
      const f = fixture();
      const originalChange: Change = kind === "piece"
        ? {
            kind: "createPiece",
            name: "Original proposed post",
            body: { channel: "linkedin", segments: ["Original model wording"] },
          }
        : {
            kind: "angles",
            angles: [{
              angle: "Original proposed angle",
              benefit: "Original benefit",
              support: "Synthetic source support",
              gaps: "No measured result",
            }],
          };
      f.services.generate = async () => ({
        change: originalChange,
        explanation: "Synthetic suggestion for review",
      });
      const store = await createStore(f.handle, () => {}, f.services);
      const projectId = value(await store.createProject(
        { expectedRevision: 0, name: "Edited proposal history" }, allowed,
      )).id!;
      value(await store.startAssistance({
        expectedRevision: 1,
        projectId,
        pieceId: null,
        sourceIds: [],
        includeBrief: true,
        includeBrand: false,
        purpose: kind === "piece" ? "draft" : "angles",
        prompt: "Offer a suggestion",
        channel: "linkedin",
        selection: null,
      }, allowed));
      let snapshot = value(await store.readWorkspace(null, allowed));
      for (let n = 0; n < 100 && snapshot.proposals.length === 0; n++) {
        await new Promise(resolve => setTimeout(resolve, 0));
        snapshot = value(await store.readWorkspace(null, allowed));
      }
      expect(snapshot.proposals).toHaveLength(1);
      const proposal = snapshot.proposals[0]!;
      const brief = snapshot.briefs.find(item => item.id === proposal.context.briefRevisionId)!;
      const acceptedChange: Change = kind === "piece"
        ? {
            kind: "createPiece",
            name: "Creator edited post",
            body: { channel: "linkedin", segments: ["Creator accepted wording"] },
          }
        : {
            kind: "brief",
            value: { ...brief.value, angle: "Creator accepted angle", payoff: "Creator accepted benefit" },
          };
      const applied = value(await store.applyProposal({
        expectedRevision: snapshot.revision,
        proposalId: proposal.id,
        editedChange: acceptedChange,
      }, allowed));
      const accepted = value(await store.readWorkspace(null, allowed));
      expect(accepted.proposals[0]).toMatchObject({
        change: originalChange,
        appliedChange: acceptedChange,
        appliedId: applied.id,
        status: "applied",
      });
      if (acceptedChange.kind === "createPiece") {
        const piece = accepted.pieces.find(item => item.id === applied.id)!;
        expect(piece.name).toBe(acceptedChange.name);
        expect(accepted.pieceRevisions.find(item => item.id === piece.revisionId)?.body).toEqual(acceptedChange.body);
      } else if (acceptedChange.kind === "brief") {
        expect(accepted.projects[0]?.briefRevisionId).toBe(applied.id);
        expect(accepted.briefs.find(item => item.id === applied.id)?.value).toEqual(acceptedChange.value);
      }
      const persisted = f.bytes();
      await store.dispose();

      const reopened = await createStore({ ...f.handle }, () => {}, f.services);
      expect(value(await reopened.readWorkspace(null, allowed))).toEqual(accepted);
      for (const editedChange of [acceptedChange, originalChange]) {
        const repeated = value(await reopened.applyProposal({
          expectedRevision: snapshot.revision,
          proposalId: proposal.id,
          editedChange,
        }, allowed));
        expect(repeated).toEqual(applied);
        expect(value(await reopened.readWorkspace(null, allowed))).toEqual(accepted);
        expect(f.bytes()).toBe(persisted);
      }
      await reopened.dispose();
    },
  );
  it("excludes archived projects from delivery and restores their readiness", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(await store.createProject({ expectedRevision: 0, name: "Project" }, allowed)).id!;
    const pieceId = value(await store.createPiece({ expectedRevision: 1, projectId, name: "Post", channel: "linkedin" }, allowed)).id!;
    value(await store.savePiece({ expectedRevision: 2, pieceId, body: { channel: "linkedin", segments: ["Ready text"] } }, allowed));
    value(await store.saveReview({ expectedRevision: 3, pieceId, checks, questions: [], notes: "" }, allowed));
    value(await store.approvePiece({ expectedRevision: 4, pieceId }, allowed));
    value(await store.archiveProject({ expectedRevision: 5, projectId }, allowed));
    expect(value(await store.getDelivery({ projectId, pieceId: null }, allowed)).pieces).toHaveLength(0);
    expect(value(await store.getDelivery({ projectId: null, pieceId }, allowed)).pieces).toHaveLength(0);
    value(await store.restoreProject({ expectedRevision: 6, projectId }, allowed));
    expect(value(await store.getDelivery({ projectId, pieceId: null }, allowed)).pieces).toHaveLength(1);
    store.dispose();
  });
  it("serializes conflicts and preserves approved snapshots across source and draft changes", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const concurrent = await Promise.all([
      store.createProject({ expectedRevision: 0, name: "One" }, allowed),
      store.createProject({ expectedRevision: 0, name: "Two" }, allowed),
    ]);
    expect(concurrent.map(code)).toEqual(["OK", "CONFLICT"]);
    const projectId = value(concurrent[0]!).id!;
    const sourceId = value(
      await store.saveSource(
        {
          expectedRevision: 1,
          sourceId: null,
          title: "Interview",
          kind: "notes",
          text: "Original",
          reference: "",
          tags: [],
        },
        allowed,
      ),
    ).id!;
    value(
      await store.linkSource(
        { expectedRevision: 2, projectId, sourceId, linked: true },
        allowed,
      ),
    );
    const pieceId = value(
      await store.createPiece(
        { expectedRevision: 3, projectId, name: "Post", channel: "linkedin" },
        allowed,
      ),
    ).id!;
    const savedRevision = value(
      await store.savePiece(
        {
          expectedRevision: 4,
          pieceId,
          body: { channel: "linkedin", segments: ["Approved text"] },
        },
        allowed,
      ),
    );
    value(
      await store.saveReview(
        { expectedRevision: 5, pieceId, checks, questions: [], notes: "" },
        allowed,
      ),
    );
    value(await store.approvePiece({ expectedRevision: 6, pieceId }, allowed));
    const delivery = value(
      await store.getDelivery({ projectId, pieceId: null }, allowed),
    );
    expect(delivery.pieces[0]?.text).toBe("Approved text");
    const revisionId = delivery.pieces[0]!.revisionId;
    expect(savedRevision.id).toBe(revisionId);
    expect(
      value(await store.readWorkspace(null, allowed)).approvals[0]?.approvedBy,
    ).toBe("Local owner");
    value(
      await store.recordPublication(
        {
          expectedRevision: 7,
          pieceId,
          revisionId,
          publishedAt: "2026-11-15",
          reference: "",
          notes: "",
        },
        allowed,
      ),
    );
    value(
      await store.savePiece(
        {
          expectedRevision: 8,
          pieceId,
          body: { channel: "linkedin", segments: ["New text"] },
        },
        allowed,
      ),
    );
    let snapshot = value(await store.readWorkspace(null, allowed));
    expect(snapshot.publications[0]?.body.segments).toEqual(["Approved text"]);
    expect(
      value(await store.getDelivery({ projectId, pieceId: null }, allowed))
        .excluded,
    ).toHaveLength(1);
    value(
      await store.restorePiece(
        { expectedRevision: 9, pieceId, revisionId },
        allowed,
      ),
    );
    value(
      await store.saveReview(
        { expectedRevision: 10, pieceId, checks, questions: [], notes: "" },
        allowed,
      ),
    );
    value(await store.approvePiece({ expectedRevision: 11, pieceId }, allowed));
    value(
      await store.saveSource(
        {
          expectedRevision: 12,
          sourceId,
          title: "Interview",
          kind: "notes",
          text: "Updated",
          reference: "",
          tags: [],
        },
        allowed,
      ),
    );
    expect(
      value(await store.getDelivery({ projectId, pieceId: null }, allowed))
        .pieces,
    ).toHaveLength(0);
    snapshot = value(await store.readWorkspace(null, allowed));
    expect(snapshot.sourceRevisions).toHaveLength(2);
    expect(snapshot.pieceRevisions).toHaveLength(4);
    await store.dispose();
  });
  it("preserves corrupt and future-version files without resetting them", async () => {
    for (const input of ["{", '{"schemaVersion":2}']) {
      const f = fixture();
      await f.handle.replace(input);
      const store = await createStore(f.handle, () => {}, f.services);
      expect(code(await store.readWorkspace(null, allowed))).toBe(
        "STORE_UNAVAILABLE",
      );
      expect(f.bytes()).toBe(input);
      await store.dispose();
    }
  });
  it("stops a request before a late provider result can add a proposal", async () => {
    const f = fixture();
    let resolve!: (value: {
      change: { kind: "discussion"; text: string };
      explanation: string;
    }) => void;
    let entered!: () => void;
    const called = new Promise<void>((r) => {
      entered = r;
    });
    f.services.generate = async () => {
      entered();
      return new Promise((r) => {
        resolve = r;
      });
    };
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(
      await store.createProject(
        { expectedRevision: 0, name: "Project" },
        allowed,
      ),
    ).id!;
    const requestId = value(
      await store.startAssistance(
        {
          expectedRevision: 1,
          projectId,
          pieceId: null,
          sourceIds: [],
          includeBrief: true,
          includeBrand: false,
          purpose: "chat",
          prompt: "Help",
          channel: "linkedin",
          selection: null,
        },
        allowed,
      ),
    ).id!;
    await called;
    const current = value(await store.readWorkspace(null, allowed));
    value(
      await store.stopAssistance(
        { expectedRevision: current.revision, requestId },
        allowed,
      ),
    );
    resolve({
      change: { kind: "discussion", text: "Late" },
      explanation: "Late",
    });
    await new Promise((r) => setTimeout(r, 0));
    const snapshot = value(await store.readWorkspace(null, allowed));
    expect(snapshot.requests[0]?.status).toBe("stopped");
    expect(snapshot.proposals).toHaveLength(0);
    expect(snapshot.messages.map((m) => m.role)).toEqual(["user"]);
    await store.dispose();
  });

  it("applies a proposal once and rejects a proposal after its source context changes", async () => {
    const f = fixture();
    f.services.generate = async () => ({
      change: {
        kind: "createPiece",
        name: "Suggested",
        body: { channel: "linkedin", segments: ["Suggested text"] },
      },
      explanation: "Suggestion",
    });
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(
      await store.createProject(
        { expectedRevision: 0, name: "Project" },
        allowed,
      ),
    ).id!;
    const start = async () => {
      const revision = value(await store.readWorkspace(null, allowed)).revision;
      value(
        await store.startAssistance(
          {
            expectedRevision: revision,
            projectId,
            pieceId: null,
            sourceIds: [],
            includeBrief: true,
            includeBrand: false,
            purpose: "draft",
            prompt: "Draft",
            channel: "linkedin",
            selection: null,
          },
          allowed,
        ),
      );
      for (let n = 0; n < 100; n++) {
        const state = value(await store.readWorkspace(null, allowed));
        const proposal = state.proposals.at(-1);
        if (proposal && proposal.status === "open") return { state, proposal };
        await new Promise((r) => setTimeout(r, 0));
      }
      throw new Error("proposal not completed");
    };
    const first = await start();
    const applied = value(
      await store.applyProposal(
        {
          expectedRevision: first.state.revision,
          proposalId: first.proposal.id,
          editedChange: null,
        },
        allowed,
      ),
    );
    const repeated = value(
      await store.applyProposal(
        {
          expectedRevision: first.state.revision,
          proposalId: first.proposal.id,
          editedChange: null,
        },
        allowed,
      ),
    );
    expect(repeated.id).toBe(applied.id);
    expect(value(await store.readWorkspace(null, allowed)).pieces).toHaveLength(
      1,
    );
    const second = await start();
    const sourceId = value(
      await store.saveSource(
        {
          expectedRevision: second.state.revision,
          sourceId: null,
          title: "Evidence",
          kind: "notes",
          text: "Evidence",
          reference: "",
          tags: [],
        },
        allowed,
      ),
    ).id!;
    const revision = value(await store.readWorkspace(null, allowed)).revision;
    value(
      await store.linkSource(
        { expectedRevision: revision, projectId, sourceId, linked: true },
        allowed,
      ),
    );
    const after = value(await store.readWorkspace(null, allowed));
    expect(
      code(
        await store.applyProposal(
          {
            expectedRevision: after.revision,
            proposalId: second.proposal.id,
            editedChange: null,
          },
          allowed,
        ),
      ),
    ).toBe("CONFLICT");
    expect(value(await store.readWorkspace(null, allowed)).pieces).toHaveLength(
      1,
    );
    await store.dispose();
  });

  it("replaces only the selected text and refuses a proposal after a manual edit", async () => {
    const f = fixture();
    f.services.generate = async () => ({
      change: {
        kind: "replaceText",
        segment: 0,
        start: 6,
        end: 11,
        before: "world",
        after: "reader",
      },
      explanation: "Replace selection",
    });
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(
      await store.createProject(
        { expectedRevision: 0, name: "Project" },
        allowed,
      ),
    ).id!;
    const pieceId = value(
      await store.createPiece(
        { expectedRevision: 1, projectId, name: "Piece", channel: "linkedin" },
        allowed,
      ),
    ).id!;
    value(
      await store.savePiece(
        {
          expectedRevision: 2,
          pieceId,
          body: { channel: "linkedin", segments: ["Hello world, keep this."] },
        },
        allowed,
      ),
    );
    async function propose() {
      const state = value(await store.readWorkspace(null, allowed));
      value(
        await store.startAssistance(
          {
            expectedRevision: state.revision,
            projectId,
            pieceId,
            sourceIds: [],
            includeBrief: true,
            includeBrand: false,
            purpose: "revise",
            prompt: "Revise",
            channel: "linkedin",
            selection: { segment: 0, start: 6, end: 11, text: "world" },
          },
          allowed,
        ),
      );
      for (let n = 0; n < 100; n++) {
        const next = value(await store.readWorkspace(null, allowed));
        const proposal = next.proposals.at(-1);
        if (proposal?.status === "open") return { next, proposal };
        await new Promise((r) => setTimeout(r, 0));
      }
      throw new Error("provider did not finish");
    }
    const first = await propose();
    expect(
      code(
        await store.applyProposal(
          {
            expectedRevision: first.next.revision,
            proposalId: first.proposal.id,
            editedChange: {
              kind: "piece",
              body: { channel: "linkedin", segments: ["Erase"] },
            },
          },
          allowed,
        ),
      ),
    ).toBe("INVALID_INPUT");
    expect(
      code(
        await store.applyProposal(
          {
            expectedRevision: first.next.revision,
            proposalId: first.proposal.id,
            editedChange: {
              kind: "replaceText",
              segment: 0,
              start: 0,
              end: 5,
              before: "Hello",
              after: "Erase",
            },
          },
          allowed,
        ),
      ),
    ).toBe("INVALID_INPUT");
    value(
      await store.applyProposal(
        {
          expectedRevision: first.next.revision,
          proposalId: first.proposal.id,
          editedChange: null,
        },
        allowed,
      ),
    );
    let snapshot = value(await store.readWorkspace(null, allowed));
    expect(snapshot.pieceRevisions.at(-1)?.body.segments).toEqual([
      "Hello reader, keep this.",
    ]);
    value(
      await store.savePiece(
        {
          expectedRevision: snapshot.revision,
          pieceId,
          body: { channel: "linkedin", segments: ["Hello world, keep this."] },
        },
        allowed,
      ),
    );
    const stale = await propose();
    value(
      await store.savePiece(
        {
          expectedRevision: stale.next.revision,
          pieceId,
          body: { channel: "linkedin", segments: ["Manual newer work"] },
        },
        allowed,
      ),
    );
    snapshot = value(await store.readWorkspace(null, allowed));
    expect(
      code(
        await store.applyProposal(
          {
            expectedRevision: snapshot.revision,
            proposalId: stale.proposal.id,
            editedChange: null,
          },
          allowed,
        ),
      ),
    ).toBe("CONFLICT");
    expect(
      value(await store.readWorkspace(null, allowed)).pieceRevisions.at(-1)
        ?.body.segments,
    ).toEqual(["Manual newer work"]);
    await store.dispose();
  });
  it("invalidates approval when a new blocking review is saved", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(
      await store.createProject(
        { expectedRevision: 0, name: "Project" },
        allowed,
      ),
    ).id!;
    const pieceId = value(
      await store.createPiece(
        { expectedRevision: 1, projectId, name: "Post", channel: "linkedin" },
        allowed,
      ),
    ).id!;
    value(
      await store.savePiece(
        {
          expectedRevision: 2,
          pieceId,
          body: { channel: "linkedin", segments: ["Ready"] },
        },
        allowed,
      ),
    );
    value(
      await store.saveReview(
        { expectedRevision: 3, pieceId, checks, questions: [], notes: "" },
        allowed,
      ),
    );
    value(await store.approvePiece({ expectedRevision: 4, pieceId }, allowed));
    expect(
      value(await store.getDelivery({ projectId, pieceId: null }, allowed))
        .pieces,
    ).toHaveLength(1);
    value(
      await store.saveReview(
        {
          expectedRevision: 5,
          pieceId,
          checks,
          questions: [
            {
              id: randomUUID(),
              text: "Verify claim",
              blocking: true,
              resolved: false,
            },
          ],
          notes: "",
        },
        allowed,
      ),
    );
    expect(
      value(await store.getDelivery({ projectId, pieceId: null }, allowed))
        .pieces,
    ).toHaveLength(0);
    expect(
      code(await store.approvePiece({ expectedRevision: 6, pieceId }, allowed)),
    ).toBe("CONFLICT");
    await store.dispose();
  });
  it("does not acknowledge or advance state after a failed persistence write", async () => {
    const f = fixture();
    const replace = f.handle.replace;
    let failWrite = true;
    f.handle.replace = async (text) => {
      if (failWrite) {
        failWrite = false;
        const { ResourceWriteError } =
          await import("../../../src/electron-main/persistence/public");
        throw new ResourceWriteError(false);
      }
      await replace(text);
    };
    const store = await createStore(f.handle, () => {}, f.services);
    expect(
      code(
        await store.createProject(
          { expectedRevision: 0, name: "Failed" },
          allowed,
        ),
      ),
    ).toBe("STORE_UNAVAILABLE");
    expect(value(await store.readWorkspace(null, allowed)).revision).toBe(0);
    expect(f.bytes()).toBeNull();
    expect(
      code(
        await store.createProject(
          { expectedRevision: 0, name: "Saved" },
          allowed,
        ),
      ),
    ).toBe("OK");
    expect(value(await store.readWorkspace(null, allowed)).revision).toBe(1);
    await store.dispose();
  });
  it("blocks approval of empty or overlength channel content", async () => {
    for (const [channel, body] of [
      ["linkedin", "x".repeat(3001)],
      ["x", "x".repeat(281)],
      ["linkedin", "  "],
    ] as const) {
      const f = fixture();
      const store = await createStore(f.handle, () => {}, f.services);
      const projectId = value(
        await store.createProject(
          { expectedRevision: 0, name: "Project" },
          allowed,
        ),
      ).id!;
      const pieceId = value(
        await store.createPiece(
          { expectedRevision: 1, projectId, name: "Post", channel },
          allowed,
        ),
      ).id!;
      value(
        await store.savePiece(
          { expectedRevision: 2, pieceId, body: { channel, segments: [body] } },
          allowed,
        ),
      );
      value(
        await store.saveReview(
          { expectedRevision: 3, pieceId, checks, questions: [], notes: "" },
          allowed,
        ),
      );
      expect(
        code(
          await store.approvePiece({ expectedRevision: 4, pieceId }, allowed),
        ),
      ).toBe("CONFLICT");
      expect(
        value(await store.getDelivery({ projectId, pieceId: null }, allowed))
          .pieces,
      ).toHaveLength(0);
      await store.dispose();
    }
  });
  it("reloads cloud state and clears it even when logout reports failure", async () => {
    const f = fixture();
    let mode: "account" | "signedOut" = "account";
    let accountEpoch = 1;
    f.services.getAccount = () => ({
      epoch: accountEpoch,
      configured: true,
      mode,
      email: mode === "account" ? "one@example.com" : "",
      aiAvailable: false,
    });
    let remote: Awaited<ReturnType<ContentServices["loadWorkspace"]>> = {
      ok: true,
      value: null,
    };
    f.services.loadWorkspace = async () => remote;
    f.services.saveWorkspace = async (workspace) => {
      remote = { ok: true, value: structuredClone(workspace) };
      return { ok: true, value: null };
    };
    f.services.signOut = async () => {
      mode = "signedOut";
      accountEpoch++;
      return {
        ok: false,
        error: { code: "UNAVAILABLE", message: "Failed", requestId: "" },
      };
    };
    const store = await createStore(f.handle, () => {}, f.services);
    value(
      await store.createProject(
        { expectedRevision: 0, name: "Remote" },
        allowed,
      ),
    );
    const existing = value(await store.readWorkspace(null, allowed));
    remote = {
      ok: true,
      value: {
        ...existing,
        projects: existing.projects.map((p) => ({
          ...p,
          name: "Other device",
        })),
      },
    };
    expect(
      value(await store.readWorkspace(null, allowed)).projects[0]?.name,
    ).toBe("Other device");
    expect(code(await store.signOut(null, allowed))).toBe("UNAVAILABLE");
    expect(code(await store.readWorkspace(null, allowed))).toBe("FORBIDDEN");
    expect(f.bytes()).toBeNull();
    await store.dispose();
  });
  it("retains the actual discussion reply for future project conversation", async () => {
    const f = fixture();
    f.services.generate = async () => ({ change: { kind: "discussion", text: "The source does not support a measured outcome." }, explanation: "Grounding assessment" });
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(await store.createProject({ expectedRevision: 0, name: "Project" }, allowed)).id!;
    value(await store.startAssistance({ expectedRevision: 1, projectId, pieceId: null, sourceIds: [], includeBrief: false, includeBrand: false, purpose: "chat", prompt: "Can we claim a measured result?", channel: "linkedin", selection: null }, allowed));
    await vi.waitFor(async () => {
      const snapshot = value(await store.readWorkspace(null, allowed));
      expect(snapshot.requests[0]?.status).toBe("completed");
      expect(snapshot.messages.find(message => message.role === "assistant")?.text).toBe("The source does not support a measured outcome.");
    });
    await store.dispose();
  });
  it("stores safe messages for known provider failures", async () => {
    const f = fixture();
    f.services.generate = async () => {
      throw new Error("AI_TIMEOUT");
    };
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(
      await store.createProject(
        { expectedRevision: 0, name: "Project" },
        allowed,
      ),
    ).id!;
    value(
      await store.startAssistance(
        {
          expectedRevision: 1,
          projectId,
          pieceId: null,
          sourceIds: [],
          includeBrief: false,
          includeBrand: false,
          purpose: "chat",
          prompt: "Help",
          channel: "linkedin",
          selection: null,
        },
        allowed,
      ),
    );
    for (let n = 0; n < 100; n++) {
      const snapshot = value(await store.readWorkspace(null, allowed));
      if (snapshot.requests[0]?.status === "failed") {
        expect(snapshot.requests[0].error).toBe(
          "Assistance timed out. Try again.",
        );
        await store.dispose();
        return;
      }
      await new Promise((r) => setTimeout(r, 0));
    }
    throw new Error("failure not recorded");
  });
  it("copies exact segment text and exports an unambiguous public package", async () => {
    const f = fixture();
    const output: { method: string; text: string }[] = [];
    const store = await createStore(
      f.handle,
      () => {},
      f.services,
      async (method, text, performExport) => {
        if (method === "export") await performExport!(async () => { output.push({ method, text }); });
        else output.push({ method, text });
        return true;
      },
    );
    const projectId = value(
      await store.createProject(
        { expectedRevision: 0, name: "Project" },
        allowed,
      ),
    ).id!;
    const pieceId = value(
      await store.createPiece(
        { expectedRevision: 1, projectId, name: "Thread", channel: "x" },
        allowed,
      ),
    ).id!;
    const revisionId = value(
      await store.savePiece(
        {
          expectedRevision: 2,
          pieceId,
          body: { channel: "x", segments: ["First\n\nparagraph", "Second"] },
        },
        allowed,
      ),
    ).id!;
    value(
      await store.saveReview(
        {
          expectedRevision: 3,
          pieceId,
          checks,
          questions: [],
          notes: "Private notes",
        },
        allowed,
      ),
    );
    value(await store.approvePiece({ expectedRevision: 4, pieceId }, allowed));
    value(await store.copyDelivery({ projectId, pieceId: null }, allowed));
    const exportId = randomUUID();
    value(await store.exportDelivery({ exportId, projectId, pieceId: null }, allowed));
    for (;;) {
      const status = value(await store.getExportStatus({ exportId }, allowed));
      if (status.status !== "pending") { expect(status.status).toBe("completed"); break; }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(output[0]?.text).toBe("First\n\nparagraph\n\nSecond");
    expect(JSON.parse(output[1]!.text)).toEqual({
      pieces: [
        {
          name: "Thread",
          channel: "x",
          segments: ["First\n\nparagraph", "Second"],
          revisionId,
        },
      ],
    });
    expect(output[1]?.text).not.toContain("Private notes");
    await store.dispose();
  });
  it("keeps the owner responsive while a dialog is open and deduplicates exports", async () => {
    const f = fixture();
    let finish!: (saved: boolean) => void;
    let writes = 0;
    const dialog = new Promise<boolean>(resolve => { finish = resolve; });
    const store = await createStore(f.handle, () => {}, f.services, async (_method, _text, performExport) => {
      if (!await dialog) return false;
      await performExport!(async () => { writes++; });
      return true;
    });
    const projectId = value(await store.createProject({ expectedRevision: 0, name: "Project" }, allowed)).id!;
    const pieceId = value(await store.createPiece({ expectedRevision: 1, projectId, name: "Post", channel: "linkedin" }, allowed)).id!;
    value(await store.savePiece({ expectedRevision: 2, pieceId, body: { channel: "linkedin", segments: ["Text"] } }, allowed));
    value(await store.saveReview({ expectedRevision: 3, pieceId, checks, questions: [], notes: "" }, allowed));
    value(await store.approvePiece({ expectedRevision: 4, pieceId }, allowed));
    const exportId = randomUUID();
    const input = { exportId, projectId, pieceId: null, expectation: { projectId, expectedRevision: 5, expectedAccountEpoch: 0 } };
    expect(value(await store.exportDelivery(input, allowed))).toEqual({ status: "pending" });
    expect(value(await store.exportDelivery(input, allowed))).toEqual({ status: "pending" });
    expect(code(await store.exportDelivery({ exportId, projectId: null, pieceId }, allowed))).toBe("CONFLICT");
    expect(code(await store.exportDelivery({ ...input, exportId: randomUUID() }, allowed))).toBe("BUSY");
    expect(value(await store.readWorkspace(null, allowed)).revision).toBe(5);
    finish(true);
    let status = value(await store.getExportStatus({ exportId }, allowed));
    while (status.status === "pending") {
      await new Promise(resolve => setTimeout(resolve, 0));
      status = value(await store.getExportStatus({ exportId }, allowed));
    }
    expect(status).toMatchObject({ status: "completed", receipt: { cancelled: false, count: 1 } });
    expect(value(await store.exportDelivery(input, allowed))).toEqual(status);
    expect(code(await store.exportDelivery({ ...input, expectation: { ...input.expectation, expectedRevision: 6 } }, allowed))).toBe("CONFLICT");
    expect(code(await store.exportDelivery({ exportId, projectId, pieceId: null }, allowed))).toBe("CONFLICT");
    expect(code(await store.saveOriginal({ exportId, sourceId: randomUUID() }, allowed))).toBe("CONFLICT");
    expect(writes).toBe(1);
    expect(value(await store.readWorkspace(null, allowed)).deliveries).toHaveLength(1);
    await store.dispose();
  });
  it.each(["cancel", "error", "changed", "revoked", "disposed"] as const)("handles %s while the export dialog is open", async scenario => {
    const f = fixture();
    let finish!: () => void;
    let writes = 0;
    let authorized = true;
    const dialog = new Promise<void>(resolve => { finish = resolve; });
    const store = await createStore(f.handle, () => {}, f.services, async (_method, _text, performExport) => {
      await dialog;
      if (scenario === "cancel") return false;
      if (scenario === "error") throw new Error("/private/path");
      await performExport!(async () => { writes++; });
      return true;
    });
    const projectId = value(await store.createProject({ expectedRevision: 0, name: "Project" }, allowed)).id!;
    const pieceId = value(await store.createPiece({ expectedRevision: 1, projectId, name: "Post", channel: "linkedin" }, allowed)).id!;
    value(await store.savePiece({ expectedRevision: 2, pieceId, body: { channel: "linkedin", segments: ["Text"] } }, allowed));
    value(await store.saveReview({ expectedRevision: 3, pieceId, checks, questions: [], notes: "" }, allowed));
    value(await store.approvePiece({ expectedRevision: 4, pieceId }, allowed));
    const exportId = randomUUID();
    const sender = { isAuthorized: () => authorized };
    value(await store.exportDelivery({ exportId, projectId, pieceId: null }, sender));
    if (scenario === "changed") value(await store.savePiece({ expectedRevision: 5, pieceId, body: { channel: "linkedin", segments: ["Edited"] } }, allowed));
    if (scenario === "revoked") authorized = false;
    if (scenario === "disposed") await store.dispose();
    finish();
    if (scenario === "disposed") {
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(writes).toBe(0);
      return;
    }
    let status = value(await store.getExportStatus({ exportId }, allowed));
    while (status.status === "pending") {
      await new Promise(resolve => setTimeout(resolve, 0));
      status = value(await store.getExportStatus({ exportId }, allowed));
    }
    if (scenario === "cancel") expect(status).toMatchObject({ status: "completed", receipt: { cancelled: true } });
    else expect(status).toEqual({ status: "failed", code: scenario === "changed" ? "CONFLICT" : scenario === "revoked" ? "FORBIDDEN" : "INTERNAL", fileSaved: false });
    expect(writes).toBe(0);
    expect(value(await store.readWorkspace(null, allowed)).deliveries).toHaveLength(0);
    await store.dispose();
  });
  it("reports a saved file when recording the delivery fails", async () => {
    const f = fixture();
    let failWrite = false;
    const replace = f.handle.replace;
    f.handle.replace = async text => { if (failWrite) throw new Error("failed"); await replace(text); };
    let finish!: () => void;
    const dialog = new Promise<void>(resolve => { finish = resolve; });
    const store = await createStore(f.handle, () => {}, f.services, async (_method, _text, performExport) => {
      await dialog;
      await performExport!(async () => {});
      return true;
    });
    const projectId = value(await store.createProject({ expectedRevision: 0, name: "Project" }, allowed)).id!;
    const pieceId = value(await store.createPiece({ expectedRevision: 1, projectId, name: "Post", channel: "linkedin" }, allowed)).id!;
    value(await store.savePiece({ expectedRevision: 2, pieceId, body: { channel: "linkedin", segments: ["Text"] } }, allowed));
    value(await store.saveReview({ expectedRevision: 3, pieceId, checks, questions: [], notes: "" }, allowed));
    value(await store.approvePiece({ expectedRevision: 4, pieceId }, allowed));
    const exportId = randomUUID();
    value(await store.exportDelivery({ exportId, projectId, pieceId: null }, allowed));
    failWrite = true;
    finish();
    let status = value(await store.getExportStatus({ exportId }, allowed));
    while (status.status === "pending") {
      await new Promise(resolve => setTimeout(resolve, 0));
      status = value(await store.getExportStatus({ exportId }, allowed));
    }
    expect(status).toEqual({ status: "failed", code: "STORE_UNAVAILABLE", fileSaved: true });
    await store.dispose();
  });
  it("drains an accepted export write and records it when its sender closes", async () => {
    const f = fixture();
    let release!: () => void;
    let entered!: () => void;
    let file = "";
    let authorized = true;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const blocked = new Promise<void>(resolve => { release = resolve; });
    const store = await createStore(f.handle, () => {}, f.services, async (_method, text, performExport) => {
      await performExport!(async () => { entered(); await blocked; file = text; });
      return true;
    });
    const projectId = value(await store.createProject({ expectedRevision: 0, name: "Project" }, allowed)).id!;
    const pieceId = value(await store.createPiece({ expectedRevision: 1, projectId, name: "Post", channel: "linkedin" }, allowed)).id!;
    const revisionId = value(await store.savePiece({ expectedRevision: 2, pieceId, body: { channel: "linkedin", segments: ["Approved text"] } }, allowed)).id!;
    value(await store.saveReview({ expectedRevision: 3, pieceId, checks, questions: [], notes: "" }, allowed));
    value(await store.approvePiece({ expectedRevision: 4, pieceId }, allowed));
    const sender = { isAuthorized: () => authorized };
    value(await store.exportDelivery({ exportId: randomUUID(), projectId, pieceId: null }, sender));
    await started;
    authorized = false;
    let disposed = false;
    const closing = store.dispose().then(() => { disposed = true; });
    await Promise.resolve();
    expect(disposed).toBe(false);
    release();
    await closing;
    expect(JSON.parse(file)).toEqual({ pieces: [{ name: "Post", channel: "linkedin", segments: ["Approved text"], revisionId }] });
    const saved = JSON.parse(f.bytes()!);
    expect(saved.deliveries).toHaveLength(1);
    expect(saved.deliveries[0]).toMatchObject({ method: "export", pieceIds: [pieceId], revisionIds: [revisionId] });
  });
  it.each(["receipt", "lost", "revoked", "afterCommit", "expired", "copied"] as const)("distinguishes %s after one clipboard attempt", async scenario => {
    const f = fixture();
    let authorized = true;
    let epoch = 0;
    const account = f.services.getAccount;
    f.services.getAccount = () => ({ ...account(), epoch });
    const effects: string[] = [];
    const store = await createStore(f.handle, () => {}, f.services, async (_, text) => {
      effects.push(text);
      if (scenario === "lost") throw new Error("CONFLICT");
      if (scenario === "revoked") authorized = false;
      if (scenario === "expired") epoch++;
      return true;
    });
    const projectId = value(await store.createProject({ expectedRevision: 0, name: "Project" }, allowed)).id!;
    const selector = { projectId, pieceId: null };
    expect(value(await store.copyDelivery(selector, allowed))).toEqual({ outcome: "empty", cancelled: false, count: 0, excluded: [] });
    const pieceId = value(await store.createPiece({ expectedRevision: 1, projectId, name: "Post", channel: "linkedin" }, allowed)).id!;
    value(await store.savePiece({ expectedRevision: 2, pieceId, body: { channel: "linkedin", segments: ["Only public text"] } }, allowed));
    value(await store.saveReview({ expectedRevision: 3, pieceId, checks, questions: [], notes: "Private" }, allowed));
    value(await store.approvePiece({ expectedRevision: 4, pieceId }, allowed));
    const preview = value(await store.getDelivery(selector, allowed));
    expect(preview).toMatchObject({ revision: 5, accountEpoch: 0 });
    const old = { projectId, expectedRevision: preview.revision, expectedAccountEpoch: preview.accountEpoch };
    value(await store.createPiece({ expectedRevision: 5, projectId, name: "Unfinished", channel: "x" }, allowed));
    for (const expectation of [old, { ...old, expectedRevision: 6, expectedAccountEpoch: 1 }]) {
      expect(code(await store.copyDelivery({ ...selector, expectation }, allowed))).toBe("CONFLICT");
      expect(code(await store.exportDelivery({ ...selector, expectation, exportId: randomUUID() }, allowed))).toBe("CONFLICT");
    }
    expect(effects).toEqual([]);
    const replace = f.handle.replace;
    f.handle.replace = async text => {
      if (scenario === "receipt") throw new Error("disk");
      await replace(text);
      if (scenario === "afterCommit") authorized = false;
    };
    const result = await store.copyDelivery({ ...selector, expectation: { ...old, expectedRevision: 6 } }, { isAuthorized: () => authorized });
    expect(effects).toEqual(["Only public text"]);
    if (scenario === "receipt" || scenario === "copied") {
      expect(value(result)).toMatchObject({ outcome: scenario === "receipt" ? "historyUnconfirmed" : "copied", count: 1, cancelled: false, excluded: [{ name: "Unfinished" }] });
    } else expect(code(result)).toBe(scenario === "lost" ? "INTERNAL" : "FORBIDDEN");
    const raw = JSON.parse((await f.handle.read())!);
    expect(raw.publications).toHaveLength(0);
    expect(raw.deliveries).toHaveLength(scenario === "copied" || scenario === "afterCommit" ? 1 : 0);
    await store.dispose();
  });
  it("does not record a copy when the delivery adapter returns false", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services, async () => false);
    const projectId = value(await store.createProject({ expectedRevision: 0, name: "Project" }, allowed)).id!;
    const pieceId = value(await store.createPiece({ expectedRevision: 1, projectId, name: "Post", channel: "linkedin" }, allowed)).id!;
    value(await store.savePiece({ expectedRevision: 2, pieceId, body: { channel: "linkedin", segments: ["Text"] } }, allowed));
    value(await store.saveReview({ expectedRevision: 3, pieceId, checks, questions: [], notes: "" }, allowed));
    value(await store.approvePiece({ expectedRevision: 4, pieceId }, allowed));
    expect(value(await store.copyDelivery({ projectId, pieceId: null }, allowed))).toMatchObject({ outcome: "cancelled", cancelled: true, count: 0 });
    expect(value(await store.readWorkspace(null, allowed)).deliveries).toHaveLength(0);
    await store.dispose();
  });
  it("does not return an old export status when the account expires during its read", async () => {
    const f = fixture();
    let expire = false;
    f.services.getAccount = () => ({ epoch: expire ? 1 : 0, configured: false, mode: expire ? "signedOut" : "device", email: "", aiAvailable: false });
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(await store.createProject({ expectedRevision: 0, name: "Project" }, allowed)).id!;
    const exportId = randomUUID();
    expect(value(await store.exportDelivery({ exportId, projectId, pieceId: null }, allowed)).status).toBe("completed");
    const expiring = { isAuthorized: () => { queueMicrotask(() => { expire = true; }); return true; } };
    expect(code(await store.getExportStatus({ exportId }, expiring))).toBe("FORBIDDEN");
    await store.dispose();
  });
  it("keeps device delivery local, including the final export check", async () => {
    const f = fixture();
    const load = vi.spyOn(f.services, "loadWorkspace");
    const store = await createStore(f.handle, () => {}, f.services, async (method, _text, perform) => {
      if (method === "export") await perform!(async () => {});
      return true;
    });
    const projectId = value(await store.createProject({ expectedRevision: 0, name: "Device" }, allowed)).id!;
    const pieceId = value(await store.createPiece({ expectedRevision: 1, projectId, name: "Post", channel: "linkedin" }, allowed)).id!;
    value(await store.savePiece({ expectedRevision: 2, pieceId, body: { channel: "linkedin", segments: ["Device text"] } }, allowed));
    value(await store.saveReview({ expectedRevision: 3, pieceId, checks, questions: [], notes: "" }, allowed));
    value(await store.approvePiece({ expectedRevision: 4, pieceId }, allowed));
    const selector = { projectId, pieceId: null };
    expect(value(await store.getDelivery(selector, allowed)).pieces).toHaveLength(1);
    expect(value(await store.copyDelivery(selector, allowed)).outcome).toBe("copied");
    const exportId = randomUUID();
    value(await store.exportDelivery({ ...selector, exportId }, allowed));
    await vi.waitFor(async () => expect(value(await store.getExportStatus({ exportId }, allowed)).status).toBe("completed"));
    expect(load).not.toHaveBeenCalled();
    await store.dispose();
  });
  it.each(["preview", "copy", "export", "individual", "offline", "invalid", "epoch", "sender", "dialog", "dialogOffline", "dialogSender", "success"] as const)(
    "revalidates remote approval before delivery (%s)", async scenario => {
      const f = fixture();
      let epoch = 1, authorized = true, reads = 0, saves = 0, writes = 0;
      let remote: Workspace | null = null;
      let onRead = () => {};
      let offline = false;
      f.services.getAccount = () => ({ epoch, configured: true, mode: "account", email: "owner@example.com", aiAvailable: false });
      f.services.loadWorkspace = async () => {
        reads++;
        onRead();
        if (offline) return { ok: false, error: { code: "UNAVAILABLE", message: "Offline", requestId: "test" } };
        return { ok: true, value: structuredClone(remote) };
      };
      f.services.saveWorkspace = async next => {
        saves++;
        remote = structuredClone(next);
        return { ok: true, value: null };
      };
      const effects: string[] = [];
      let finish!: () => void;
      const dialog = new Promise<void>(resolve => { finish = resolve; });
      const store = await createStore(f.handle, () => {}, f.services, async (method, text, perform) => {
        effects.push(method);
        if (method === "export") {
          await dialog;
          await perform!(async () => { writes++; });
        }
        return true;
      });
      const projectId = value(await store.createProject({ expectedRevision: 0, name: "Account" }, allowed)).id!;
      const pieceId = value(await store.createPiece({ expectedRevision: 1, projectId, name: "Post", channel: "linkedin" }, allowed)).id!;
      value(await store.savePiece({ expectedRevision: 2, pieceId, body: { channel: "linkedin", segments: ["Approved"] } }, allowed));
      value(await store.saveReview({ expectedRevision: 3, pieceId, checks, questions: [], notes: "" }, allowed));
      value(await store.approvePiece({ expectedRevision: 4, pieceId }, allowed));
      const selector = { projectId, pieceId: null };
      const preview = value(await store.getDelivery(selector, allowed));
      expect(preview.pieces).toHaveLength(1);
      const input = { ...selector, expectation: { projectId, expectedRevision: preview.revision, expectedAccountEpoch: preview.accountEpoch } };
      const job = { ...input, exportId: randomUUID() };
      const revoke = () => { remote!.revision++; remote!.approvals = []; };
      reads = 0;
      if (scenario === "dialog" || scenario === "dialogOffline" || scenario === "dialogSender" || scenario === "success") {
        expect(value(await store.exportDelivery(job, { isAuthorized: () => authorized })).status).toBe("pending");
        if (scenario === "dialogSender") onRead = () => { authorized = false; };
        if (scenario === "dialog") revoke();
        offline = scenario === "dialogOffline";
        finish();
        await vi.waitFor(async () => {
          const status = value(await store.getExportStatus({ exportId: job.exportId }, allowed));
          expect(status).toMatchObject(scenario === "success" ? { status: "completed" } :
            { status: "failed", fileSaved: false, code: offline ? "STORE_UNAVAILABLE" : scenario === "dialogSender" ? "FORBIDDEN" : "CONFLICT" });
        });
        offline = true;
        expect(value(await store.exportDelivery(job, allowed)).status).toBe(scenario === "success" ? "completed" : "failed");
        expect(reads).toBe(2);
        expect(effects).toEqual(["export"]);
      } else {
        if (scenario === "offline") offline = true;
        else if (scenario === "invalid") remote!.revision = -1;
        else if (scenario === "epoch") onRead = () => { epoch++; };
        else if (scenario === "sender") onRead = () => { authorized = false; };
        else if (scenario === "individual") {
          remote!.revision++;
          remote!.pieceRevisions.find(revision => revision.id === preview.pieces[0]!.revisionId)!.body.segments[0] = "Different wording";
        } else revoke();
        if (scenario === "preview") expect(value(await store.getDelivery(selector, allowed))).toMatchObject({ revision: 6, pieces: [] });
        else if (scenario === "export") expect(code(await store.exportDelivery(job, allowed))).toBe("CONFLICT");
        else {
          const result = await store.copyDelivery(scenario === "individual" ? { projectId: null, pieceId } : input, { isAuthorized: () => authorized });
          expect(code(result)).toBe(scenario === "offline" ? "UNAVAILABLE" : scenario === "invalid" ? "STORE_UNAVAILABLE" :
            scenario === "epoch" || scenario === "sender" ? "FORBIDDEN" : "CONFLICT");
        }
        expect(reads).toBe(1);
        if (scenario === "individual") {
          expect(code(await store.copyDelivery({ projectId: null, pieceId }, allowed))).toBe("CONFLICT");
          expect(reads).toBe(2);
        }
        expect(effects).toEqual([]);
      }
      expect(writes).toBe(scenario === "success" ? 1 : 0);
      expect(saves).toBe(scenario === "success" ? 6 : 5);
      expect(f.bytes()).toBeNull();
      await store.dispose();
    },
  );
  it("never writes account content to device storage when the session expires during export", async () => {
    const f = fixture();
    let mode: "account" | "signedOut" = "account";
    let sessionEpoch = 1;
    f.services.getAccount = () => ({
      epoch: sessionEpoch,
      configured: true,
      mode,
      email: mode === "account" ? "creator@example.com" : "",
      aiAvailable: false,
    });
    let remote: Awaited<ReturnType<ContentServices["loadWorkspace"]>> = {
      ok: true,
      value: null,
    };
    f.services.loadWorkspace = async () => remote;
    f.services.saveWorkspace = async (workspace) => {
      remote = { ok: true, value: structuredClone(workspace) };
      return { ok: true, value: null };
    };
    let finish!: (value: boolean) => void;
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const pending = new Promise<boolean>((resolve) => {
      finish = resolve;
    });
    const events: unknown[] = [];
    const store = await createStore(
      f.handle,
      (_event, value) => events.push(value),
      f.services,
      async (_method, _text, performExport) => {
        entered();
        if (!await pending) return false;
        await performExport!(async () => {});
        return true;
      },
    );
    const projectId = value(
      await store.createProject(
        { expectedRevision: 0, name: "Private project" },
        allowed,
      ),
    ).id!;
    const pieceId = value(
      await store.createPiece(
        {
          expectedRevision: 1,
          projectId,
          name: "Private piece",
          channel: "linkedin",
        },
        allowed,
      ),
    ).id!;
    value(
      await store.savePiece(
        {
          expectedRevision: 2,
          pieceId,
          body: { channel: "linkedin", segments: ["Private account text"] },
        },
        allowed,
      ),
    );
    value(
      await store.saveReview(
        {
          expectedRevision: 3,
          pieceId,
          checks,
          questions: [],
          notes: "Private",
        },
        allowed,
      ),
    );
    value(await store.approvePiece({ expectedRevision: 4, pieceId }, allowed));
    const exportId = randomUUID();
    const exporting = store.exportDelivery(
      { exportId, projectId, pieceId: null },
      allowed,
    );
    await started;
    expect(value(await exporting).status).toBe("pending");
    mode = "signedOut";
    sessionEpoch++;
    finish(true);
    expect(f.bytes()).toBeNull();
    expect(code(await store.readWorkspace(null, allowed))).toBe("FORBIDDEN");
    expect(events.at(-1)).toEqual({ revision: 0, accountEpoch: sessionEpoch });
    await store.dispose();
  });
  it("records a recoverable failure when the provider completion write fails", async () => {
    const f = fixture();
    const replace = f.handle.replace;
    let writes = 0;
    f.handle.replace = async (text) => {
      writes++;
      if (writes === 4) {
        const { ResourceWriteError } =
          await import("../../../src/electron-main/persistence/public");
        throw new ResourceWriteError(false);
      }
      await replace(text);
    };
    f.services.generate = async () => ({
      change: { kind: "discussion", text: "Result" },
      explanation: "Result",
    });
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(
      await store.createProject(
        { expectedRevision: 0, name: "Project" },
        allowed,
      ),
    ).id!;
    value(
      await store.startAssistance(
        {
          expectedRevision: 1,
          projectId,
          pieceId: null,
          sourceIds: [],
          includeBrief: false,
          includeBrand: false,
          purpose: "chat",
          prompt: "Help",
          channel: "linkedin",
          selection: null,
        },
        allowed,
      ),
    );
    for (let n = 0; n < 100; n++) {
      const state = value(await store.readWorkspace(null, allowed));
      if (state.requests[0]?.status === "failed") {
        expect(state.requests[0].error).toContain("could not be saved");
        expect(state.proposals).toHaveLength(0);
        expect(state.messages.map((message) => message.role)).toEqual(["user"]);
        expect(writes).toBe(5);
        await store.dispose();
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    throw new Error("completion failure was not recorded");
  });
  it("reconciles cloud CAS conflict before recording provider completion failure", async () => {
    const f = fixture();
    f.services.getAccount = () => ({
      epoch: 1,
      configured: true,
      mode: "account",
      email: "creator@example.com",
      aiAvailable: true,
    });
    let remote: Awaited<ReturnType<ContentServices["loadWorkspace"]>> = {
      ok: true,
      value: null,
    };
    let writes = 0;
    f.services.loadWorkspace = async () => remote;
    f.services.saveWorkspace = async (workspace, expectedRevision) => {
      writes++;
      if (writes === 4) {
        if (remote.ok && remote.value)
          remote = {
            ok: true,
            value: { ...remote.value, revision: remote.value.revision + 1 },
          };
        return {
          ok: false,
          error: { code: "CONFLICT", message: "Conflict", requestId: "" },
        };
      }
      if (
        remote.ok &&
        remote.value &&
        remote.value.revision !== expectedRevision
      )
        return {
          ok: false,
          error: { code: "CONFLICT", message: "Conflict", requestId: "" },
        };
      remote = { ok: true, value: structuredClone(workspace) };
      return { ok: true, value: null };
    };
    f.services.generate = async () => ({
      change: { kind: "discussion", text: "Result" },
      explanation: "Result",
    });
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(
      await store.createProject(
        { expectedRevision: 0, name: "Project" },
        allowed,
      ),
    ).id!;
    value(
      await store.startAssistance(
        {
          expectedRevision: 1,
          projectId,
          pieceId: null,
          sourceIds: [],
          includeBrief: false,
          includeBrand: false,
          purpose: "chat",
          prompt: "Help",
          channel: "linkedin",
          selection: null,
        },
        allowed,
      ),
    );
    for (let n = 0; n < 100; n++) {
      const state = value(await store.readWorkspace(null, allowed));
      if (state.requests[0]?.status === "failed") {
        expect(state.proposals).toHaveLength(0);
        expect(writes).toBe(5);
        expect(f.bytes()).toBeNull();
        await store.dispose();
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    throw new Error("cloud failure not recorded");
  });
  it("preserves project history on rename and adopts brand changes only explicitly", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(await store.createProject({ expectedRevision: 0, name: "Original" }, allowed)).id!;
    const pieceId = value(await store.createPiece({ expectedRevision: 1, projectId, name: "Post", channel: "linkedin" }, allowed)).id!;
    value(await store.savePiece({ expectedRevision: 2, pieceId, body: { channel: "linkedin", segments: ["Reviewed text"] } }, allowed));
    value(await store.saveReview({ expectedRevision: 3, pieceId, checks, questions: [], notes: "Review history" }, allowed));
    value(await store.approvePiece({ expectedRevision: 4, pieceId }, allowed));
    const before = value(await store.readWorkspace(null, allowed));
    const originalBriefId = before.projects[0]!.briefRevisionId;
    const originalBrief = before.briefs.find(brief => brief.id === originalBriefId)!;
    value(await store.renameProject({ expectedRevision: 5, projectId, name: "Renamed" }, allowed));
    value(await store.saveBrand({ expectedRevision: 6, value: { name: "New brand", description: "", audience: "New audience", tone: "Direct", examples: "", avoid: "" } }, allowed));
    const renamed = value(await store.readWorkspace(null, allowed));
    expect(renamed.projects).toHaveLength(1);
    expect(renamed.projects[0]).toMatchObject({ id: projectId, name: "Renamed", briefRevisionId: originalBriefId });
    expect(renamed.briefs).toEqual(before.briefs);
    expect(renamed.pieceRevisions).toEqual(before.pieceRevisions);
    expect(renamed.reviews).toEqual(before.reviews);
    expect(renamed.approvals).toEqual(before.approvals);
    expect(value(await store.getDelivery({ projectId, pieceId: null }, allowed)).pieces).toHaveLength(1);
    const adoptedId = value(await store.adoptBrand({ expectedRevision: 7, projectId }, allowed)).id;
    const adopted = value(await store.readWorkspace(null, allowed));
    expect(adopted.briefs).toHaveLength(before.briefs.length + 1);
    expect(adopted.briefs.find(brief => brief.id === originalBriefId)).toEqual(originalBrief);
    expect(adopted.projects[0]?.briefRevisionId).toBe(adoptedId);
    expect(adopted.briefs.find(brief => brief.id === adoptedId)?.value).toMatchObject({ audience: "New audience", tone: "Direct" });
    expect(value(await store.getDelivery({ projectId, pieceId: null }, allowed)).pieces).toHaveLength(0);
    expect(adopted.approvals).toEqual(before.approvals);
    await store.dispose();
  });
  it("restores a source as a new revision and invalidates approval while retaining history", async () => {
    const f = fixture();
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(await store.createProject({ expectedRevision: 0, name: "Project" }, allowed)).id!;
    const sourceId = value(await store.saveSource({ expectedRevision: 1, sourceId: null, title: "Source", kind: "notes", text: "Original evidence", reference: "", tags: [] }, allowed)).id!;
    const originalSource = value(await store.readWorkspace(null, allowed)).sources[0]!;
    value(await store.linkSource({ expectedRevision: 2, projectId, sourceId, linked: true }, allowed));
    value(await store.saveSource({ expectedRevision: 3, sourceId, title: "Source", kind: "notes", text: "Updated evidence", reference: "", tags: [] }, allowed));
    const pieceId = value(await store.createPiece({ expectedRevision: 4, projectId, name: "Post", channel: "linkedin" }, allowed)).id!;
    value(await store.savePiece({ expectedRevision: 5, pieceId, body: { channel: "linkedin", segments: ["Approved text"] } }, allowed));
    value(await store.saveReview({ expectedRevision: 6, pieceId, checks, questions: [], notes: "" }, allowed));
    value(await store.approvePiece({ expectedRevision: 7, pieceId }, allowed));
    const before = value(await store.readWorkspace(null, allowed));
    expect(value(await store.getDelivery({ projectId, pieceId: null }, allowed)).pieces).toHaveLength(1);
    const restoredRevisionId = value(await store.restoreSource({ expectedRevision: 8, sourceId, revisionId: originalSource.revisionId }, allowed)).id;
    const restored = value(await store.readWorkspace(null, allowed));
    expect(restoredRevisionId).not.toBe(originalSource.revisionId);
    expect(restored.sources.find(source => source.id === sourceId)?.revisionId).toBe(restoredRevisionId);
    expect(restored.sourceRevisions).toHaveLength(before.sourceRevisions.length + 1);
    expect(restored.sourceRevisions.find(revision => revision.id === originalSource.revisionId)?.text).toBe("Original evidence");
    expect(restored.sourceRevisions.find(revision => revision.id === before.sources[0]!.revisionId)?.text).toBe("Updated evidence");
    expect(restored.sourceRevisions.find(revision => revision.id === restoredRevisionId)?.text).toBe("Original evidence");
    expect(restored.approvals).toEqual(before.approvals);
    expect(value(await store.getDelivery({ projectId, pieceId: null }, allowed)).pieces).toHaveLength(0);
    await store.dispose();
  });

  it("recovers a restored account after its first workspace read fails", async () => {
    const f = fixture();
    f.services.getAccount = () => ({ epoch: 7, configured: true, mode: "account", email: "person@example.com", aiAvailable: false });
    f.services.loadWorkspace = vi.fn().mockResolvedValueOnce({ ok: false, error: { code: "UNAVAILABLE", message: "Offline", requestId: "test" } }).mockResolvedValue({ ok: true, value: null });
    const store = await createStore(f.handle, () => {}, f.services);
    expect(value(await store.getAccount(null, allowed))).toMatchObject({ epoch: 7, mode: "account" });
    expect(value(await store.readWorkspace(null, allowed)).revision).toBe(0);
    expect((await store.createProject({ expectedRevision: 0, name: "Recovered" }, allowed)).ok).toBe(true);
    await store.dispose();
  });

});

it("creates a project folder and conversation that survive restart", async () => {
  const f = fixture();
  const store = await createStore(f.handle, () => {}, f.services);
  const projectId = value(await store.createProject({ expectedRevision: 0, name: "XYZ Brand" }, allowed)).id!;
  const folderId = value(await store.createChatFolder({ expectedRevision: 1, projectId, name: "LinkedIn", channel: "linkedin" }, allowed)).id!;
  const threadId = value(await store.createChatThread({ expectedRevision: 2, projectId, folderId, name: "Launch ideas" }, allowed)).id!;
  await store.dispose();
  const reopened = await createStore({ ...f.handle }, () => {}, f.services);
  const snapshot = value(await reopened.readWorkspace(null, allowed));
  expect(snapshot.chat?.folders).toMatchObject([{ id: folderId, projectId, name: "LinkedIn", channel: "linkedin" }]);
  expect(snapshot.chat?.threads).toMatchObject([{ id: threadId, projectId, folderId, name: "Launch ideas", archived: false }]);
  await reopened.dispose();
});

it("keeps prior requests in the previous conversation when a new thread is moved and archived", async () => {
  const f = fixture();
  const store = await createStore(f.handle, () => {}, f.services);
  const read = async () => value(await store.readWorkspace(null, allowed));
  const projectId = value(await store.createProject({ expectedRevision: 0, name: "Brand" }, allowed)).id!;
  const requestId = value(await store.startAssistance({
    expectedRevision: 1, projectId, pieceId: null, sourceIds: [], includeBrief: true, includeBrand: false,
    purpose: "chat", prompt: "Earlier message", channel: "linkedin", selection: null,
  }, allowed)).id!;
  await vi.waitFor(async () => expect((await read()).requests[0]?.status).toBe("failed"));
  const folderId = value(await store.createChatFolder({ expectedRevision: (await read()).revision, projectId, name: "X", channel: "x" }, allowed)).id!;
  const threadId = value(await store.createChatThread({ expectedRevision: (await read()).revision, projectId, folderId: null, name: "New chat" }, allowed)).id!;
  value(await store.updateChatThread({ expectedRevision: (await read()).revision, threadId, name: "New ideas", folderId, archived: true }, allowed));
  const after = await read();
  const previous = after.chat?.threads.find(thread => thread.name === "Previous conversation");
  expect(previous?.id).toBe(projectId);
  expect(after.requests.find(request => request.id === requestId)?.threadId).toBe(previous?.id);
  expect(after.messages[0]?.requestId).toBe(requestId);
  expect(after.chat?.threads.find(thread => thread.id === threadId)).toMatchObject({ name: "New ideas", folderId, archived: true });
  value(await store.updateChatThread({ expectedRevision: after.revision, threadId, archived: false }, allowed));
  expect((await read()).chat?.threads.find(thread => thread.id === threadId)?.archived).toBe(false);
  await store.dispose();
});

it("retains a running request in its original thread even if the thread is moved and archived", async () => {
  const f = fixture();
  const answer = Promise.withResolvers<Awaited<ReturnType<ContentServices["generate"]>>>();
  f.services.generate = () => answer.promise;
  const store = await createStore(f.handle, () => {}, f.services);
  const read = async () => value(await store.readWorkspace(null, allowed));
  const projectId = value(await store.createProject({ expectedRevision: 0, name: "Brand" }, allowed)).id!;
  const threadId = value(await store.createChatThread({ expectedRevision: 1, projectId, folderId: null, name: "Ideas" }, allowed)).id!;
  const folderId = value(await store.createChatFolder({ expectedRevision: 2, projectId, name: "Channel", channel: "linkedin" }, allowed)).id!;
  const requestId = value(await store.startAssistance({
    expectedRevision: 3, projectId, threadId, pieceId: null, sourceIds: [], includeBrief: true, includeBrand: true,
    purpose: "chat", prompt: "Earlier message", channel: "linkedin", selection: null,
  }, allowed)).id!;
  await vi.waitFor(async () => expect((await read()).requests[0]?.status).toBe("running"));
  value(await store.updateChatThread({ expectedRevision: (await read()).revision, threadId, folderId, archived: true }, allowed));
  answer.resolve({ change: { kind: "discussion", text: "Reviewed reply" }, explanation: "" });
  await vi.waitFor(async () => expect((await read()).requests[0]?.status).toBe("completed"));
  const completed = await read();
  expect(completed.requests[0]).toMatchObject({ id: requestId, threadId });
  expect(completed.messages.at(-1)).toMatchObject({ role: "assistant", text: "Reviewed reply", requestId });
  expect(code(await store.dismissProposal({ expectedRevision: completed.revision, proposalId: completed.proposals[0]!.id }, allowed))).toBe("CONFLICT");
  await store.dispose();
});

it("retries with the draft revisions originally included even after a new draft is created", async () => {
  const f = fixture();
  const store = await createStore(f.handle, () => {}, f.services);
  const read = async () => value(await store.readWorkspace(null, allowed));
  const projectId = value(await store.createProject({ expectedRevision: 0, name: "Brand" }, allowed)).id!;
  value(await store.createPiece({ expectedRevision: 1, projectId, name: "First draft", channel: "linkedin" }, allowed));
  const originalRevision = (await read()).pieces[0]!.revisionId;
  const requestId = value(await store.startAssistance({
    expectedRevision: 2, projectId, pieceId: null, sourceIds: [], includeBrief: true, includeBrand: true, includeDrafts: true,
    purpose: "chat", prompt: "Compare the saved drafts", channel: "linkedin", selection: null,
  }, allowed)).id!;
  await vi.waitFor(async () => expect((await read()).requests[0]?.status).toBe("failed"));
  value(await store.createPiece({ expectedRevision: (await read()).revision, projectId, name: "Later draft", channel: "linkedin" }, allowed));
  value(await store.retryAssistance({ expectedRevision: (await read()).revision, requestId }, allowed));
  expect((await read()).requests.at(-1)?.draftRevisionIds).toEqual([originalRevision]);
  await store.dispose();
});
