# Content cloud setup

The deferred account workspace is deployed to Supabase project `tnlaeeyenowarngrzops`. Migration `20261115133527_content_account_workspace` applies the existing Content schema without changing the Electron process boundaries.

The application implementation is in `/home/micha/.codex/worktrees/ddb8/content`. This checkout contains the foundation plus the cloud deployment evidence. The active implementation chat is `Implement Content F01–F34`.

## Start the configured application

Run these commands in the implementation worktree.

```sh
cd /home/micha/.codex/worktrees/ddb8/content
node --env-file=.env.local --env-file=artifacts/content-cloud.env --run dev
```

The ignored `artifacts/content-cloud.env` contains the project origin and publishable key. Its permissions are `600`. It contains no service-role key. The existing `.env.local` supplies the separately configured AI credential.

The separate file preserves the other chat's cloud-disabled AI verification commands. Plain `npm run dev:ai` still runs without cloud unless the shell already defines cloud variables. The cloud startup command above explicitly enables it.

## Account behavior

Cloud mode starts signed out. Create an account or sign in through the Account panel. Existing device-only work is not migrated or deleted. To access that device workspace again, start without the cloud environment file and without cloud variables in the shell.

Sessions exist only in Main memory. Restart and token expiry require signing in again. Cross-device saves use expected-revision comparison. A stale writer must reload before resubmitting. Account data is not cached in the device workspace file.

The current project's Auth settings allow email signup and automatically confirm email addresses. This is the existing project setting. Email verification has not been enabled or tested by this task.

## Recovery remains deferred

The app expects an emailed numeric recovery code. The [prepared template](evidence/content-cloud-recovery/recovery-email.html) includes `{{ .Token }}` and instructions for the Content Account panel.

The Management API rejected the template update with HTTP 400 and `entitlement_required` for `auth.email_templates`. Supabase requires custom SMTP or a paid plan for template modification on this project. Readback confirmed that the existing link-based recovery template and subject remain unchanged. No plan, SMTP setting or application code changed.

The user chose to leave code-based recovery blocked for now. No recovery email was sent and no test account was created in this attempt. Delivery and code-based password reset remain UNAVAILABLE. [Attempt evidence](evidence/content-cloud-recovery/result.json) preserves the rejection separately from the previous passing cloud checks.

Resume by configuring custom SMTP or upgrading the project plan, applying the prepared template through the Management API, and testing inbox delivery and password reset through the app. The connected Gmail mailbox is available for the delivery test. [Supabase email-template documentation](https://supabase.com/docs/guides/auth/auth-email-templates) describes the template variables and API fields.

## Verification results

The [live results](evidence/content-cloud/live-results.json) record 27 PASS, 0 FAIL and 1 UNAVAILABLE. The unavailable result is email confirmation and recovery. REST checks prove owner-only reads, denied direct writes, anonymous denial and one winner from two independent sessions racing the same revision.

The [Electron report](evidence/content-cloud/electron-report.json) proves visible sign-in, project creation, sign-out privacy, signed-out restart, remote project restoration and second-account isolation. Both process phases exited cleanly with sandbox and isolation enabled. The tested build remained unchanged during verification. The tests used two temporary accounts with synthetic content. Both accounts were globally signed out and deleted. [Cleanup evidence](evidence/content-cloud/cleanup.json) records zero remaining test users, sessions and workspaces.

The first test preflight rejected an invalid signup fixture. Its failed result remains in [preflight-failure.json](evidence/content-cloud/preflight-failure.json). The corrected fixture passed. No product code changed.

The two focused mocked account and owner test files also passed 36 tests. Those tests supplement the live evidence. They do not replace it.

## Deployment evidence

The deployed SQL is [content-cloud.sql](content-cloud.sql). Its SHA-256 is `a3673ac98cc4613a0f8822eb4092b0660f3beaf906227ac470e6b8c258eb1c01`, identical to the implementation chat's draft at deployment time. It is already applied. Do not rerun its CREATE statements on the same project.

The [database audit](evidence/content-cloud/database-audit.json) records enabled RLS, owner-only SELECT, no direct authenticated writes, denied anonymous function execution, empty function search paths and the private definer owner. The API advertises only `public` and `graphql_public` as exposed schemas. Post-deployment security and performance advisors returned no lints. A second migration applies [content-cloud-policy.sql](content-cloud-policy.sql) to evaluate the authenticated user once per query. The initial database audit predates this equivalent policy expression change. [Migration records](evidence/content-cloud/deployment.json) identify both applied versions.

Full F01 release acceptance still requires recovery email evidence. This deployment does not claim signing, other operating systems, AI factual reliability or hosted CI acceptance.
