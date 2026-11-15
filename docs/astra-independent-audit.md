# Independent Electron / Dune adversarial audit

Historical audit: the user subsequently removed the independent-review and hosted merge-protection requirements for a single-human-maintainer workflow. AC15/AUD-05 recommendations below describe the former contract; see [authorized amendment](hosted-protection.md). The original findings and evidence are retained.

Audit date: 2026-11-15. Repository: `/home/micha/dev/content`; baseline commit `559f7586061512315732ef6393078283d6477dd1`. Implementation remains uncommitted.

**A. Executive verdict — acceptable after specified fixes; NOT ready for acceptance.**

The implemented scratchpad and its runtime security controls substantially work. Independent execution reproduced sandboxed CRUD, genuine process restart, optimistic concurrency, timeout reconciliation, sender rejection, crash recovery, scaffolded features, and hardened-package launch. The 189 architecture fixtures also pass. Nevertheless, additional experiments bypassed mandatory architecture controls. Acceptance requires fixing AUD-01 through AUD-05, resolving AC12 by explicit architectural review, and correcting the verification gaps below. No exploitable Renderer-to-Node/filesystem escalation was demonstrated in the unchanged application. The confirmed implementation findings are enforcement failures, not claims that a compromised Renderer already has arbitrary native authority.

AC12 is determination **B: an unobservable raw-syntax distinction at the selected boundary**, with a broader normalization issue than the report describes. AC15 is independently **FAIL**, not UNAVAILABLE: authenticated read-only GitHub requests succeeded and showed `main` unprotected, no repository rulesets, and no effective branch rules.

All experiments and this report are under `/tmp`. No original implementation, tests, documentation, generated files, dependencies, Git index, or repository settings were changed. No commits, deployments, publications, or review messages were made.

**Evidence and reproducibility**

Read the complete authoritative handoff, its G0–G2 plan and AC01–AC18 matrix, interfaces, implementation status, acceptance/evidence, source/configuration/generator/checker/test code, original diff, untracked inventory, and baseline. The only tracked change is README; the application is otherwise newly untracked. A 130-file snapshot was hashed before execution. All 71 entries in the supplied source manifest match. End-of-audit comparison found no original snapshot changes.

The clean execution copy is `/tmp/dune-independent-audit`. Additional copies isolate mutations and packages. The baseline package report copied into this evidence directory predates the deliberately invalid out-of-root build; do not confuse those artifacts.

Exact successful/reconciled commands, working directories, exit codes and logs are in [commands.json](/tmp/dune-audit-evidence/commands.json). Key executions:

| Command | Exit | Observation |
|---|---:|---|
| `npm ci` in a fresh temporary directory | 0 | Locked installation succeeds; npm reports the already disclosed Zod/minimatch advisory families. |
| `npm run generate:check` | 0 | Current generated set matches. |
| `npm run typecheck` | 0 | Production source gate and four compiler programs pass. |
| `npm run lint` | 0 | Current source passes. |
| `npm run arch:check` | 0 | Current source and available bundle checks pass. |
| `npm test` | 0 | 39 general tests, 6 Preload tests, 6 generator suites. |
| `npm run arch:test-negative` | 0 | All 189 fixtures run against the production checker. |
| `npm run build` | 0 | Independently rebuilt production bundles and package; bundle audit passes. |
| `xvfb-run -a npm run test:e2e` | 1 | Foundation fails specifically on the explicit port; sender/lifecycle, scratchpad and process-crash suites pass. |
| `xvfb-run -a node --import tsx tests/generator/scaffold-electron.check.ts` | 0 | Two new features compile, lint, package and return visible status through real Electron. |
| `DUNE_NATIVE_TOOLS=/tmp/dune-native/root xvfb-run -a npm run test:package` | 0 | Payload equality, automation CRUD/restart, fuse audit, native launch/capture/close pass. Screenshot independently viewed. |

Initial restricted-host runs failed because of child-process/display/network permissions. One preliminary runtime copy lacked `.git`, which its evidence harness requires; copying baseline Git metadata fixed that audit setup error. A preliminary URL probe overlapped a build, and two diagnostic probes aborted on deliberately malformed/unsupported URLs before their harness caught those errors. All were rerun against stable artifacts. None is counted as an implementation defect. Host access was enabled for necessary retries; Chromium sandboxing remained enabled throughout. Original and retry logs are retained.

