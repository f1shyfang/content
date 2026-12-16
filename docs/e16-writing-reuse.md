# Using writing preferences in Repurpose

Start with [Writing memory](e16-writing-preferences.md) in Chat. Save a preference and turn on memory for that project. Repurpose still starts with memory off.

## Choose instructions for each output

For a single assisted output, choose **Use writing memory** in setup. For several outputs, save the setup first. Choose memory separately for each assisted row. A LinkedIn original adapted to X uses the X selection. Manual rows have no memory option.

Read the instructions in send order. Exclude any you do not want, then confirm the remaining selection. Excluding an X opening also excludes the broader opening it overrides. Brief, brand and evidence have separate controls. Previewing contacts no provider.

Only generation and its possible correction receive these style instructions. The factual reviewer sees generated wording and selected evidence. It cannot use a preference as evidence. The same limit of four provider calls per output applies.

If someone changes a selected preference before generation finishes, review that row again. Content stops affected work when it observes the change. It cannot recall a request already sent, including one sent from another device before synchronization. Unaffected rows can finish. A retry starts without memory. To use it again, choose and review the current instructions. Nothing retries automatically after restart.

A completed suggestion stays visible. Its history shows the exact instruction only while the saved version matches. Review changed context before creating a draft from unchanged suggested wording. Already created drafts, approvals and publication records stay independent.

## Copy one preference to another project

Open the **destination** project in Chat. Under **Writing memory**, choose **Import preference**. Select another active project in this workspace, choose one instruction and check the exact wording. Remove sensitive details from the original before copying if needed. Choose a scope for the copy, then confirm **Import preference**.

The new preference starts paused. It carries only the instruction and category from the original. The source project, example links and chat history stay behind. Project settings do not change. Resume the copy separately when ready. Editing or forgetting either preference leaves the other intact.

If the source changed, review it again. After an uncertain save, check the destination list before resubmitting. A duplicate instruction in an overlapping scope cannot be imported. A paused copy can share an occupied category until you resume it.

## Account compatibility

Keep account writes off until the combined [workspace validator](content-repurpose-cloud.sql) and compatible clients have been verified on the target service. Account repurposing with memory requires both `CONTENT_REPURPOSE_ACCOUNT_ENABLED=1` and `CONTENT_WRITING_ACCOUNT_ENABLED=1`. Import only needs the writing feature. A rollback must retain a compatible reader and validator, including project settings versions after a clear. Never strip attempt references to make an older reader open a workspace.
