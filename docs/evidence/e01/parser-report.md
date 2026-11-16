# E01 parser verification

The goal is to let creators import the eight supported document and recording formats without silently losing content or bypassing input limits. This delegate completed parser hardening and its focused regressions. This report does not claim completion of the surrounding Electron import workflow.

## Results

| Check | Result | Evidence |
| --- | --- | --- |
| Parser suite, real TXT, DOCX, PDF, MP3, WAV, M4A, MP4 and MOV inputs | PASS, 47 tests after PDF engine replacement | `parser-pdfium-tests.log` |
| Main-process TypeScript program | PASS, exit 0 after PDF engine replacement | `parser-pdfium-typecheck.log` |
| Production parser ESLint with zero warnings allowed | PASS, exit 0 after PDF engine replacement | `parser-pdfium-lint.log` |
| Test-file ESLint | UNAVAILABLE, repository config does not include tests | `parser-lint.log` |
| Live provider transcription and Electron workflow | Not run by this delegate | Coordinator owns those checks |

Commands were `npx vitest run tests/main/content/import-processing.test.ts`, `npx tsc -p tsconfig.main.json`, and `npx eslint src/electron-main/features/content/import-processing.ts --max-warnings 0`. The direct TypeScript check does not establish architecture isolation. The coordinator owns architecture and package checks.

## Changes and evidence

The existing hardening now has durable regressions for the reported ZIP entry-count bypass. A compressed archive containing a 5 MiB document with a false EOCD total count is rejected as unreadable. Matching false counts, a false central-directory span, local-name/method/flags/size disagreements, false CRCs, and false inflated sizes are also rejected. Stored entries and streaming entries with valid data descriptors remain readable. A corrupt descriptor fails.

The parser validates both EOCD counts, the complete central directory, contiguous local records, matching names, methods, flags, sizes, CRCs and descriptors. It inflates only inspected XML parts in bounded input chunks and verifies actual length and CRC. Declared aggregate expanded size cannot exceed 4 MiB. No host executable or filesystem API was added to production code.

Alternate DOCX content, fields and tables retain partial coverage. The new field case exposed a separate bug in the text walker. xmldom text nodes can have null child lists, so traversing them caused an unreadable result. The walker now traverses elements only. A formatted XML fixture verifies that indentation does not become source text or cause rejection.

WAV imports now require PCM. A-law, ADPCM WAV, ALAC M4A, and multiple audio tracks return unsupported before reaching transcription. The library's explicit unsupported WAVE errors map to the safe unsupported code. `parser-before-codec-fix.log`, `parser-after-codec-fix.log`, and `parser-before-unsupported-error-fix.log` preserve the observed failures before these corrections.

Both public parser signatures are unchanged. No shared contracts, dependencies, architecture policy, generated files or process boundaries were changed by this delegate.

The coordinator replaced unpdf with exact `@hyzyla/pdfium@3.0.0`. The parser uses its published `@hyzyla/pdfium/inline` entry. This contains a fixed embedded WASM binary and no Node filesystem or module-loader authority. The package's Emscripten filesystem is memory-only. Generic browser fetch/XHR fallback glue remains in the published artifact, but inline initialization supplies the embedded binary. No package code was stripped, stubbed or rewritten. The independent audit is in `review/pdfium-bundle-result.json`. The coordinator owns package and exact artifact classification changes. The parser also now imports the published `fflate/browser` entry to avoid the Node worker loader in fflate's default entry.

PDF cleanup runs for every loaded page, document and library instance, including errors and cancellation checks. Password and unsupported-security failures become protected. Empty text becomes noText. More than 100 pages or 48,000 extracted characters fails with limit. PDF extraction always returns partial coverage. The synthetic Chromium fixture verifies two pages, compressed embedded fonts, Unicode mappings and exact curly quotation marks. It is retained at `tests/main/content/fixtures/browser-selectable.pdf`; `reproduce-browser-pdf.mjs` records its creation with Chromium sandbox enabled. `parser-browser-pdf-result.json` records its actual extraction.

A deliberately unrealistic 52,800-character line on a 300-point page produced shorter text from PDFium. The partial result still requires original-page inspection. `parser-pdfium-long-line-observation.log` preserves that observation. The durable text-limit regression uses 80 pages with ordinary shorter text runs and proves the combined extracted-text limit fails rather than returning a truncated source. PDF text extraction does not establish complete visual coverage, and no PDF result is labelled complete.

## Supported scope and limits

- TXT requires valid UTF-8. DOCX extracts WordprocessingML paragraphs. PDF extracts selectable text with page references.
- MP3 and PCM WAV pass validated audio bytes to the provider. M4A, MP4 and MOV require one AAC audio track and remux it to audio-only MP4 with Mediabunny.
- The original input limit is 1 MiB. Recordings are limited to 60 seconds, 20,000 packets and 1 MiB of audio payload. Remuxed audio is also bounded at 1 MiB.
- Documents and transcripts allow at most 300 passages and 48,000 combined text characters, with the existing shared passage schema also enforced. DOCX allows at most 256 archive entries and 4 MiB declared expanded data. PDF allows at most 100 pages.
- English is the supported language. Detected foreign-language documents fail explicitly. Uncertain document language remains partial and requires inspection.
- Every PDF result remains partial. The parser extracts selectable text and does not render images or establish scan coverage. The limitation tells the creator to inspect every original page. Image-only PDFs produce noText.
- DOCX alternate content, tables, fields, images, headers, footers and notes can be omitted or lose structure. These results remain partial. External relationships and XML entities are rejected.
- The media fixtures are generated by ffmpeg in the test process. Production does not invoke ffmpeg. These unit tests stub transcription and do not establish speech recognition, silence detection or speaker-label fidelity.

Model the Domain preserved the validated archive-record structure and frozen parser interfaces. Test Behavior, Not Implementation put adversarial files through the public parser API. Prove It Works required real file parsing and retained command logs before reporting PASS.
