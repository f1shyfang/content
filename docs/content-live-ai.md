# Content live AI verification

The user approved saving the new OpenAI API key in this project's `.env.local`. The encrypted setup completed without exposing the key in chat or logs. The file is ignored, untracked and restricted to mode `600`. Cloud stays disabled in the default AI startup environment. The separate cloud deployment is documented in [cloud setup](content-cloud-setup.md). Run `npm run dev:ai` to start Content with the key loaded into Main.

The opt-in `npm run test:ai` suite exercises real OpenAI Responses requests through the sandboxed Electron application. It seeds synthetic material through named capabilities and sends, edits, applies, stops, retries and dismisses requests through visible controls. It never sends real workspace material. Each scenario has an isolated profile. Source checks and provider mocks are complementary evidence, not substitutes for these calls.

## Results

The current rerun passes all four live functional scenarios, 22 controlled grounding and precision replays, 196 unit/preload/generator tests, six Electron regression groups, architecture/build checks and the hardened Linux package. Ten accepted live proposals and all their explanations are retained for independent source-based review. The replay admits eleven corrected unsafe candidates and nine unchanged safe controls; it withholds the population-generalization and persistent-unsupported cases without a proposal. Strict independent review and adjudication cover all accepted wording, including explanations. See [the precision report](content-precision.md) and [current evidence](evidence/content-precision/summary.json).

The original run passed functional checks but failed sampled factual grounding because it claimed an unsupported benefit. That failure remains in [the original evidence](evidence/content-live-ai/summary.json). The correction adds a separate grounding decision, one bounded repair and complete recheck before owner persistence. Invalid reviews or continued uncertainty fail safely. The tested default is `gpt-6.1-sol`; the prior GPT-5.4 configuration failed the stricter precision evaluation.

## Scope

- Angle suggestions with support and gaps, edited before adoption into the brief.
- A LinkedIn draft explicitly applied as normal content without automatic approval.
- Exact selected-text revision, switching pieces and projects during generation, and stale proposal rejection after newer manual writing.
- Whole-piece original/proposed comparison.
- Discussion of missing evidence, an edited conversational brief change, and an ordered X thread.
- Source, brief, brand, prior conversation/proposal and review exclusions checked in the actual outbound request.
- Stop, explicit retry, dismiss, retained conversation, restart and a 420px chat layout.

## Corrections found during verification

The provider could return a replacement without a selected passage or a multi-segment LinkedIn body. Response schemas now permit only change kinds valid for the captured target and selection, and distinguish one LinkedIn segment from an X thread. The action descriptions also distinguish replacing an existing target from creating a separate piece after a live rewrite returned the wrong action. Main still validates external output and the original target before saving or applying it. These constraints use supported [Structured Outputs schemas](https://developers.openai.com/api/docs/guides/structured-outputs).

Review also found that accepted user edits were absent from persisted proposal cards. The actual accepted change now persists separately from the original proposal and survives restart. Creating a piece and changing draft structure clear invalid text selections. Before/after comparisons, editable angles, and explicit conversation/review context controls are available in chat.

The first functionally passing X sample invented an unreported qualitative outcome. Its quality review is recorded as FAIL in [the preserved first run](evidence/content-live-ai/first-functional-pass.json). Generation instructions were tightened, but subsequent runs showed that instructions alone were insufficient. The separate grounding gate and later failures are documented in the current report. A later LinkedIn sample also added a broad generalization absent from the source; that limitation is preserved in the second run. A passing sample demonstrates that case only. Every generated claim still needs editorial review.

## Limits

This AI run uses device mode and changes no cloud configuration. The separately authorized cloud handoff records 27 passing storage/isolation checks and one unavailable email-confirmation/recovery result. Code-based recovery remains user-deferred. This work does not complete the full original release or the creator pilot. Windows/macOS and signing/notarization are not claimed. See the [release matrix](content-release.md), [service instructions](content-service-setup.md) and [verification results](evidence/content-precision/summary.json).

Model the Domain shaped the channel-specific response variants and separate original/accepted changes. Prove It Works required real model calls, visible controls, saved-result comparisons and restart evidence.
