# Independent shipping verdict: E01, Ideas, and Calendar integration

PASS+NOTES for PR 4 at `e229cebe057eea3bea78e8ce7f3583ce28b1e7c9` against actual main `2f61be906383c45c9f2eb1a11daf2831ead70833`. This verifier did not author the product implementation. No actionable regression was found in the executed scope. Previous shipping verdicts and their evidence remain unchanged and historical.

## Exact inputs and independence

Parent: detached `/tmp/e03-independent-parent-2f61be9`, tree `548e1f40147d164b4abc38c8857c5feaa39b2b86`.

Head: detached `/tmp/e03-independent-head-e01`, tree `ee58989776831438f05dfd185c4c8aba265c331c`.

Both checkouts used Node v26.13.0 and independently completed `npm ci`, `npm run setup:electron`, and `npm run build`. Both lockfile SHA-256 values were `73aa13c6cd481014d82a0f061af68e330a4eddbdb833d1ec5ca5a474d4934f92`. Builds included process-boundary/type and available bundle audits and exited zero. Source, tests, configuration, dependencies, sandbox settings and deadlines were not changed. Parent tracked diff remained empty. Head's only tracked change after runtime checks was the security suite's regenerated `docs/evidence/security-runtime.json`, separately preserved.

The integration edge identified during baseline review was imported evidence losing passage metadata when materialized by idea conversion. The coordinator's integrated head retains exact selected text plus clipped imported metadata and provenance, with original bytes stored only on the canonical source. The independent runtime checks below exercised that integrated behavior, including the new repeated-excerpt UI and derived metadata reconciliation.

## Independently completed execution

All runtime commands used `env -u OPENAI_API_KEY -u CONTENT_SUPABASE_URL -u CONTENT_SUPABASE_ANON_KEY -u ELECTRON_RUN_AS_NODE xvfb-run -a` with isolated profiles. All completed commands below exited zero.

Parent 2f61be9:

- PASS `node --import tsx tests/electron/features/content-import.check.ts`: ten assertions covering real local TXT/DOCX/PDF extraction, captured destination, retained original bytes, corrections, candidate adoption, failed-empty import retention, unsaved passage drafts, fresh passage review, and full process restart.
- PASS `node --import tsx tests/electron/features/content-ui.check.ts`: fifteen assertions covering the existing visible manual workflow, source checkbox unlink/relink, review/delivery/publication/history, full restart and 420px controls.
- PASS `node --import tsx tests/electron/features/content-calendar.check.ts`: seventeen assertions covering planning, date/time zones, conflicts, proposals, publication/history distinctions, restart and mobile access.

Head e229ceb:

- PASS `npm run test:e2e`: all six required groups (foundation, canonical resource/principal boundary, sender/lifecycle security, process-crash atomic replacement, Content, scratchpad). Content includes the E01 document journey, existing manual workflow, E03 visible acceptance, uncertain/stale recovery, and Calendar. No harness deadline was changed or exceeded.
- PASS `npm run test:package`: **seven** checks in the current E01-integrated report. Earlier progress messages called these six based on the previous revision; E01 adds a packaged document workflow. The seven are current-byte admission/provenance, automation/release payload equivalence, packaged automation interaction, scratchpad restart, packaged E01 document workflow, fuse audit, and native hardened launch/render/close. The command used the existing native-tools extraction via `DUNE_NATIVE_TOOLS=/home/micha/.codex/worktrees/1e7e/content/artifacts/e03/native-tools`. Automation and release app.asar SHA-256 both equal `aefc95bb373756880947151d6df6feaed4523a10daf6e538d7d8d58bd3830c3b`.
- PASS `node --import tsx /home/micha/.codex/worktrees/1e7e/content/artifacts/e03/shipping/e01-integration/cross-journey.mts`: thirteen assertions in a separate independent real Electron sequence.
- PASS `node --import tsx /home/micha/.codex/worktrees/1e7e/content/artifacts/e03/shipping/e01-integration/repeated-excerpt.mts`: four assertions in another independent real Electron sequence.

The combined journey imported a real TXT file through its visible file input, linked an exact excerpt to an idea, developed it, and converted one project with no automatic piece. The materialized source retained exact excerpt text, original source/revision provenance and clipped passage identity. Exactly one canonical source retained original bytes. The derived inspector displayed original access and omitted canonical reprocessing; its Save original action wrote the exact uploaded bytes through the existing substituted native Save destination.

