# AC15 single-maintainer workflow

On 2026-11-15 the user explicitly instructed: “remove these rules as I'll be the only human working on the repo”. This supersedes the independent-review and hosted merge-protection requirements in the original handoff and audit. The sole human maintainer reviews architecture changes, including their own work and agent-produced changes.

AC15 no longer requires another eligible reviewer, CODEOWNERS, mandatory PRs or approvals, branch/ruleset protection, app-bound required checks, GitHub plan changes or negative mergeability trials. The CODEOWNERS declaration, hosted settings inspectors and their tests, local ownership-coverage gate and unused protected-path inventory were removed. Doctor no longer queries GitHub or requires its credentials. Existing CI continues to run local architecture, type, lint, generation, unit, Electron and package checks.

The five Dune rules remain mandatory. Exception data still requires exact rule/source/target, rationale, risk, verification test, issue, reviewer and expiry. Malformed, wildcard, expired, unused and non-exemptible entries fail local architecture checks. Registry metadata cannot suppress a diagnostic. Active exceptions still fail closed and require an explicit owner-reviewed checker change before activation. Process-root and shared-neutrality violations remain non-exemptible; there is no inline suppression or generated-code exemption.

Historical hosted inspection and audit evidence remains unchanged under `docs/evidence/remediation` and `docs/astra-independent-audit.md`. Those results describe the former acceptance contract and do not establish protection or approval under the revised workflow. No GitHub settings were changed by this amendment.

Current verification and acceptance results are recorded in [implementation status](implementation-status.md) and [acceptance](acceptance.md).
