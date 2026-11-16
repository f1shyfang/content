Build **E01 Uploads and Transcription** as an extension to Draftroom. The product owner reports F01–F34 complete; treat the current application as the baseline.

The pilot is deferred. Deliver this feature using the scope and acceptance criteria below. E01 can be built independently of E03 Idea Backlog and E04 Editorial Calendar. Technical design choices remain with the implementing agent.

# Product context and goal

Draftroom serves one owner working with one brand across multiple projects. Its existing sources, brief, LinkedIn posts, X threads, direct editing, optional chat, review, approval, export, and manual publication records are the established workflow.

E01 expands how source material enters that workflow.

> I already have useful material in an interview, voice note, recorded demonstration, or document. Help me make that material usable as a source while keeping the original available for checking.

A creator should upload a recording or document, inspect the extracted material, correct it where necessary, and use it to develop content without manually preparing and pasting everything first.

Success means the original and its extracted text remain inspectable, the source works in existing projects and chat, and corrections preserve the history needed for reliable review.

# Scope and product defaults

These formats define the intended product scope; they are not claims about an existing connected service.

| Area | Included |
| --- | --- |
| Audio | MP3, M4A, and WAV recordings. |
| Video | MP4 and MOV recordings, using spoken audio for transcription. |
| Documents | TXT, DOCX, and PDFs containing selectable text. |
| Language | English processing in the initial release. |
| Import selection | One file per import, with multiple independent imports permitted. |
| Result | An ordinary source containing a transcript or extracted document text. |
| Original | Retained alongside the source for inspection. |
| Transcript tools | Reading, search, correction, useful timestamps, and editable speaker labels where voices can be distinguished. |
| Content creation | Existing excerpt selection, angle, brief, drafting, editing, review, and chat flows. |

Before delivery, choose and clearly state concrete file-size and recording-duration limits that the experience reliably supports. Show the applicable limits before import. Do not accept a larger input and silently process only part of it.

Video processing covers spoken audio. Visual scenes, diagrams, and on-screen text are not analysed in this release, and this limitation must be clear when importing video.

Image-only PDFs, scanned-document recognition, live microphone recording, meeting attendance, translation, website retrieval, and media editing are outside this assignment.

# Feature requirements

## Import from the library or a project

**E01-01.** Provide import actions in the source library and existing projects. A project import associates the resulting source with that project; a library import leaves it available for later selection.

The filename can provide an editable initial title. Keep the chosen destination clear and stable if the creator navigates elsewhere while processing runs. Import does not create a new project.

## Supported inputs and limits

**E01-02.** Explain accepted formats, language scope, and relevant size or duration limits before import. Reject unsupported, protected, unreadable, or excessive inputs with a clear explanation and a useful next action.

Keep existing work intact. A file extension alone does not establish that a file is usable. Identify language outside the supported scope rather than quietly translating or presenting invented English text.

## Import and processing status

**E01-03.** Distinguish uploading the original from extracting text or producing a transcript. Let the creator leave the view and return to an accurate status.

Show pending, active, completed, cancelled, or failed work as appropriate. Cancellation must stop the attempt from being represented as a successful source. If the original was already retained, show that fact separately from processing completion.

An uploaded file with no usable extracted content must not appear as a completed source.

## Original material for inspection

**E01-04.** Keep the original recording or document attached to its source. For recordings, let the creator listen to the relevant audio while checking the transcript and retain access to the original file. For documents, provide access to the original while inspecting extracted text.

A source title change or transcript correction does not alter the original. Preserve access after leaving and returning to the application.

## Faithful transcription

**E01-05.** Represent the spoken content, including meaningful qualifications and uncertainty. Label the transcript as automatically generated and identify unclear or inaudible portions instead of confidently inventing them.

A transcript is separate from a summary, angle suggestion, or marketing draft. Those later outputs must not replace the transcript.

A recording without usable speech, or a video without usable audio, should produce an understandable no-transcript result. Retaining the original does not justify claiming that transcription succeeded.

## Passage timestamps

**E01-06.** Provide useful timestamps for locating the passage behind a quotation, claim, or idea. Selecting a timestamp should let the creator inspect the corresponding recording section.

Corrections preserve the relationship with the relevant recording passage. Passage-level timing must not be presented as word-perfect alignment. Retain useful time references when excerpts are used in a project.

## Editable speaker labels

