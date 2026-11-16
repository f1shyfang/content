---
name: verify-content-account
description: Check Content remembered-account races when changing token refresh, credential writes, resume cursors, sign-out, account replacement, or the account owner port. Exhaustively replay bounded schedules against the real TypeScript owner.
---

Verify the account owner before accepting a relevant change. A late refresh or navigation write must neither restore removed authority nor roll a saved rotated credential back to an older token. Otherwise an account can reappear after sign-out or lose the credential needed to resume.

Read `AGENTS.md`, `docs/electron-architecture-handoff.md`, and `docs/interfaces.md` before changes. Product fixes require a user request; this verification skill alone authorizes checking and reporting findings. Preserve process roots, resource ownership, and security policy.

## Run and interpret

From the repository root, after `npm ci`, run:

```sh
npx --no-install vitest run tests/main/content/account-schedules.test.ts
```

The runtime is pinned by `package-lock.json`: Vitest 5.1.0; the recorded run used Node 26.13.0. No TLA+ installation, live account, network provider, Electron launch, display, or keyring is needed. The normal run takes less than one second after dependency installation on the recorded host. This test is also discovered by `npm test`.

Read `artifacts/account-verification/report.json` together with the runner exit code. Exit 0 plus completed report PASS means the declared finite scope passed. A completed FAIL report plus exit 1 is a property violation. Missing dependencies, interrupted exploration, a timeout, a changed fixture that cannot initialize, an invalid replay, or exceeded exploration limits mean UNAVAILABLE; never call these PASS. The runner starts its report as UNAVAILABLE so an unfinished run cannot reuse a previous PASS. An import failure can occur before that write: always require fresh runner output and a newly produced completed report.

For each reported trace, translate `start:timer` as the real refresh timer firing (with a token caller joining the refresh), `start:cursor` as `setCursor`, `start:token`/`token2` as token callers, and `start:replaceAccount` as `beginAuth` followed by remembered `accept` for the other synthetic user. `refresh-N` completes the provider call; `replace-N` completes the Nth credential replacement after fixture setup. `before` leaves the file intact and rejects; `after` installs the entire candidate and then rejects; `ok` installs and acknowledges it. These model the executor's failure sides of rename; they do not simulate a filesystem.

The checker keeps a shortest trace by number of external actions for each violated property, preferring fewer replacement faults on ties. Tell it in account/navigation terms. Do not weaken a property or mark an expected finding green. Open the matching owner code and determine whether the trace represents a code bug or a bad assumption. If a callback/await changes, update the scheduler before trusting its result.

## Coverage and synchronization

Last committed sync anchor: `66cbecbc4436cccb3d2486191b66c9d821953c4d`. The authorized working-tree fix has also been mapped and checked: `account.ts` SHA-256 is `7d68ac439d80794a64b6622c7ee232768df557a535d28188819b3f307ec1218c`. It moves update-failure handling inside the serialized operation, advances generation, clears the refresh timer and session, advances epoch, and notifies before the queue can admit another update. The checker boundaries and properties are unchanged. The report records source and lock hashes. Neither the fix nor the checker is claimed committed at the anchor.

| Source | Functions and role |
| --- | --- |
| `src/electron-main/features/content/account.ts` | `createAccount`, `schedule`, `write`, `updatePayload`, `refresh`, `beginAuth`, `accept`, `token`, `signOut`, `setCursor`, `snapshot`, `getCursor`, `dispose`; executed directly |
| `src/electron-main/features/content/account-types.ts` | `Account`, `Session`, `AccountProvider`, `Protection`, `Cursor`; finite fixture inputs and async ports |
| `src/electron-main/persistence/executor.ts` and `errors.ts` | `createFixedHandle.replace`, `ResourceWriteError`; reviewed to justify before/after replacement outcomes, not executed by this check |
| `src/electron-main/features/content/store.ts` | `enqueue`, `saveResume`, `signOut`; caller serialization reviewed, not verified |
| `src/electron-main/features/content/services.ts` | account initialization, token access, sign-in/sign-out integration; caller context reviewed, not verified |
| `tests/main/content/account-schedules.test.ts` | fixtures, scheduler, six checks and exploration bounds |
| `tests/main/content/account-session.test.ts` | two targeted before/after-failure regressions using a real temporary resource; verifies rejection without another write, preserved file contents and explicit sign-out recovery |

Compare covered files with the sync commit using `git diff 66cbecbc4436cccb3d2486191b66c9d821953c4d --` followed by their paths, including staged and unstaged edits; inspect untracked covered files separately. If any changed, inspect every relevant await/callback, write, generation guard and caller admission rule. Advance the sync commit only after confirming that the checker and its assumptions still describe the code at the new commit; record remaining working-tree differences separately. A rerun alone does not establish synchronization.

## Properties, bounds, and limitations

