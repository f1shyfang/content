# E01 uploads and transcription

E01 turns small documents and recordings into ordinary Draftroom sources. It retains original bytes, automatic output, creator corrections, and reprocessing candidates. The [product handoff](e01-product-handoff.md) defines the requested behavior.

## Supported inputs

| Input | Supported behavior |
| --- | --- |
| TXT | UTF-8 paragraphs with readable line order. Invalid encoding and binary control characters are rejected. |
| DOCX | Body paragraphs and headings from a checked ZIP and XML document. Tables, fields, alternate content, images, headers, footers, and notes cause a partial-coverage warning. External relationships and XML entities are rejected. |
| PDF | Selectable text by page. Every PDF reports partial coverage because image and scan coverage cannot be established safely. Empty or image-only results never become successful sources. |
| MP3 | One MPEG audio track. |
| WAV | One PCM audio track. |
| M4A, MP4, MOV | One AAC audio track. Main remuxes that track for transcription and playback. Original bytes remain unchanged. Other codecs and multiple audio tracks are rejected. |

Each original is limited to 1,048,576 bytes. Recordings are limited to 60 seconds, including a video's silent tail. Documents are limited to 100 PDF pages, 300 passages, and 48,000 extracted characters. The whole workspace retains its existing four MiB limit. Admission reserves space for pending uploads and results. Inputs exceeding a limit fail without silently taking a subset.

These limits support small documents and short clips. They do not support typical full-length interviews or large phone videos. A PCM WAV or high-bitrate video can reach the byte limit well before 60 seconds. Multiple independent imports are allowed while the workspace has room.

Processing supports English. Local document language detection rejects strongly identified foreign-language material. Short text with uncertain language receives an explicit partial-coverage warning. Recording language is checked before transcription is accepted. Nothing translates foreign material into invented English text.

## Walkthrough

1. Open **Sources**, or an existing project's **Sources** section.
2. Choose a supported file, edit its title, and inspect the displayed destination and limits.
3. Start the import. Upload and processing have separate status. Navigation does not change the stored destination.
4. Open the source after usable text is available. Read coverage warnings. For recordings, play the source audio or choose a passage timestamp. Use **Save original file** to inspect the unchanged original outside the app.
5. Correct wording, speaker labels, and uncertainty through the passage editor. Each saved correction creates a source revision and preserves passage timing. Source metadata remains editable through the ordinary source form.
6. Select a passage for the project's brief. Its time or page reference stays in supporting material. Existing source selection, drafting, and chat use the current immutable text revision.
7. In piece review, select the imported passages supporting that piece. Check fidelity to the original and suitability for the claim. Main requires at least one reviewed passage for every linked imported source before approval. Checking selected passages never marks an entire recording reviewed.
8. Use **Reprocess original** to obtain a candidate. Compare it with the current text, then deliberately adopt it. Earlier automatic results and creator corrections remain in source history.

Changing imported text changes the project's source context and invalidates affected approvals. Piece wording and recorded publication bodies remain unchanged. Archiving a project and unlinking a source retain originals and history. E01 adds no destructive cleanup.

## Recovery

Upload attempts retain committed chunks. An interrupted upload can continue after selecting the same file and matching its saved prefix. Upload replay at the same offset is idempotent only when the bytes match. Matching filenames alone never deduplicate independent imports.

Cancelled and failed attempts retain a fully uploaded original separately from their processing outcome. They do not gain a current source revision without usable text. Their original can still be saved or played when its codec is supported. Explicit retry creates another attempt on the same source identity. Retrying a completed import returns the existing source.

Processing runs outside the ten-second IPC request. All durable transitions return through the workspace owner's serialized queue. Cancellation commits before aborting processing. Late results check the account epoch, run identity, digest, and current status. Reprocessing creates a candidate instead of replacing current text.

