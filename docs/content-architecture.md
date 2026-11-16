# Content release architecture

The product handoff expands the accepted scratchpad foundation into Content. The five Dune rules and all four process roots remain mandatory. This extension does not change Renderer CSP, the sandbox, source graph checks, fixed resource handles, or generated IPC.

## Domain and ownership

Content is one feature with normalized projects, sources, immutable source/brief/piece revisions, reviews, approvals, publications, learning, requests and proposals. `content.workspace` has one Main owner in `features/content/store.ts`. A device workspace uses the existing atomic fixed-resource adapter. Account mode uses an authenticated remote compare-and-set transaction. Account state is not cached in the device file. Access tokens and AI credentials stay in Main memory. The separate `content.account` resource belongs to `features/content/account.ts`. It atomically stores an OS-encrypted refresh credential and principal-bound resume location when the user opts in.

Review records bind a piece revision and the current brief/source basis. Approval also binds the exact review record. Readiness is derived. Editing, restoration, source changes, link changes and review changes cannot leave an old approval current. Publication snapshots come from stored revisions, never caller-authored snapshot text.

Requests retain their original target and selected source revisions. Completion creates a proposal. Apply compares the target and context, appends a revision, and records the applied identity in one transaction. Stop and completion serialize. A stopped request cannot later produce an applicable proposal. Unknown write outcomes require a fresh read, not automatic mutation retry.

## Bounded capabilities

`features/content/services.ts` is the exact Main file permitted to use network APIs. It uses a validated Supabase HTTPS origin for named authentication/storage calls and the fixed OpenAI Responses endpoint. Redirects are rejected. Responses are bounded and parsed. Neither a URL nor a channel-taking transport is exposed to Renderer. No runtime package was added.

`startup/delivery.ts` is the exact approved delivery adapter. Only the Content owner may call it. Copy uses Electron's clipboard. Export obtains a destination from the native Save dialog, then `persistence/export.ts` atomically writes only the approved text. Renderer never supplies a file path. Cancelling the dialog does not record delivery. Export does not imply publication.

Export uses named start and status commands so native-dialog waiting does not occupy an IPC invoke or the workspace queue. The owner captures approved content at start and revalidates its selection and sender/account authority before admitting a write. Changed content is rejected instead of silently exporting a different revision. Accepted writes and delivery-history commit attempts serialize with workspace edits and drain during shutdown; an open dialog alone does not delay shutdown. A saved file whose history commit fails is reported separately from a confirmed complete export. Status records are bounded to 32 IDs per account epoch and are not persisted. The ten-second transport deadline, process boundaries and filesystem ownership remain unchanged. [Export lifecycle and evidence](content-export.md).

The protected public Main list includes `startup/delivery.ts` and `security/credentials.ts`. Only the account owner may import the credential adapter, and only that adapter may use Electron safeStorage. Plaintext fallback is prohibited. The checker permits its exact edge to `persistence/export.ts`. New network and delivery negative cases must fail with stable diagnostics. No exception registry, inline suppression or generated exemption is introduced.

The workspace is bounded by the existing 4 MiB response/store limit. Inputs retain the 128 KiB wire limit and depth-eight limit. Quota failures preserve the prior saved state and do not truncate content. There is no claim of unbounded history.

## Remote deployment and evidence

`content-cloud.sql` defines account-owned storage with SELECT row isolation and a named compare-and-set RPC. Authenticated clients have no direct table writes. A private SECURITY DEFINER function performs the narrow atomic write with an empty search path, explicit auth.uid binding and revision checks. The public RPC is SECURITY INVOKER. The definer is required because invoker-only writes would also grant clients a path around the revision comparison.

This SQL is a deployment artifact, not code loaded by any Electron process. It does not add a fifth application source root or permit cross-process imports. Mocked transport tests prove request/response behavior only. Subsequent [live cloud checks](content-cloud-setup.md) verify account privacy and independent-session conflicts against the deployed schema. [Default recovery](content-recovery.md) passes for a team mailbox, and [combined cloud and live AI checks](content-sessions.md) cover the saved editorial workflow. General-user email delivery remains deferred. Sampled AI checks do not establish general factual reliability.
