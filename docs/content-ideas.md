# Idea Backlog

E03 adds a stage before a Draftroom project. The creator can capture a thought, develop it manually or with optional assistance, and convert selected context into one linked project. The existing F01–F34 workflow remains available.

The [E03 product handoff](https://chatgpt.com/space/page_b57796a4f2788191b169cdcf7fd95f01) defines the scope. All three milestones are implemented. The evidence below is from Linux x64 on 16 November 2026.

## Capture and develop an idea

1. Choose **Capture idea** in Projects or open **Ideas**.
2. Enter an original thought. The title is optional. Use **Save and continue**, **Save and open**, or Ctrl+Enter.
3. Open the idea. Add notes, rename it, or open **Develop idea** for audience, angle, benefit, takeaway, and preferred format.
4. Choose Captured, Exploring, or Ready for project. Stars, tags, archiving, and conversion remain independent.
5. Choose **Save idea**. A failed or conflicting save retains the draft. A conflicting version shows the saved content and requires an explicit **Save my version** decision.

The default backlog shows active, unconverted ideas ordered by recent activity. Search covers titles, original thoughts, and notes. Filters cover triage, stars, tags, conversion, and archive state. Clear filters to include converted and archived ideas.

Original thought remains separate from development. Capture retries retain the exact original text/title and a durable receipt. Intentionally capturing similar text uses a new receipt. An unresolved capture blocks another submission, including the keyboard shortcut, until its explicit recovery action resolves it.

## Add supporting material

Choose an existing library source or use **Capture pasted source**. Select an excerpt before linking when only part of the material matters. Multiple references can support one idea.

Each reference retains its source revision, title, text, reference URL, and selected excerpt. Updated material appears beside the retained version. Adding the latest version creates another reference. It does not replace the earlier selection. Missing historical material remains visible in the idea but cannot silently become AI evidence or conversion context.

Saving pasted material and linking it are separate acknowledged actions. A successful source save remains in the library if the subsequent link fails.

## Discuss an idea with assistance

1. Save the idea before sending a request.
2. Inspect **Idea assistant**, its selected source references, and the conversation-history choice.
3. Ask a question or choose Find angles. Only the selected source text or excerpt becomes factual evidence. Original thought, notes, development, and history guide discussion without becoming evidence.
4. Review the proposal. Use **Edit**, **Append note**, **Use this angle**, **Apply**, or **Dismiss** as appropriate.

Notes append to existing notes. Development proposals change only the reviewed development fields. Proposals never change triage, stars, archiving, conversion, or project approval. Newer idea wording or changed selected-source context makes an earlier proposal stale. A request started for one idea stays with that idea when the creator switches views.

The provider uses the established bounded generation, correction, and independent field/claim grounding review. The live checks establish sampled successful behavior. They do not prove general factual reliability or independently verify supplied sources.

## Convert and continue

1. Choose **Preview conversion**.
2. Review the project name, selected saved development fields, and exact source snapshots. Uncheck anything that should remain idea context only.
3. Choose **Create project**. Incomplete fields can remain blank.
4. Continue through the normal brief, piece creation, writing, review, approval, and delivery controls.

Only selected saved direction enters the initial brief. Benefit maps to audience payoff. Unselected fields, notes, original thought, and unaccepted suggestions do not become brief instructions. Preferred format is advisory; conversion creates no piece or approval.

Every selected source becomes an ordinary snapshot source containing the exact selected whole revision or excerpt. Its provenance identifies the original idea, reference, source, and revision. The library and project source view identify these snapshots. Later edits to the idea or original sources cannot alter the new project's brief, drafts, or approval.

The owner commits the project, initial brief, snapshot sources, and idea link in one workspace replacement. Repeating conversion opens that project, including an archived one. Interrupted or timed-out conversion reconciles through the saved link. **Open original idea** returns from the project without mixing idea and project conversations.

Archiving and restoring an idea preserves its triage, priority, references, conversation, and project link. Project archiving uses the existing project controls independently.

## Design and ownership

Model the Domain led to dedicated idea/request/proposal/message records and separate triage, archive, star, and conversion facts. Prove It Works led to real Electron, live provider, live account, exact export, restart, and hardened-package checks.

The existing `content.workspace` owner remains the only writer. Shared schemas and literal commands derive the generated bridge. No resource, generic IPC method, browser persistence, process-root dependency, dependency upgrade, or policy exception was added. The four independent compiler programs and type-only boundary checks remain active.

Legacy workspaces remain readable. Older binaries do not understand the new strict keys after E03 data is saved and fail closed. Use the E03 build to reopen that workspace. No client strips unknown idea data to make an older format writable.

The design comparison and [independent verdict](evidence/e03/design-verdict.md) rejected a separate idea store because conversion would span two owners. The [final review](evidence/e03/final-review.md) records the resolved recovery findings.

The throughput checkpoint governed the work.

| Dimension | Choice |
| --- | --- |
| Blocking first steps | Read the authoritative handoffs, capture baseline evidence, compare designs, and freeze shared contracts. |
| Independent workstreams | Main operations, Renderer interactions, and provider context used disjoint files after the contract freeze. |
| Shared mutable state | The coordinator owned contracts, generated aggregates, configuration, migration, integration, and evidence. The Content owner serialized durable changes. |
| Smallest safe decomposition | Two read-only design candidates and an independent judge preceded three implementation slices and a final independent review. |

## Acceptance results

The [evidence summary](evidence/e03/summary.json) records commands and reports. Historical failures remain separate. Every handoff requirement has implemented behavior and passing evidence.

Verification passes 281 unit, preload, and generator tests, 435 architecture fixtures, all six required Electron groups, and six package checks. The focused E03 checks also pass against the final mobile layout. Live OpenAI and real cloud account checks pass separately from deterministic provider replay.

| Requirement | Outcome | Evidence |
| --- | --- | --- |
| E03-01 capture | PASS | Keyboard capture, optional title, acknowledgement, uncertain receipt recovery. |
| E03-02 development | PASS | Original thought remains separate; editable notes and optional development fields persist. |
| E03-03 sources | PASS | Existing/pasted capture, exact excerpts, old/new comparison, missing historical reference continuity, snapshot provenance. |
| E03-04 triage | PASS | Manual states remain independent of conversion, priority, archive, and approval. |
| E03-05 priority/tags | PASS | Manual stars and optional tags persist and filter. |
| E03-06 retrieval | PASS | Search and independent filters; active/unconverted default; conversation updates recency. |
| E03-07 assistance | PASS | Grounding regressions, selected-excerpt context, live provider and explicit acceptance. |
| E03-08 conversation | PASS | Idea-local history/context, editable proposals, explicit apply/dismiss, delayed-result isolation. |
| E03-09 preview | PASS | Only selected saved fields and source snapshots enter the project; stale context requires refreshed review. |
| E03-10 conversion | PASS | Atomic commit, concurrent attempts, lost replies, replay, restart, and reverse linkage. |
| E03-11 archive | PASS | Idea restore preserves organization, conversation, and project relationship. |
| E03-12 continuity | PASS | Draft retention, uncertain saves, stale proposals, account switching, keyboard and 420px flows. |

The sixteen product acceptance scenarios have the following evidence.

| Scenario | Outcome | Check |
| --- | --- | --- |
| 1 capture and reopen | PASS | Visible capture plus full process restart. |
| 2 search/filter | PASS | Visible notes search, star/tag/triage filters. |
| 3 independent organization | PASS | Owner tests and visible triage/star/archive/conversion actions. |
| 4 original thought | PASS | Visible retained thought after notes/development. |
| 5 changed/unavailable source | PASS | Old/new inspection and deliberately missing historical revision after restart. |
| 6 discussion before Apply | PASS | Replayed and real provider requests leave saved wording unchanged until explicit acceptance. |
| 7 stale proposal | PASS | A delayed proposal cannot overwrite newer wording; source-version checks also reject stale application. |
| 8 selected conversion | PASS | Exact selected excerpt and only checked saved fields enter the project. |
| 9 one-project recovery | PASS | Real delayed conversion and stale replay; owner fault/restart and concurrent tests. |
| 10 changed preview | PASS | A changed source disables conversion until explicit preview refresh. |
| 11 independent later edits | PASS | Later idea edits preserve the original project brief and approvals. |
| 12 archive/restore | PASS | Conversation, triage, star, and project linkage remain intact. |
| 13 existing production flow | PASS | Converted project completes ordinary draft, review, approval, and exact export. |
| 14 standalone E03 | PASS | All flows run without Uploads or Calendar UI. |
| 15 account privacy | PASS | Real account B sees no account A data and cannot apply/convert its IDs; sign-out clears private UI. |
| 16 keyboard/small screen | PASS | Ctrl+Enter capture, keyboard project opening, and 420px layout without horizontal overflow. |

The [verified mobile backlog](evidence/e03/backlog-mobile.png) shows the full-width search and readable wrapped filters. Electron assertions check control widths and that opening a project reveals its heading.

## Cloud deployment and verification limits

The user approved the hosted migration in this chat. Migration `20261116102109_content_idea_backlog` is applied to project `tnlaeeyenowarngrzops`. [The SQL](content-cloud-ideas.sql) preserves existing data, owner RLS, revision comparison, quota, function privileges, empty search path, and the separately deployed optional calendar validation. Before/after readback and the migration receipt are retained in the evidence directory.

Ten checks against isolated PostgreSQL verify legacy and E03 shapes, malformed input rejection, owner isolation, competing writes, calendar coexistence, and repeat application. The real cloud Electron check verifies capture, source context, real AI proposals, explicit Apply, concurrent conversion, privacy, restart, and no device fallback. Its storage race uses concurrent authenticated RPC requests with one token. It does not claim separate authentication sessions for those two requests.

The two synthetic cloud accounts were globally signed out and deleted by exact ID/email. Readback confirms zero remaining users, sessions, and workspaces for those IDs. The ignored private credential file was removed.

The security advisor reports the existing disabled leaked-password protection setting. This migration does not change Auth configuration. The [Supabase password-security guide](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) describes that setting.

The five-second default Vitest invocation timed out in existing CLI availability tests during this run. The same assertions pass with two workers and a 20-second test allowance. No tests or architecture checks were skipped or suppressed. Both failed runs and the passing commands are retained.

Windows/macOS runtime and packaging remain UNAVAILABLE in this Linux run. Combined E01 imported-source and E04 piece-calendar journeys remain UNAVAILABLE because those UIs are outside this checkout. The SQL coexistence checks preserve calendar validation; they are not a combined-product acceptance claim. No updater, pilot, merge, application deployment, or release distribution was performed.

## Repeat the checks

Run the static and local checks before the Electron scenarios.

```sh
npm run generate:check
npm run typecheck
npm run lint
npm run arch:test-negative
npx vitest run --maxWorkers=2 --testTimeout=20000
npx vitest run --config tests/electron/security/vitest.config.ts
node --import tsx tests/generator/generator.check.ts
npm run test:ideas:cloud-schema
npm run build
npm run test:e2e
npm run test:package
```

`npm run test:ideas` runs the two focused real Electron scenarios. `npm run test:ideas:live` uses the existing configured OpenAI environment. `npm run test:ideas:cloud` also needs the configured Content Supabase environment and creates synthetic accounts. Its cleanup-required report identifies the exact accounts to revoke and remove after the run. Never commit its private credential file.
