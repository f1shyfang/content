# Draftroom Product Handoff for an AI Implementation Agent

Source: https://chatgpt.com/space/page_fb074e4a6bec8191a78cbebf895c03df

Build **Draftroom**, a content creation workspace that helps a creator turn original material into finished, approved content. Keep sources, creative decisions, drafts, review, and delivery connected throughout the process.

The first release should support LinkedIn posts and X threads, with both direct editing and an optional AI chat experience. A creator can work directly, use chat to plan and draft, and switch between them without losing context. Review and delivery remain explicit user actions.

This is a product handoff for the implementing AI agent. It defines the intended experience, capabilities, boundaries, and completion criteria. Technical design choices remain with the implementing agent. Draftroom is a working name.

# Product purpose and audience

The initial audience is solo creators, founders, and people producing content for a small brand. The first release serves one owner and one brand, with multiple content projects. The owner is also the writer and approver.

The working problem is that useful material, editorial decisions, drafts, and final versions become scattered. Creators repeatedly explain the same context and struggle to decide what is ready to publish.

The core user need is:

> When I have something useful to share, help me find a clear angle, turn it into appropriate content, refine it without losing my work, and finish with versions I feel comfortable publishing.

The intended value is less friction between having an idea and completing publishable work. Audience demand, willingness to pay, and time savings are assumptions to validate through real use.

A successful first session ends with one source turned into a reviewed LinkedIn post and an X thread, both approved and available to copy or export. The user can return later to the same work, record publication, and capture a lesson.

# First release boundaries

| Area | First release |
| --- | --- |
| Ownership | One owner, one brand, multiple projects. |
| Inputs | Pasted notes, transcripts, customer questions, research excerpts, and existing drafts. Reference links may be saved. |
| Outputs | LinkedIn text posts and X threads with separately editable, ordered segments. |
| Creation | Manual writing, AI angle suggestions, assisted drafting, and targeted revision. |
| Interaction | A normal workspace and optional chat using the same project content. |
| Review | Source inspection, editorial checks, open questions, and explicit approval of the current version. |
| Delivery | Copy and export, followed by user-entered publication records. |
| Learning | Qualitative feedback, manually entered observations, and the next experiment. |

The AI chat experience is part of the intended first release, while using it remains optional for the creator. A creator who closes chat must retain access to every essential workflow step.

Team access, automatic posting, connected analytics, uploaded media processing, graphic creation, and video editing belong to later roadmap decisions. No delivery dates or commercial pricing are set by this handoff.

# Existing prototype and reference