**B. Findings, descending severity**

**AUD-01 — P1, proven: HTML can introduce unchecked production Renderer code outside the four roots.**

Locations: [arch-boundaries.ts:23](/home/micha/dev/content/scripts/arch-boundaries.ts:23), [arch-check.ts:29](/home/micha/dev/content/scripts/arch-check.ts:29), [boundary-build-plugin.ts:24](/home/micha/dev/content/scripts/boundary-build-plugin.ts:24), [index.html:1](/home/micha/dev/content/index.html:1).

The source checker enumerates only `src`. The post-build checker rejects selected bad module patterns but does not require every local module to belong to an allowed process root. The HTML entry is not audited against a fixed module-entry contract. In a disposable copy, adding a second module script to `index.html` and this root-level `rogue.ts` passed generation checking, typechecking, lint, architecture checking, and the complete production build/package, all exit 0:

```ts
import type { ScratchpadStore } from './src/electron-main/features/scratchpad/store';
export type LeakedMainType = ScratchpadStore;
localStorage.setItem('audit-unclassified', 'writer outside source roots');
```

The emitted Renderer graph contains `rogue.ts`; its bundle contains the storage call. Real sandboxed Electron executed it and returned the stored value. Evidence: [gate exits](/tmp/dune-audit-evidence/unclassified.jsonl), [mutation](/tmp/dune-audit-evidence/unclassified-rogue.ts), [HTML](/tmp/dune-audit-evidence/unclassified-index.html), [graph](/tmp/dune-audit-evidence/unclassified-renderer-graph.json), [runtime result](/tmp/dune-audit-evidence/unclassified-runtime-final.log).

This defeats Rule 2, source classification, type-edge enforcement and browser-storage prohibition. The nonpersistent session still limits browser durability; this experiment does not grant Node authority. It does prove that the build can ship code outside all advertised source controls.

Minimal correction: validate production HTML module entries and bundler entrypoints before emit; reject every repository-owned runtime module outside its owning root plus shared; apply API and pre-compilation/type-edge checks to the complete admitted source closure. Explicitly classify build virtual modules and audited dependencies. Do not compensate with another deny-pattern or generated-code exemption.

Regression: run this exact mutation through actual `typecheck`, `build` and `package`; require `ARCH-CLASS-001`/`ARCH-CONFIG-001` before emit. Add erased Main/Preload imports from HTML-discovered files, alternate HTML entrypoints and indirect imports. Approved ordinary Renderer entry must remain green. Dependencies: none; protects the reliability of all later checker evidence.

**AUD-02 — P1, proven: structural retyping bypasses the sole storage writer.**

Locations: [arch-boundaries.ts:242](/home/micha/dev/content/scripts/arch-boundaries.ts:242), [arch-boundaries.ts:276](/home/micha/dev/content/scripts/arch-boundaries.ts:276), [scratchpad/index.ts:5](/home/micha/dev/content/src/electron-main/features/scratchpad/index.ts:5), [persistence/types.ts:1](/home/micha/dev/content/src/electron-main/persistence/types.ts:1).

The checker recognizes handle methods by their declaration originating in `/persistence/`. A normal structural parameter changes that declaration origin without any unsafe cast. Adding the following helper to the feature entrypoint and calling `await unauthorizedWriter(deps.entries)` before `createStore` passes architecture checking, typechecking and lint, all exit 0:

```ts
export async function unauthorizedWriter(handle: {
  replace(contents: string): Promise<void>
}) {
  await handle.replace('rogue');
}
```

Evidence: [exact modified entrypoint](/tmp/dune-audit-evidence/structural-writer.ts), [results](/tmp/dune-audit-evidence/mutations.jsonl). No policy, generated aggregate or declared owner changed.

Rule 3 requires the entrypoint to pass the whole handle directly to its declared owner, not consume it through a helper. This enables writes outside the owner's validation, revision queue and commit publication. The current scratchpad does not contain this helper; the failure is mechanically accepted agent regression.

Minimal correction: enforce the narrow permitted wiring uses of resource-valued expressions in generated composition and feature entrypoints. Reject retyping, retention, wrapping, forwarding to unrelated helpers and additional consumers; do not rely solely on the final method symbol's declaring file. A brand alone does not stop structural widening at a call site.

