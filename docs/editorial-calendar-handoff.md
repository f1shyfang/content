Build **E04 Editorial Calendar** as an extension to Draftroom. The product owner reports F01–F34 complete; treat the current application as the baseline.

The pilot is deferred. Deliver this feature using the scope and acceptance criteria below. E04 can be built independently of E03 Idea Backlog and E01 Uploads and Transcription. Technical design choices remain with the implementing agent.

# Product context and goal

Draftroom serves one owner working with one brand across multiple projects. Projects already include sources, briefs, LinkedIn posts, X threads, optional chat, history, review, approval, export, and manual publication records.

E04 organizes this existing work over time.

> Help me see what I intend to publish, understand what still needs work, and adjust my plan without losing content or review history.

The owner should be able to place pieces on a calendar, inspect readiness, change plans, and record what was actually published.

Planning, approval, and publication express different facts. A date is an intention. Approval is a decision about the current content. A publication record is the creator's explicit account of what was published.

E04 does not publish content automatically. E06 Direct Publishing and Scheduling remains outside this assignment.

# Scope and product defaults

| Area | Decision |
| --- | --- |
| Planning unit | An individual piece: one LinkedIn post or one whole X thread. |
| Multiple outputs | Each piece in a project has an independent plan and readiness state. |
| Active plans | One active intended publication plan per piece. |
| Preparation | An optional deadline for having the piece ready. |
| Dates | Date-first planning with an optional exact publication time. |
| Unscheduled work | Valid at every drafting stage; no date is required to create content. |
| Views | Week, month, and a chronological agenda. |
| Idea integration | Convert an E03 idea to a project, then create or select pieces before planning them. |
| Publication | Existing manual records remain the source of actual publication history. |

The first release plans existing pieces. Starting from a calendar date can open the existing piece-creation flow, but does not create idea-only placeholders.

Recurring campaigns, automatic posting, social account connections, push or email reminders, team assignments, multiple brands, connected analytics, and automated posting-time optimization are outside scope.

# Feature requirements

## Calendar and agenda views

**E04-01.** Provide week, month, and chronological agenda views. Make the current period and selected date clear. Show planned pieces with their title, channel, project, and readiness.

The agenda must support essential planning actions without dragging. Keep the experience useful on smaller screens and through keyboard controls. Clearly distinguish planned entries from historical publication markers.

## Plan an existing piece

**E04-02.** Let the creator choose from unscheduled work and assign an intended publication date. Show the piece's identity and current readiness before saving.

Planning changes the existing piece's plan without creating another piece. Planning an already scheduled piece opens or updates its current plan.

## Create content from a calendar date

**E04-03.** Selecting a date can open the established project and output creation flow. Once a piece is successfully created, retain that date as its proposed plan and save it through the ordinary planning action.

Cancelling creation leaves no empty calendar entry. If several outputs are created, let the creator choose which piece receives the date; do not silently assign every output the same plan.

## Preparation deadline

**E04-04.** Allow an optional date by which the creator wants the piece ready. Use existing review and approval status to show whether preparation remains outstanding.

The preparation date must be on or before the planned publication date. Explain conflicts and let the creator correct or remove the deadline before saving the inconsistent plan. Rescheduling must not silently alter this separate deadline.

## Optional time and visible timezone

**E04-05.** A publication date can be saved without a time. If a time is added, make the timezone explicit and editable.

Use the owner's existing timezone preference where available. Otherwise make the initial timezone choice visible. Do not assign an undisclosed publication time. Date-only plans retain their chosen date; timed plans retain the intended moment when the calendar's display timezone changes.

If a local time is unavailable or ambiguous because clocks change, explain it and let the creator choose a valid interpretation.

## Readiness beside the plan

**E04-06.** Show whether a piece is being drafted, needs review, or has current approval using the established content states.

A piece can be planned while incomplete. Content or source-context changes keep the planned date while updating readiness. Calendar placement never grants approval, and the calendar does not introduce a competing review checklist.

## Reschedule and remove a plan

**E04-07.** Move a piece through a direct date edit or drag-and-drop. Show the destination during the move and distinguish pending changes from saved changes.

Provide a straightforward undo for accidental moves. Removing the plan returns the piece to unscheduled work and preserves its content, history, and approval. Resolve preparation-date conflicts explicitly.

