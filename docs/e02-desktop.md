# Desktop web capture

In **Sources** or a project's **Sources** tab, choose **Add from web**. Confirm the workspace and destination. **Paste selection** works in device mode without a service or account. Enter the reference, permitted text and a library title. The quote retains its whitespace, save time and creator attribution. A reference link alone still supplies no evidence.

For retrieval, inspect the normalized address including the query before choosing **Preview article**. Remove private parameters. A configured service receives the address and contacts the publisher. Automatic checks cannot detect every sensitive link. The preview expires ten minutes after it completes. Close the panel and choose **Return to preview** to resume it. Save the extraction or select text with the keyboard and choose **Use my text selection**. Review the retained text and accept any partial coverage. No preview goes to AI.

Open a saved capture to search its passages, change its library title or tags, or create a separate editable notes copy. **Check for updates** requests a new preview of an original retrieved source. Compare the editions and choose whether to adopt the new one. A saved excerpt requires a fresh selection. Restore preserves the earlier capture facts in a new revision. Check the quoted passage for fidelity and suitability again before approval. Earlier editions stay in history.

## Release controls

* Leave `CONTENT_EXTRACTOR_ENDPOINT` unset until there is an approved service. Set it in the Main launch environment to exactly `https://<public-host>/extract` with a normalized hostname, no query and no redirect. A restart picks up changes. The desktop sends only the normalized URL in a JSON POST. There is no embedded operator key or publisher login. Device users need an operator that accepts this access model.
* Agree on operator identity, terms, cost, device availability, abuse handling and retention before activation. Require no retained URLs or page text, including at the gateway, in traces or in caches. Verify independent outbound filtering, TLS, DNS and redirect handling in the isolated service environment. See [service operation](../services/extractor/README.md). A local fixture does not establish these conditions.
* Leave `CONTENT_WEB_ACCOUNT_ENABLED` unset until the hosted validator and compare-and-set operation pass with combined workspaces and all writers understand web revisions. Test the prior compatible reader on an upgraded workspace and prevent old clients from overwriting it. Set to `1` in Main to admit account captures and adoptions. Account data never falls back to device storage.
* To stop new retrievals, remove the endpoint and restart. Keep a compatible reader and preserve all saved fields. Test that search, history, review and manual device capture still work. Restore from a known compatible backup if a migration fails. Do not strip web metadata.

## Local verification

Use synthetic profiles and run from the repository root. The desktop fixture runs the Python parser over controlled HTML and supplies its response at the fixed endpoint in a test-only Main bootstrap. The production app has no test transport switch. Linux needs Python 3.10+, Electron sandbox support and a display or Xvfb. The isolated database check requires local PostgreSQL tools.

| Check | Reproduce |
| --- | --- |
| Service policy, bounded retrieval, HTML and gateway | `(cd services/extractor && python3 -B -m unittest discover)` |
| Owner, passage review, races, receipts and adapter privacy | `npm test` |
| Combined workspace and stale cloud writer | `node tests/cloud/content-calendar.check.mjs` |
| Generated contracts and source quality | `npm run generate:check && npm run lint` |
| Typechecks, boundaries, Forge and bundle graph | `npm run build` |
| Device UI, fixture preview, save, refresh, restore and restart | `xvfb-run -a node --import tsx tests/electron/features/content-web.check.ts` |
| Existing desktop and Linux package gates | `xvfb-run -a npm run test:e2e` and `xvfb-run -a npm run test:package` |

Live acceptance still requires permission to compare real publisher pages with the configured service, hosted workspace validation and a compatible rollback rehearsal. Research organization and browser distribution are later stages.