Regression: structural helper, local structural annotation, identity wrapper, retained alias and duplicate consumer must fail `ARCH-OWNER-001`; unchanged generated injection and declared store remain green. Dependencies: AUD-01 for complete source coverage; same checker owner should integrate both.

**AUD-03 — P1, proven: shared code can hold mutable module state.**

Locations: [arch-boundaries.ts:171](/home/micha/dev/content/scripts/arch-boundaries.ts:171), [arch-boundaries.ts:191](/home/micha/dev/content/scripts/arch-boundaries.ts:191), [arch-boundaries.ts:254](/home/micha/dev/content/scripts/arch-boundaries.ts:254).

This added shared module passes architecture, typecheck and lint, all exit 0:

```ts
const state: string[] = [];
export function write(value: string) { state.push(value); }
export function read() { return state; }
```

Evidence: [fixture](/tmp/dune-audit-evidence/shared-runtime-state.ts), [results](/tmp/dune-audit-evidence/mutations.jsonl). The checker accepts the literal initialization and function declarations and prohibits `let`, but does not prohibit mutation of a `const` referent. Shared is explicitly restricted to pure contracts/schemas/helpers with no mutable service state. Each process would obtain an independent mutable copy, creating hidden divergent authorities and contextual schemas as features accumulate.

Minimal correction: reject mutation/escape of module-scoped mutable data in shared; distinguish temporary function-local collections used by pure validation from retained module state. Keep existing pure schema helpers permitted.

Regression: array/object/Map/Set mutation and aliases/closures retaining module state fail `ARCH-SHARED-001`; function-local validation collections pass. Dependencies: AUD-01; integrate with the other checker changes.

**AUD-04 — P1, proven: feature dependency isolation is lost through shared schemas.**

Location: [arch-boundaries.ts:88](/home/micha/dev/content/scripts/arch-boundaries.ts:88), particularly the feature-ID checks at lines 95–99.

The importer feature ID is derived only from Main/Renderer paths. Shared-to-shared edges are not checked for feature identity or the specified contracts → schemas → neutral types direction. After scaffolding `audit-peer`, its own schema re-exported scratchpad's `text`; its Main handler imported and used that re-export through its own schema. `generate:check`, `typecheck`, `lint`, and `arch:check` all exit 0. Evidence: [commands](/tmp/dune-audit-evidence/cross-feature.jsonl), reproducer `/tmp/dune-audit-feature/run-audit.py` and resulting feature sources.

This violates Rules 2/4 and the explicit prohibition on cross-feature contracts and implementations. It permits apparently local feature dependencies to couple another feature's schema to unrelated edits. It does not cross an OS process boundary or create feature-level confidentiality, which the threat model expressly does not promise.

Minimal correction: classify shared contracts/schemas by feature ID and enforce direction and feature ownership on every resolved edge. Reserve exact neutral helpers and generated Desktop aggregation as explicit permitted roles; do not exempt shared or generated files wholesale.

Regression: value/type re-export, import type, and multi-hop shared helper variants between two genuine scaffolded features must fail `ARCH-DEP-001`; own contracts and generated Desktop remain green. Dependencies: AUD-01; coordinator owns policy and shared interface changes.

**AUD-05 — P1, proven: required hosted review protection is absent; local protection coverage is incomplete.**

Locations: [.github/CODEOWNERS:3](/home/micha/dev/content/.github/CODEOWNERS:3), [.github/workflows/verify.yml:1](/home/micha/dev/content/.github/workflows/verify.yml:1), [policy.json:14](/home/micha/dev/content/architecture/policy.json:14), [verify.ts:40](/home/micha/dev/content/scripts/verify.ts:40).

Read-only API evidence for the actual private repository:

| Query | Exit / response |
|---|---|
| `gh api repos/f1shyfang/content` | 0; authenticated permissions include `admin:true`; default branch `main` |
| `gh api repos/f1shyfang/content/branches/main` | 0; `protected:false` |
| `gh api repos/f1shyfang/content/branches/main/protection` | 1; HTTP 404, **Branch not protected** |
| `gh api repos/f1shyfang/content/rulesets` | 0; `[]` |
| `gh api repos/f1shyfang/content/rules/branches/main` | 0; `[]` |