## Find and filter work

**E04-08.** Search by piece or project name and filter by channel, project, date range, and readiness. Show active filters and provide an easy way to clear them.

Open the actual piece from its calendar entry. Make the distinction between an empty period and a period hidden by filters understandable.

## Planning overview and passed dates

**E04-09.** Identify approaching preparation deadlines, planned work that needs review, and past intended publication dates without a linked publication record.

Use wording such as Publication not recorded. A passed date does not establish that the creator failed to publish or that an external posting attempt failed. Empty days remain neutral; the product does not invent a publishing quota.

## Record actual publication

**E04-10.** Open the established manual publication flow from a planned piece, with that piece selected.

The creator chooses the actual revision, publication date, optional link, and notes, and explicitly associates the record with the plan. A fulfilled plan leaves active intended work. Show the publication on its actual date while keeping the intended date inspectable in the details.

An earlier publication or an unrelated record must not automatically fulfill a newer active plan. Export alone does not fulfill it.

## Preserve history and archived work

**E04-11.** Keep earlier plans and publication records understandable after later edits. A subsequent plan can refer to later work on the same piece while preserving fulfilled plans as history.

Archived projects leave active planning views. Preserve their plans and publication history, and restore saved details with past dates clearly identified. Archiving, removing a date, and deleting content are different actions. E04 adds no permanent deletion workflow.

## Optional conversational planning

**E04-12.** Let chat answer questions about actual plans and propose date changes. Show the included project scope and date range. Project chat stays within its project unless the creator explicitly includes additional work in the calendar context.

A proposal identifies every affected piece, its previous dates, and the proposed dates. Use Apply, Edit, and Dismiss. Applying dates does not change wording or approve content.

If a targeted plan changes after the proposal, mark it outdated before application. Report which changes actually saved, and do not claim complete success after a partial or failed save.

# User flows

## Plan existing content

1. Open the current week or agenda.

2. Choose an unscheduled LinkedIn post or X thread.

3. Set an intended publication date and optional time or preparation deadline.

4. Resolve any inconsistent dates and save.

5. Inspect readiness on the calendar and open the existing editor when needed.

## Prepare for the planned date

1. Notice a Friday piece still needs review.

2. Open it from the calendar and finish the necessary work.

3. Review and approve the current revision.

4. See updated readiness while the Friday plan stays intact.

5. If the wording or relevant context changes later, see that review is needed again.

## Reschedule

1. Move a planned piece from Friday to Tuesday.

2. Inspect Tuesday as the destination.

3. If the preparation deadline is now later than publication, correct or remove that deadline explicitly.

4. Save the plan without changing the text, history, or approval.

5. Undo the move or edit the date again if necessary.

## Record publication on a different date

1. Open a planned approved piece and export through the existing flow.

2. Publish outside Draftroom.

3. Return to record publication.

4. Confirm the revision and actual date, then associate the record with the plan.

5. See the fulfilled plan leave active intended work.

6. Inspect the actual publication date and retain the original intended date in history.

## Plan through chat

1. Ask which pieces planned for next week still need review.

2. Inspect an answer based on the included projects and their real states.

3. Ask to move selected unfinished pieces to the following week.

4. Review the old and proposed dates for each piece.

5. Apply the proposal and inspect the saved result.

6. If another planning change made the proposal outdated, update or reconcile it before applying.

# Product rules

| Change or event | Required behaviour |
| --- | --- |
| Publication date changes | Preserve content and current approval. |
| Draft wording or X order changes | Preserve the plan and update review status under existing rules. |
| Relevant source or brief changes | Preserve dates while identifying the new review requirement. |
| Piece already has an active plan | Update that plan rather than creating an accidental second entry. |
| Date-only display timezone changes | Retain the chosen calendar date. |
| Timed display timezone changes | Show the same intended moment in the selected timezone. |
| Planned date passes | Identify publication as unrecorded unless a record explicitly fulfills the plan. |
| Approved content is exported | Preserve the plan; do not infer publication. |
| Publication is recorded | Retain the actual date and selected revision, with intended date preserved separately. |
| A newer plan exists for previously published work | Keep earlier publication history separate from the newer intention. |
| Planning save fails | Preserve the intended change and explain recovery without falsely claiming it saved. |
| A newer planning edit conflicts | Show the conflict instead of silently replacing newer work. |

