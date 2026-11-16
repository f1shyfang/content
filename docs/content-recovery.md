# Default Supabase password recovery

Content's default recovery email now leads to [the hosted reset page](https://content-account-recovery.vercel.app/). Supabase's Site URL and exact redirect allowlist both use that HTTPS address. The default email template is unchanged. No numeric code, custom email template, SMTP change or plan upgrade was needed for the verified flow.

## Reset your password

1. In Content's opening Account panel, enter your account email and select **Send recovery email**.
2. Open the link in the email. Check the account address shown on the reset page.
3. Enter and confirm a new password, then select **Update password**.
4. Return to Content and sign in with your new password.

A missing, expired or reused link asks you to request another email. Reloading the page also requires a fresh link because it does not retain credentials. If a network failure leaves the change uncertain, try the new password in Content before requesting another email. The page never automatically retries a password change.

## Hosting and security

The site consists of the five files in `web/recovery`. Vercel project `content-account-recovery`, ID `prj_qXf9BSufSAaQarpRwBFwm6nFAplZ`, belongs to team `team_pd9HhgflntwKiC7xVcTl9olP`. The production deployment is `dpl_F3c1ayfyhowpST9vrmuKDPjztoCV`. Only those static files are deployed. The repository, Electron bundles and local environment files are not exposed by the site.

The page removes the recovery fragment from the URL, validates the account with Supabase, and keeps its bearer token only in memory. It sends the password to the fixed Supabase Auth endpoint, closes the recovery session, clears its fields and directs the user back to Content. It does not retain the refresh token or use browser persistence, analytics or remote scripts. Logout does not immediately invalidate an already-issued access JWT; its validity is bounded by the provider's expiry.

CSP permits scripts and styles only from the same origin and connections only to the Content Supabase project. Responses use `no-store`, `no-referrer`, `nosniff` and frame denial. The standalone site is explicitly classified by `scripts/architecture/recovery-site.ts`. Its files cannot enter any Electron process bundle. The desktop IPC contract is unchanged.

Supabase's built-in mail service currently limits recipients to organization team-member addresses. Real delivery was verified to a connected team mailbox. Delivery to arbitrary customer addresses is outside this evidence and requires an appropriate mail-service configuration. No SMTP configuration was changed. See [Supabase's hosted Auth testing guidance](https://supabase.com/docs/guides/auth/testing-auth-flows) and [SMTP limits](https://supabase.com/docs/guides/auth/auth-smtp).

## Verify and redeploy

Run `npm run test:recovery` for the deterministic browser and source-admission checks. CI runs that command after installing Chromium. Run `npm run build` and the Electron regression suite when changing the integration.

To redeploy the static page, use the authenticated Vercel CLI from the repository root:

```sh
vercel deploy web/recovery --project prj_qXf9BSufSAaQarpRwBFwm6nFAplZ --scope team_pd9HhgflntwKiC7xVcTl9olP --prod --skip-domain --yes
vercel promote <verified-deployment-id> --scope team_pd9HhgflntwKiC7xVcTl9olP --yes
```

Check the staged deployment's exact file hashes, headers and browser behavior before promotion. Keep the stable production URL in Supabase. Git pushes do not automatically redeploy this separate site.

The opt-in `tests/recovery/live.check.ts` requires a private `account.json` fixture in `CONTENT_RECOVERY_FIXTURE_DIR`, cloud variables, a production Electron build and a sandbox-capable display. The fixture contains an isolated account's `email`, current `password` and `newPassword`. Confirm the mailbox has no existing real account before creating the fixture. The test sends a real email, then waits for its verified project recovery link in a mode-600 `recovery-link.txt`. It does not generate a substitute link. Never commit either file or raw mail. After the run, revoke the test account's sessions, delete only that account and its workspace, and remove the private files.

## Verification evidence

The [live report](evidence/content-recovery-live/summary.json) records nine passing checks across real email delivery, the hosted reset form, old-password rejection, new-password Content sign-in, project save, full restart and sign-out. The original emailed link was rejected on reuse. The deployed page operated under its production CSP and kept browser storage empty. Two emails were sent to one temporary account. Sessions and test records were removed afterward.

Nine deterministic browser scenarios also pass. They cover invalid links, password validation, duplicate submissions, provider errors, uncertain mutation outcomes and logout failure. Nine architecture checks verify static admission and reject browser persistence, secret configuration, extra executables, unsafe headers and cross-process imports.

The first live attempt completed recovery and sign-in but failed when its test tracing state conflicted with the shared restart routine. That test issue was fixed and the complete flow passed on the next attempt. [The initial result](evidence/content-recovery-live/initial-live-summary.json) is retained. Earlier [default-request-only evidence](evidence/content-default-recovery/summary.json) and [custom-template rejection](evidence/content-cloud-recovery/result.json) remain historical.
