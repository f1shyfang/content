# Stay signed in and resume your work

Select **Remember this device** before signing in or creating an account. On the next full launch, Content refreshes the saved session and opens the last active project and section. Leaving the project view clears the saved location. Missing or archived projects fall back to the project list. Only saved work is restored; unsaved editor text is not a crash-recovery feature.

Without remembering, authentication lasts for the current process. Access tokens still refresh while the app is running. Signing out clears the private workspace view and removes the saved credential and location. If local clearing fails, Content reports that it could not forget the session and offers **Retry sign out**. It does not claim that the device has forgotten a credential after a failed write.

Cloud and live AI remain enabled through `npm run dev:cloud`. Email delivery setup remains deferred. This feature makes no SMTP, recovery-template, backend-schema or billing change.

## Protected storage

Main owns `content.account` separately from `content.workspace`. The account record contains a version and encrypted payload, or a null tombstone. The payload binds the refresh token and location to the configured Supabase origin and immutable user ID. Passwords and access tokens are not persisted. Tokens and cryptography methods never appear in the Desktop contract. Account workspace content remains in cloud storage.

Electron safeStorage provides OS encryption. The pinned Electron 45 implementation uses the synchronous API so Linux's selected backend can be checked explicitly. Only `gnome_libsecret`, `kwallet`, `kwallet5` and `kwallet6` are accepted on Linux. `basic_text`, unknown backends, unavailable storage and unsupported operating systems disable remembering. There is no plaintext or browser-storage fallback. The synchronous Electron API is deprecated; migration to its asynchronous replacement requires evidence that the selected provider protects the encryption key. A successful encryption round trip alone does not establish that protection. [Electron safeStorage documentation](https://www.electronjs.org/docs/latest/api/safe-storage).

During the original implementation tests, the ordinary WSL host had no Secret Service keyring. That run verified unavailable-storage behavior separately. Positive Linux coverage used real GNOME Keyring on an isolated D-Bus session, with packages extracted into a test-owned temporary directory. Those tests did not change the host keyring.

A subsequent [actual-host setup](content-wsl-host.md) installed a user-local protected GNOME Keyring and verified encryption, locking after service restart, user unlock and decryption in a new Electron process. Remember this device is now available on that host. Windows DPAPI and macOS Keychain paths are implemented but are not covered by this Linux runtime evidence.

## Refresh and failure behavior

One refresh operation serves concurrent requests for the same account. Rotation preserves the account epoch and open drafts. Credential and cursor changes serialize through the same owner so navigation cannot overwrite a newly rotated token. Restoring credentials requires a successful provider refresh and matching user ID before any account workspace is exposed.

Transient outages keep the encrypted credential for retry and never open a device workspace. Revocation or an identity mismatch clears account authority. Late refresh, navigation and cloud responses cannot reinstall a signed-out or replaced account. Workspace mutations are never automatically replayed after uncertain outcomes.

Supabase permits limited refresh-token reuse for recovery from lost responses. That does not guarantee recovery after every crash between remote token rotation and local persistence. Reauthentication can still be required. [Supabase session documentation](https://supabase.com/docs/guides/auth/sessions).

A credential persistence fault stops remembered rotation until it is reconciled by an explicit account action. The existing atomic persistence executor distinguishes failures before replacement from uncertain outcomes after replacement. Normal shutdown drains accepted credential and workspace writes; forced termination is not a durability guarantee.

## Reproduce verification

Run `npm test`, `npm run lint`, `npm run build` and `npm run arch:test-negative` for the static and unit gates. Run the existing Electron and package suites against the production build. New standalone commands are:

- `npm run test:sessions:storage` checks real safeStorage encryption across two Electron processes and refusal of a basic backend. It requires a real protected Linux keyring for a passing positive case.
- `npm run test:sessions` runs the app through full process restarts with a controlled synthetic Auth provider and real OS encryption. It covers saved location, exact approved export, session rotation and adverse lifecycle conditions.
- `CONTENT_SESSION_EXPECT_UNAVAILABLE=1 npm run test:sessions` verifies the real app refuses remembering on a host without protected storage.
- `CONTENT_LIVE_ACCOUNT_FILE=/path/to/private-fixture.json npm run test:sessions:live` uses the second synthetic account in the mode-600 fixture described in [combined cloud verification](content-cloud-live.md). It exercises real Supabase sign-in, remembered restart, exact approval/export, sign-out and session-only restart. The caller owns provisioning and cleanup.

Use an isolated display/profile and keyring for these tests. Never use a personal account or override the production credential backend to make a test pass. Test-only provider interception and save-destination substitution are disclosed in the evidence. Neither is shipped in the app.

## Verified on 16 November 2026

| Check | Result |
| --- | --- |
| Architecture rejection, admission and shared-purity fixtures | PASS, 435 across all constituent suites |
| Unit, preload and generator tests | PASS, 228 + 6 + 6 tests |
| Controlled session workflow with real OS encryption | PASS, 11 checks across 8 full processes |
| Real Supabase remembered session | PASS, 5 checks across 4 full processes |
| Actual app without protected storage | PASS, disabled remembering and transient sign-in across 2 full processes |
| Standalone real OS-crypto restart and refusal | PASS, 3 checks |
| Combined cloud and live AI workflow | PASS, 11 checks across 3 full processes |
| Existing Electron groups | PASS, all 6 groups |
| Automation package, native hardened launch and fuses | PASS, all 6 checks |
| Independent lifecycle, generated-copy and export review | PASS, no remaining findings |

[Verification summary](evidence/content-sessions/summary.json), [command evidence](evidence/content-sessions/commands.json), [session evidence](evidence/content-sessions/controlled.json), [real cloud evidence](evidence/content-sessions/live-session.json), [unavailable-storage evidence](evidence/content-sessions/unavailable-storage.json), [OS-crypto evidence](evidence/content-sessions/storage.json), [combined live AI evidence](evidence/content-sessions/combined-ai.json), [Electron groups](evidence/content-sessions/e2e.json), [package checks](evidence/content-sessions/package.json) and [independent review](evidence/content-sessions/review.json) preserve the scopes separately.

The combined AI run covered source and brief entry, angles, LinkedIn and X generation, explicit application, manual editing, review, exact approval, copy/export, publication history, full-process reopening and interrupted-request shutdown. Independent review found the samples supported by the synthetic source. This remains sample evidence, not a guarantee of factual reliability.

The final session run also covers **Create account** forwarding the remember choice. This UI follow-up occurred after the combined AI run; the Main AI and cloud implementations are unchanged. Full session, Electron and package checks were rerun after it. The evidence records each run separately. A final whitespace-only cleanup does not change the runtime bundles; their equality is checked before shipping.

Two initial controlled-session runs failed on test timing assumptions during offline retry. The test now waits for each bridge response in a bounded Node-side loop and respects the retry delay. Those [initial failures](evidence/content-sessions/initial-failures.json) remain recorded separately from the passing rerun. No production fallback was added to satisfy the test.

Both synthetic cloud accounts were globally signed out and deleted after verification. No test email was sent. Actual-host protected storage was verified in the separate follow-up linked above. Windows and macOS runtime coverage, general-user email delivery and universal power-loss durability remain outside the verified scope.

The Model the Domain principle put credential and cursor updates in one atomic owner. Prove It Works required full process restarts with a real keyring and real provider, with simulated-provider results labeled separately.