Responses are retained as `github-*.json` in this evidence directory. The original restricted-network `gh auth status` failure was not proof of missing credentials or permissions. No settings were changed.

Local CODEOWNERS covers policy/checkers/templates, shared contracts, privileged adapters, package/lock, TS/Vite/Forge/ESLint and `.github` itself. It omits acceptance tests, `vitest.config.ts`, `index.html`, and the authoritative architecture/interface documents. `/vite.*` does not match `vitest.config.ts`. `protectedPaths` is descriptive data, not an independent enforcement mechanism. There is only one named owner, `@f1shyfang`; a second eligible independent architecture reviewer is needed for changes authored by that account. GitHub does not allow authors to approve their own PRs. [GitHub required-review documentation](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/approving-a-pull-request-with-required-reviews)

Rule 5 is not operational. A passing workflow is not required for merge, and a workflow/policy weakening has no enforced independent review. The uncommitted CODEOWNERS is not yet established on the PR base branch. The doctor's hosted result is hardcoded UNAVAILABLE and cannot discover either a configured protection or the confirmed absence.

Minimal correction and regressions: perform the local and hosted checklist in E below. Dependencies: independent architecture reviewer and administrator; integrate after the audited source/checker changes, with no author or automation bypass.

**AUD-06 — P2, proven: feature/scaffold runtime regressions are not automatically selected by required CI.**

Locations: [scripts/e2e.ts:7](/home/micha/dev/content/scripts/e2e.ts:7), [package.json:24](/home/micha/dev/content/package.json:24), [verify.yml:19](/home/micha/dev/content/.github/workflows/verify.yml:19), [scaffold-electron.check.ts:1](/home/micha/dev/content/tests/generator/scaffold-electron.check.ts:1).

The E2E runner has a handwritten list containing scratchpad, security, foundation and crash suites. Newly scaffolded `tests/electron/features/<id>.electron.spec.ts` are neither in that list nor included by Vitest, which excludes Electron tests. The two-feature compile/real-Electron scaffold suite exists and independently passes, but no package script or CI step invokes it. Ordinary generator tests largely validate generated syntax/metadata; they are not a substitute for that runtime test.

Impact: after the next features are added, their status may be inspected by foundation, but their feature-specific scenarios can be silently omitted. Maintaining coverage requires editing a shared runner, contrary to the intended additive workflow.

Correction: discover feature scenario paths from validated metadata, invoke each once, retain fixed infrastructure suites separately, and wire the disposable two-feature test into CI. Regression: scaffold an unknown feature whose scenario deliberately fails; the normal E2E command must name it and fail. Restore it and require PASS without editing the runner. Dependencies: AUD-01/AUD-04 must remain green; coordinator owns package/CI changes.

**AUD-07 — P2, proven: a real Electron startup exception is classified as UNAVAILABLE.**

Location: [security/run.ts:21](/home/micha/dev/content/tests/electron/security/run.ts:21); analogous broad subprocess-error handling in [e2e.ts:14](/home/micha/dev/content/scripts/e2e.ts:14) and [verify.ts:17](/home/micha/dev/content/scripts/verify.ts:17).

In a disposable security fixture, an intentional top-level `throw new Error('audit intentional startup crash')` produced explicit Main-process exception stderr. The runner nevertheless returned exit 2 / UNAVAILABLE solely because no `SECURITY_RESULT` line appeared. Evidence: [full report](/tmp/dune-audit-evidence/crash-classification.json), [stdout](/tmp/dune-audit-evidence/crash-classification.log). The fixture child exit was recorded as 0 after its lifecycle/termination; exception evidence remains unambiguous.

This does not turn CI green: exit 2 still blocks. It does misattribute an application defect to infrastructure and violates honest FAIL/UNAVAILABLE reporting. Existing six availability tests exercise the generic CLI helpers, not this security runner's missing-report branch.

Correction: positively identify absent prerequisites as UNAVAILABLE; an executed application exception, deadline expiry, missing protocol report or malformed report is FAIL unless specific environment evidence establishes otherwise. Regression: separate missing display/binary from startup throw, abnormal exit, hung probe and missing report. Dependencies: none; may be implemented separately from checker work.

