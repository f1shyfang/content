# Content

Route `#/content` opens the Content workspace. The first-release product requirements are in `docs/content-product-handoff.md`.

Shared schemas live in `src/shared/schemas/content.ts`. The command authority is `src/shared/contracts/content/contract.ts`. Generated per-process composition injects only `Desktop['content']` into the Renderer entrypoint.

Main `features/content/store.ts` owns `content.workspace`. It serializes domain operations, uses expected revisions, preserves immutable history and computes current approval. `services.ts` owns only authenticated transport and ephemeral sessions. The native approved-text delivery adapter owns clipboard and Save-dialog interaction.

Renderer feature files contain the project studio, source library, editor/review, delivery/learning, optional chat and account settings. They use no browser storage or network API.

E03 Idea Backlog remains inside the Content feature. `ideas.tsx` owns backlog/detail/source/chat/conversion interactions, and `ideas-model.ts` owns draft, receipt, and label rules. Dedicated idea records live in the existing shared schema and workspace owner. Conversion copies selected source snapshots and selected saved direction atomically into one linked project. See `docs/content-ideas.md` for the walkthrough and acceptance matrix.

Run `npm run verify -- feature content` for the real Electron scenario. Shared, Main and Renderer tests are classified in their corresponding `tests` roots. Live service checks are distinct from local and mocked checks.

`npm run test:ideas` runs focused visible and recovery scenarios. `npm run test:ideas:cloud-schema` tests the SQL migration against isolated local PostgreSQL. `test:ideas:live` and `test:ideas:cloud` require the existing configured service environment and keep live-provider/account evidence separate from deterministic replay.
