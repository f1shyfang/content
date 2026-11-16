# Content first-release review

All features F01–F34 from the product handoff are implemented. The feature matrix below records the tested scope for each feature. Implementation completion does not mean every release exit has been accepted. General-user email delivery remains deferred, and the creator pilot has not run. Windows and macOS packaging and runtime verification remain outside the verified Linux release scope.

Content provides the local editorial workflow and configured live OpenAI assistance. The approved AI key is stored in the ignored `.env.local`. Cloud is enabled through `npm run dev:cloud`, using the separate ignored cloud configuration file. Separately authorized cloud storage and isolation checks passed, and default-link email delivery and password reset now pass for a connected team mailbox. The full first release is **not fully accepted**. Four live functional scenarios and 22 controlled grounding and precision replays pass after adding a separate source review and bounded correction. [Precision evidence and independent sample review](content-precision.md) describe the limits. See the [live AI verification report](content-live-ai.md) for evidence and limits.

The earlier [combined cloud and live AI workflow](content-cloud-live.md) passed 12 checks across three application processes. The subsequent [session release verification](content-sessions.md) passed 11 combined cloud and live AI checks plus separate remembered-session tests. Exact saved records survive a full restart, and graceful-close interruption is verified. The [configured WSL host](content-wsl-host.md) now has a protected keyring and a launcher for the packaged app with cloud and live AI. The custom recovery requirement is removed; [default Supabase recovery](content-recovery.md) defines the current scope.

The product source is [the supplied handoff](content-product-handoff.md). The application uses the requested name Content. The five Dune rules remain enforced. [Architecture](content-architecture.md), [interfaces](interfaces.md), and [decisions](content-decisions.tsv) document the extension.

## Run and review

Run `npm run dev:cloud` from the repository to load both cloud and AI configuration. The existing Scratchpad remains available from the feature navigation. The previously verified packaged Linux binary does not load environment files itself; direct binary startup requires those variables in its parent environment. Use [cloud setup](content-cloud-setup.md) for the supported configured development command and device-only alternative. The cloud schema is already deployed and must not be reapplied for startup.

1. Sign in or create an account in the opening **Account** panel. Then open **Brand & account** and save audience, tone and brand guidance. Existing device-only projects are kept separately and are not imported into the account workspace.
2. Create a project. Add original material in **Sources**, then add it to the current project. Links remain references and are never fetched.
3. Fill the **Brief**, keeping the source excerpt separate from interpretation. Add a LinkedIn post and an X thread under **Write**. Each piece has its own revisions. X segments can be added, removed and reordered.
4. Save each draft, complete **Review**, resolve blocking questions, and approve the exact revision. **Ready to share** collects only valid unpublished approvals. Copy or export individual pieces or the project package.
5. Under **Delivery**, record the revision actually published and add observations, interpretation and a next experiment. Later edits preserve that historical snapshot. Source corrections retain previous versions and identify dependent pieces.
6. **Open chat** reveals context selection, request controls and reviewable proposals. Live requests use the configured OpenAI key. Each proposed change remains subject to explicit review and Apply. There are no scripted production replies. Configuration and the deployed cloud schema are described in [service setup](content-service-setup.md).

## Feature completion

PASS means the local implementation has the representative automated evidence listed in the row; it does not claim exhaustive coverage of every control or edge case. UNAVAILABLE means the end-to-end requirement needs configured external services; inspected code or mocked tests do not complete that requirement.