**C. AC01–AC18 reconciliation**

PASS below is scoped to the actual criterion and executed evidence, not a claim that all future regressions are prevented. AUD-01 affects acceptance of the overall boundary even where current runtime tests pass.

| AC | Original | Independent | Implementation, positive/negative evidence, remaining action |
|---|---|---|---|
| 01 | PASS | PASS | Locked install, four typechecks, lint, build/package rerun; generator suites reject stale/missing/extra outputs before repair. Preserve these gates while fixing AUD-01. |
| 02 | PASS | **FAIL** | Declared-root process-pair, erased-edge, ambient/reference/alias/generated/transitive fixtures all pass. HTML-loaded out-of-root code launders a Main type into a Renderer build undetected: AUD-01. Shared feature dependency isolation also fails: AUD-04. |
| 03 | PASS | **FAIL** | Scoped factory, duplicate declarations, raw fs and ordinary browser-storage negatives pass; runtime second-process exclusion passes. Structural helper consumes a handle outside the owner; unchecked Renderer storage also ships: AUD-01/02. |
| 04 | PASS | PASS | Independently ran the two-feature scaffold through four compilers, checkers, lint, package and actual visible status IPC. Inert discovery/name/export/collision/stale/rollback tests pass. Add this test and discovered scenarios to CI: AUD-06. |
| 05 | PASS | PASS | Foundation inspects actual sandbox/isolation/Node flags, nonpersistent session and exact named bridge; no raw Node/Electron namespace. Tested both build and automation package. |
| 06 | PASS | PASS | Real excluded adversarial fixture uses unchanged registry/IPC: unrelated same-document window, child/detached frame, prior document and revoked registration denied with zero unauthorized owner calls. Child preload is an explicit test-only difference. |
| 07 | PASS | PASS | Main/Preload validation tests and real malformed named bridge calls pass; malformed calls leave committed disk bytes unchanged. Output/event/safe-error negatives include unit mocks; these are not all raw real-Electron channel injections. |
| 08 | PASS | PASS | UI create/create/update/delete yields revision 4; complete exit and new PID restore exact survivor. Real filesystem corruption/future version/UTF8/quota/pre/post-rename tests and process SIGKILL old/new JSON tests pass. Crash worker is a Node process executing the real adapter, not a claim of whole-OS power-loss testing. |
| 09 | PASS | PASS | Two sandboxed windows, same-revision one-success/one-conflict, retained draft and explicit resubmit pass. Delayed-list/revision watermark and unsubscribe checks pass. |
| 10 | PASS | PASS | Real production transport times out after delayed committed response; one mutation, fresh serialized list, closed sender and BUSY admission tested. |
| 11 | PASS | PASS | Second real process using the fixture's same private profile exits 0 before owner marker. Production source acquires lock before composition. This is initial Linux evidence, not cross-platform proof. |
| 12 | FAIL | **FAIL under original wording; determination B** | Non-default ports normalized before trusted hooks; browser also normalizes credentials and dot segments. Strict raw helper tests pass but cannot establish raw request rejection. Canonical asset and IPC authority restrictions hold in executed probes. Explicit reviewed amendment required; details in D. |
| 13 | PASS | PASS | Real production response CSP: CSS/JS work; inline/remote script, frames, network and eval blocked. Eval test explicitly disables DevTools' default CSP bypass. |
| 14 | PASS | PASS | Duplicate registration, queue drain, prior-document guard, event navigation/destruction race, cleanup and native close checks pass. Session handlers live for process lifetime; no repeated session initialization occurs in the supported production lifecycle. |
| 15 | UNAVAILABLE | **FAIL** | Local malformed/expired/wildcard/unused exceptions fail, but actual repository has no effective protection. Local owner coverage and independent-review arrangements also need correction: AUD-05. |
| 16 | PASS | **FAIL** | Existing availability tests pass and current aggregate correctly exits nonzero. Intentional Main startup crash is mislabeled UNAVAILABLE; doctor hardcodes hosted state: AUD-07/05. |
| 17 | PASS | PASS | Rebuilt baseline app.asar matches between automation/release copies; release fuses inspected, automation CRUD/restart passes, native hardened window captured and visually inspected, clean close exit 0. Baseline test roots absent. The three substring checks alone do not prove arbitrary future test-hook exclusion; retain graph/source review. |
| 18 | PASS | **FAIL** | ES-only compiler/declaration closure and existing neutral/schema negatives pass, but mutable shared module state passes every production static gate: AUD-03. No current shared process import was found. |

