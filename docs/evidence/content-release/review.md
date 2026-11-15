# Independent Content first-release review

The goal is a dependable Content release that preserves private work, exact revisions, and deliberate AI edits. Review status is FAIL pending the findings below. This review inspected the domain and provider worktrees without editing application code. In-memory harnesses bundled the actual TypeScript through esbuild with native delivery replaced by a controllable test function. No live cloud or model requests were made.

## Findings

1. **P1. Expired account data falls through to device persistence.** `/tmp/content-domain-worktree/src/electron-main/features/content/store.ts:256` chooses cloud storage only while `account().mode === "account"`; its `else` writes the whole workspace locally. Reproduce with an approved cloud piece, open Export, let the account expire while the native dialog is open, then finish the dialog. The subsequent commit writes the cloud workspace to `content.workspace` before the outer epoch check returns FORBIDDEN. The in-memory reproduction returned FORBIDDEN while the local handle contained the private project. A signed-out state must never select device persistence. Guard the account identity and mode before the write and after asynchronous delivery. The coordinator has assigned this fix.

2. **P1. A targeted request accepts a whole-piece replacement.** `/tmp/content-services-worktree/src/electron-main/features/content/services.ts:188` allows `piece` for `revise`, even when the request contains a selection. Line 190 validates offsets only when the response already has kind `replaceText`. Reproduce with `Hello world, keep this.`, selecting only `world`, then a schema-valid provider response of kind `piece` containing unrelated replacement text. The actual adapter accepted that response in the in-memory harness. `/tmp/content-domain-worktree/src/electron-main/features/content/store.ts:845` then replaces the whole body on Apply. This violates F16 preservation of unrelated text. Require a matching selection replacement and enforce the original request target/range on edited proposals too. The coordinator has assigned provider and owner fixes.

3. **P1. Completion persistence failure leaves assistance permanently running without an error.** `/tmp/content-domain-worktree/src/electron-main/features/content/store.ts:981` awaits the queued completion but discards its Result. `commit` returns failures instead of throwing, so the catch does not run. The controller is then removed at line 1031. Reproduce by creating a project, starting assistance, allowing the pending and running commits, returning a valid provider result, and injecting `ResourceWriteError(false)` on the completion write. The actual owner returned a readable workspace with `status: "running"`, `error: ""`, zero proposals, and no operation remaining to finish it. The harness observed four writes and this exact state. Account CAS conflicts can take the same path. F19/F34 require a visible failure and recovery action. Handle the failed completion Result and expose a durable or explicitly transient recovery state without automatically replaying an uncertain mutation.

## Scope and evidence limits

The earlier X numbering defect was fixed while the review ran. It is excluded from current findings. UI draft retention, refresh coalescing, derived ready queue, provider error mapping, and length validation were already under active work and were excluded as requested.

Live authentication, cross-device access, and live model output are UNAVAILABLE because the user intentionally left those services unconfigured. This is an accepted limitation, not an independent defect. Native Electron and UI checks were not run by this reviewer. Existing owner tests were inspected but are not represented here as independently executed tests.

The inspected files retain process-root separation and use the declared Main owner for durable state. No sandbox bypass, browser persistence, generic IPC bridge, or inline policy suppression was found in this scope. This is a scoped source inspection, not a replacement for the architecture gates.

## Comment audit

Application files edited by reviewer: none. Comment deletions: 0. MUST KILL flags: none. The one `savePiece` contract comment explains the returned revision ID needed by callers and was kept as API contract documentation. URLs inside string literals are not comments. No suppression comments were found.