**E01-07.** When voices can be distinguished, use neutral labels such as Speaker 1 and Speaker 2. Let the creator correct labels or assign names they know.

Keep uncertain attribution visibly uncertain. Do not infer real identity from voice. A transcript remains usable when reliable speaker separation is unavailable.

## Inspectable document extraction

**E01-08.** Preserve readable body text, headings, and meaningful reading order as far as the supported input allows. Present the result for inspection and identify unreadable sections or extraction limitations.

A partially scanned PDF must not appear fully extracted because a few selectable words were found. Preserve the original and identify the coverage limitation. Extraction does not promise reproduction of visual layout.

## Corrections and review

**E01-09.** Allow corrections to wording, names, punctuation, speaker labels, and extraction errors. Retain earlier versions and distinguish imported output from creator corrections.

Completed automatically generated material can support exploratory drafting before every passage has been checked. Final piece approval requires review of the imported passages supporting that piece. Do not label the whole recording reviewed merely because selected passages were checked.

The review concerns both fidelity to the original and suitability of the eventual claim. A speaker saying something does not establish that it is factually true.

## Use sources throughout Draftroom

**E01-10.** Make imported sources available through normal source search, project selection, excerpts, angle development, drafting, and source-side inspection.

Reuse the source across projects under the existing dependency rules. The creator should not need to copy extracted text into another part of the application before using it. Imported source changes follow the same review rules as other source changes.

## Failure recovery and duplicate prevention

**E01-11.** Explain whether an attempt failed during upload, extraction, or transcription and offer an appropriate retry or cancellation action.

An ordinary retry of the same attempt must not create several completed sources. If it already succeeded, show the existing result. A creator may deliberately import material separately; matching filenames alone are not proof of identical content.

An incomplete result must not silently stand in for the full source. Identify the coverage and offer recovery. Any use of a usable excerpt must keep that limitation visible.

## Reprocess without erasing corrections

**E01-12.** Let the creator request another extraction or transcription from the retained original. Keep earlier results and creator corrections available.

Present the new result for inspection before adopting it as current source text. A result arriving after manual corrections cannot silently replace them. Applying a changed result creates a source revision and identifies affected pieces for review.

## Manage connected sources consistently

**E01-13.** Use established source organization and project archive behaviour. Archiving a project must not remove original files or source history needed elsewhere or in historical publications.

Explain the effect of any existing removal action on connected work. This assignment does not add destructive cleanup or automatically delete original material after transcription.

# User flows

## Import a recording into a project

1. Open an existing project and choose Import source.

2. Select a supported recording and inspect applicable limits.

3. Follow upload and transcription status or leave and return.

4. Open the completed transcript beside the source audio.

5. Correct errors and select a useful passage.

6. Develop an angle, brief, and piece through the existing workflow.

7. Review the supporting passages against the recording before approving the final piece.

## Import a document into the source library

1. Select a supported document.

2. Inspect extracted text and any coverage limitations.

3. Correct the result where needed and adjust its title.

4. Find the source through normal library search.

5. Add it to an existing project or choose it when starting new work.

## Correct a source after content approval

1. Identify a transcript or extraction error.

2. Correct the source while preserving the previous version.

3. Inspect the affected pieces and changed context.

4. Preserve their current wording until deliberately edited.

5. Complete the required review and approve the current pieces.

6. Keep previously recorded publication snapshots unchanged.

## Recover or reprocess

1. Return to an interrupted attempt and inspect its real status.

2. Retry or cancel as appropriate.

3. Obtain one clearly identified source after successful recovery.

4. If reprocessing a completed import, compare the new result with the current corrected text.

5. Deliberately adopt any replacement, preserving prior versions and normal review requirements.

# Optional AI chat

Chat can use imported material after it becomes available. The selected source and usable context should remain visible.

| Creator request | Intended result |
| --- | --- |
| “Find three useful angles in this interview.” | Suggestions grounded in the transcript, with supporting passages. |
| “Where does the customer describe the onboarding problem?” | The relevant passage and timestamp when available. |
| “Turn this section into a LinkedIn draft.” | A reviewable content proposal using the selected source. |
| “Which parts support this claim?” | Inspectable passages and any gap or uncertainty. |
| “Suggest a correction to this unclear sentence.” | A reviewable suggestion that remains distinct from verified source wording. |

Chat must distinguish the recording, creator corrections, and its own suggestions. It must not turn an uncertain guess into source evidence or imply it has read material that is still processing, failed, or outside the usable result.

