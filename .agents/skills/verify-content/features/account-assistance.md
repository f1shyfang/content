# Account and assistance

Creators can use a private account, resume saved work, and choose contextual AI assistance whose changes remain reviewable proposals.

## Sub-features

- `account`: sign-in, account creation, sign-out and privacy.
- `remember-resume`: protected remembering, refresh, restart and sign-out clearing.
- `recovery`: default email link and the separate hosted reset page.
- `chat-context`: optional panel, source/brief/brand/history/review selection and discussion.
- `proposal`: angles, drafts and selected revisions; Edit, Apply, Dismiss, stale protection, Stop and Retry.

## How to get to it (user POV)

- Cloud-configured startup opens **Access your workspace** with **Account**, **Email**, **Password**, **Remember this device**, **Sign in**, **Create account**, and **Send recovery email**. Account controls also live in **Brand & account**. An active account offers **Sign out**.
- The recovery email leads to the separately hosted browser page; it is not an Electron route.
- Open a project and click **Open chat**. **Context for this request**, **Request type**, **Message**, and **Send request** control requests. Proposal cards offer the applicable **Edit**, **Edit angles**, **Use this angle**, **Apply**, and **Dismiss** actions. Pending request rows have **Stop** and retryable rows **Retry**.

## Driving it with Playwright Electron

Preconditions: the default skill proof is intentionally offline. Live account/remember/recovery journeys require separately authorized synthetic accounts, the configured backend and, for remembering, protected OS storage. Live assistance requires an explicitly supplied approved key and sends synthetic selected content to a billable provider. None is implied by a local project PASS. Read `docs/content-service-setup.md`, `docs/content-cloud-live.md`, `docs/content-sessions.md`, and `docs/content-recovery.md` before those modes.

- **Offline state.** Open **Brand & account** after the helper's device-mode doctor. Require **Work stays on this device. Cloud access is not configured, so cross-device access is unavailable.** and **Assistance is unavailable. Manual writing remains available when your workspace is open.** `content-local.check.ts` opens chat, excludes every context category, sends a request, observes a failed request with no proposal, explicitly retries once, and verifies retained flags/history and usable manual writing across restart. This proves graceful offline behavior, not proposal generation.
- **Sign in/create.** In an authorized isolated cloud scenario, fill visible **Email**/**Password** using the private synthetic fixture; optionally check **Remember this device** only when enabled. Click **Sign in** or separately **Create account**; require **Projects** for an active account, or the actual email-confirmation state for signup. Without remembered authority, restart must require sign-in; with it, restart must restore the saved project section. Never put fixture values in evidence.
- **Sign out/privacy.** Open **Brand & account**, click **Sign out**, and require **Access your workspace** and private content absent. Sign in as the second isolated test identity; require no first-account records. Reauthenticate as the original account and require exact saved records. Compare read-only remote state as well as UI for real cloud proof.
- **Remembering command.** `CONTENT_SESSION_EXPECT_UNAVAILABLE=1 xvfb-run -a npm run test:sessions` exercises unavailable storage with controlled Auth. For protected positive coverage use `xvfb-run -a npm run test:sessions:storage` and `xvfb-run -a npm run test:sessions` in an isolated real protected keyring. These suites substitute Auth and Save selection; they do not prove live Supabase. The live command is `xvfb-run -a npm run test:sessions:live` with `CONTENT_LIVE_ACCOUNT_FILE` pointing to the private fixture documented in `docs/content-cloud-live.md` and the ignored env files present.
- **Recovery.** Fill **Email** and click **Send recovery email**; require **Check your email for a recovery link.** Real proof also opens the delivered default link, completes the hosted reset, rejects the old password, signs in with the new password and saves/reopens a project. `npm run test:recovery` is controlled browser/source coverage, not real delivery. Do not invent numeric-code or desktop password-reset controls.
- **Context and request.** In a synthetic project with `Synthetic planning notes`, click **Open chat**, expand **Context for this request**, check the source checkbox by that exact title, and set **Brief**, **Brand**, **Recent conversation and proposals**, **Review state** explicitly. Select **Request type**=`draft`, fill **Message**=`Create a thoughtful LinkedIn post from the selected notes. Do not invent measured outcomes.`, click **Send request**. Require an actual terminal request state and a proposal, or a safe failure with no saved candidate. Observe outbound payload categories at the existing provider boundary when proving exclusions; a checked UI alone is insufficient.
- **Review/apply and newer work.** On a `.proposal` card inspect **Before · saved piece** and **After · proposed piece**; edit with **Edit**, then **Apply**. Require the visible/stored change only in the captured target, with accepted edits preserved across restart. On a new pending request switch pieces/projects; it must retain its original target. Save newer manual text before applying a returned proposal; require disabled **Apply** and **Context or target has changed**. Do not omit the newer-writing branch.
- **Cancel/retry/dismiss.** During a request click its row's **Stop**; observe terminal state, then **Retry** explicitly. Dismiss a returned card with **Dismiss** and require no body mutation. Close/reopen chat and restart the app to inspect retained request/proposal history.
- **Live commands.** With the documented ignored key file available and authorized billing/network scope, `xvfb-run -a npm run test:ai` exercises live device-mode requests. With both ignored env files and the documented private two-account fixture, `xvfb-run -a npm run test:cloud:ai` exercises combined cloud/AI. The device AI suite writes shared `artifacts/content-live-*.json` report names; serialize it. The combined suite uses unique reports by default but may share externally provisioned accounts; give concurrent runs separate identities. Both live cloud suites leave remote fixture provisioning and deletion to the invoking coordinator. Inspect their cleanup before running and remove only accounts/records created for the authorized run.

## Gotchas

- In this fresh checkout the ignored env files and private live-account fixture are absent. Live account/AI/email coverage is UNAVAILABLE until supplied and authorized. Do not create users, send recovery mail, change backend configuration or incur provider charges merely to turn the local proof green.
- A missing linked source, target draft or review needed for a selected-target journey is a failed data precondition. Create it visibly or report the failure; do not replace the journey with discussion-only chat.
- Ordinary WSL may have no protected keyring. Disabled **Remember this device** is expected there, not positive secure-storage proof. Never force a plaintext backend or impersonate encryption success.
- Provider-intercepted account/session tests and grounding replays must be labeled controlled. `test:ai` also uses a test entry that logs provider metadata; replay flags must stay absent for a live-generation claim.
- No session token, password, full private fixture, mailbox body or environment dump belongs in screenshots/traces/evidence. Use only synthetic identities and scope capture around secret entry.
- On unknown mutation outcome reconcile by reads. Retry is a new explicit request; proposal application must remain once-only and reject stale authority.
