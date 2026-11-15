# Source-grounding correction

This page preserves the initial grounding correction and its material-claim acceptance threshold. The user subsequently requested exact wording precision. See [the precision follow-up](content-precision.md) for the current implementation and results. The earlier timing and measurement findings below are historical evidence, not exceptions permitted by the stricter review.

Content previously accepted a structurally valid rewrite claiming that clear next actions make planning more effective, although its selected source reported an experiment without results. Generation instructions did not reliably prevent that claim. The earlier failures remain in [the original live evidence](evidence/content-live-ai/summary.json).

The Main provider now checks each generated proposal in a separate source-grounding request before the owner can save it. A valid unsupported verdict permits one correction attempt and a second complete review. Malformed or failed reviews stop without correction. Continued uncertainty or an invalid review fails the request without an Apply action or changes to the draft. The user can add supporting material or request another rewrite.

The response schema requires a verdict for every text field, including the explanation. Evidence references indexed, unchanged chunks of selected source revisions. Source IDs and chunk indices are validated in code. Field roles distinguish public copy and real-world claims from editorial labels, intentions and formatting. Deterministic presence flags and counts describe the context actually sent; excluded content stays excluded. These facts support context-availability statements only. The rejected candidate is available only to compare what changed during repair. Brief, brand, conversation and previous proposals never become evidence for external claims.

The reviewer checks the population, frequency, timeframe and causal strength of assertions against the source. An experiment does not establish an outcome; an account of one team does not establish how meetings generally work. Explicit hypotheses and recommendations remain allowed. Code enforces verdict coverage and evidence provenance; semantic support remains a model judgment.

The tested default is `gpt-5.4-2026-03-05`, using low reasoning and an 8192-token output budget for generation and review, with `CONTENT_OPENAI_MODEL` retained as an override. GPT-4.1 variants admitted some scope and outcome claims in this evaluation. The selected snapshot supports the existing Responses and structured-output interfaces. [OpenAI model documentation](https://developers.openai.com/api/docs/models/gpt-5.4).

Successful requests use two provider calls, or four when correction is needed. Failures and stops can use fewer calls. All calls share a 60-second deadline and cancellation signal; each call retains the 30-second transport limit. This adds API usage and latency. Stop, explicit retry, stale-target rejection and manual approval remain in place. The key stays in the ignored `.env.local`; cloud stays disabled in this AI environment.

## Reproduce

Run `npm run build`, then `npm run test:ai` for fresh model generation through visible Electron controls. Run `node --env-file=.env.local --import tsx tests/electron/features/content-grounding.check.ts` for controlled replay of unsupported causal, numerical, quotation and population claims, supported and hypothetical controls, and a persistently unsafe candidate.

Replay is explicitly fault injection. An excluded test bootstrap substitutes only the known candidate; grounding and correction use real OpenAI calls. The application follows the normal owner and UI path. Safe controls must pass unchanged on their first review. Repeatedly unsafe candidates must fail without a proposal. Tests use isolated synthetic workspaces and refuse cloud configuration.

## Evidence and limits

The final run passes four live workflows, seven controlled replays, 166 unit/preload/generator tests, six Electron groups and the hardened Linux package. Independent review passes material grounding for all ten live proposals and the five admitted replay proposals, including every explanation. Two unsafe replay candidates are withheld. Current results are recorded in [the verification summary](evidence/content-grounding/summary.json). Independent claim-level review complements the application review; the latter cannot serve as its own sole quality evidence. Earlier protocol passes with semantic failures are retained separately.

Independent review retained minor precision limitations: two live samples infer that writing occurred before the meeting closed, and one replay explanation paraphrases “no measured results” as “no results were measured.” These are not measured-outcome claims, but they show why the filter is not a guarantee. [Live sample review](evidence/content-grounding/independent-live-review.md), [replay review](evidence/content-grounding/independent-replay-review.md).

This filter does not prove factual truth or independently verify source material. Generated text and creator edits still require editorial review. Live account isolation and cross-device storage belong to the separately authorized [cloud verification](content-cloud-setup.md). Recovery remains user-deferred and the creator pilot remains outside this run. No cloud provisioning, deployment or hosted changes were performed.

Attack the Premise replaced reliance on generation instructions with a separate admission check. Model the Domain shaped field roles and source references. Prove It Works required real-provider replay, safe controls, independent sample review and the complete Electron workflow.
