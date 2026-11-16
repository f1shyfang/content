# Editorial calendar

E04 adds piece-level planning to Content. Plans, approval, and actual publication remain independent.

## Manual planning walkthrough

Open **Editorial calendar** and select **Week**, **Month**, or **Agenda**. Select a date, then choose an existing piece from **Unscheduled work**. Set its publication date and optional preparation deadline. Select **Save plan**.

Enable **Add a publication time** for a local time and explicit IANA timezone. Date-only plans have no hidden time. Clock-change gaps require another time. Repeated times require an earlier or later interpretation. Changing the display timezone preserves saved dates and timed instants.

Use **Edit plan** to reschedule or remove an intention. Preparation deadlines stay separate. **Undo saved change** records a new version with the previous details. **Plan history** retains earlier versions.

Use **Create content for** to open the existing project and output creation flow. Select the output to plan, return to the calendar, and save its plan. Cancelling creates no empty calendar entry. Saving consumes the proposed date.

Use **Open piece** to continue writing. **Record publication** opens the existing delivery section with the correct piece selected. Choose the actual revision and date. Explicitly associate the record with the active plan to fulfill it. Publication appears on the actual date. The intended date remains inspectable in history. Copy, export, and unrelated publication records never fulfill plans.

## Conversational planning walkthrough

Open **Calendar chat**. Inspect the included projects, date range, and timezone. Ask what is planned, which planned pieces need review, or which approved pieces are unscheduled.

Select pieces before requesting a move. Requests support ISO dates, next Tuesday, next week, the following week, and spreading selected pieces across the week. Relative dates use the current date in the scope timezone. Timed moves preserve the displayed wall time and retain the publication timezone in their saved representation.

Inspect every previous and proposed date. Choose **Apply**, **Edit**, or **Dismiss**. Timed proposals show both publication and calendar timezones. Accepted changes commit together. A newer targeted plan makes a proposal outdated.

Calendar conversation is a deterministic planner over saved workspace data. Unsupported wording returns guidance without changing plans. The existing AI writing assistant and its grounding checks remain unchanged.

## Ownership and compatibility

The existing Content store owns all writes. The optional calendar value preserves readability of old version-one device and cloud workspaces. Plan versions are append-only. Removed and fulfilled plans are terminal. A later intention creates a new plan.

Each write checks the aggregate revision and the piece's latest planning version, including terminal versions. Failed or uncertain saves retain pending edits and use the existing session reconciliation flow. Shared code contains strict neutral schemas. Timezone resolution stays process-local. The IPC depth limit, sandbox, five Dune rules, and type-only process boundaries remain enforced.

The approved [cloud migration](content-calendar-cloud.sql) was applied to `tnlaeeyenowarngrzops` as `20261116084431`. Hosted transactional checks accepted old and calendar workspaces and rejected stale and malformed writes. Account isolation and privilege restrictions passed. The transaction rolled back. Readback confirmed zero remaining test users or workspaces. The pre-existing disabled leaked-password-protection advisor warning was unchanged.

The later [combined Idea Backlog validator](content-cloud-ideas.sql) preserves calendar validation and accepts idea collections. It is the current deployment target for workspaces with both features. Apply the historical calendar migration before that combined validator. Reapplying the calendar-only validator afterward would reject idea workspaces.

## Acceptance and evidence

The [evidence summary](evidence/editorial-calendar/summary.json) records final outcomes and artifact paths. Run `npm test`, `npm run build`, `npm run lint`, `npm run arch:test-negative`, `npm run test:e2e`, and `npm run test:package` for the full gates. Run `node --import tsx tests/electron/features/content-calendar.check.ts` for focused calendar acceptance. Run `node tests/cloud/content-calendar.check.mjs` for isolated Postgres checks.

The native package run used host tools extracted into the ignored `artifacts/native-tools/root` directory. Its exact invocation was `DUNE_NATIVE_TOOLS="$PWD/artifacts/native-tools/root" npm run test:package`. No application dependency or system package changed.

The two CLI availability tests now allow their parent deadline to cover their existing subprocess deadlines. Their assertions and subprocess bounds are unchanged. Earlier timeout failures remain preserved.

| Requirement | Verified behavior |
| --- | --- |
| E04-01 | Week, month, agenda, visible dates, readiness, distinct publication history, and keyboard access. |
| E04-02 | Independent existing LinkedIn and X plans without duplicate pieces or active plans. |
| E04-03 | Existing creation flow, explicit output choice, cancellation, and consumed date intent. |
| E04-04 | Preparation deadline validation and explicit correction during rescheduling. |
| E04-05 | Date-only planning, explicit timezone, clock-change gaps and folds, and preserved instants. |
| E04-06 | Existing approval derivation and readiness changes after draft and source edits. |
| E04-07 | Direct rescheduling, saved-state distinction, undo, removal, and stale-edit recovery. |
| E04-08 | Name, project, channel, range, and readiness filters with clear and empty-state controls. |
| E04-09 | Preparation and review cues, neutral empty periods, and publication-unrecorded wording. |
| E04-10 | Existing publication form, explicit linkage, actual date, and immutable revision snapshot. |
| E04-11 | Plan history, later intentions, retained publication snapshots, archive, restore, and restart. |
| E04-12 | Scoped saved-data answers, edited proposals, atomic application, dismissal, and stale-plan rejection. |

The pilot remains deferred. The original E04 run excluded E03 and E01. Later combined E01/calendar verification is recorded in [the E01 PR evidence](e01-pr.md). E04 works independently. Windows and macOS runtime acceptance remain unavailable. Automatic posting, reminders, analytics, and recurring campaigns remain outside scope.
