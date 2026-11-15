# Verified compatibility findings

## Electron 45 custom-scheme normalization (approved AC12 amendment)

The real Electron test requested `app://desktop:123/index.html`. A diagnostic session observed `app://desktop/index.html` at both `webRequest.onBeforeRequest` and the protocol handler's `request.url`. Chromium removed the explicit port before either trusted production admission point. The test recorded a 200 response for the canonical allowlisted document, so the original handoff's requirement that this request be denied failed on the pinned tuple.

Reproduction and captured request/event evidence: the `normalization` assertion in the real foundation scenario, with retained failure reports under `artifacts/foundation-zero-artifact-*/report.json` and docs/evidence/remediation/foundation.json (historical original-wording failure). `assetKey()` separately rejects raw explicit ports in its unit tests. The independent asset allowlist still prevents arbitrary filesystem access; the canonical result is a known packaged document. Sender authorization still requires a registered WebContents/current top frame/session/grant, and does not rely on the URL alone.

On 2026-11-15 the user explicitly approved the [narrow AC12 amendment](ac12-amendment.md). The authoritative handoff and test now require byte-identical allowlisted resources and unchanged principal authority when Chromium has discarded raw syntax; observable invalid syntax and forbidden resources remain rejected. No production security check or scheme registration changed. Current verification is retained separately under docs/evidence/ac12-approval; original failure evidence remains historical.

## ES-only schema declarations

Zod 4.6.7's declaration closure references platform URL types and fails independent ES-only compilation with skipLibCheck:false. Zod 3.25.76 is pinned, retains neutral declarations and is bounded before wire schema parsing. Its collection-validation advisory and build-only minimatch advisory remain disclosed in toolchain.md. Main's Electron declaration closure needs DOM declarations; shared does not receive them. An accidentally inherited JSX option was removed because full program-membership inspection proved it admitted React ambient declarations despite types:[].

## Fresh Electron 45 binary bootstrap (audit remediation)

A fresh locked install of the unchanged tuple succeeds but leaves no Electron binary. Inspection of the pinned `electron@45.3.2` package confirms an `install-electron` bin and no postinstall lifecycle; requiring its Node entrypoint can lazily download the binary. Evidence: docs/evidence/remediation/locked-install.json. Earlier workspace runs already had a binary, so they did not establish a deterministic fresh CI bootstrap.

The necessary narrow correction is an explicit `setup:electron` command invoking that pinned installer, run after `npm ci` in CI and documented setup. Verification must locate an installed executable without requiring the download-triggering package entrypoint; a missing binary is an external prerequisite and must report UNAVAILABLE/exit2, not attempt installation during diagnosis. The tuple, app process roots, production startup and security flags remain unchanged. Verify fresh install → no-download missing-binary diagnosis → explicit pinned install → real sandboxed launch/named IPC, then rebuild/retest the packaged payload. No new dependency or architecture waiver is required.
