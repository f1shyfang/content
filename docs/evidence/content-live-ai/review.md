# Independent live-AI implementation review

The goal is useful live Content assistance with visible context, reviewable changes, and preserved writing. This pass reviewed the current services, provider tests, chat UI, and owner application path. No environment files or credentials were opened. No live calls were made. An in-memory owner harness used an injected synthetic provider and never invoked createServices.

## Actionable finding

**P2. Applied edited proposals revert to the original suggestion when the UI remounts.** `/home/micha/.codex/worktrees/ddb8/content/src/electron-main/features/content/store.ts:869` applies `i.editedChange`, but lines 931–932 only update the proposal status and applied ID. The persisted `proposal.change` remains the original model output. `/home/micha/.codex/worktrees/ddb8/content/src/electron-renderer/features/content/chat.tsx:8` initializes the displayed edited value from that original change. Reproduce by editing an angle before Use this angle, or editing an ordinary body proposal before Apply, then restarting the app. The saved brief/piece contains the accepted edits, but the proposal card displays original text marked applied. The same original change is subsequently supplied as an applied priorProposal by services. An in-memory owner reproduction observed savedAngle `Edited accepted angle`, proposalStatus `applied`, and persistedProposalAngle `Original angle`. Preserve the actual accepted change, or explicitly display the original proposal separately from its accepted revision. Verify both the normal editor and proposal history after restart. This is a history/display defect; the accepted writing itself is preserved.

## Changes that address earlier findings

- History and review context now have visible independent controls. Main persists both choices, and services omits priorDiscussion/priorProposals when includeHistory is false and omits editorialStatus when includeReview is false. Source, brief, brand, target, history and review remain separate context categories. A deselected source may still be represented in an explicitly included saved brief or conversation; that is not equivalent to fetching the deselected source record.
- Whole-piece and brief replacements now show Before from the exact historical target/context revision and After from the proposed editable value. Missing originals disable Apply. The original comparison does not accidentally read the latest edited revision.
- Edit angles changes local suggestion values, and Use this angle passes those edited values into a brief change. Support and gaps are preserved in supportingMaterial. Stale-context checks still prevent applying the angle over a changed brief.
- Allowed response kinds now depend on purpose, target existence and selection. A draft without a piece target cannot return a whole-piece replacement, and revise without a target fails before sending. Targeted requests retain provider and owner range checks.
- The updated body JSON schema discriminates LinkedIn with exactly one segment from X with 1–100 ordered segments. It does not wrongly pin a new chat-created piece to the currently selected piece's channel. The prompt explicitly lets the requested format override the default. The prior confirmed LinkedIn/two-segment failure was already assigned and is not duplicated here.

## Selection-clearing investigation

`/home/micha/.codex/worktrees/ddb8/content/src/electron-renderer/features/content/studio.tsx:28` explicitly clears selection in Selected piece's onChange before setting the new piece ID. Switching piece B then A therefore clears the selection in the inspected source. Switching projects away and back preserves that project's Studio state and selection, which is a different operation.

A whole-piece request returning discussion does not itself establish a retained selection. Chat with a target and no selection still permits discussion, brief, createPiece and piece variants. In the live test, inspect the latest persisted Request through readWorkspace and assert `selection === null` immediately after Send. If null, investigate model action choice and prompt/result semantics. If non-null, capture the visible selected-passage indicator and actual piece-switch events before changing the owner or weakening selection guards. No actual retained-selection defect was reproduced in this read-only pass.

## Evidence limits

The synthetic owner reproduction establishes the edited-proposal persistence mismatch. Provider unit tests were inspected for explicit history/review exclusion, project isolation, selected-range rejection and constrained variants; this pass did not rerun them or claim live-provider quality. The new comparison UI and edited-angle controls still need the coordinator's visible live assertions, including a restart check. No new P1 blocker was found in the reviewed changes. Cloud account behavior remains unconfigured by user choice.
