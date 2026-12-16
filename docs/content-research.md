# Research and reuse

Open **Sources → Research** to search the local workspace. A query matches every word across the current title, saved text, tags, byline and web host. Use **Collection** to show a group’s current editions. The capture date filters use the UTC date of the web capture. A legacy reference link has no capture date. Collection membership and private highlights do not change project context.

Select text in **Saved passage** or open **Choose a quote by typing**, enter the exact words and choose the occurrence. **Save highlight** keeps the exact UTF-16 range, including the occurrence of repeated words. Edit the private note independently. **All highlights** reopens a historical passage even if the current edition no longer contains the words. **Add to idea** saves a new thought with its reference or attaches it to an existing editable idea. Conversion copies the chosen text into the project. An excerpt retains its original attribution, root capture identity and locations.

If another window changes or deletes the collection or private note you are editing, Research keeps your draft and blocks the save. Copy your changes before reopening the current record. Unrelated edits can proceed.

An Idea can reference a whole revision once and still include individual passages from it. Older plain-text references may have a saved quote without a location. Conversion keeps that quote and leaves the location unknown.

Use **Add to question** for a saved highlight, or explicitly add a whole current source. Repeat to compare reports. **Ask in project** lets you inspect the evidence and destination before linking. Changing project sources requires fresh review. Cancel before linking to leave the project unchanged. After linking, Chat opens with only the chosen evidence checked. Optional context starts off. Inspect each edition and choose **Send request** separately.

The reviewer selects indexed chunks of the request’s saved evidence. The desktop derives displayed quotations from immutable revisions. Open the citation in Chat to inspect its passage in context. A citation records the basis for the answer. It cannot establish that a publisher’s assertion is true. No question fetches an article. Search, collections, highlights, Idea development and manual writing work without AI.

## Account rollout

Device storage uses the existing version-one Content workspace and the same serialized Main owner. The additional arrays are optional. Upgrade all strict readers together. Test [the validator migration](content-research-cloud.sql) after the Chat migration and verify stale saves and cross-account isolation before enabling account research with the web account capability. Keep account writes disabled until those checks pass. The local PostgreSQL check runs with `node tests/cloud/content-calendar.check.mjs`. It creates a disposable database. It never contacts the hosted service.

Rollback requires a client capable of reading the saved fields. Never delete provenance, citations or private notes to make an older reader accept a workspace. Disabling retrieval leaves locally saved evidence readable.
