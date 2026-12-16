# E16 AI writing memory

Draft for review. E16 is a proposed identifier following [E15 Content repurposing](e15-content-repurposing-spec.md). See the [implementation plan and acceptance tests](e16-ai-writing-memory-plan.md).

## The problem

A creator removes "Here's the thing" from several LinkedIn drafts, rewrites vague openings and keeps asking the assistant to leave out hashtags. The next thread starts with the same habits. The creator can edit the brand profile, but first they have to notice the pattern, express it as a rule and decide where it belongs.

**Writing memory** lets the creator turn a correction into a reusable preference. Content can also find patterns in work the creator selects. The creator decides what to keep, where it applies and whether to use it on the next request.

A successful first session ends when the creator saves a preference from a real edit, sees it in a new conversation, uses it on a draft and can explain why it appeared. A later session should require fewer repeated corrections without weakening factual review.

## An example

A creator edits two different LinkedIn posts in the same project.

| Assistant proposed | Creator saved |
| --- | --- |
| Here's the thing. Our trial lasted six weeks. | Our trial lasted six weeks. |
| Here's the thing. We interviewed eight customers. | We interviewed eight customers. |

In **Writing memory → Find patterns**, Content shows both changes and asks whether to remember "Skip the opening phrase ‘Here's the thing’ on LinkedIn." The creator changes it to "Open with the observation. Skip conversational preambles." They confirm **This project · LinkedIn**.

In a new thread, **Writing memory · 1** shows the exact instruction. Content sends the approved instruction with the draft request. Neither old sentence nor either number travels with it. If the new evidence says the trial lasted four weeks, the draft must preserve four weeks. If the new evidence contains no timeframe, the assistant cannot invent one.

The preference stays out of X threads, other projects and unrelated research questions. The creator can exclude it once without changing the saved preference.

## Release scope

| Stage | Outcome | Completion test |
| --- | --- | --- |
| A. Remember a preference | Write a preference directly or save one from an edit. Inspect, apply, pause and forget it. | A new eligible request after restart uses exactly the enabled selection. A request with memory off sends none. |
| B. Discover patterns | Compare selected approved writing and recorded edits. Review suggestions with concrete examples. | Separate pieces support every suggested pattern. No suggestion influences writing before confirmation. |
| C. Reuse deliberately | Apply memory to repurposing, transfer individual preferences between projects and review which preferences were sent. | Each output follows its own channel and project. Transfers cannot disclose the originating examples or establish ongoing sharing. |

A is useful on its own. B adds automatic pattern detection on demand. C depends on the final E15 contracts. This release covers LinkedIn and X. It excludes model training, background monitoring, automatic adoption, vector search, general personal facts, audience profiling, autonomous rewriting, performance-based ranking and anonymous sharing of preferences.

## What belongs where

| Creator intent | Where it belongs |
| --- | --- |
| "Our audience is independent retailers. Avoid promises about guaranteed returns." | Brand profile |
| "This post should explain the cost of the pilot." | Current brief |
| "Use Australian spelling. Start with a concrete observation." | Writing memory |
| "We interviewed eight customers." | A selected source, with its original attribution |
| "Try a question just this once." | Current request |
| "Compare these two reports." | Research or Chat, with explicit evidence |

Memory guides wording and structure. It cannot establish a fact, certify a quote, clear a review question, override source limitations or authorize an action. Saving memory never edits a brand profile, brief, existing draft, approval, plan or publication.

## A. Remember and use a preference

### A1. Capture

Add **Writing memory** beside the project brand controls. Show the project name on every save. Provide **Add preference** there and **Remember this edit** after a successful proposal application or saved revision comparison. Allow a creator to open the same form from a selected passage of their own saved writing. These controls work offline in a device workspace.

