# Writing preferences

Open **Writing memory** next to a project's brand controls in Chat. Choose **Add preference**, write one short instruction and select a category and channel. Check the name of the project and the exact wording above **Save preference**. Remove private names, client details and figures first. Saving leaves the project off until you separately choose **Use writing memory for this project**.

You can also start with **Remember this edit** after applying a proposal. In Projects, open **Write → Remember saved writing** to compare saved revisions or select a passage within one segment. Unsaved typing is excluded. The example links to the saved revision. Only the instruction goes into the request's writing preferences. A legacy proposal without a verified resulting revision has no capture shortcut.

In Project Chat or the editor Assistant choose **Draft** or **Revise** and check the writing channel. Expand **Writing memory** to see exactly what will be sent. An X or LinkedIn preference overrides a both-channel preference in the same category. Deselecting a category also excludes the broader rule. **Exclude for this request** turns off the whole selection. Your choices follow the unsent message between views and reset after successful submission. Discussion, angles, research, Ideas and repurposing do not use these preferences.

The request can still contain similar wording from a separately selected draft, message, brief or brand. Review the other context controls independently. Preferences cannot support a factual claim, override quotations, approve writing or deliver a post. Check the output yourself. **Context used** shows what was sent. A changed or missing entry no longer shows its old wording. **Try without memory** starts a new request and leaves the original result and draft intact.

## Changing your mind

Pause one preference or use **Pause all** to keep the project settings for later. Forgetting removes the instruction and example link from the current workspace. **Forget all in this project** also turns the project off. Saved writing, independent copies and existing messages remain. A request already sent to a provider cannot be recalled. Another device may already have sent a request before it observes a change. Review any changed-context warning before applying an earlier result.

On a lost acknowledgement, let Content check the saved project before retrying. Compare the saved version with your unsaved edit. If account access fails, restore that session before continuing. Signing out discards private forms and selections. Device workspaces can manage preferences offline. Generation still needs a configured provider.

## Account rollout and recovery

Account use defaults off. Keep it off until the combined validator in [content-repurpose-cloud.sql](content-repurpose-cloud.sql) and its prerequisites are installed and tested on the target service, and all writers support the extended format. Then enable `CONTENT_WRITING_ACCOUNT_ENABLED=1` in Main. The per-project choice is still required. A release flag change does not erase existing records.

For rollback, stop new account use, keep the compatible validator and reader, and retain a verified workspace backup. Older strict clients may reject optional new fields even after preferences are cleared. Do not strip fields or write a device copy over an account workspace. Restore a compatible client before resuming edits. Hosted rollout, provider retention and multi-device timing require separate verification.