| Feature | Status | Implemented behavior and evidence boundary |
| --- | --- | --- |
| F01 Private account | PASS for tested scope | Account UI, default recovery-email request, private storage adapter and SQL isolation implemented. Signed-out UI blocks reads. Separate real account-isolation, session-race and reauthenticated remote-return checks pass. The custom numeric-code flow is removed. Real default-link delivery, reset, old-password rejection and new-password sign-in pass, including project save and full restart. Built-in mail remains restricted to team-member recipients. |
| F02 Brand | PASS | Saved profile, project defaults and explicit adoption of changed guidance. Visible UI scenario. |
| F03 Projects | PASS | Create, rename, reopen, archive and restore without losing history. UI and owner tests. |
| F04 Overview | PASS | Search, archived filter, recent ordering and derived next actions. Overview tests and UI project navigation. |
| F05 Capture | PASS | Title, type, text, reference and tags. Visible UI capture. |
| F06 Library | PASS | Browse, search, type filter, inspect and link. UI and source model. |
| F07 Source history | PASS | Immutable revisions, inspect/restore, draft-used context and latest text. UI and owner tests. |
| F08 Reuse | PASS | Project links and dependent piece status; source edits invalidate readiness without rewriting drafts. Owner and UI tests. |
| F09 Manual angle | PASS | Excerpt, interpretation, angle and payoff are separate editable fields. UI scenario. |
| F10 AI angles | PASS for tested scope | Live angle/benefit/support/gap proposals, edited and adopted into the brief; accepted edit survives restart. Model grounding remains subject to editorial review. |
| F11 Brief | PASS | Saved fields, defaults, autosave and history. UI scenario. |
| F12 Outputs | PASS | Independent named LinkedIn and X pieces. UI scenario. |
| F13 AI draft | PASS for tested scope | Real LinkedIn and X proposals become normal content after Apply. Sampled text and quality findings are retained in the live report; general factual reliability is not established. |
| F14 Editors | PASS | LinkedIn paragraphs and ordered X segments with length guidance. UI reorder/add/remove and owner format tests. |
| F15 Source beside draft | PASS | Used revision and newer source material remain inspectable alongside writing. UI and retained-context assertions. |
| F16 Targeted AI revision | PASS | Live selected-range replacement preserves unrelated text while switching projects and pieces. Newer writing blocks stale Apply. |
| F17 Saving/recovery | PASS locally | Durable acknowledgment, autosave, retained conflict drafts and restart recovery. Persistence failure tests. Separate live cloud tests verify remote return and independent-session revision conflicts. |
| F18 Draft history | PASS | Inspect and restore as a new revision without changing publications. Visible UI scenario. |
| F19 Request recovery | PASS for tested scope | Real stop/retry/dismiss and persisted states; deterministic provider failures and uncertain completion tests. A real provider outage is not induced. |
| F20 Review | PASS | Required checks, blocking/optional questions and private notes. UI scenario. |
| F21 Exact approval | PASS | Reviewer identity, timestamp, exact piece revision, review and context. UI and owner tests. |
| F22 Review after changes | PASS | Draft, source, brief and review changes remove current readiness. Owner and UI tests. |
| F23 Ready queue | PASS | Derived current unpublished approvals; archived projects excluded in Main and Renderer. UI and regression test. |
| F24 Delivery | PASS | Native exact copy and JSON export, individual/package selection, ordered segments, no internal notes. [Delayed-dialog and slow-write verification](content-export.md) preserves eventual success without duplicate exports. |
| F25 Publication | PASS | Manual selected revision snapshot with date/link/notes. Snapshot survives later edits and restart. |
| F26 Learning | PASS | Questions, observations, results, interpretation, lesson and experiment retained separately. UI scenario. |
| F27 Optional chat | PASS | Live panel requests and retained buffers; manual journey remains possible with chat closed. |
| F28 Context | PASS for tested scope | Source/brief/brand/history/review controls. Actual outbound request excludes all unchecked categories; provider tests isolate other projects. |
| F29 Conversation | PASS for tested scope | Live discussion identifies missing numerical evidence. Actual generated samples are retained; general factual quality is not guaranteed. |
| F30 Chat actions | PASS for tested scope | Live brief edits and X creation become normal project records; whole-piece and targeted proposals use the same owner. Earlier action-selection failures remain in evidence. |
| F31 Proposals | PASS for tested scope | Original/proposed comparisons, Edit, Apply and Dismiss; actual accepted edits persist separately from original suggestions. |
| F32 Newer work | PASS | Live target switching and newer manual edits verified; original target binding and stale rejection remain enforced. |
| F33 Saved decisions | PASS | Edited angle and brief adoption become saved authority; conversation and accepted changes survive process restart. |
| F34 Chat recovery | PASS for tested scope | Real stop/retry/dismiss and restart; once-only apply and uncertain completion verified deterministically. |

## Release acceptance scenarios

The manual scenarios use clearly labelled sample material. The visible workflow scenario mutates only through UI controls; bridge calls read assertions. The separate delivery scenario uses named bridge commands for setup and verifies real native clipboard/export behavior.