Any accepted source correction follows source history and review rules. Chat does not approve its own transcript or content.

# Product states and rules

| Situation | Required behaviour |
| --- | --- |
| Original uploaded but processing incomplete | Show the retained original and pending source preparation separately. |
| Processing completed | Make the result inspectable and usable, with its automatic origin and review status clear. |
| No usable speech or text | Explain the result and avoid claiming a successful transcript or extraction. |
| Some material cannot be understood | Identify the affected portion and preserve uncertainty. |
| Result is substantially incomplete | Do not label it complete; show coverage and recovery options. |
| Creator corrects source text | Preserve the earlier revision and identify affected work. |
| Unreviewed passage supports a piece | Keep the review requirement visible before final approval. |
| New processing result arrives after corrections | Preserve newer work and require deliberate adoption of the result. |
| Source changes after publication | Preserve historical publication content and its source context. |
| Creator switches projects during processing | Keep the import attached to the originally selected destination. |

All original files, extracted text, and related conversations remain subject to the existing private workspace boundaries.

# Connections with the other handoffs

| Feature | Relationship |
| --- | --- |
| F05–F08 | Extend source capture, revision history, search, and reuse. |
| F09–F19 | Supply inspectable material for angles, briefs, drafting, and editing. |
| F20–F22 | Require review of supporting imported passages and review again after relevant source changes. |
| F27–F34 | Use existing context controls, explicit proposals, and recoverable chat behaviour. |
| E03 Idea Backlog | An idea may reference an imported source or excerpt once available. |
| E04 Editorial Calendar | Individual pieces made from imported sources can be planned normally. Source corrections may change readiness while preserving planned dates. |

Importing a file does not automatically create an idea, a new project, a calendar entry, or a publication date. E01 is useful and complete on its own; combined journeys can be demonstrated as the companion features become available.

# Delivery roadmap

| Milestone | Scope | Exit condition |
| --- | --- | --- |
| 1 Reliable import and originals | Supported file selection, visible limits, destination, progress, cancellation, failure recovery, and access to originals. | A creator imports into the intended context and accurately understands the result's status. |
| 2 Usable extracted sources | Document text, transcripts, timestamps, speaker labels where distinguishable, inspection, corrections, and history. | The creator locates and corrects material without losing the original or earlier versions. |
| 3 Complete workflow integration | Source reuse, chat, supporting-passage review, changes after approval, retry behaviour, and protected reprocessing. | Imported material works through the existing content journey and satisfies acceptance. |

All three milestones are in scope. A pilot, E03, and E04 are not prerequisites. Before completion, state the actual supported formats and concrete limits, and demonstrate them with representative inputs.

# Acceptance scenarios

1. Import a supported recording, inspect and correct its transcript, select a passage, create content, review support, and approve the piece.

2. Import a supported document and find readable, inspectable text in the normal source library.

3. Reopen the original after correcting the source text.

4. Navigate from a timestamped passage to the relevant recording section.

5. Correct uncertain speaker labels without an inferred real identity.

6. Receive a useful response for unsupported, protected, excessive, unreadable, or out-of-language material.

7. Distinguish a silent recording, missing audio, or no usable text from successful processing.

8. Identify incomplete coverage without silent truncation.

9. Leave and return during processing, then recover without duplicate completed sources.

10. Reprocess without silently erasing manual corrections.

11. Correct imported material and see affected approved pieces require review again.

12. Keep recorded publication snapshots unchanged after later source corrections.

13. Use chat with the selected imported source and inspectable passages.

14. Keep an import attached to its intended destination after navigation.

15. Complete the workflow without E03 or E04.

16. Prevent another account from accessing originals, extracted material, or related conversations.

17. Keep existing pasted-source workflows usable alongside imports.

# Completion handoff

Deliver the working import-to-content experience, a walkthrough, completion against E01-01 through E01-13, supported formats and concrete limits, acceptance outcomes, and any remaining unsupported behaviour.

Identify any transcription, extraction, source-audio inspection, or chat behaviour that remains simulated. Preserve the completed F01–F34 application and keep deferred capabilities outside this assignment.

The [Draftroom product handoff](https://chatgpt.com/space/page_fb074e4a6bec8191a78cbebf895c03df) provides the baseline and links to companion handoffs. Its earlier prototype describes the original reference, not the current completed application.