The checker replays every enabled external action choice without randomness or state pruning. Between external actions it drains the real Promise microtask queue. Only provider replies and resource replacements are controllable asynchronous boundaries; synchronous owner blocks remain indivisible exactly as in JavaScript. Timers and Date are controlled by Vitest. Every replay owns a new account and drains/disposes it afterward; cleanup is excluded from findings.

| Check | Promise and harm prevented |
| --- | --- |
| `NoRotatedTokenRollback` | In the timer/cursor scenario, once the rotated token reaches the file, no later non-null replacement writes the old token. Prevents navigation from losing rotated credentials. |
| `NoAuthorityAfterSignOut` | After sign-out starts, observed snapshots remain signed out, with no remembered payload or cursor. Prevents late work restoring local account authority. |
| `DurableSignOut` | At quiescence after sign-out reports success, the file is a null tombstone. Prevents a successfully forgotten account returning on restart. |
| `SingleRefresh` | Each bounded history calls the provider at most once. Prevents concurrent callers rotating the same token independently. |
| `NoOldAccountRestoration` | After successful replacement-account acceptance and quiescence, file identity/token and snapshot email belong to the new user. Prevents stale refresh replacing the new account. |
| `RotationPreservesCursorAndEpoch` | When timer refresh and cursor save both succeed, the file has the rotated token and requested cursor, memory has that cursor, and epoch stays unchanged. Prevents successful operations losing navigation or clearing open work. |

Four scenario families start each listed operation exactly once: timer+cursor; token+cursor+signOut; two token callers; token+cursor+replacement-account. All provider outcomes (`ok`, `invalid`, `offline`, mismatched user) are enumerated except timer+cursor, which uses `ok`. All replacement outcomes (`ok`, before failure, after failure) are enumerated in timer+cursor and sign-out; the other families use successful replacements. Two synthetic identities, one non-null cursor, one initial token and one rotated token per identity suffice for these specific comparisons; this is not all-input verification. Each history completes every enabled operation and external completion. A 24-action/100,000-prefix-per-family guard refuses an unexpectedly enlarged exploration.

No general-purpose sound TypeScript verifier is used here. This is bounded exhaustive generated-schedule testing of the real owner, chosen over a separate TLA+ design model to keep the check directly sensitive to source edits. It proves no unbounded theorem. It does not verify arbitrary input strings, every possible owner call history, refresh retries over time, initialization races, disposal races, protection failures, crashes, physical disk durability, provider token-reuse policy, real cryptography, IPC, Renderer behavior, workspace isolation, or the full application. Some direct owner-port overlaps overapproximate the serialized Main callers. The timer/cursor counterexample uses a real independent refresh timer, so Main's workspace queue does not exclude it. Keep the existing session/Electron/security tests for those separate scopes.

## Current result and regression evidence

The current completed run is **PASS** for all six properties across 1,701 completed schedules. A failed update now invalidates its generation inside the serialized operation, so a queued cursor update is rejected before it can replace the file. The smaller state space follows from eliminating those stale writes; no checker property or scenario was weakened. Seven deliberate source mutations are detected, and restoring the scratch source returns an identical PASS report. Read `docs/evidence/content-account-verification/fix-summary.json` for current evidence.

The same fixed source subsequently passed the full Electron/live-provider follow-up, including real Supabase remembered restart and protected OS storage. See `docs/evidence/content-account-verification/electron-followup/summary.json`; the initial standalone AI timeout remains recorded separately from the passing complete rerun.

The original **FAIL** is preserved in `docs/evidence/content-account-verification/summary.json` and `baseline.json`. Timer refresh installed a rotated token but failed its durability acknowledgment; the old error handler entered `forgetFailed` without changing `generation`. An already queued cursor update then passed its generation check and replaced the file using the old token. This could discard a remotely rotated credential; it did not demonstrate a successful sign-out being undone or a cross-account disclosure. The user subsequently authorized the product fix.

For changes to the checker or its properties, run:

```sh
node .agents/skills/verify-content-account/scripts/check-mutations.mjs
```

This installs the locked test runtime in a temporary tree, copies current product source and the checker there, and makes seven deliberate source mutations: remove refresh sharing, remove generation guards, omit durable sign-out, allow stale account refresh, discard cursor updates, capture payload before entering the write queue, and omit generation invalidation on update failure. Every named property must catch its matching mutation. The payload-capture mutation must produce a rollback with successful writes only; the failure-guard mutation must produce a post-replacement-failure rollback. It then restores the copied source and requires an identical baseline report. The actual working tree is never mutated. Read `artifacts/account-verification/mutations.json`; a script error, missing counterexample, or changed mutation anchor is failed validation, not a passing check. The script removes its own temporary tree on completion.

If intended product behavior changes, revise the plain-language promise and scope before adjusting assertions, then repeat the mutation pass. Keep findings explicit until fixed under a separate authorized product change. Use `$pstack-maintain-formal-verification-skill` to reconcile verification after changes that were not checked at the time.
