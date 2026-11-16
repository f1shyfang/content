# Local CI evidence for PR #2

[Summary](summary.json) records the local Linux x64 WSL equivalent of `.github/workflows/verify.yml` at tested commit `1bad56a115d241df32f2ca8495183afb62ad616e` on 16 November 2026. All 16 final workflow checks pass. This evidence update changes documentation only.

All 435 architecture cases, 248 unit/preload/generator tests, nine recovery source checks, nine recovery browser scenarios, seven verification-runtime checks, two scaffolded features, six Electron groups and six package checks pass. Package checks include hardened fuses and a native launch/render/clean-close without an inspector. Cleanup confirms the owned runner, known fixtures and Electron profiles are absent.

The first aggregate architecture invocation was terminated externally with exit 143 during ownership checks. Its UNAVAILABLE result remains in [the initial attempt](raw/initial-attempt.json). The 189 general and 20 executable-source cases were already complete; the full ownership, shared and Content subsystems then passed unchanged. [Architecture reconciliation](raw/architecture-summary.json) verifies all 435 constituent records. A single uninterrupted aggregate exit-0 run is not claimed.

[Original execution records](raw/summary.json), command logs, [host context](raw/context.json), runtime reports, synthetic screenshots and [cleanup](raw/cleanup.json) are retained. Raw records preserve original absolute host paths. [The evidence index](index.json) maps copied files to their repository paths; full Playwright traces remain in ignored local artifacts. Regression probes deliberately observe FAIL/UNAVAILABLE to prove the harness rejects them.

Node 26.13.0 and npm 12.2.2 match the workflow. Host browser libraries were preinstalled; pinned Chromium was installed without system package changes. Native xdotool/ImageMagick came from the supported user-owned extraction. Artifacts are retained here instead of uploaded through GitHub Actions. These adaptations and the absence of live cloud/AI/email and Windows/macOS checks are explicit limits. GitHub-hosted CI remains separate and was blocked by account billing/spending limits.

[Source hashes](source-manifest.json) bind executable and configuration inputs to the tested commit. [The manifest](manifest.json) hashes each retained evidence file. Historical evidence elsewhere is unchanged.