The journey then edited title/tags without saving, corrected the derived passage through visible controls, and confirmed the unsaved metadata survived while read-only source text updated. Explicit Save source / Save my version reconciliation retained the corrected imported text, tags, origin and provenance. The canonical source revision remained unchanged. After creating a piece, ordinary review checks alone left approval disabled. Selecting the derived imported passage and separately checking fidelity and suitability, then saving review, made approval available. The scenario deliberately did not approve or publish.

It planned the piece in Calendar, corrected the canonical original through its passage editor, edited the idea afterward, and restarted the entire application. The exact Calendar plan, derived revision, original immutable revision and idea/project linkage persisted. Original bytes still matched the upload, with only one retained original. Planning created no approval or publication. The planned row remained visible at 420px without page overflow.

The repeated-excerpt journey imported a three-paragraph document with a Unicode prefix and two identical excerpt occurrences. Link source stayed disabled until the visible Excerpt location dropdown selected the second occurrence. The saved UTF-16 range and materialized passage identity matched that occurrence; conversion carried only the exact excerpt and retained one canonical original. A full process restart preserved it.

## Evidence and recorded failures

Paths are relative to this directory.

- `parent-inputs.json`, `parent-verdict.md`, and `parent-{install,electron-install,build,imports,manual,calendar}.log`; complete reports/traces/screenshots are in `parent-evidence/`. Original parent `/tmp/.../artifacts/` prefixes map there.
- `head-inputs.json`, `head-{install,electron-install,build,electron,package,cross-journey,repeated-excerpt}.log`; complete isolated artifacts are in `head-evidence/`. Original `/tmp/e03-independent-head-e01/artifacts/` prefixes map there.
- `head-evidence/e2e-dde27569-c572-4301-8971-0daa81b88408/report.json` records all six group results and their captured subprocess reports.
- `head-evidence/package-016b87eb-1391-410d-99bb-c5a0d4f00b69/report.json` records all seven package checks, provenance evidence and native screenshot.
- `head-evidence/Independent-E01-Ideas-Calendar-user-journey-3a1ef3bc-cfce-4577-81e0-e9250689c414/` and `head-evidence/Independent-repeated-imported-excerpt-selection-2e1e5e66-8c12-4e21-84c7-55dccc6b6a37/` retain independent reports and per-process traces/screenshots. `head-evidence/e01-e03-workspace.json` contains the synthetic final workspace; derived metadata and review screenshots are adjacent.
- `cross-journey.mts` and `repeated-excerpt.mts` preserve the exact ephemeral drivers. `head-repeated-excerpt-launch-failure.log` preserves an initial driver launch-path error: the shell attempted to create the script under a nonexistent checkout-relative artifact directory, so no application launched. Correcting the driver output path produced the successful run. Product code, assertions and deadlines were not altered to obtain success.
- `head-security-runtime.json` retains the expected security-suite evidence mutation. `pr-initial.json` and final `pr-current.json` record the published head/base.

## Scope limits and authorization

This is independent Linux parent/head user execution, not a fresh full unit/static/negative-fixture CI run. The coordinator's tests, focused boundary fixtures, local SQL validation, and design/static reviews are separate evidence. The historical full architecture rejection sweeps were not rerun here. No fresh live transcription, live OpenAI/Supabase, hosted SQL, Windows/macOS or hosted CI PASS is claimed. Hosted Actions were previously reported unavailable due billing; the final PR readback remains authoritative for its current merge status. Linux ASAR integrity validation is unsupported and is not claimed.

E03 provider responses in the acceptance suite are deterministic replay. The import scenario substitutes native Save destinations and uses one named mutation to simulate a competing correction. The independent combined journey makes every product mutation through visible controls, but substitutes only the native Save destination for exact-byte verification. These prove application behavior, not live transcription, real operating-system Save interaction, or provider reliability. The separate real native-dialog scenario was not rerun. Package checks do include a real hardened native launch/render/close.

The user authorized integration and merge. Shipping step 1 authorizes this independent verifier's PR verdict comment: `/mnt/c/Users/micha/.codex/skills/pstack-poteto-mode/playbooks/shipping.md`, applied with pstack/Codex adapter and repository verify-content guidance. Origin CLI was unavailable; gh is the fallback. No product-source edit, push, merge, rebase, or PR-topology change was performed by this verifier. The coordinator owns final same-head/base checks and merging. Useful evidence is copied before removing only the two owned detached worktrees.

## Posted verdict and cleanup

The refreshed authorized verdict was posted and read back at https://github.com/f1shyfang/content/pull/4#issuecomment-6920936331. `pr-verdict-comment.json` preserves the readback. Both owned detached worktrees were removed after evidence capture, as recorded in `verifier-cleanup.json`. Final published-head/base readback matched the exact tested revisions. No merge, push or topology change was performed.