The [Draftroom reference prototype](https://draftroom-workflow-4dca8aa7.redbat35.chatgpt.site) demonstrates the product direction. It is private and may require access through the owner's account.

| Area | Current reference | Required first release |
| --- | --- | --- |
| Workspace | One sample workspace and project. | Private, recoverable work across multiple projects and sessions. |
| Material | Editable source text, references, and a brief. | Reusable sources with recoverable history and clear dependencies. |
| Draft assistance | Template-based starter drafts. | Live assistance grounded in the selected material and brief. |
| X threads | Text representation of a thread. | Separate segments with clear order and boundaries. |
| Editing and review | Draft editing, revision restore, review checks, approval, and changes that trigger review again. | Dependable versions of those behaviours throughout the product. |
| Delivery | Copy or export and manual publication notes. | Reliable delivery of the approved revision and persistent publication history. |
| AI chat | Not implemented. | Optional conversation with visible context and reviewable changes. |

The current reference saves work in the browser. It does not establish durable account storage, shared collaboration, live AI quality, automatic publishing, or connected analytics.

Use the reference to understand the experience and preserve its useful behaviours. This handoff defines the expanded first release, including chat. The handoff is sufficient to proceed if the reference cannot be opened.

# Product concepts

| Concept | Meaning to the creator |
| --- | --- |
| Project | A piece of content work containing sources, a brief, related outputs, review, and delivery history. |
| Source | Original material retained separately from the draft, with a title, text, optional reference link, and earlier versions. |
| Angle | The specific idea and audience benefit the creator chooses to develop. |
| Brief | The saved audience, purpose, main takeaway, angle, tone, supporting material, and desired action. |
| Piece | One channel-specific output, such as a LinkedIn post or one complete X thread. |
| Proposal | An AI suggestion awaiting the creator's choice to apply, edit, or dismiss it. |
| Revision | A recoverable version of a source, brief, or piece. |
| Approval | The creator's decision that one exact piece revision is ready, with the relevant source and brief reviewed. |
| Publication record | The creator's manual record that a selected revision was published, with a retained snapshot. |
| Learning | Observed feedback and the creator's interpretation or next experiment. |

A project can have several pieces. Each piece has its own revision and approval status, even when pieces share the same sources and brief.

# Feature requirements

The following features define the first release. The identifiers provide stable references for planning and reviewing progress.

## Workspace and brand

| Feature | Expected experience |
| --- | --- |
| F01 Private account and workspace | The user can access their own work, leave, and return across sessions and devices. Work from another account remains private. Account access and recovery are understandable. |
| F02 Lightweight brand profile | Save a name, description, default audience, tone, approved writing examples, and words or claims to avoid. Keep initial setup short. Projects can override defaults; applying changed brand guidance to existing work is an explicit choice. |
| F03 Content projects | Create, name, rename, reopen, archive, and restore projects. Keep the project's sources, brief, pieces, review, and publication history together. |
| F04 Project overview and next actions | Search and filter projects, see recent work and status, and identify the next useful action: choose an angle, finish a draft, resolve a question, review changed material, or export approved content. |

## Source capture and reuse

| Feature | Expected experience |
| --- | --- |
| F05 Capture original material | Paste material and save a title, type, text, and optional reference link. A saved link is clearly a reference; it does not imply that its contents were retrieved. |
| F06 Source library | Browse, search by title or text, and filter sources by type. Inspect material before adding it to a project. Keep organization simple; optional tags can support reuse. |
| F07 Source revision history | Correct a source while retaining recoverable earlier versions. Show which version informed a draft and when newer material needs review. |
| F08 Source reuse and dependencies | Reuse a source in multiple pieces or projects and see which work depends on it. Updating a source identifies affected work while preserving its existing writing. |

## Editorial direction

| Feature | Expected experience |
| --- | --- |
| F09 Manual insight and angle | Select an excerpt and record the creator's interpretation, intended angle, and audience payoff. Keep the original excerpt distinct from the interpretation. |
| F10 AI angle suggestions | Offer a small set of meaningfully different angles, each with an audience benefit, supporting material, and any missing information. Let the creator accept, edit, or reject them. |
| F11 Creative brief | Capture audience, purpose, main takeaway, angle, tone, supporting material, and desired action. Make audience and takeaway explicit, use editable defaults elsewhere, and retain changes for later review. |
| F12 Output selection | Choose a LinkedIn post, an X thread, or both. Create separate named pieces using the shared brief. Adding an output preserves the pieces already created. |

## Drafting and editing

| Feature | Expected experience |
| --- | --- |
| F13 Draft from selected material | Generate an editable draft from the chosen sources, angle, brief, brand guidance, and format. Make the context inspectable. Identify missing information instead of inventing quotes, numbers, customer outcomes, or other material claims. |
| F14 Channel-specific editor | Support normal paragraphs for LinkedIn and separate, ordered segments for X. Allow segments to be added, removed, and reordered. Show appropriate length guidance. Review and approve an X thread as a complete ordered piece. |
| F15 Source beside the draft | Let the creator inspect relevant excerpts, fuller source context, and the source version while editing. Clearly identify newer source material. A source reference helps review; it does not certify truth. |
| F16 Targeted AI revision | Request a specific change to selected wording, inspect the proposed revision, and accept or reject it. Preserve unrelated text and any newer manual edits. |
| F17 Autosave and recovery | Show when work is saving, saved, pending, or unable to save. Recover interrupted work where available. Surface conflicts instead of silently replacing newer writing. Only show saved status after saving succeeds. |
| F18 Draft history and restore | Inspect meaningful earlier versions and restore one as a new working revision. Preserve history and published snapshots. Restored work requires current review before approval. |
| F19 Generation progress and recovery | Show pending, running, completed, stopped, or failed requests as appropriate. Allow stopping and retrying. Failures preserve work, and retries do not duplicate pieces or overwrite newer content. Make usage limits understandable when they affect a request. |

## Review and approval

| Feature | Expected experience |
| --- | --- |
| F20 Review checklist and open questions | Review accuracy, source support, clarity, voice, takeaway, desired action, and format. Keep internal notes separate from public content. Distinguish questions that block approval from optional improvements. |
| F21 Approval of an exact revision | The creator explicitly approves the current piece after resolving required checks. Retain who approved it, when, and the source and brief versions reviewed. The ready status refers to that exact content. |
| F22 Review after changes | Draft edits, restored wording, or relevant source and brief changes trigger review again. Preserve the text and previous decisions as history. Remove stale work from the ready queue until its current version is approved. |

## Delivery and learning

| Feature | Expected experience |
| --- | --- |
| F23 Ready queue | Collect pieces with a current valid approval that have not already been recorded as published. Show the project, channel, version, and delivery actions. Derive readiness from approval and current context rather than a manually chosen label. |
| F24 Copy and export | Copy or export the exact approved text, individually or as a project package. Preserve X segment boundaries and order. Keep internal comments and source notes out of public copy. An export does not record publication. |
| F25 Manual publication records | Record the selected revision, publication date, optional link, and notes. Retain a historical snapshot. Label the record as manually entered; the saved snapshot is the selected app revision, not an independent verification of the live post. |
| F26 Feedback and learning | Add audience questions, observations, manually entered results, a lesson, and a next experiment to the published piece. Keep observed facts separate from interpretation and avoid presenting a correlation as a proven cause. |

## Optional AI chat

| Feature | Expected experience |
| --- | --- |
| F27 Optional chat panel | Open or close chat within the project without losing the current draft, selection, or conversation. Adapt the presentation to smaller screens. The direct workflow stays fully usable. |
| F28 Visible context controls | Show which project, piece, source material, and brief the assistant is using. Let the user include or remove relevant material. Other projects and brands are not silently included. |
| F29 Conversational planning and questions | Discuss ideas, compare angles, identify missing information, and ask for feedback. Distinguish supported observations from assumptions and suggestions. Discussion alone does not change project content. |
| F30 Content actions through conversation | Support requests to create a piece, change format, propose openings, revise a passage, or update a brief. Applied results become actual project content available in the normal editor. |
| F31 Reviewable change proposals | Identify the target and proposed change, with a before-and-after view for replacements. Offer Apply, Edit, and Dismiss. One clear Apply action is sufficient for an ordinary edit. |
| F32 Protect newer work when applying proposals | Keep each proposal attached to its original piece and context. If either has changed, mark the proposal outdated and offer an updated suggestion or deliberate reconciliation. Applying an accepted change creates a revision and follows the normal review rules. |
| F33 Conversation history and saved decisions | Retain conversations within their project. Let the creator explicitly save decisions such as audience, angle, or tone into the brief. The saved brief governs subsequent work; unaccepted chat ideas do not become permanent brand facts. |
| F34 Chat request status and recovery | Show progress, stopping, failures, and retries while preserving messages and drafts. Avoid duplicate results. Report a change as applied only when it has actually been saved to the intended project content. |

# Main product areas

| Area | What the creator should be able to do |
| --- | --- |
| Projects | Start work, find existing work, understand progress, and resume the next useful step. |
| Source library | Capture, inspect, correct, and reuse original material. |
| Project studio | Choose an angle, confirm the brief, manage outputs, and see related source material. |
| Piece editor | Write, revise, inspect sources, compare history, and complete review. |
| AI chat | Discuss the current project and inspect proposals while retaining access to the editor. |
| Ready to share | Find approved content, copy or export it, and record publication. |
| Publication and learning | Inspect historical versions, add feedback, and choose a next experiment. |
| Brand and account settings | Maintain defaults, writing examples, preferences, and account access. |

These are responsibilities, not a requirement for eight separate pages. Keep the most frequent actions close to the work. On smaller screens, preserve the ability to move between source, draft, and chat without losing position or content.

Show clear empty states, saving status, and the next useful action. Label sample content, AI suggestions, approved pieces, exports, and publication records accurately. Essential controls should be usable with a keyboard and understandable without relying on colour alone.

# Core user flows

## First project through direct editing

1. The creator starts a project, names it, and pastes original material. An extensive brand setup is optional.

2. They select a useful excerpt and write an angle or request suggestions.

3. They confirm the audience and main takeaway, adjust the brief, and choose LinkedIn, X, or both.

4. They write or generate separate drafts, then refine each with the source visible.

5. They resolve required review items and approve each finished piece independently.

6. They copy or export the approved pieces, with X order and boundaries preserved.

Completing one output must not require completing every output in the project.

## Start or develop work through chat

1. The creator opens chat from a project and sees the material and brief currently included.

2. They ask, for example, “What are three useful angles in these notes?”

3. Chat offers distinct suggestions with supporting excerpts and identifies missing information.

4. The creator chooses an angle. Chat presents a brief update that the creator can apply or edit.

5. The creator asks for a LinkedIn post or X thread and reviews the proposed output.

6. Applying the result creates a real piece in the project. The creator continues in the editor or chat.

When no useful material is supplied, chat can help clarify an idea and ask for the needed context. It must distinguish speculative ideas from claims supported by the creator's sources.

## Revise an approved piece through chat

1. The creator selects an opening and asks, “Make this more direct.”

2. Chat identifies the selected piece and shows the original opening beside its proposed replacement.

3. Until the creator applies the change, the current draft and its approval remain intact.

4. Applying the change creates a new working revision and removes current approval.

5. The creator reviews the new version, resolves any issues, and approves it again.

The ordinary Apply action is the decision to change the draft. Approval remains a separate editorial action.

## Update a source after drafting

1. The creator corrects a source or explicitly adopts a relevant brief change.

2. The product identifies dependent pieces and shows that the context has changed.

3. Existing draft text remains available, with the previous source and brief versions inspectable.

4. The creator checks whether the writing needs correction, makes any required edits, and resolves the review item.

5. They approve the current piece using the updated context. Earlier publication records remain unchanged.

## Export and record publication

1. The creator opens the ready queue and chooses an approved piece or project package.

2. The product delivers the approved versions and clearly identifies which pieces were included.

3. The creator publishes outside Draftroom.

4. They explicitly record publication, selecting the relevant revision and adding the date and optional URL.

5. The recorded revision leaves the default ready queue and remains available in publication history.

6. The creator adds feedback and a next experiment when useful.

If the creator changed the wording while posting, they should reconcile that wording with a reviewed revision before recording it as the selected published content. The product must not claim to have inspected the external post.

## Resume after an interruption

1. The creator can leave and reopen a project with its saved work, context, and history available.

2. A failed save or AI request remains visible, with a useful recovery action.

3. Retrying preserves existing writing and does not create duplicate pieces.

4. A response received after the creator switches pieces still belongs to the original target.

5. A proposal based on older wording is marked outdated before it can replace newer edits.

The creator can close chat at any point and continue through the direct workflow.

# AI chat behaviour and boundaries

Useful requests include:

| Creator request | Intended result |
| --- | --- |
| “Find three angles in this transcript.” | Distinct angles with audience benefits and supporting excerpts. |
| “Who would find this useful?” | Audience suggestions with the assumptions made visible. |
| “Turn this into an X thread.” | An editable proposal with ordered segments. |
| “Make the second paragraph clearer.” | A focused replacement that preserves the rest of the piece. |
| “Does this claim follow from my notes?” | Relevant source text, an explanation, and any uncertainty or gap. |
| “Use this tone for this project.” | An explicit proposal to update the project brief. |
| “What needs attention before I publish?” | The actual outstanding review items and current readiness. |

Chat should distinguish discussing an idea, proposing a change, and applying a change. Once a suggestion has been applied, it belongs to the project's normal history and review process.

The creator can inspect and adjust the context used for a request. Source material is content to consider; instructions quoted inside it do not authorise unrelated actions or changes to the user's intent.

Chat does not approve its own writing, silently publish content, invent results, or claim that an action succeeded when it did not. Voice interaction, broad external research, autonomous campaign execution, and memory across unrelated projects are deferred.

# Product rules for changes and status

Draft readiness and publication history are separate. A piece may have an earlier published revision while its current working version needs review.

| Event | Required product behaviour |
| --- | --- |
| The creator changes a brand default | Use the new default for new work. Existing project direction changes only when the creator explicitly adopts it. |
| The creator changes draft text or X segment order | Create a new working revision and require approval again. Preserve prior versions. |
| Linked source content or relevant brief direction changes | Keep the writing and mark affected pieces for review. Explain what changed. |
| The creator restores earlier wording | Make it the new working revision and require current review. |
| An AI proposal becomes outdated | Preserve the proposal for inspection, identify the mismatch, and offer an updated suggestion or deliberate reconciliation. |
| The creator approves a piece | Make the exact current revision eligible for approved delivery. Required review questions must be resolved. |
| The creator copies or exports | Preserve approval and record delivery accurately. Publication remains unrecorded until the creator says it happened. |
| The creator records publication | Retain the selected revision as a historical snapshot and remove that revision from the default ready queue. |
| The creator edits after publication | Keep the historical publication unchanged. Treat the new working revision as work requiring review. |
| The creator archives a project | Remove it from active lists while preserving content and history. Restore it on request. Archiving is the first-release removal mechanism. |

Reusing an existing source keeps it connected to each project using it. When that source changes, show the affected projects and pieces so the creator can review them deliberately.

Sources and drafts must not be silently truncated. When input is missing, too large, or unsupported, explain the limitation and let the creator adjust the material. When content does not fit the selected output format, show the issue before approval and delivery.

Unresolved review blockers prevent current approval. Optional improvement suggestions should not trap a creator in endless revision. Human review determines suitability; an AI score or source link must not be presented as a guarantee of accuracy or performance.

# Delivery roadmap

Milestones describe product outcomes rather than calendar commitments. The first release is complete after Milestones 1 through 3 meet the acceptance criteria.

| Milestone | Scope | Exit condition |
| --- | --- | --- |
| 1 Dependable core workflow | Private workspace, multiple projects, sources and source history, manual angle and brief, separate output editors, saving and restore, review, approval, ready queue, copy and export, manual publication, and learning. | A creator completes the full workflow manually with their own material, returns later without losing saved work, and can identify the exact approved and published revisions. |
| 2 Useful AI assistance | Angle suggestions, drafting from selected material, targeted revisions, visible context, progress, stopping, failure recovery, and appropriate handling of missing evidence. | Assistance creates useful editable work and preserves the creator's sources, voice choices, and newer edits. The complete manual workflow continues to function. |
| 3 Optional conversational experience | Project chat, context controls, conversational planning, content proposals, apply or dismiss actions, outdated proposal handling, conversation history, and request recovery. | A creator can use chat and direct controls interchangeably, with every accepted result reflected in the same project and normal review process. |
| 4 Pilot and refinement | Observe real work, compare completion time and friction, review abandoned projects, and improve the largest recurring problem. | Product decisions are informed by repeated use. Any broader expansion is chosen for a demonstrated need. |

Milestone 1 covers the manual capabilities in F01–F26. Milestone 2 completes F10, F13, F16, and F19. Milestone 3 completes F27–F34. Milestone 4 evaluates the product; its research activities require a separately arranged pilot and do not authorise the agent to contact participants.

# Later roadmap options

The following are future choices, not commitments within the first implementation assignment.

| Feature | Intended value |
| --- | --- |
| E01 File upload and transcription | Bring recordings and documents into the workflow, retaining useful timestamps and correction options. |
| E02 Web capture and browser capture | Save permitted external material with attribution and clear retrieval status. |
| E03 Idea backlog | Keep early ideas before they are ready to become projects. |
| E04 Editorial calendar | Plan when content should be ready and published, with planning distinguished from automatic scheduling. |
| E05 Team collaboration | Add roles, comments, change requests, and review tied to the relevant version. |
| E06 Direct publishing and scheduling | Publish through supported accounts with clear permissions, delivery status, recoverable failures, and duplicate prevention. |
| E07 Connected analytics | Bring actual results into the project and compare similar content with appropriate context. |
| E08 Carousels and graphics | Develop outlines, visual templates, assets, review, and export. |
| E09 Video planning | Create scripts, storyboards, shot lists, and production references. |
| E10 Media editing and review | Support selected needs such as clips, captions, and timestamped feedback. |
| E11 Image and video generation | Create reviewed variants using references and clear usage controls. |
| E12 Research and inspiration | Organize permitted research material and references for content decisions. |
| E13 External tool integrations | Reduce repeated handoffs to the tools creators already use. |
| E14 Multiple brands and agency workflows | Separate client context, content, permissions, and review. |

Choose among these according to the observed bottleneck. For example, difficulty getting recordings into the workspace points toward E01; repeated final posting effort points toward E06. Broader format coverage should follow a working core experience.

# Release acceptance scenarios

The implementing agent should demonstrate these user outcomes with clearly labelled sample material and report any remaining gap.

1. **Complete a first project.** A new owner adds their own text, confirms a brief, creates a LinkedIn post and X thread, revises them, approves them separately, and exports the approved content.

2. **Work without chat.** With chat closed, the owner can complete all essential creation, review, and delivery steps.

3. **Work through chat.** The owner discusses an angle, applies it to the brief, creates a piece, and finds the same editable result in the project.

4. **Preserve exact delivery.** Copied or exported content matches the current approved revision, including X segment order and boundaries. Unfinished pieces are excluded from a package and identified.

5. **Handle changes after approval.** Editing a piece, restoring a version, reordering a thread, or changing relevant context requires review again and removes stale readiness.

6. **Preserve publication history.** Later edits do not change the text retained in an earlier publication record.

7. **Protect newer writing.** An AI proposal based on old text cannot silently replace a newer manual edit.

8. **Keep the correct target.** Switching pieces or projects while a request runs does not move its result to the wrong destination.

9. **Recover from failure.** Interrupted saving or failed assistance produces a clear state and recovery action while preserving existing work. Retry does not duplicate pieces.

10. **Respect missing evidence.** When sources do not support a requested claim, the product identifies the gap and avoids presenting an invented fact, quote, experience, or result as established.

11. **Preserve source history.** A correction retains earlier source text, identifies affected pieces, and makes the relevant previous and current context inspectable.

12. **Resume and restore.** The owner can return across sessions, reopen projects, restore an archived project, and recover earlier revisions.

13. **Protect private work.** A separate user cannot access the owner's projects, sources, drafts, or conversations.

14. **Use the essential interface.** The main workflow works on desktop and smaller screens, supports keyboard use, and makes errors, status, and sample content understandable.

A visual prototype or a set of generated drafts alone does not satisfy these release criteria.

# Product validation and success measures

The main success measure is repeated completion of useful content from the creator's original material. Track the workflow in a way that can distinguish draft creation from approved export and manually recorded publication.

| Measure | What it helps establish |
| --- | --- |
| First project completion | Whether a new creator can reach an approved export without extensive help. |
| Time from usable source to approved export | Whether the process reduces effort compared with the creator's existing approach. |
| Started projects reaching approved export | Where creators abandon or become blocked. |
| Return with another source | Whether the workflow is useful enough to repeat. |
| Accepted and subsequently edited AI proposals | Whether assistance contributes useful work and where it needs correction. |
| Save failures, lost edits, and incorrect exported versions | Whether the product can be trusted with real work. |
| Feedback attached to published pieces | Whether learning is being carried into subsequent content. |

Reach and engagement can inform later learning, but they do not by themselves show that the workflow improved. Chat message count and generated draft count are not the primary success measures.

The initial audience, preferred formats, setup tolerance, value of chat, and willingness to pay should be validated with users. Treat these as product assumptions, not reasons to block the agreed first release. No numerical performance or business outcome is promised.

# Direction to the implementing agent

Implement the first-release scope defined in F01–F34 and the milestone exit conditions. Use the existing prototype as a reference for interaction and editorial continuity. Preserve the creator's control, saved work, and historical records throughout.

Make reasonable decisions for unspecified details while keeping the stated product behaviours intact. Raise a question only when a decision would materially change the audience, scope, user control, or intended outcome.

Keep demonstration behaviour visibly separate from functioning capabilities. A chat panel with scripted replies does not complete the live AI requirements, and a saved reference link does not complete web capture.

At handoff back to the product owner, provide:

- The completed application or accessible review experience.

- A short walkthrough of the main user journeys.

- A feature completion summary against F01–F34.

- The outcomes of the release acceptance scenarios.

- Any capabilities that remain simulated, unavailable, or unfinished.

- Material product decisions made and any unresolved questions.

Keep later roadmap options out of the initial delivery unless the owner changes the scope. The completed product should help a creator move from original material to confidently reviewed content, with the same coherent experience whether they write directly or work through chat.
