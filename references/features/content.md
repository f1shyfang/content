# Content

Route `#/content` opens the Content workspace. The first-release product requirements are in `docs/content-product-handoff.md`.

Shared schemas live in `src/shared/schemas/content.ts`. The command authority is `src/shared/contracts/content/contract.ts`. Generated per-process composition injects only `Desktop['content']` into the Renderer entrypoint.

Main `features/content/store.ts` owns `content.workspace`. It serializes domain operations, uses expected revisions, preserves immutable history and computes current approval. `services.ts` owns only authenticated transport and ephemeral sessions. The native approved-text delivery adapter owns clipboard and Save-dialog interaction.

Renderer feature files contain the project studio, source library, editor/review, delivery/learning, optional chat and account settings. They use no browser storage or network API.

Run `npm run verify -- feature content` for the real Electron scenario. Shared, Main and Renderer tests are classified in their corresponding `tests` roots. Live service checks are distinct from local and mocked checks.
