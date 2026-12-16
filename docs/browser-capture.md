# Capture a browser selection

## Install on desktop Chromium

1. In a checkout with the locked dependencies installed, run `npm run package:capture`. Extract `artifacts/content-capture.zip` into a new directory and keep that directory in place.
2. Open `chrome://extensions`, enable Developer mode and choose **Load unpacked**. Select the directory containing `manifest.json`. Pin **Capture selection for Content** in the toolbar.
3. Use a Content desktop build that supports browser selections. The extension runs independently of the app.

## Copy and review

On a public HTTPS page, highlight ordinary page text you have permission to use. Open **Capture selection for Content** from the toolbar or press **Ctrl+Shift+Y** if available. Check the exact selection, title and address, including the query. Do not copy private, signed or account-only material. Choose **Copy capture**. This replaces the system clipboard. Clipboard history or sync may retain the text and URL. **Copied** means the clipboard is ready. You can start Content afterwards.

In **Sources** or a project's **Sources** tab, choose **Paste browser capture**. Paste into the text box and choose **Review capture**. Check the workspace, destination, attribution and quote. Edit the library title or tags and choose **Save browser selection** once. **Cancel** drops the preview and leaves the clipboard unchanged. If the input is rejected, choose **Enter a manual selection instead** and supply the permitted passage and reference yourself. To check an interrupted save, use the existing web capture readback and recent captures.

The browser time and page title are reported metadata. Anyone can construct a capture. Content records the save time and identifies the source as **Browser selection**. It does not retrieve or verify the page. Address checks cannot establish whether a page is publicly accessible, detect every private hostname or identify every secret. The extension makes no DNS or network probe. Device saves stay local. Account saves are subject to the same enablement checks as other web captures.

## Data and permissions

The clipboard contains compact JSON with a marker `format` equal to `content-selection/1`, a public HTTPS `url` without its fragment, nonblank `text` and optional `title` and `capturedAt` in UTC with milliseconds. The UTF-8 limit is 96 KiB, including JSON syntax. The selection limit is 48,000 UTF-16 units. A title may use up to 500 units. The desktop sends the reviewed fields directly so quotes and backslashes count once. The complete request, including library title and tags, must fit 128 KiB. Shorten the title or tags if the combined request is too large. Workspace capacity still applies.

The toolbar action uses [temporary activeTab access](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) and [scripting](https://developer.chrome.com/docs/extensions/reference/api/scripting) in the isolated world of frame zero. It does not register [context menus](https://developer.chrome.com/docs/extensions/reference/api/contextMenus). Private windows are disabled in the manifest. Browser-internal pages, files, editable content and subframes are excluded. No background worker, standing host permissions, browser storage, account credentials or clipboard reads are required.

## Verification

Run `npm run build` and then `npm run test:capture` on Linux with Xvfb, xdotool, a working Chromium sandbox and the Playwright Chromium installation. The test uses a private display and new profiles. It loads the audited ZIP contents, serves synthetic HTML through Playwright interception and invokes the real popup with the keyboard before starting the packaged Electron automation build. It records popup and review evidence and compares the saved workspace after a full restart. The test does not contact a real publisher or account provider. The separate `npm run test:package` checks the hardened Linux build.

The architecture gate pins the exact four files in `scripts/architecture/capture-extension.ts`. Changing any file requires review of the permissions, page access, clipboard behavior, markup and resources before updating the corresponding SHA-256. Packaging consumes only the verified bytes. Run `node --import tsx tests/capture/architecture.check.ts` for the focused rejection cases.