1. Show the before and after text when a verified pair exists. Otherwise show the selected writing alone. Preserve exact segment order and distinguish a saved edit from unsaved typing.
2. Ask "What should Content do next time?" Provide a short editable instruction. An optional example stays visible during setup and is excluded from the instruction. Never fill the instruction with an entire post or silently turn a chat message into memory.
3. Choose a category and scope. Default to the current project and current channel when known. Require an explicit choice when the channel is unknown. Applying to both channels is deliberate.
4. Preview the exact instruction that future requests may send. Mark private names, client details and figures as material to remove. Show overlapping preferences and allow replacement or cancellation.
5. Confirm **Save preference**. On the first save, offer a separate **Use writing memory for this project** choice, initially off. Explain that the project setting applies to future eligible requests on all devices using this workspace.

Saving a preference is independent of accepting a draft. Closing the form, failing to save or declining memory must leave the underlying edit intact. A typed request such as "remember that" can open a review form in a future release. It never authorizes a write by itself.

### A2. Organize

Start with the following categories. Each preference contains one instruction of up to 240 characters.

| Category | Example |
| --- | --- |
| Opening | Lead with the result when a result is documented. |
| Structure | Keep each X segment focused on one point. |
| Language | Use Australian spelling outside direct quotations. |
| Formatting | Leave hashtags out of LinkedIn posts. |
| Ending | Finish with a practical next step when the brief calls for one. |
| Words to avoid | Avoid the phrase "game changer" in my own prose. |

Show active and paused preferences, filtered by channel. Each row shows the instruction, scope, origin and last edit date. **Why saved?** opens the relevant workspace revision or reviewed examples when available. A missing example does not prevent editing or forgetting a preference. Show **Added manually** when no source exists.

Support edit, change channel, pause, resume and forget. An edit replaces the instruction for future requests. Pause keeps it visible and reusable. Forget removes it and its memory-specific references. Provide **Pause all** through the project setting and a separately confirmed **Forget all in this project**. Neither action affects other projects.

### A3. Inspect before sending

Use the same controls in Project Chat and the editor Assistant. For explicit drafting and revision requests, show **Writing memory** beside the existing context controls. Expand it to see the effective preferences in send order, their channel and any exclusions. Make the summary available without opening settings.

- When the project setting is off, include nothing. When on, preselect eligible active preferences for an explicit writing task. Allow **Exclude for this request** and individual deselection. Exclusions last for the current unsent request across view changes. Reset after acknowledged submission.
- For general Chat, leave memory off. Offer explicit inclusion for a writing request with a selected output channel. If the target channel is ambiguous, ask the creator to choose it before enabling memory. Never infer permission from message text. Keep memory out of Ideas, research answers, calendar operations, evidence review and publication recording.
- Brand, brief, draft history and memory have independent controls. Turning memory on never enables another context source. Turning memory off removes its dedicated instructions. An independently selected old draft or chat message may still contain similar wording. Explain that distinction.
- Show the effective set before sending. If a preference changes elsewhere while the composer is open, preserve the prompt, refresh the preview and require another send action. Never silently add an instruction after preview.

### A4. Resolve conflicts

Use one active preference per category and scope for the first release. A LinkedIn or X instruction takes precedence over a both-channel instruction in the same category. Show the broader instruction as overridden. Excluding the selected instruction excludes the category for that request. It must not reactivate a hidden fallback. Adding another preference in an occupied slot offers **Replace**, **Edit existing** or **Cancel**. Paused entries do not occupy a slot. Resuming one repeats this check.

Preserving source meaning, attributed wording, editorial restrictions and supported format always comes first. Follow the creator's explicit task and saved brief ahead of style defaults. Honor included brand constraints before memory. For example, a preference for punchy sentences cannot remove "may" from a qualified finding. A one-off instruction to omit a closing question wins over a remembered preference for one. If an exact conflict cannot be resolved safely, omit the style change and explain the limitation. Free-text preferences are guidance. The product cannot guarantee every generated sentence follows them.

### A5. Understand a result

Beside a generated suggestion, **Context used** shows the preferences sent for that request, distinguished from supporting sources. Say **Sent with this draft**, never claim the preference caused a particular sentence. An edited or forgotten preference appears as **Changed since request** or **No longer available**. Do not show today's wording as historical wording. Offer **Try without memory** as a fresh, visible request that preserves the existing draft and other context choices.

