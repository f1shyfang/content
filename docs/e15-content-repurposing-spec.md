# E15 Content repurposing

Draft for review. E15 is a proposed identifier after the [existing roadmap](content-product-handoff.md#later-roadmap-options). See the [delivery plan and acceptance tests](e15-content-repurposing-plan.md). This is a proposal for the Content desktop app. No implementation or rollout is implied.

## What a creator can do

A creator has published a LinkedIn post about an experiment. They want an X thread explaining the method and a second LinkedIn post asking what to test next. Today they can create both pieces by hand or ask Chat for a new draft. They must keep track of the starting version, repeat the instructions and remember which source supports each claim.

**Repurpose** lets them choose the exact starting material once, request several treatments, compare the results and keep only the ones worth editing. Each accepted result becomes a normal, independent draft in the same project. The original stays intact.

The first release succeeds when a creator can reopen a published version after editing the original, produce two distinct drafts, discard a third, and find the evidence behind each accepted draft after restarting Content. They can complete this journey without AI.

### A worked example

The saved report says "41 of 80 participants returned for a second session." The published post says the team tested a reminder. Neither source establishes why participants returned.

| Requested output | What a useful preview does | What fails review |
| --- | --- | --- |
| X thread explaining the method | Separates setup, observation and unanswered question into ordered posts | Claims the reminder increased attendance |
| LinkedIn follow-up | Opens with "What would you test next?" and preserves the denominator | Invents a reader question or implies the test succeeded |
| Alternative LinkedIn opening | Leads with the observed count and keeps the qualification | Repeats the first post verbatim under a new name |

The creator keeps the first two and dismisses the third. The original publication still has its own date and body. The new pieces have no scheduled date, approval or publication record. If an updated report later says 39, both drafts retain their writing and show the changed evidence for review.

## Scope and sequencing

| Stage | Included | Exit condition |
| --- | --- | --- |
| A. Manual adaptation | Start from a saved piece, a recorded publication or a linked source. Create one new draft with a permanent link to its origin. | The complete path works in a device workspace with AI disabled. |
| B. Assisted adaptation | Generate one reviewed candidate with explicit evidence and a requested treatment. Inspect, edit, retry, discard or accept it. | A failed or stale suggestion cannot change a piece. |
| C. Multiple outputs | Plan up to four outputs together, mix manual and assisted work, compare and accept a subset, and resume partial work. | Each selected output creates exactly one piece. Unselected work remains available. |

A through C define the proposed release. Ship A independently if needed. Use the two formats Content already edits, reviews and delivers. A single X post is a one-segment thread. Newsletters, carousel slides, video scripts and clips need their own editors and delivery rules. Cross-project copying, automatic publishing, campaign scheduling, analytics, automatic source refresh and background generation while Content is closed are outside this release.

## Creator workflow

### 1. Choose a starting version

| Entry point | Default selection | Safeguard |
| --- | --- | --- |
| Write → Repurpose | Current saved piece revision, including an unapproved draft | Wait for save acknowledgement. On failure retain the editor and offer retry or cancel. Never silently use an older save. |
| Delivery → Publication history → Repurpose this version | Exact publication ID, recorded body and revision | Show date, reference and any newer draft separately. Never substitute the latest draft. Exclude publication notes and learning records. |
| Project Sources → Repurpose | Current usable source revision or an exact excerpt | Show attribution and coverage. Preserve page, time or web passage locations. Pending or empty sources cannot start a set. |

Require an active project. From the library, choose an existing linked project or use the ordinary linking flow first. Explain its effect on current reviews before linking. Opening Repurpose never changes project membership. An unconverted idea follows the existing Idea conversion flow. A saved project snapshot made from an idea can be selected like any other source.

Show the selected text alongside the setup. For a thread, show numbered segments in original order. Allow the entire piece or one contiguous selection within a single segment. For sources, allow a whole revision or one contiguous text range. Preserve exact whitespace and distinguish repeated occurrences. A range crossing thread segments requires choosing the whole thread or a smaller selection.

### 2. Choose what to make

Open a project-level **Repurpose** view with the starting version above the output list. Default to one output on the other channel for a piece, or the project's preferred format then LinkedIn for a source. Never start a provider request on opening the view.

Each output has an editable working name, format, treatment, optional direction and a choice of **Write myself** or **Generate draft**. A treatment gives the writer a specific job.

| Treatment | Editorial instruction |
| --- | --- |
| Adapt for another channel | Keep the central takeaway and qualifications. Rebuild the structure for the selected format. |
| Try another angle | State the chosen audience or perspective. Change the argument or opening without inventing personal experience. |
| Explain one point | Focus on a selected detail. Include enough context to make the result understandable on its own. |
| Write a follow-up | Explore an unanswered question or a proposed next step. Clearly label hypotheses and avoid invented reactions. |

Allow several outputs for one channel. Require a distinct treatment or direction for otherwise identical assisted requests. Offer **Add another output** up to four. Show the number of assisted outputs and explain that generation, review and possible correction use provider calls. Adding a row never sends data. Changing the channel of an edited row requires confirmation and must preserve the previous text until the creator decides.

### 3. Inspect the evidence

Separate **Writing to adapt** from **Sources supporting facts**. Show the actual text, selected ranges, dates, limitations and current version of each source. When starting from a source, preselect exactly the chosen material. With a piece or publication, suggest still-current project sources from its original context and show which have changed or been removed. Require explicit confirmation of the selection before generation. Never silently replace a historical source with its current edition.

A set shares one evidence selection and one optional brief and brand selection. Show the effective project brand before including it. Keep brief and brand off by default. Exclude unrelated drafts, conversations, review notes, private highlights, publication notes and performance records. The creator may enter an editorial instruction, which remains separate from evidence. To use a different evidence selection for one output, start a new set.

Only current, usable, linked source revisions can supply factual evidence. A published claim, an earlier approval or a brand example cannot establish a fact. When the original no longer agrees with the evidence, show both versions together. The creator can adapt the wording using current evidence, omit the claim, or return to Sources. With no evidence, allow manual writing and explain what to add for assisted generation.

### 4. Write or generate

**Write myself** opens a side-by-side editor. Start blank with the original visible. Offer **Use original wording** only for piece or publication origins. Preserve segments when formats match. For LinkedIn to X, place the text in one editable segment and let the writer split it. For X to LinkedIn, join segments with two line breaks and no invented numbering. If the result exceeds the storage bound, keep the editor unchanged and offer a smaller selection. Never copy a third-party article into a public draft by default.

**Generate selected** submits only the checked assisted rows, in displayed order. Show progress per row and allow manual editing elsewhere. Each request returns one proposed new piece in the requested format. A provider cannot choose another channel, replace the original, revise the brief, add evidence, schedule or publish. One failed row leaves other results intact.

For LinkedIn, generate one coherent post with a clear opening and payoff. For X, present individually editable segments with ordering controls. Do not add numbering, hashtags, emojis, links or calls to action by default. Count any text the creator includes. Use Content's current format checks of 3,000 code points for LinkedIn and 280 per X segment. These are app checks, not a guarantee that an external platform accepts the post.

### 5. Compare and keep drafts

Show a compact list with channel, name, treatment, status, segment count and length warnings. Open one candidate beside the original or compare two candidates. At narrow widths use labeled tabs that preserve scroll, edits and selection. Show the saved source passages behind generated claims where validated references exist. Keep explanations and attribution controls out of public text.

- Offer **Edit**, **Try again**, **Dismiss** and **Create draft** per row. Show **Create 2 drafts** when two eligible rows are checked. Select none by default. Dismissal affects only that row.
- Preserve the provider suggestion separately from creator edits. Label edited wording as changed since the automated check. The creator can return to the previous suggestion before acceptance. Confirm before replacing edited wording. A failed retry preserves the previous usable result.
- Warn on an exact duplicate of the origin, a sibling or a current project piece. Compare channel and ordered segments after normalizing line endings and trimming outer whitespace. Show the match and require explicit confirmation to keep an intentional duplicate. Never merge pieces by text similarity.
- Block empty names, blank segments and invalid body shapes. Manual drafts and creator edits may exceed publication length within storage limits. Show the overage and keep normal approval blocked. Generated suggestions must pass format checks before becoming selectable.
- Commit all checked rows together or none. After acknowledgement show links to the new pieces. Keep unchecked candidates in the set. A completed row offers **Open draft** even after that draft has changed. Creating another variation requires a new row or set.

### 6. Return to the work

Show **Repurposed from** in Write and version history. Open the exact starting version, treatment, source selection and first accepted revision. If the original has changed, offer **View current version** separately. On the original, show direct adaptations with their channel and current status. For a source, show the same information in its usage list. A second-generation adaptation points to its immediate parent and lets the creator follow earlier links without recursively copying bodies.

A project-level **Repurpose** list shows unfinished sets first, followed by completed sets in most-recently-updated order. Reopening restores acknowledged edits, completed outputs and unresolved failures. Provide keyboard controls for output order, thread order, comparison, dismissal and acceptance. Announce save failures and generation status per row. Preserve focus and unsaved text on conflict.

## Editorial guarantees

1. The original piece, publication, source, brief and their histories are read-only inputs to repurposing. New outputs receive fresh piece and revision IDs. They inherit no reviews, approvals, plans, delivery records or learning notes.
2. Each accepted piece uses the normal full project context at creation. The narrower generation evidence remains inspectable. It cannot weaken the current project-wide checks for imported or web passages. A creator may review, approve, schedule or publish each piece independently.
3. Editing a parent after acceptance does not rewrite a child or invalidate its approval by itself. Changes to shared sources or the brief follow normal readiness rules for every affected piece. Restoring a child creates a new revision while preserving its origin link.
4. An already published version may inspire a new piece. This never fulfills an existing calendar plan or marks another piece published. Copy and export use only the currently approved public body. Internal identifiers, prompts, notes and origin links stay private.
5. Account changes clear the previous workspace's previews, selections and local edits. Warn before a voluntary switch with unsaved work. Never recover an account draft into device storage.

## Product decisions to validate

The proposed defaults are same-project reuse, a four-output cap and sequential assisted generation. Start by observing whether creators can identify the origin, distinguish writing from evidence and accept only the drafts they intend. Compare the time to two usable drafts against creating them with today's editor and Chat. If users repeatedly rebuild a set for a different audience, test per-output context before adding more channels.

See the [implementation plan](e15-content-repurposing-plan.md) for state transitions, contracts, failure handling and release gates.