No acceptance row is independently marked UNAVAILABLE after successful host retries and authenticated repository inspection. Platform signing, Windows/macOS, Linux ASAR integrity enforcement, and universal power-loss durability remain explicitly outside the accepted claim.

**D. AC12 resolution — B, impossible raw distinction at these hooks**

The application registers `app` as a standard scheme in [bootstrap.ts:13](/home/micha/dev/content/src/electron-main/startup/bootstrap.ts:13). Electron's upstream implementation registers standard custom schemes as `SCHEME_WITH_HOST`; Chromium's standard-URL canonicalizer omits port and userinfo components for that scheme type. The exact pinned source tag could not be fetched through the web tool, so source attribution is corroboration from upstream code, while the installed Electron 45.3.2 behavior is independently measured. [Electron registration source](https://raw.githubusercontent.com/electron/electron/main/shell/browser/api/electron_api_protocol.cc), [Chromium canonicalizer](https://raw.githubusercontent.com/chromium/chromium/main/url/url_canon_stdurl.cc).

The independent diagnostic session had no production URL filter. Its `webRequest` and protocol hooks both received `app://desktop/index.html` for raw `:123`, `:80` and `:65535`. Thus the application and original test harness are not responsible for removing those ports. Main's Node URL parser retains non-default custom-scheme ports; the Renderer URL parser removes them before a request. A raw string reaching the pure Main predicate is rejectable, but the actual request/frame boundary often no longer contains it. [Independent observations](/tmp/dune-audit-evidence/ac12-probe.json)

| Entry / input | Observed behavior |
|---|---|
| Node `new URL(app://desktop:123/index.html)` | Retains `port:"123"`. |
| Renderer `new URL` with ports 123/80/65535/99999 | Canonical `app://desktop/index.html`, empty port. |
| `session.fetch` with valid non-default ports | Both hooks see canonical document; production returns known document, 200. |
| `session.fetch` with credentials or port 99999 | Fetch Request construction rejects before hooks; this is an entry-point safeguard, not a general protocol guarantee. |
| Renderer URL with `user:pass@desktop` | Credentials disappear during canonicalization. |
| `/a/../index.html` or `/%2e%2e/index.html` | Canonical known document; production fetch returns 200. |
| Encoded separator, wrong host, or normalized userData resource path | Production request blocked. |
| `net.request` with `app:` | API rejects unsupported scheme; no alternative raw application protocol hook obtained. |
| Renderer navigation to ports 123/99999, credentials or dot-segment aliases | Navigation events/current URL use canonical document; named scratchpad list succeeds in the already registered window. |
| Unregistered window loading `app://user:pass@desktop:123/index.html` with the actual production Preload | Current URL becomes the canonical document, but `desktop.scratchpad.list()` returns `FORBIDDEN`. |

The security invariant remains: only known packaged assets may be served, and only a live registered current top frame with the expected session/document/grant may invoke or receive data. Canonicalization has not converted a remote host, userData path or unrelated WebContents into an authorized principal in the executed tests. Navigation, asset checks and IPC identity remain independent controls, but they cannot independently reconstruct the discarded raw syntax. A canonical reload receives the same packaged code; it does not grant a new principal.

Smallest proposed amendment, requiring an architecture-owner decision before changing tests:

> At the first application-observable boundary, require the canonical application authority and exact allowed document/asset mapping. Reject credentials, ports, malformed encoding and prohibited path components whenever observable. If the platform irreversibly canonicalizes a raw spelling before that boundary, the spelling may resolve only to the same allowlisted packaged resource and must not change sender/session/frame/grant authorization or expose any other resource. Test and record these equivalence classes separately from forbidden-resource and forbidden-principal tests.

This qualification must cover demonstrated credential/dot-segment aliases as well as ports; merely deleting one port assertion would preserve false confidence. Keep raw predicate negatives, current CSP, network denial, no redirects/new windows, encoded-separator rejection, exact allowlist and repeated sender checks. Add real browser navigation, browser URL construction, Main fetch and unauthorized-window tests for aliases, plus wrong-host/nonasset/path escape controls. If the architecture owner requires rejection based on the original spelling itself, acceptance remains blocked until a platform/API that exposes it is selected and verified. A Renderer-reported raw URL or weakened/nonstandard protocol is not an acceptable substitute.

**E. AC15 resolution — exact completion checklist**

Local work can be reviewed without administrative privileges. Hosted settings were readable here; changing them is left to the separately authorized remediation phase.

1. **Coordinator:** extend CODEOWNERS and the protected-policy inventory to `/index.html`, `/vitest.config.ts`, `/tests/`, the authoritative handoff, interfaces, and acceptance/security evidence definitions. Preserve current policy/generator/template/adapter/config/dependency coverage. Add a local coverage fixture so new architecture-sensitive paths cannot be omitted silently.
2. **Repository owner:** appoint at least one independent eligible architecture reviewer with explicit write access; add that person alongside `@f1shyfang` for protected paths. A self-entered reviewer field or agent operating as the author is not independent approval. Establish reviewed CODEOWNERS on the base branch before relying on it for later changes. GitHub uses the base branch's CODEOWNERS and requires eligible owners. [GitHub CODEOWNERS](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners)
3. **Administrator:** on `f1shyfang/content`, create an **active** branch ruleset targeting `main` (and any release branches). Require PRs, at least one approving review, code-owner review, stale-approval dismissal after changes, approval of the most recent reviewable push, and resolution of review threads. Block deletion/force pushes; leave bypass actors empty. If using legacy protection, explicitly enforce it for administrators and disable bypass. Check plan support because this is a private repository. [GitHub rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets), [protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
4. **Coordinator + administrator:** require the actual GitHub Actions check emitted by job `linux` in workflow `Electron architecture`; verify its real check-run name/app after the first authorized CI run. Require an up-to-date tested head or a configured merge queue. Do not accept an arbitrary manually posted status with a matching name. Keep exit 1 and 2 blocking; wire AUD-06 before claiming future feature coverage.
5. **Architecture reviewer:** approve checker/policy/CI/template/dependency changes independently. Keep process-root/shared-neutrality violations non-exemptible. The current exception code fails closed even for a matching valid entry (`ARCH-EXCEPTION-REVIEW-001`); it has no positive mechanism to recognize a reviewed exception. Before any exception is needed, define protected review evidence and exact matching/expiry semantics. Do not make the JSON `reviewer` string an approval switch.
6. **Verification owner:** replace the hardcoded hosted UNAVAILABLE result with read-only verification or independently authenticated evidence bound to repository, branch, policy revision and observation time. Return FAIL for known absent/insufficient controls; UNAVAILABLE for unavailable evidence; PASS only for verified compliant controls.
7. **Administrator + independent reviewer:** after authorized publication, use a disposable PR to verify failed checks, changed policy, stale approval, self-approval and CI-removal attempts cannot merge. Record settings responses and mergeability evidence. No such PR or hosted mutation was made during this audit.

Verification reads: repeat the five API queries in AUD-05; expect protected/effective enforced review and status requirements instead of `false`/`[]`. Inspect `gh api repos/f1shyfang/content/codeowners/errors` after CODEOWNERS is present on the hosted base. Administrative control remains a trusted boundary; an administrator can later change settings, so agent accounts should not receive that authority.

**F. Remediation handoff and integration order**

All work below is proposed, not implemented. Keep the original architecture and five rules. One coordinator owns shared contracts/configuration/dependencies/generated outputs. There is no need for a new framework or security bypass.

| Task / owner | Exclusive files | Required evidence | Dependencies |
|---|---|---|---|
| Boundary/enforcement owner | `scripts/arch-boundaries.ts`, `scripts/arch-check.ts`, `scripts/boundary-build-plugin.ts`, `scripts/arch-test-negative.ts`; focused architecture fixtures | AUD-01–04 reproductions fail with exact diagnostics; allowed counterparts pass; all existing 189 fixtures remain valid; four compilers/lint/build/package pass | Coordinate policy/shared edits; source closure fix first. These tasks share checker files and must not be edited concurrently. |
| Security owner | `tests/electron/foundation/scenario.ts`, protocol/document tests, excluded URL probes | AC12 equivalence/forbidden-resource/forbidden-principal tests across all observed entrypoints | Explicit architecture approval of amendment first; no production weakening. |
| Verification owner | `scripts/electron-harness.ts`, `scripts/e2e.ts`, `scripts/verify.ts`, `tests/electron/security/run.ts`, `tests/verification/*`, scaffold runtime suite | Startup throw/deadline is FAIL; absent prerequisite is UNAVAILABLE; unknown feature scenario runs automatically | Can proceed independently of checker changes; coordinate shared test-runner integration. |
| Coordinator | `.github/CODEOWNERS`, `.github/workflows/verify.yml`, `architecture/policy.json`, `package.json` if scripts change, authoritative docs and final evidence | Protected path coverage, complete CI DAG, reconciled matrix, source/build/test hashes | Integrates owners' changes; regenerates aggregates only if necessary. No dependency upgrade is required for these fixes. |
| Administrator + independent reviewer | Hosted rulesets/protection/reviewer access; no local production files | Verified code-owner/status/no-bypass controls and negative merge tests | Local controls prepared; separately authorized publication/admin phase. |

The enforcement, security-test, and verification workstreams may run independently with those file boundaries. Hosted review setup can be prepared in parallel; final mergeability tests depend on the integrated branch. No delegation was needed during this audit itself.

Integration gates: untouched baseline reproduction → exact new negative/positive fixtures → generation check before regeneration → full source/API/independent-type/lint gates → unit and generator suites → real scaffold workflow → production Electron security/CRUD/restart/concurrency/crash suites → same-payload automation/release fuse and native smoke → authenticated hosted policy evidence → independently reviewed AC01–AC18 reconciliation. Do not mark G2 accepted until all applicable rows pass under an explicitly approved AC12 contract.

**G. Architecture and complexity assessment**

| Dune rule | Assessment |
|---|---|
| 1. Correct path easiest | Strong for a new stateless feature: scaffold supplies contract, named API, UI, tests and map without handwritten root edits; real two-feature workflow passes. |
| 2. Forbidden dependencies fail mechanically | FAIL: declared-root tests are strong, but HTML/module coverage, structural capabilities and shared transitive roles leave reproducible holes. |
| 3. One obvious writer | Current scratchpad has a well-designed queue/commit owner and Linux process lock. Enforcement FAIL: a feature entrypoint can consume its handle outside the owner. |
| 4. Additive isolation | Generated process composition works; shared cross-feature laundering and handwritten E2E selection undermine long-term isolation. |
| 5. Explicit reviewed exceptions | Local checks fail closed; hosted independent approval is absent and positive exception approval is unfinished. |

The runtime implementation is comparatively small and appropriate: no service container, database, universal bridge, workflow engine or plugin system. Keep the per-process generated composition, bounded transport, owner queue and canonical asset mapping.

The most useful simplifications are consolidation, not removal of controls. Ownership validation is repeated in generation, `arch-boundaries` and `arch-check`; suffix grammars already disagree (camel-case versus hyphen forms). Extract one neutral tooling validator with caller-specific diagnostics and fixtures; Rules 2/3/5 remain protected through the same required gates. Shared `statusInput`/`statusOutput` and `resultSchema` have no production consumers, while templates duplicate the handler mapped type; remove dead helpers or use one approved existing type where it reduces ambiguity. Format the compressed checker/generator code into reviewable functions without changing policy. These are P2/P3 maintenance opportunities, not prerequisites to proving a runtime exploit absent.

Additional probes showed a shell API import in a new Main security file and an asynchronous refinement can pass static checks. Those do not establish a vulnerability in the shipped scratchpad: Main/security is trusted and current schemas do not use that refinement. Treat them as scope limits when claiming comprehensive API/purity enforcement, and retain protected review. The installed Zod advisory remains disclosed; bounded wire traversal and collection limits are present and tested. No unsupported claim of complete dependency security is made.

The repository is **not yet safe for independent feature agents with limited context under its stated mechanical guarantees**. The likely failures over the next 10–20 features are out-of-root shortcuts, shared-schema coupling, helpers that consume handles outside the queue, mutable shared caches, skipped feature scenarios, and owner/policy changes without independent review. Fix the confirmed narrow enforcement gaps and hosted controls; preserve the architecture rather than redesigning it.