## B. Discover patterns from writing

### B1. Select examples

Choose **Find patterns** in one project and one channel. Explain exactly what will be compared. Show eligible pieces with revision dates and checkboxes, initially unchecked. Select two to ten distinct pieces. Use one currently approved revision per piece for writing examples. Publication alone does not establish eligibility. For edit examples, use a verified assistant proposal and its exact accepted wording for the same piece and channel. Label these separately from approved work.

Exclude raw sources, pasted third-party material, quotations as style examples, rejected proposals, private notes, research highlights, provider explanations, unpublished unsaved edits and other projects. Do not infer authorship from the existence of a draft. Ask the creator to confirm that the selected examples represent the voice they want. Let them exclude quoted or collaborator-written passages before analysis. If attribution is uncertain, skip the passage.

### B2. Review findings

Start with local, deterministic checks for repeated removed openings or endings, recurring phrase replacements and formatting choices. Offer a separate, optional **Suggest style preferences with AI** action for less mechanical patterns. Show the exact selected excerpts and potential provider use before that action. Local analysis and direct preference management must remain usable without AI.

A candidate needs support from at least two distinct selected pieces. Show the actual count and denominator, contradictory examples, and the precise before and after passages when available. Count one piece once even if it has many revisions or repeated phrases. Never infer a rule from a single rejection or turn a corrected date, number, claim or customer name into a preference.

Present up to five suggestions at once. Each has **Edit and save**, **Dismiss** and **View examples**. No bulk activation. A suggestion is never a writing instruction until the creator confirms it. Dismissal removes it from this analysis only. A future explicit scan may find it again. If examples conflict or the sample is too small, say so and offer manual entry. Avoid confidence percentages.

### B3. Protect the writing

Before saving a finding, recheck that its selected examples remain eligible and unchanged. A new edit or revoked approval requires fresh review. If the service fails or returns unsupported example references, keep existing preferences untouched. Do not retain a transcript of the analysis. A saved preference may link to local example identities without storing a second copy of the writing.

## C. Repurposing and deliberate reuse

For an E15 set, show **Writing memory** as a separate opt-in, off by default. Resolve the effective instructions for each assisted output's destination channel. A LinkedIn original adapted to X uses X preferences. Manual rows never send memory. Preview the selection for each affected row before generation. A retry can keep the same current selection or explicitly use an updated one. A preference change never rewrites siblings, approved work or publication history.

To reuse a preference, open the destination project and choose **Import preference**. Select one project in the same workspace, review one exact instruction and choose its new scope. Copy the text and category only. The new preference starts paused. No source passages, project names, chat links or example IDs travel with it. Show that the copy is independent and that forgetting the original will not remove the copy. Projects sharing a brand do not share memory automatically.

## Privacy and recovery

- A device workspace stores preferences in its existing local file. An account workspace stores them with the account's project data. Neither mode trains a model through this feature. Do not make promises about an external provider's retention policy.
- Forget removes active and paused records, memory-specific pointers and reusable instruction text from the current workspace. Show the effect before confirmation. Existing writing, separately saved chat messages, user prompts, delivered copies and requests already sent to a provider may still contain similar text. A provider request already dispatched cannot be recalled.
- After a successful forget, clear open previews, cached selections and transient suggestions for that preference. Prevent any new dispatch, correction or retry from reusing the removed text once the change is observed. Mark affected in-flight results outdated. Require a new request to generate with current settings.
- An account change clears private views and pending selections. Never save account memory to a device workspace on session failure. On write uncertainty, show **Checking saved preferences**, read the authoritative workspace and preserve same-account unsaved edits until resolved.

## How to judge the release

The primary measure is repeated corrections per eligible draft. Compare equivalent tasks with and without memory for the same creator. Count accidental changes to factual qualifiers, rejected suggestions, immediate preference reversals and times a creator excluded a rule. Ask creators to point to the instruction sent and remove it without assistance. A privacy leak, silent activation or change to an approved piece blocks release. The number of saved preferences is not a success measure.
