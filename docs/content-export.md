# Export completion

Leaving the native Save dialog open no longer consumes the ten-second IPC deadline. Content displays a waiting or confirming status while tracking the export, then reports its result or an unknown outcome. Both the project Delivery view and Ready to share use the same status tracking. Export controls in the active view remain disabled while that operation is pending.

## Preview and copy

Before requesting a preview, you can copy or export the currently approved project package directly. **Preview project package** shows each included public revision, channel and text, followed by exclusions. The request applies to the whole project. Switching the selected publication piece leaves it in place.

A pending, failed or outdated preview disables both actions. Use **Refresh preview** and inspect the new selection. Even unrelated changes, including a successful copy receipt, can advance the revision. Main checks the selected snapshot before opening Save and before writing. These checks cover the state Main has observed. A remote edit may still be in transit.

An empty selection writes nothing. A cancelled action reports cancellation. Copy reports the confirmed count and any exclusions. If history could not be confirmed, the clipboard already acknowledged the write. If the outcome is unknown, inspect the clipboard independently. Use **Retry workspace read** if reconciliation failed. Reading again never repeats delivery. Neither a copy nor an export creates a publication.

## Cause and correction

Previously, `exportDelivery` awaited the native dialog, file write and history commit in one IPC call. After ten seconds Preload returned `TIMEOUT`, although Main could still save the file successfully. Waiting for the dialog also blocked workspace commands behind the owner queue.

The command now accepts an export ID and starts a bounded Content operation. The Renderer reads `getExportStatus` every 500 milliseconds while pending. Transient start failures are reconciled using that same ID; transient status failures retry the read after one second. No mutation is automatically repeated. Each bridge call still has its original ten-second limit.

Main captures the exact approved public content, waits for the native destination outside its queue, then checks the current selection and account/sender authority before writing. A changed selection or invalid approval prevents the write. Once admitted, shutdown waits for the queued file write and history-commit attempt. Cancellation writes no file and records no delivery. Completion records delivery once and does not record publication. Internal notes stay out of exported JSON; X segment order is preserved.

The Model the Domain principle informed the explicit pending/completed/failed operation. Prove It Works informed the delayed-dialog regression through the real Electron bridge and file writer.

## Verification

Verification results and reproducible commands are recorded in [the evidence summary](evidence/content-export/summary.json). The Electron regression substitutes only native destination selection and, for the slow-write case, temporarily delays the test file's rename. It exercises production Renderer controls, IPC, owner logic, file output and delivery history using isolated synthetic data.

The regression passes an eleven-second open dialog followed by saving, an eleven-second cancellation, a failed destination write, and an eleven-second file write whose timed-out status read later resolves to success. It verifies exact public JSON, no duplicate delivery records, responsive workspace reads during dialog waiting, and disabled export controls while pending.

On Linux with the repository's Electron prerequisites installed:

```sh
npm run build
xvfb-run -a node --import tsx tests/electron/features/content-export.check.ts
```

Broader validation also corrected disposable architecture/scaffold fixtures that omitted the existing `web/recovery` artifact. The fixtures now copy that required input; no audit rule or diagnostic was relaxed.

### Desktop follow-up: 16 November 2026

**PASS.** The approved “A clearer weekly handoff - LinkedIn” post was exported again from **Ready to share** in the running Linux desktop app at commit `ecb7981fa4b08f2ebb8d1dfc08c9d5f5c982fbd4`. The user signed in directly. Cloud and live AI were enabled; this check exported the existing approved revision and did not generate new content.

The real native Save dialog remained open for about 1 minute 50 seconds. Clock observations span 111 seconds, from 15:58:44 to 16:00:35 AEDT (Australia/Sydney), with the latter taken immediately before clicking Save. After 26 seconds, Content still displayed **“Waiting for export...”** with Export disabled and no error. After saving, it displayed **“Exported 1 piece.”**, restored the Export button and showed no timeout or unknown-outcome error.

The resulting `/home/micha/content-approved.json` contained one LinkedIn piece, 1,514 bytes, with approved revision `4e352843-3720-4138-a96a-4ce42efef698`. Its parsed JSON exactly matched the previous approved export at `/home/micha/Downloads/a-clearer-weekly-handoff-linkedin.json`.

This follow-up used actual desktop mouse/keyboard input and the native dialog, without substituting the dialog or delaying the file writer. The Windows computer-use helper could not initialize in the Linux workspace, so Linux desktop input and screenshots were used. File comparison was read-only. The [test record](evidence/content-export/manual-delayed-save.json) includes the output hash and scope; the [success screenshot](evidence/content-export/manual-delayed-save.png) records the visible result. This does not extend verification to Windows or macOS. Email delivery setup remains deferred.

## Limits

Status records are in memory, scoped to an account epoch, and bounded to the latest 32 operations. They disappear on account change or process restart. View unmount stops its polling; returning to that view does not restore the old tracking ID. Main still prevents a second simultaneous dialog. After a crash, lost status or navigation away, inspect the destination and delivery history before explicitly exporting again.

File saving and workspace history are separate commits. If saving succeeds but recording history fails, Content says the file was saved and history could not be confirmed. A lower-level write error can have an uncertain outcome; the UI asks the user to check the destination before retrying. This change does not claim cross-process durable export deduplication, cloud/filesystem atomicity or Windows/macOS verification. Cloud, live AI and email delivery configuration are unchanged; email delivery setup remains deferred.
