# G0 compatibility record

Host: Linux x64 (WSL2), non-root UID 1000, Node 26.13.0, npm 12.2.2.
Exact direct dependency pins and transitive resolutions are in package.json and package-lock.json.

| Tool | Pin | Compatibility |
| --- | --- | --- |
| Electron | 45.3.2 | Node >=22.12; runtime Node 24.22.2 / Chromium 156.0.8078.100 |
| Forge CLI / Vite plugin | 8.0.1 | Node >=22.13 |
| Vite | 8.3.8 | Node ^20.19 or >=22.12 |
| TypeScript | 6.0.3 | Selected within typescript-eslint >=4.8.4 <6.1 peer range |
| React / React DOM | 19.3.1 | Matching runtime versions |
| Zod | 3.25.76 | ES-only declarations compile with no platform ambient types |
| ESLint / typescript-eslint | 10.15.0 / 8.72.2 | Plugin supports ESLint 10 and TypeScript 6.0 |
| dependency-cruiser | 18.7.2 | Node ^22, ^24, >=26 |
| Vitest | 5.1.0 | Node ^22.12, ^24, >=26 |
| Playwright | 1.65.1 | Actual Electron launch verified |
| Electron fuses | 2.1.3 | Release enforcement pending G2 |
| tsx | 4.23.15 | Tooling only |

Release references: [Electron](https://releases.electronjs.org/), [Forge](https://github.com/electron/forge/releases), [Vite](https://github.com/vitejs/vite/releases), [TypeScript](https://github.com/microsoft/TypeScript/releases), [React](https://github.com/facebook/react/releases), [Zod](https://github.com/colinhacks/zod/releases), [ESLint](https://github.com/eslint/eslint/releases), [typescript-eslint](https://github.com/typescript-eslint/typescript-eslint/releases), [dependency-cruiser](https://github.com/sverweij/dependency-cruiser/releases), [Vitest](https://github.com/vitest-dev/vitest/releases), [Playwright](https://github.com/microsoft/playwright/releases).

The official release page reported 45.3.3; the registry returned E404 for it on 2026-11-15. 45.3.2 was the latest published registry version. Recheck publication before release.

Concrete compatibility findings: TypeScript 7 violates the lint peer range. Zod 4.6.7 leaks the platform URL type into its core declarations and fails the required ES-only compiler with skipLibCheck:false. Zod 3 retains neutral declarations. Its collection validation advisory GHSA-mrhx-c7xc-m3w5 is mitigated at the IPC boundary by mandatory bounded JSON traversal before schema parsing; malicious collection tests must prove this in A/G2. This remains a recorded dependency risk, not a clean audit claim. npm also reports a build-only minimatch advisory through typescript-eslint. No automatic major-version audit fixes were applied.

Electron declarations require DOM declarations in the Main compiler (VideoFrame/MessagePort/HTMLElementEventMap); Main has these library types, while shared retains ES-only and Renderer has no Node types. No skipLibCheck bypass is enabled.

Runtime evidence is under docs/evidence/g0-*.json. GUI tests require host sockets/display outside the restricted command sandbox, while Electron's own Chromium sandbox remains enabled. The automation artifact is not a hardened release.

Final GUI/package host: Ubuntu 24.04.5 LTS on WSL2 Linux x64; Xvfb 2:21.1.12-1ubuntu1.9, xauth 1:1.1.2-1build1. Native smoke used extracted xdotool 1:3.20160805.1-5build1 and ImageMagick 8:6.9.12.98+dfsg1-5.2build2 from distribution packages in /tmp/dune-native/root. No system package installation or sudo access was needed. Normal CI installs these tools using its configured runner privileges. The native Close Window action is Ctrl+W via xdotool under Xvfb; it requests application shutdown rather than destroying the X window behind Electron.

Final static verification also covers tooling TypeScript and watch-mode pre-emit checks. The final boundary checker SHA256 is adc9c8ac19aded16783b358012f427111514703c77d2e34aa4c457388351d078. Baseline g0 evidence predates scratchpad and is historical; final reports are listed in acceptance.md. The temporary baseline foundation.status API has been replaced by generated capabilities.


Audit remediation repeated a fresh locked install with the same dependency tuple. Electron 45.3.2's pinned package exposes `install-electron` and can download lazily when required; `npm ci` alone installs its JavaScript package. The deterministic setup is now `npm ci` followed by `npm run setup:electron`. CI includes this explicit step; diagnostics resolve installed files without invoking the package entrypoint/downloader. Fresh missing-native diagnosis exits2 without downloading; explicit install then real sandboxed named IPC and clean exit pass. Evidence: `docs/evidence/remediation/fresh-bootstrap.json` and `fresh-native.json`. Host/runtime versions are unchanged. Existing dependency advisory disclosures remain; fresh npm audit output is retained, not described as clean.

## E01 parser dependencies

E01 pins `@hyzyla/pdfium` 3.0.0, `mediabunny` 1.66.0, `fflate` 0.8.3, `@xmldom/xmldom` 0.8.15, and `tinyld` 1.3.4. Only the exact Main import parser may import their admitted named byte-processing APIs. Filesystem adapters, package namespaces, re-exports, dynamic loaders, and their use in other production files fail the architecture gate. Existing process and shared allowlists remain unchanged outside Main.

The lockfile overrides mediabunny's WebCodecs declarations with `@types/dom-webcodecs` 0.1.19. The package's older declaration version conflicts with TypeScript 6's DOM declarations. The override preserves `skipLibCheck:false`; no compiler suppression or declaration shim is added.

File extraction, AAC remuxing, and playback use bundled JavaScript. The product invokes no host media executable. Representative media tests use the host `ffmpeg` executable. Linux CI installs it before running those tests. Exact dependency installation and repeated compatibility evidence are recorded in [E01 acceptance](e01-acceptance.md). Existing foundation dependency advisory disclosures still apply.

E01 uses the published PDFium inline browser entry with embedded WebAssembly and `fflate/browser`. Main resolves Mediabunny to its published browser bundle through one exact protected alias. The configuration audit admits no other alias, target, resolver, or replacement. The complete pre-tree-shaking module graph and archived graph reject dependency imports of Node builtins. Dependency AST checks also reject indirect host loaders, nonliteral imports, `eval`, and `Function`. PDFium’s virtual filesystem remains inside its WebAssembly memory and has no host filesystem adapter.

Forge uses its supported `concurrent:false` setting to run Main and Preload sequentially within the build queue. Renderer has a separate queue that can overlap. Each target still runs the independent pre-emit process gate and complete module audit. The setting reduces simultaneous verification processes on the shared host; it does not cache or skip a gate.
