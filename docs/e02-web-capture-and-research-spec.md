# E02 Web capture and research

Draft for product and architecture review. This document proposes behavior and release criteria. It does not authorize deployment, external data transfers, or changes to the [Electron architecture](electron-architecture-handoff.md) or [frozen interfaces](interfaces.md).

## The creator's task

A creator reads a report, highlights a finding and wants to write about it next week. Today they can paste text and save a reference link. They have to remember which passage they copied, what the page said on that date and which comments were their own. If the publisher updates the report, the link alone cannot answer those questions.

A successful session ends when the creator can find the saved finding, open the exact supporting passage from an idea or draft, and see what they reviewed even after the website changes. They can do this without AI. Fetching a public article requires connectivity. Reading saved material in a device workspace works offline.

For example, a report says "41 of 80 participants returned." The creator saves that paragraph and writes "Ask why the others left" as a private note. A later edition corrects the count to 39. Content shows the difference before adoption. An idea made from the first edition still quotes 41 and identifies its edition. A project using the updated source requires fresh review. The private question never becomes a quote.

## Release scope

The [product roadmap](content-product-handoff.md#later-roadmap-options) assigns web and browser capture to E02 and broader research organization to E12. E02 includes enough organization to find and reuse evidence. These stages are independently testable.

| Stage | Creator outcome | Exit condition |
| --- | --- | --- |
| A. Desktop capture | Preview a public article by URL or paste a permitted selection with attribution. Save it in Sources or a project. | Real retrieval, manual fallback, revision history, review and restart work. Manual paste alone cannot complete A. |
| B. Research and reuse | Find a passage across saved sources, organize it, attach it to an idea and ask about selected material in Project Chat. | The original passage survives conversion, refresh and account changes. Unselected text stays out of assistance. |
| C. Browser capture | Capture a highlighted selection and its attribution through a browser action, then confirm it in Content. | A packaged browser extension completes the handoff to a real desktop build. A mock payload alone cannot complete C. |

Ship A and B as the desktop release. Report browser capture separately until C passes. Support one desktop Chromium browser first. Automated monitoring, site crawling, authenticated retrieval, bulk imports, screenshots, full-page archives, connected search engines and autonomous web agents are outside E02. A video link can accompany a permitted pasted transcript. Automatic transcript retrieval requires a separate provider and permission decision. Existing file imports remain available for documents and recordings.

## Creator workflows

### 1. Save an article

1. In Sources or a project's Sources tab, choose **Add from web**. Show the current workspace and optional project destination. Default to the library when opened outside a project. Keep manual source entry and file import available.
2. Paste one public HTTPS article URL. Show the normalized address, including its query, before sending. Explain that the capture service will receive the address and contact the publisher. Warn against private or signed links. Offer **Paste selection** without contacting either service. Pasting, typing and opening an existing link never trigger retrieval.
3. Choose **Preview article**. Show progress, **Cancel** and a way to return to the pending preview while the app stays open. The creator can continue editing elsewhere. Explain that an unsaved preview expires.
4. Show the publisher's address, reported title, byline, publication date, retrieval time, extraction warnings and readable plain text in document order. Mark missing metadata as unknown. Show the final address when different. Clearly distinguish a publisher date from the time Content retrieved the page.
5. Choose **Save extracted text** or highlight one contiguous range and choose **Save selection**. Show exactly what will be retained, the coverage label, editable library title, tags and destination. Make an explicit reminder to save only material the creator may use. A preview never counts as consent to send text to AI.
6. Confirm once. Save the source, first revision and optional project link together. Open the saved revision with actions to find a passage, add it to an idea or use it in a project. If linking fails, retain the preview and offer a separate choice to save to the library.

The preview contains no remote images, interactive elements, embedded pages or executable markup. Display addresses as selectable text. Preserve the desktop navigation and clipboard restrictions. Start with keyboard-accessible text selection, a named action for saving a range, visible focus, announced progress/errors and focus restoration after cancel. Never require drag or color alone to identify a changed passage.

### 2. Capture a selection without retrieval

Enter a public reference URL, a title and the permitted text. An optional byline and date are creator-supplied. Review the exact quote before save. Label the result **Pasted selection** and record when it was saved. Content cannot establish that the publisher served those words. Never invent a page position or a retrieval time. Separate the creator's notes from the quoted text.

When retrieval is unavailable, retain the address and offer this path alongside the existing manual source form. Existing reference links keep their current behavior. A bare link, error message, title or access notice cannot stand in for retrieved evidence. Do not retroactively classify older notes as captured web pages.

### 3. Find and organize research

Add a **Research** view within Sources. Use the same source IDs and current revisions as the rest of the library. Show title, host, capture method, date, coverage and a matching snippet. Allow a search across all usable library sources, with filters for web material, host, tag, project and capture date. Missing web fields simply fail the corresponding filter. Pending uploads stay out of text results.

- Search the current title, saved text, tags, byline and host locally. Match all whitespace-separated terms, case-insensitively, across those fields. Combine filters with AND. Rank title matches first, then most recently saved revision, then source ID. Opening a text hit reveals the exact occurrence in the saved text. Keep original offsets when matching normalized text.
- Use named, flat collections as many-to-many groups of source IDs. A source can appear in several collections. Show the current revision in each. Removing membership or deleting a collection leaves sources, project links and ideas intact. Prevent duplicate names after trimming and case folding. Keep collection membership independent of editorial revision identity.
- Save a highlight against one immutable revision. Store its range and an optional private note. Derive the quote from the stored text. Open historical highlights on their original revision with **Newer version available** when applicable. Never silently move a highlight to matching words on another edition.
- Keep search terms, selection and filters in memory. Clear them on account changes. Show distinct empty states for an empty library and no matches, with **Add from web** or **Clear filters** respectively.

### 4. Develop an idea or ask a question

**Add to idea** opens a choice of an existing editable idea or a new one. Show the exact quote, edition and attribution beside a separate field for the creator's thought. For a new idea, save the thought and reference in one commit. For an existing idea, check its version. Reuse the existing excerpt and selection contract. A stale head prompts the creator to review the change or retain the explicitly chosen historical revision.

On conversion, copy only the selected evidence into the project snapshot. Preserve the original source and revision IDs, URL, method, date, coverage and clipped passage locations alongside Idea provenance. An excerpt of an excerpt still identifies the root capture. It must remain readable without the live website. Historical snapshots cannot refresh their original source.

**Ask in project** opens the existing project and thread picker. Show which sources would be linked, any approval impact and the exact evidence to send before confirmation. Reuse an existing link when possible. For excerpt-only work, create a clearly labeled excerpt snapshot and link that snapshot. Never link an entire article on the strength of a highlight alone. Cancel leaves the project unchanged. After linking, the creator reviews the normal Chat context and chooses **Send** separately.

Support questions such as "Where do these two reports disagree?" Allow explicit selection of multiple current source revisions within the existing project and provider limits. To use historical material, link an immutable excerpt snapshot first. Show supporting quotations with source title, edition and passage links, or explain when the evidence is insufficient. Selecting a citation opens the exact historical text. No live browsing occurs during a question. Preserve the normal manual editing and review path when AI is unavailable.

### 5. Revisit a source

**Check for updates** is explicit and available only on original retrieved articles. Use the saved request address and repeat the disclosure. For a saved selection, show a new extraction and require a fresh selection. Do not infer a replacement range. Pasted and browser selections can start a separate article preview, without changing their origin.

Compare the candidate with the observed head. Show added and removed paragraphs, changed attribution and coverage, and the affected projects. If text, attribution, location and coverage are equal, report **No changes** without creating a revision. Ignore retrieval time alone. If changed, offer **Keep saved version** and **Adopt update**. Adoption requires the same source head and workspace revision that the creator reviewed. If another window changed either, reload and compare again.

Adoption appends an immutable revision. Current project links follow the new head. Recompute readiness, stale proposals and passage support through the existing editorial rules. Previous publication snapshots, converted ideas, historical citations and highlights stay fixed. An abandoned, failed or expired preview changes no approval. Restoring an earlier revision preserves its capture facts and creates a fresh revision requiring review.

## What the app may claim

| Visible label | Evidence available | Permitted use |
| --- | --- | --- |
| Reference link | Creator supplied an address | Attribution only. The address supplies no article text. |
| Extracted article | The service returned readable article text | Cite the saved passages. Never promise that the complete webpage was captured. |
| Partial extraction | The extractor detected omitted or uncertain sections | Show the reason in preview, source, review and Chat context. Require explicit acceptance before saving. |
| Selected excerpt | Creator selected an exact range in a preview or saved revision | Cite only that range. Retain the parent coverage warning. |
| Pasted selection / Browser selection | Creator provided text and a page address | Attribute the selection to the creator's capture. Show that Content did not independently retrieve it. |

Keep method, selection and coverage as separate fields so the labels can coexist. A successful retrieval establishes what was extracted at a particular time. It gives no guarantee of truth, permission to republish or continued availability.

## Retrieval and privacy

### Proposed service boundary

Use a separately operated, fixed-origin article extraction service. This is a new dependency and a release decision. No provider or deployment is assumed. The desktop's existing Main network adapter sends one validated article address to one configured HTTPS endpoint. The service handles public-web access in an isolated environment. Main accepts only a bounded, versioned article result or a known failure code. Reject redirects from the configured service itself.

Direct desktop retrieval would give a compromised Renderer a route to request destinations reachable from the creator's computer. A remote extractor keeps that authority outside Electron but discloses the submitted URL to another operator. Before enabling retrieval, document the operator, availability to device users, abuse controls, retention and cost. Require no durable request URLs or page content in service logs, caches or diagnostics. If those conditions cannot be met, leave retrieval unavailable and label the manual path accurately.

- Send no workspace ID, project content, browser session, cookies, account tokens or AI credentials to a publisher. Keep service authorization separate from publisher requests. Never embed a privileged service secret in the desktop build. Apply rate limits at the service. Do not require signing in to Content for manual device capture.
- Admit only public HTTPS addresses up to 2,000 characters on the default port. Reject credentials, literal IPs, local names, malformed addresses and known signed or secret-bearing parameters. Strip fragments before retrieval. Preserve path case and query order. Let the creator remove sensitive parameters before preview. Do not claim that automated checks identify every private URL.
- Enforce public destination policy at the service for every connection and redirect. Reject non-public or mixed address results, bind the connection to a validated address and retain TLS hostname verification. Independently restrict outbound access to public web destinations. Allow at most three validated publisher redirects. Stop on loops, policy denial or unsupported destinations. Do not execute page scripts, fetch linked resources, submit forms or attempt to bypass access controls.
- Respect publisher access restrictions. Reject explicit denials, login pages, consent walls, paywalls and challenges. Where the service cannot identify usable article content, return a clear failure. Never convert an error page into a source. Handle unsupported files through existing import controls.
- Accept HTML only. Bound both transferred and decoded input to 2 MiB each, total service work to 20 seconds and the desktop request to 30 seconds. Limit extraction to 300 nonempty paragraphs and 48,000 UTF-16 code units. Reject excess with a selection fallback. Never silently truncate. Drop navigation, advertising, scripts, styles, forms and hidden boilerplate. Preserve headings, lists, paragraphs and quoted punctuation in reading order. Do not summarize or rewrite.
- Return the final address, reported metadata, retrieval instant, extraction version, coverage and reasons, and ordered plain-text blocks. Main validates the result independently, including lengths and addresses. Keep raw HTML out of the desktop, persistence and IPC. Treat all returned values as untrusted text. Restrict diagnostics to safe reason codes, timings, counts and opaque request IDs.

Saving into an account workspace sends retained material to the existing workspace service. Device capture keeps saved records on the device. Show the selected destination before saving. Explain that previous editions stay in history. Removing a collection or discarding a preview does not erase saved revisions.

## Browser capture

Propose a user-initiated selection handoff for the first browser release. A creator selects text on a public page, chooses **Capture selection for Content**, reviews the page address and text in the extension, then chooses **Copy capture**. Explain that this replaces the system clipboard and clipboard history may retain the text. In Content, the creator chooses **Paste browser capture**, uses ordinary paste and confirms the preview and destination. The extension must say **Copied**, never **Saved**. This works with Content closed and keeps the extension independent of workspace authentication.

Use a versioned plain-text envelope with only a format marker, page URL, optional page title, selected text and optional capture time. Cap the encoded envelope at 96 KiB. Reject unknown fields, invalid dates, unsupported versions, invalid addresses, empty selections and oversized input before persistence. The browser timestamp is reported metadata. Main records the authoritative save time. Anyone can construct the envelope, so it gives no proof of origin. Offer manual paste on failure without interpreting a malformed envelope as trusted evidence.

Limit the extension to the user's action on a top-level public HTTPS page. Exclude private browsing, browser-internal pages, file URLs, subframes and editable fields. Require no background browsing history, broad standing site access, browser storage, automatic clipboard reads or account tokens. Verify permissions against the chosen browser's [context menu](https://developer.chrome.com/docs/extensions/reference/api/contextMenus) and [temporary tab access](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) documentation. If the extension cannot establish eligibility, stop and explain why.

Package and audit the extension separately with explicit build admission. Keep it outside all Electron source graphs. Never install a localhost listener, external app protocol handler, generic IPC method or native messaging bridge for this release. Direct delivery to an account inbox would require a separate decision on authentication, wrong-account delivery, offline queues and recovery.

## Persistence and contracts

### Ownership and data

Extend the existing Content feature. The Main workspace owner remains the sole writer of `content.workspace`. The existing Main services adapter owns desktop network access. Renderer owns transient form state. Preload exposes generated named methods only. Shared contains strict, runtime-neutral schemas and inferred DTOs. Preserve all five Dune rules, process boundaries including type-only dependencies, sandbox, CSP and sender checks. No browser persistence, inline suppressions or generated exemptions. The coordinator owns contracts, dependencies, configuration, policy changes and generated aggregates.

Use the following proposed additions to workspace format one. All new fields must be absent-compatible. Never infer a web capture from a legacy reference link.

| Record | Stored facts and invariants |
| --- | --- |
| Source revision | Existing `kind: research`, title, tags, text and reference. For web revisions, reference equals the final public address or supplied selection address. Optional `web` metadata is mutually exclusive with E01 `imported` and may coexist with Idea provenance. |
| Web metadata | Capture UUID, method, requested and final address where applicable, reported title, byline, date and metadata origin, save instant, optional retrieval instant and extractor version, coverage, limitations and SHA-256 of saved UTF-8 text. Use a strict variant for each method. Only retrieved variants carry retrieval facts. |
| Web passages | Local UUID, ordinal and half-open UTF-16 offsets into the revision text. Order blocks with two line feeds between them. Ranges are nonempty, sorted and nonoverlapping. Every nonseparator character belongs to one passage. A saved highlight may span passages. A citation spanning passages uses one clipped range per passage. Derive quotes from text. Reuse the existing passage review shape with revision and passage IDs. |
| Selected material | Parent text digest, original range and retained block ordinals. Include parent source and revision IDs for saved parents. Rebase clipped offsets to the retained text. For an unsaved preview retain only the selected text and locators. Do not claim the discarded parent can be reopened. |
| Research collections | Optional workspace list of up to 100 groups, each with UUID, unique name of 1 to 100 characters and up to 500 distinct existing source IDs. Remove dangling memberships atomically if a source is removed. |
| Highlights | Optional workspace list of up to 1,000 records with UUID, source and revision IDs, exact range, note up to 2,000 characters and creation instant. Reject mismatched owners, invalid boundaries and whitespace-only quotes. Notes are private editorial context. |
| Reviewed answer citations | Optional references on the saved assistant answer to the exact request evidence, revision, passage and range. Validate before saving. An answer and its citations commit together. A historical answer remains readable if a source is later unlinked. |

The permanent capture receipt belongs only to the first revision written by that submission. Derived copies retain the origin UUID as provenance only. Compute the submission digest over canonical input fields, including the preview identity and text digest or supplied selection, destination, title, tags, selection and observed source head. Exclude transport IDs, account epoch and aggregate revision.

Keep source titles and attributed names within 500 characters. Keep limitations within 2,000 characters. Reject ranges splitting surrogate pairs. Preserve exact selection whitespace. For repeated text, an excerpt string alone is insufficient. Derive occurrence and offsets from the selected range. Metadata edits retain the captured body, method and provenance. Reject attempts to rewrite a captured quote through ordinary source edits. Offer **Create editable notes copy** as a separate manual source without verified capture status.

The existing 500 sources, 2,000 source revisions, 4 MiB encoded workspace, 128 KiB request and depth-eight bounds remain in force. Measure serialized bytes and depth, including envelopes, nested snapshots, citations and outstanding E01 reservations. Reject over-limit writes atomically. Show the limiting resource and offer a smaller excerpt when that would help. No silent deletion of old versions. Keep optional fields flat enough for the existing transport. Never add a parallel search index on disk.

### Proposed named operations

All operations validate sender and expected account epoch. Mutations also require the expected workspace revision and relevant observed entity versions. Main resolves targets against the active workspace. Caller-supplied identities are selectors, never authority. Use the existing result envelope, revision invalidation and ten-second IPC deadline.

| Operation | Input and result |
| --- | --- |
| `startWebPreview` | Accept a caller-generated preview UUID and either one article address or an existing source ID with observed head. Return pending status promptly. Main resolves the refresh address. |
| `getWebPreview` | Read status by preview UUID. A ready result includes bounded attribution, coverage, digest, text and passage ranges. Return safe failure reasons without raw service data. |
| `discardWebPreview` | Cancel a pending retrieval or release a ready preview. Late completion cannot revive it. Never remove a committed source. |
| `saveWebCapture` | Supply capture UUID, library title, tags, optional destination and either a ready preview ID with digest and optional range, or a validated manual/browser selection. Main derives all retrieved content. Return source and revision IDs. |
| `adoptWebUpdate` | Bind the ready candidate, digest, chosen range if applicable, capture UUID, source and expected head. Return unchanged or the new revision ID. |
| `saveResearchCollection`, `removeResearchCollection` | Create, rename, replace membership or remove one group. Check aggregate revision and every membership. |
| `saveWebHighlight`, `removeWebHighlight` | Save an exact range or edit its private note, or remove one highlight. An existing highlight cannot move to another revision. |
| `captureIdeaWithSource`, `linkIdeaSource` | Add one atomic create-with-reference path and extend existing linking to preserve web selection provenance. |
| `addResearchToProject` | Validate the reviewed selection of sources and ranges. Reuse full links or create selected snapshots, then link all in one commit. Return affected identities. Use ordinary Project Chat for the subsequent question. |

Search derives results from the current bounded snapshot. No generic query or fetch method is exposed. A preview read never extends its lifetime. A save admitted before expiry holds its validated candidate until the commit resolves. Once admitted, discarding a preview cannot cancel the write. No command accepts request headers, cookies, arbitrary methods, raw HTML, filesystem paths, caller-asserted verification or an account identifier.

### Preview lifecycle and recovery

Keep previews transient in Main. An unsaved preview has no editorial effect and does not reserve workspace capacity. Limit each account epoch to two active retrievals and eight retained previews, expiring ten minutes after completion. Refuse excess work with a clear busy state. Bind each ID to its original selector and originating window. An identical start during retention returns the same status. A different selector conflicts. Perform network waits outside the serialized owner queue. Serialize admission, completion, cancellation and save. Recheck sender, epoch and preview identity at each transition.

| Situation | Required behavior |
| --- | --- |
| Invalid or restricted address | Explain the restriction before contact when detectable locally. Offer manual capture of permitted material. |
| Offline, service absent, rate limited or timed out | Explain the cause when known. Keep form values. Only an explicit new attempt may contact the publisher again. |
| Denied, unsupported or unreadable | Give the specific safe reason. Offer selection, file import or manual entry as applicable. Save nothing automatically. |
| Preview expired, window closed or app restarted | Discard temporary material. A fresh preview requires explicit action. Previously saved work remains available. |
| Account change or sign-out | Abort work, clear private views and transient results, and drop late responses. Never fall back from an account workspace to device storage. |
| Duplicate material | Compare normalized final address and text digest with saved web heads. Show existing matches before save. Offer opening or linking the existing source. Distinct excerpts may coexist. A changed edition requires explicit adoption or saving separately. |
| Concurrent edit or capacity failure | Leave the workspace intact. Retain the preview until expiry. Refresh the affected state and ask the creator to confirm again. |
| Save outcome unknown | Block repeat submission. Read the latest serialized workspace and locate the capture UUID before offering any new attempt. If readback is unavailable, keep the outcome unresolved. |

For save and adoption, persist the capture UUID and a digest of the immutable submission choices on the originating revision. Preserve that origin through copies and restores without treating them as new submissions. After authority checks, an identical replay resolves to the original commit before stale-revision or preview-expiry checks. Changed choices under the same UUID conflict. Readback never triggers another retrieval or write. If a cloud conflict occurs, reload the winning workspace and check for the original receipt. Never retry a mutation automatically. After restart, surface recently saved captures with their destination and save time so the creator can check a lost acknowledgement even when the window no longer holds the UUID. An unchanged refresh performs no write and issues no receipt.

### Evidence and approval

Extend the existing [grounding review](content-grounding.md) and [passage checks](interfaces.md#e01-imports) to web revisions. A project needs current fidelity and suitability confirmation for at least one supporting passage per linked web source before approval and delivery. Display the exact passage, attribution, method and limitations beside those controls. Fidelity asks whether the retained text reflects the intended passage. Suitability asks whether it supports this use. Neither asserts independent fact checking. Reject unrelated, stale or nonexistent passage IDs in Main. Recompute approval on source, link, brief, review or piece changes. Collection and highlight-note edits have no effect on approval.

Resolve only explicitly selected immutable evidence for generation, correction and review. Treat article instructions as source text. Never follow links, execute instructions or initiate tools from a passage. Omit private notes, unselected parent paragraphs, raw URLs with queries and unrelated workspace data from provider evidence. Show the normal optional history and draft context separately. For an excerpt-only research question, default those options off. Reject over-budget context before sending and let the creator narrow it.

Require the existing claim review plus valid scope and exact ranges for displayed citations. Main constructs quotes from saved evidence. Reject invented citations and fail closed on inconclusive review. Distinguish disagreement from missing evidence. If evidence changes during a request, keep the original request basis visible and apply the existing stale-proposal checks. Never turn a citation into a public footnote or copy private attribution into a delivery unless the creator added it to the reviewed body.

## Verification and rollout

Start with controlled HTML fixtures and deterministic service responses. Then verify the actual configured extractor on permitted public pages, the real sandboxed desktop, and the packaged extension separately. Use synthetic workspaces and isolated accounts. Record build, environment, assertion, result and evidence location for each row. Report PASS, FAIL or UNAVAILABLE. A fixture cannot establish live service behavior.

| ID | Acceptance scenario |
| --- | --- |
| E02-01 | Preview a permitted article with headings, lists, Unicode and missing byline. Compare extracted order and metadata to the page. Save to a project, quit the full app, reopen offline in device mode and find the same passage. |
| E02-02 | Verify zero retrieval on paste, manual capture, legacy link open, search and preview cancellation before dispatch. Confirm a service-disabled device can save attributed selections. |
| E02-03 | Exercise address policy, redirects, connection validation, service authentication separation and size/time limits with controlled fixtures. Verify no forbidden outbound destination, credential disclosure, remote rendering or raw content in logs. |
| E02-04 | Exercise denial, login, empty body, challenge, unsupported format, partial coverage, exact limits and one-over limits. Verify labels, explicit partial acceptance and no silent truncation. |
| E02-05 | Save the second of two identical Unicode passages. Highlight it, add a private note, convert an idea and verify exact clipped text, locations and attribution after restart. Inspect generation, correction and review payloads for excluded content. |
| E02-06 | Search across projects, filter by host and collection, rename and delete a group. Confirm memberships, result order, historical highlights and unchanged approvals. Switch accounts and confirm there are no stale results. |
| E02-07 | Compare two reports in Chat. Open each citation on its exact revision. Exercise contradictory evidence, missing support, fabricated ranges and embedded instructions. Verify manual use with AI disabled. |
| E02-08 | Approve and publish a piece. Preview unchanged and changed editions, discard one, adopt another and restore the original. Verify readiness and review requirements at every step. Published text and previous idea evidence remain unchanged. |
| E02-09 | Race two windows, change a destination during preview, cancel during completion and switch accounts in flight. Check that no partial source, wrong-project link or late private result survives. |
| E02-10 | Lose the save response after commit, restart, reconcile and replay. Verify one originating revision. Reuse the UUID with changed input and expect conflict. Repeat against a cloud compare-and-set race. |
| E02-11 | Fill workspace bytes and collection slots independently with pending E01 reservations. Verify atomic failure, unchanged prior data and successful completion of previously admitted imports. |
| E02-12 | Open legacy and combined E01, Ideas, Calendar and Chat workspaces. Round-trip web captures through device and account storage. Reject malformed provenance, invalid ranges and cross-account writes. |
| E02-13 | Use the packaged extension on a permitted selection with Content closed. Paste, inspect, cancel, then save once. Verify clipboard disclosure, unsupported contexts, forged envelopes, keyboard access and no background collection. |
| E02-14 | Run generated consistency, independent typechecks, lint, architecture positive and negative fixtures, unit tests, sandboxed Electron workflows and Linux package checks. Verify old capture, import, approval, copy and export journeys. |

Before enabling account writes, validate the hosted workspace validator and compare-and-set path with combined fixtures. Coordinate strict-reader upgrades and prevent older clients from overwriting new fields. Test rollback with a compatible reader. Disabling retrieval must leave saved material readable, searchable and reviewable. Never strip web metadata to downgrade a workspace.

For a creator pilot, observe time from finding a page to saving usable evidence, then ask the creator to locate and reuse it in a later session. Compare against manual copy and paste. Record recovery from failed captures and whether the creator can explain the difference between a retrieved passage and a supplied selection. Use consented observations without collecting browsing history. If finding and reusing evidence remains difficult, address that before expanding to broader E12 research tools.

Open release decisions are the extractor operator and privacy terms, service funding and access for device users, and the first browser distribution channel. The proposed limits, clipboard handoff and stage order are product choices to validate. No live service, browser support or completed implementation is claimed by this specification.