An earlier revision may have been published while the current working version needs review. Historical publication markers must not imply that the current draft is approved.

All plans and calendar conversations retain the existing private workspace boundaries.

# AI behaviour and examples

| Creator request | Expected result |
| --- | --- |
| “What is planned for next week?” | Actual pieces in the visible context and their planned dates. |
| “Which planned posts need review?” | Current readiness from the existing review workflow. |
| “Move these two posts to next Tuesday.” | A proposal identifying both pieces and old and new dates. |
| “Show me unscheduled approved posts.” | Matching real pieces, with approval and publication history distinguished. |
| “Help me spread these pieces across the week.” | A reviewable plan based on the creator's stated constraints. |

Chat can suggest an arrangement, but does not invent performance evidence or claim that a time is optimal without support. It does not approve, publish, or record publication because scheduling was discussed. Planning recommendations and saved changes remain visibly distinct.

# Connections with the other handoffs

## E03 Idea Backlog

E03 converts an idea into one linked project with selected source references and editorial decisions. The creator then creates or selects individual pieces and plans each independently.

An unconverted idea has no calendar entry in this release. A preferred output format in an idea does not by itself create a dated piece.

## E01 Uploads and Transcription

E01 produces ordinary source material. Completing an import does not create a plan. Once a source contributes to a piece, that piece can be planned normally.

A correction to an imported transcript may require review of a planned piece. Its date stays in place while readiness changes.

## Existing application

Use the completed project, piece, approval, export, and publication experiences. Do not duplicate those responsibilities inside the calendar.

E03 and E01 are not dependencies for the standalone calendar. When they become available, demonstrate the combined journey without changing these relationships.

# Delivery roadmap

| Milestone | Scope | Exit condition |
| --- | --- | --- |
| 1 Plan individual pieces | Week, month, agenda, unscheduled work, creation from a date, assigning and removing dates, rescheduling, and filters. | Both supported formats can be found, planned, and moved without duplicate pieces or lost content. |
| 2 Connect readiness and publication | Preparation deadlines, optional time and timezone, review status, passed dates, actual publication records, and archived history. | Plans, approval, and actual publication remain accurate through changes. |
| 3 Conversational planning and combined journeys | Chat proposals, outdated proposal handling, recovery, and E03/E01 connections where available. | Accepted changes appear in the same calendar and preserve newer work and existing content rules. |

All three milestones are in scope. A pilot is not required. If another expansion is not yet available, demonstrate E04 independently and identify the specific combined journey that remains to be checked.

# Acceptance scenarios

1. Plan a project's LinkedIn post and X thread on different dates with independent readiness.

2. Plan a piece with only a date and no invented publication time.

3. Add an optional time with a visible timezone and handle a clock-change ambiguity clearly.

4. Change the display timezone while preserving date-only plans and the intended moment of timed plans.

5. Reschedule an approved piece without altering text, history, or approval.

6. Edit planned content and retain its date while updating readiness.

7. Schedule an already planned piece without creating a duplicate active plan.

8. Create a piece from a date, and cancel creation without leaving an empty entry.

9. Resolve a preparation deadline that would fall after intended publication.

10. Let a date pass or export content without creating a publication record.

11. Record a different actual publication date and preserve the original intention.

12. Keep later drafts, plans, and source corrections from changing historical publication snapshots.

13. Archive and restore a project with understandable retained planning details.

14. Apply a chat proposal to the correct pieces without overwriting newer plan changes.

15. Recover a failed save without losing content or reporting a false success.

16. Use essential actions through the agenda and direct controls without dragging.

17. Complete the calendar flow before E03 and E01 are available.

18. Keep another account from accessing plans or related conversations.

19. Preserve existing source review, approval, and export requirements.

# Completion handoff

Deliver the working E04 experience, a walkthrough of manual and conversational planning, completion against E04-01 through E04-12, acceptance outcomes, and any unfinished capabilities.

State which combined E03/E01 journeys were demonstrated. Keep automatic publishing, reminders, analytics, and other deferred features outside this assignment.

The [Draftroom product handoff](https://chatgpt.com/space/page_fb074e4a6bec8191a78cbebf895c03df) provides the baseline and companion handoff links. Its earlier prototype describes the original reference, not the current completed application.
