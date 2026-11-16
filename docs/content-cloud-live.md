# Cloud and live AI workflow verification

Content's combined cloud and live AI workflow passed on Linux on 2026-11-16. The test used real Supabase accounts and OpenAI responses through the production adapters. Password recovery remained deferred.

## Verified workflow

The [combined scenario](../tests/electron/features/content-cloud-live.check.ts) passed 12 checks across three application processes. All three processes exited cleanly with sandboxing and context isolation enabled. No Renderer errors occurred. The [Electron report](evidence/content-cloud-live/electron-report.json) records the build hash and process details.

The scenario created a brand profile, project, source and brief through visible controls. It requested real angle suggestions, a LinkedIn post and a two-segment X thread. Each proposal remained separate until an explicit Apply action. An edited angle became the saved brief, and a manual draft edit became a new revision.

It completed review and exact approval for both pieces. Copy and JSON export contained the approved text and ordered X segments. An unfinished piece and private review notes were excluded. Only the native save-dialog destination was substituted with a test-owned path; the export implementation and resulting file were exercised.

It recorded a synthetic publication and learning, then edited the draft again. The published snapshot retained the earlier approved text. An independent REST session read back the whole acknowledged account workspace.

A complete process restart required sign-in again. The restored workspace matched the entire saved snapshot, including source and brief revisions, draft history, accepted AI decisions, approvals, publication and learning. The UI reopened the project and displayed the saved LinkedIn and X text. [Reopened project](evidence/content-cloud-live/reopened-project.png).

A second restart occurred while another real AI request was running. Reauthentication restored that request as interrupted, with no late proposal and no lost project records. Sign-out removed private UI state and denied reads. A second temporary account saw an empty workspace without the first account's project or AI history.

## Fixed graceful-close interruption

The previous owner aborted generation on close but did not persist an interrupted status for cloud requests. A new process loaded the request as running. The [failing reproduction](evidence/content-cloud-live/shutdown-before.txt) is preserved.

The owner now tracks its own request IDs through pending and running states. Graceful shutdown stops admission, aborts generation, drains accepted work and reloads the latest cloud workspace. It performs one revision-checked write for only its unfinished requests. Other devices' requests and intervening edits remain intact. Account changes prevent the write, and services are disposed even when cleanup fails.

Seven new owner regressions cover interruption, an observing device, pending commits, concurrent remote edits, session changes, write conflicts and completed requests closing while cloud is unavailable. The full unit, preload and generator run passed 203 tests. Build, lint and all six Electron regression groups passed. [Verification summary](evidence/content-cloud-live/summary.json).

## Repeat the opt-in live test

Build production bundles with `npm run build`. Keep the configured `.env.local` and `artifacts/content-cloud.env` private. The live test uses the existing OpenAI key and makes billable requests.

Supply a fresh, empty synthetic account in a mode-600 JSON file outside Git. Required fields are `email`, `password`, `id` and `token`. The token is a separate signed-in REST session for readback. Add `secondAccount` with the same fields to test account isolation. The test permits only `content-cloud-*` or `content-combined-*` addresses at `example.com`. Provision these accounts only when automatic email confirmation is enabled so no test email is sent.

Run the test in an isolated display if needed:

```sh
CONTENT_LIVE_ACCOUNT_FILE=artifacts/private-test-accounts.json \
CONTENT_LIVE_REPORT_DIR=artifacts/combined-run \
xvfb-run -a npm run test:cloud:ai
```

The caller owns account creation and cleanup. Revoke the test accounts' sessions and remove only those accounts after the run. This verification revoked and deleted both temporary accounts and confirmed zero remaining users, sessions and workspace rows for their IDs. [Cleanup evidence](evidence/content-cloud-live/cleanup.json). No recovery email, SMTP change or billing change occurred.

## Limits

The scenario proves this synthetic combined workflow. It does not establish universal model factual accuracy or simulate a provider outage. Generated samples and their independent review are retained with the evidence.

Forced termination, an expired session or a failed shutdown cloud write can still leave a request marked running. After sign-in, use Stop and then Retry in that case. The app does not guess that a request on another device is abandoned.

Password recovery and confirmation delivery remain unavailable under the existing deferral. The creator pilot, other operating systems and signing remain outside this run. Full original release acceptance is not claimed.

Subsequent scope change (2026-11-16): the user removed the custom recovery requirement. See [default Supabase recovery](content-recovery.md) for current behavior and verification; this report preserves the earlier run as executed.