| Scenario | Outcome | Evidence boundary |
| --- | --- | --- |
| 1 Complete a first project | PASS locally | Visible source-to-approved workflow and native approved JSON export. |
| 2 Work without chat | PASS | Complete visible workflow with chat closed throughout. |
| 3 Work through chat | PASS for tested scope | Live discussion, edited brief, normal X content and saved history. Complete approval/export remains covered by the manual scenario. |
| 4 Preserve exact delivery | PASS | Exact native clipboard text and exported segment arrays; unfinished work and notes excluded. |
| 5 Changes after approval | PASS locally | Draft/source changes and restores remove readiness; owner tests cover changed review/context. |
| 6 Publication history | PASS | Earlier publication snapshot survives editing, restoring and process restart. |
| 7 Protect newer writing | PASS | Real selected-text proposal cannot overwrite newer manual writing; UI disables stale Apply. |
| 8 Correct in-flight target | PASS | Switch piece and project during a live request; Apply affects the captured original target only. |
| 9 Recover from failure | PASS for tested scope | Local fault injection plus real stop/retry/dismiss. Real provider outage behavior is not claimed. |
| 10 Missing evidence | PASS for tested scope | Live discussion rejects an unsupported 40% claim. Controlled causal, number, quotation and population replays are corrected and rechecked or safely withheld. Supported and hypothetical controls pass unchanged. General factual reliability still requires editorial review. |
| 11 Source history | PASS locally | Corrections retain earlier text and draft-used context; dependencies remain visible. |
| 12 Resume and restore | PASS for tested scope | Real process restart plus archive/restore and historical records. Combined cloud and live AI verification restores the exact project, drafts, accepted proposals, approvals, publication and learning after full restart. Separate real Supabase session tests verify remembered sign-in, last project section, sign-out and session-only restart. Cloud verification also covers independent-session conflicts. |
| 13 Private work | PASS for tested scope | Separate live REST and Electron checks verify two-account isolation, signed-out privacy, RLS and denied direct writes. Separate default-recovery verification now passes for the tested team mailbox. |
| 14 Essential interface | PASS for tested scope | Visible keyboard-assisted workflow, labels/statuses and 420px studio without page overflow. No exhaustive assistive-technology audit claimed. |

## Milestone exits

Milestone 1's **local manual journey passes**, including saved-work return and exact approved/published identities. Separate cloud storage/isolation and default-link password recovery checks pass. Recovery delivery was verified for a team mailbox; arbitrary customer-address mail delivery and email-confirmation settings were not changed. These configuration limits remain before a general customer release.

Milestones 2 and 3 now have representative live functional evidence. The [live report](content-live-ai.md) preserves both passing checks and earlier model quality/action-selection failures. This is not an exhaustive usefulness or grounding evaluation, and the original milestones are not declared unconditionally complete. Production uses the real provider adapter. Milestone 4 remains outside this implementation exit and requires a separately arranged pilot. No participants were contacted.

## Optional next enhancement

A guided first-post experience could help a new user create a project, add sources, generate a draft, review it and export without a walkthrough. This is a proposed enhancement beyond F01–F34. It is not implemented or part of the remaining original feature checklist.

## Decisions and limits

Model the Domain led to immutable normalized revision records and derived readiness. Foundational Thinking put exact contracts and ownership before parallel implementation. Separate Before Serializing Shared State kept workers in separate worktrees and integration under one coordinator. Prove It Works required visible UI, native delivery and hardened-package evidence beyond typechecking.

The local workspace retains the foundation's 4 MiB limit and bounded commands; quota failures do not truncate writing. Account access tokens stay in Main memory and refresh automatically. Optional protected credential storage restores the account and last project section after restart. There is no plaintext credential fallback or silent local fallback from account mode. See [session behavior and evidence](content-sessions.md). JSON export preserves X boundaries explicitly. Publishing is always manually recorded. Windows/macOS, signing/notarization, universal cloud durability and general model factual reliability are not claimed. The separate [cloud handoff](content-cloud-setup.md) records 27 PASS and one UNAVAILABLE; its recovery result is historical. The subsequent default-link recovery run passes for a team mailbox.

See [current live evidence](evidence/content-precision/summary.json) and the preserved [initial local evidence](evidence/content-release/summary.json). Earlier failed test runs remain available in local artifacts. A native window-detection timeout on the shared desktop was followed by a passing package run in the isolated X display used by CI. The corrected Scratchpad regression explicitly opens its feature because Content is now the default route. Historical foundation acceptance records are preserved separately.
