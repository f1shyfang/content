# Content cloud setup

The account workspace is deployed to Supabase project `tnlaeeyenowarngrzops`. Migration `20261115133527_content_account_workspace` applies the existing Content schema without changing the Electron process boundaries.

The application implementation is in `/home/micha/.codex/worktrees/ddb8/content`. This checkout contains Content, the account adapter and the cloud deployment evidence. On 2026-11-16, the implementation chat integrated the handoff from `Configure deferred cloud check` and enabled cloud startup at the user's request.

## Start the configured application

Run these commands in the implementation worktree.

```sh
cd /home/micha/.codex/worktrees/ddb8/content
npm run dev:cloud
```

The ignored `artifacts/content-cloud.env` contains the project origin and publishable key. Its permissions are `600`. It contains no service-role key. The existing `.env.local` supplies the separately configured AI credential.

`dev:cloud` runs generation and architecture checks, then loads both files directly into Electron Forge. Do not substitute `node --env-file=... --run dev`: the tested Node runtime did not forward those file-loaded values to the script. Close any running Content development instance first, because a second instance only focuses the existing process and cannot change its configuration. When no remembered account is restored, the opening Account panel should show sign-in controls and **Assistance is available.**

Plain `npm run dev:ai` loads only the AI file. To explicitly return to device-only mode in this configured checkout, run `env -u CONTENT_SUPABASE_URL -u CONTENT_SUPABASE_ANON_KEY npm run dev:ai`. Cloud configuration remains in its separate file, so the opt-in AI verification command continues to run without cloud.

For a fresh clone, create the two ignored files locally. Put `OPENAI_API_KEY` in `.env.local`. Put `CONTENT_SUPABASE_URL` and `CONTENT_SUPABASE_ANON_KEY` in `artifacts/content-cloud.env`, using the project HTTPS origin and publishable key. Restrict both files to mode `600`. Never use a secret or service-role key in the application. See [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys).

The configured WSL host also has a `~/.local/bin/content` launcher for the hardened packaged app and protected keyring. It uses a persistent packaged profile. See [WSL launch and keyring maintenance](content-wsl-host.md). The launcher is local host configuration and is not installed by cloning this repository.

## Account behavior

Cloud mode restores a remembered account when available. Otherwise create an account or sign in through the Account panel. Existing device-only work is not migrated or deleted. To access that device workspace again, use the same development or packaged profile without cloud variables. Development uses a separate profile from the packaged app. Select **Remember this device** before signing in to restore the account and last project section after a full restart. This option requires protected OS storage.

Access tokens stay in Main memory and refresh automatically. Remembered refresh credentials use OS encryption in a separate account resource; session-only sign-in requires authentication after restart. Revoked credentials require sign-in again. See [session lifecycle](content-sessions.md). Cross-device saves use expected-revision comparison. A stale writer must reload before resubmitting. Account data is not cached in the device workspace file.

On graceful close, Content aborts its own unfinished AI requests and saves them as interrupted so they can be retried after sign-in. It reloads the latest cloud workspace before that revision-checked write and preserves requests owned by other devices. Forced termination, expired sessions or a failed shutdown write can still leave a request marked running. Use Stop and then Retry after reopening in those cases.

The current project's Auth settings allow email signup and automatically confirm email addresses. This is the existing project setting. Email verification has not been enabled or tested by this task.

## Default Supabase recovery

Content uses the standard Supabase recovery-email request. The custom numeric-code flow, template modification and related SMTP or plan-upgrade prerequisite were removed at the user's request on 2026-11-16. The default link-based template was already active and remains unchanged.

The Site URL and exact redirect allowlist now use `https://content-account-recovery.vercel.app/`. Real email delivery, password reset and new-password Content sign-in pass, including saving and reopening a project. The default template remains unchanged. Built-in email delivery is limited to organization team-member addresses. See [recovery setup and verification](content-recovery.md).

The earlier [entitlement rejection](evidence/content-cloud-recovery/result.json) and prepared template are retained as historical evidence only. Do not apply that obsolete template as part of setup.

## Verification results

The subsequent [combined cloud and live AI test](content-cloud-live.md) passed 12 checks across three full application processes. It exercised real AI proposals, approval and delivery, exact account restoration after reopening, and graceful-close interruption. Both temporary accounts were revoked and removed. That run did not test password recovery; the current default-email behavior is documented above.

The integration on 2026-11-16 rechecked the project URL, both migrations and security advisories. Nine configuration and read-only endpoint checks passed. The first launch exposed an environment-forwarding failure in the handoff command; `dev:cloud` now loads both files directly into Forge. [Integration evidence](evidence/content-cloud-integration/summary.json) records the current launch separately from the earlier account workflow tests. No accounts or workspace records were created during this integration.

The original [live results](evidence/content-cloud/live-results.json) record 27 PASS, 0 FAIL and 1 UNAVAILABLE. Email confirmation and recovery were unavailable in that run. The later default-recovery test passed for a team mailbox, as documented above. REST checks prove owner-only reads, denied direct writes, anonymous denial and one winner from two independent sessions racing the same revision.

The [Electron report](evidence/content-cloud/electron-report.json) proves visible sign-in, project creation, sign-out privacy, signed-out restart, remote project restoration and second-account isolation. Both process phases exited cleanly with sandbox and isolation enabled. The tested build remained unchanged during verification. The tests used two temporary accounts with synthetic content. Both accounts were globally signed out and deleted. [Cleanup evidence](evidence/content-cloud/cleanup.json) records zero remaining test users, sessions and workspaces.

The first test preflight rejected an invalid signup fixture. Its failed result remains in [preflight-failure.json](evidence/content-cloud/preflight-failure.json). The corrected fixture passed. No product code changed.

The two focused mocked account and owner test files also passed 36 tests. Those tests supplement the live evidence. They do not replace it.

## Deployment evidence

The deployed SQL is [content-cloud.sql](content-cloud.sql). Its SHA-256 is `a3673ac98cc4613a0f8822eb4092b0660f3beaf906227ac470e6b8c258eb1c01`, identical to the implementation chat's draft at deployment time. It is already applied. Do not rerun its CREATE statements on the same project.

The [database audit](evidence/content-cloud/database-audit.json) records enabled RLS, owner-only SELECT, no direct authenticated writes, denied anonymous function execution, empty function search paths and the private definer owner. The API advertises only `public` and `graphql_public` as exposed schemas. Post-deployment security and performance advisors returned no lints. A second migration applies [content-cloud-policy.sql](content-cloud-policy.sql) to evaluate the authenticated user once per query. The initial database audit predates this equivalent policy expression change. [Migration records](evidence/content-cloud/deployment.json) identify both applied versions.

The separate default-recovery live run now verifies delivery and completed reset for a connected team mailbox. Arbitrary customer-address delivery remains outside the current built-in mail configuration. This deployment does not claim signing, other operating systems, AI factual reliability or hosted CI acceptance.
