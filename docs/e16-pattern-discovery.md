# Find patterns in saved writing

In Chat, open a project thread, expand **Writing memory**, then **Find patterns**. Choose LinkedIn or X and select **Show eligible writing**. Select two to ten different pieces. Selecting another example for the same piece replaces the previous choice.

An approved example must still pass the editorial approval check for its current revision, review and context. A publication by itself does not qualify. A recorded edit compares the assistant's proposal with the wording the creator accepted. For a selected-text change, only the proposed and accepted replacements appear. The resulting revision must still be the piece's current revision. Older applications without a verified result are unavailable.

Read both sides of edits. Exclude quoted, pasted, private or collaborator-written passages on each side where they occur. Skip examples if authorship is uncertain. Main also removes recognizable quotations, block quotes, links and email addresses before analysis. Automatic filtering cannot establish who wrote a passage or identify every private detail.

## Local comparison

Confirm the remaining examples represent the voice you want. Run **Find patterns**. No AI request runs during selection or comparison. The local checks use a conservative list of conversational openings, closings and wording substitutions. They also check for removal of a final hashtag line, blank lines between paragraphs and question endings. Segments with omitted text are skipped by the deterministic comparison to avoid inferring an edit from an exclusion. Retained passages remain available for separate AI review.

Each piece counts once. Local findings require at least two supporting pieces and more support than contrary examples. The denominator includes neutral selections. **View examples** shows the saved passages. Dismissal lasts for this comparison. Use **Add preference** if there is no useful finding.

## Optional AI review

Expand the excerpt preview to see every passage that would be sent. The request contains excerpts, temporary group and passage labels and the side of each comparison. The provider also receives the model settings, task and response format. No other workspace context is added. Written text may itself contain identifying material. Review it before confirming the separate consent checkbox and selecting **Suggest style preferences with AI**. The provider may retain sent material. Cancelling cannot recall a request that already reached it.

Main limits the serialized excerpt payload to 24 KiB. A single request has 30 seconds with no automatic retry. One request can run per window and two per workspace owner. Main verifies cited labels and UTF-16 text spans and requires accepted or approved text from two distinct pieces. It displays exact spans from the preview. These checks cannot verify stylistic intent. Interpretive suggestions have no calculated contradiction count.

## Save and recovery

Choose **Edit and save** on one finding. Review the wording, category and scope in the usual form and confirm **Save preference**. Project memory stays off until enabled separately. The preference keeps local identities for supporting examples. No analysis transcript, provider response or second copy of the writing is stored. Forgetting the preference removes its pointers.

A new comparison replaces the previous one. Closing the comparison, changing projects or accounts, or cancelling releases it. Results expire after ten minutes. A workspace revision change requires a fresh comparison, including after saving a finding. This conservative check also covers edits to unrelated records. After a failed provider request, manual entry and local review remain available.

Account writes share the E16-A rollout guard. The combined validator in `content-repurpose-cloud.sql` must support pattern pointers before account use. Strict older clients cannot read the new origin. Keep writes disabled until compatible readers and rollback have been verified. These changes do not deploy the validator.

Run the focused checks with `node_modules/.bin/vitest run tests/main/content/writing-patterns.test.ts`. After a successful build run `xvfb-run -a node --import tsx tests/electron/features/content-patterns.check.ts`. The desktop journey uses a fresh profile, synthetic proposals and a controlled provider at the fetch boundary.