Device restarts mark unfinished processing interrupted. Cloud observers do not interrupt another session's processing. An explicit retry may supersede an unowned cloud attempt. Background completion reconciles bounded compare-and-set conflicts without repeating the provider call. Persistent conflicts are shown locally as interrupted and recoverable. A transport timeout remains an uncertain outcome, requiring a fresh read before another mutation.

## Ownership and architecture

The existing Content workspace owner stores each original once on its stable source record. Immutable source revisions contain passage metadata and no original bytes. Pending sources have no current revision and cannot enter project context or chat. E01 adds no top-level workspace fields. The existing optional calendar remains intact, and its already deployed cloud schema accepts these workspaces. Original bytes travel with workspace reads and writes, which is a deliberate bandwidth and capacity tradeoff.

Two independent designs were compared. Private object storage offered better capacity and fewer aggregate transfers. The coordinator selected bounded inline originals to reuse the deployed account ownership and compare-and-set path without adding a second storage service. This choice is appropriate only for the displayed small-file limits. The earlier temporary candidate documents were lost during execution-host replacement. The decision and surviving evidence are recorded in [the decision trail](e01-decisions.tsv).

[A verified transcript view](evidence/e01/transcript.png) shows playback, timing, neutral speaker labels, uncertainty, and correction controls.

Main alone processes files and accesses providers. New named Content commands accept IDs, bounded chunks, and domain values. They accept no paths, account IDs, object keys, channels, or URLs. The existing native delivery adapter saves the actual retained original only after a user-selected destination and a fresh authority check. The existing persistence executor remains the only file writer.

The production CSP adds only `media-src blob:` for account-authorized in-memory audio. Network access, frames, objects, inline code, and arbitrary application-protocol files remain denied. Playback URLs are checked by digest and revoked when their controls unmount or account changes. No browser persistence is added.

Parser dependencies are pinned and admitted only in the Main import parser. The PDF engine uses its published inline browser WebAssembly entry, ZIP inflation uses `fflate/browser`, and the media parser resolves only to its published browser bundle. Complete module graphs and indirect host-loader calls remain audited before and after emission. No parser dependency receives Node filesystem or module-loader authority. The four process roots, type-only restrictions, generated bridge, exact storage owners, and five Dune rules remain enforced. No exception or generated-code exemption is added.

## Providers and maintenance

Documents extract locally. Recordings require the existing `OPENAI_API_KEY`. Language detection uses `gpt-transcribe`. Timestamped speaker passages use `gpt-4o-transcribe-diarize`. Speakers receive neutral labels and remain visibly unverified until corrected. Source transcripts and later chat proposals remain separate.

The diarization endpoint is scheduled to retire on 26 February 2027. This implementation refuses it after that date. A replacement with equivalent timestamp and speaker output needs verification before then. See the [OpenAI transcription guide](https://developers.openai.com/api/docs/guides/speech-to-text) and [audio response fields](https://developers.openai.com/api/reference/resources/audio/subresources/transcriptions/methods/create).

Video visuals are never analyzed. OCR, live recording, meeting attendance, translation, website retrieval, and media editing remain outside scope. Windows and macOS remain unverified. Native Save destinations are substituted only in automated tests. Transcription is real in the live scenarios, and callback responses are simulated in isolated unit tests.

## Verification commands

- `npm run test:imports` runs the document, correction, recovery, and restart journey in real Electron.
- `npm run test:imports:live` adds real transcription, playback, and passage-based approval for all five recording formats.
- `node --env-file=artifacts/content-cloud.env --import tsx tests/electron/features/content-import-cloud.check.ts` tests isolated synthetic accounts and account restoration. It requires automatic email confirmation and writes its private fixture outside Git.
- `npm test`, `npm run typecheck`, `npm run lint`, `npm run arch:test-negative`, `npm run generate:check`, `npm run build`, `npm run test:e2e`, and `npm run test:package` cover regression and foundation gates.

Final requirement and acceptance results are recorded in [E01 acceptance](e01-acceptance.md). Historical failed runs remain in their separate evidence files.
