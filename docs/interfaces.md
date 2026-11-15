# Frozen G0 interfaces

Authoritative requirements: electron-architecture-handoff.md sections 4–7.

Process roots and four independent compiler programs are fixed. Neutral contracts use Zod 3 strict schemas; defineContract({version:1,commands:{name:{input,output}},events:{name:schema}}). Public DTOs derive from schemas. Result and ErrorCode live in shared/types/ipc.ts. All adapters must bound JSON before parsing schemas.

Main features export createFeature(deps) returning {handlers,dispose}; generated Main composition owns instantiation. Status-only deps are {publish:(event:string,value:unknown)=>void}. Resources will be concrete named handles after G1, never a path-taking service.

Main ipc/public.ts exports registerFeature(id,contract,handlers), publishFeature(id,event,schema,value), initializeIpc(registry), disposeIpc(). Main generated/features.generated.ts exports registerFeatures(), returning disposers; it imports these public adapters, feature contracts and createFeature. Window/session registry belongs to A. Bootstrap calls generated registration once before creating windows.

Preload transport exports invoke(channel,inputSchema,outputSchema,value) => Promise<Result<Output>> and subscribe(channel,eventSchema,listener) => idempotent unsubscribe. Generated capabilities.generated.ts exports desktop, with literal named wrappers and channels feature:<id>:v1:command:<method>, feature:<id>:v1:event:<event>. Zero-input methods transport null. onChanged subscribes changed. bridge.ts only exposes generated desktop.

Renderer generated/features.generated.tsx exports FeatureRouter. It discovers metadata at generation time, uses lazy entrypoint components with api prop restricted to that feature, and reads Desktop only through client/desktop.ts. Default feature is lexicographically first; zero features renders an empty shell. Generated shared Desktop derives only from contracts. Generated owners aggregate path is architecture/owners.yaml.

No feature is shipped until generated. The temporary G0 foundation method is removed at integration. Coordinator alone edits package/lock, global configs, shared contracts, generated aggregates and integration documentation. Agents supply executable evidence and disclose incomplete tests; no architectural waivers.

## Scratchpad contract freeze (after G1)

Schemas: src/shared/schemas/scratchpad.ts; commands: shared/contracts/scratchpad/contract.ts. list(null) -> snapshot; create/update -> {revision,entry}; remove -> {revision,id}; changed -> {revision}. Strict schemas and bounded UTF8 text/revision/UUID/collection constraints. No public status command on scratchpad. E/F must not hand-edit shared contracts or generated aggregates.

Main persistence/public.ts exports ResourceHandle<Resource extends string> {read():Promise<string|null>;replace(contents:string):Promise<void>} with a private invariant resource identity; createResourceHandle(dataDirectory,resource) called only by generated composition. Factory derives resources/<feature>/<suffix>.json; no Renderer paths. Scratchpad createFeature({entries:ResourceHandle<'scratchpad.entries'>,publish:(event:string,value:unknown)=>void}) is async and returns {handlers,dispose}; disposal drains queue. Owner handler checks context.isAuthorized() inside serial queue. Result errors use safe known code/message/requestId; Main transport replaces safe messages/IDs. Store state initialization precedes handlers/window. Handle replace faults distinguish before rename versus after rename; after-rename uncertainty faults store unavailable. Owner publishes only after durable acknowledgement.

Renderer api prop is Desktop['scratchpad']; client reads global once, router injects only this namespace. Snapshot and draft stay distinct. subscribe before list, revision watermark, at most one refresh plus dirty flag, focus reconciliation; on CONFLICT preserve draft and require explicit resubmission; uncertain mutation blocks further writes until a successful serialized list. No retry of writes.


## Audit remediation capability and source contracts

The wire contract, persistence format and revision semantics are unchanged. ResourceHandle is Main-private and invariant in its literal resource ID; generated factory inference uses the existing literal calls. A brand prevents interchange and creation through ordinary structural assignment, while a separate bound-source audit rejects widening and delegation before their type identity can be erased. Generated composition passes a literal factory result as the exact feature property; the feature entry passes that property directly to its declared owner exactly once. The owner alone reads/replaces it, may keep a private local method alias, and may use its private identity guard. Structural helpers, retained wiring aliases, wrappers, unrelated consumers, factory exports and cross-feature delegation fail ARCH-OWNER-001. Arbitrary malicious casts, hostile Main code and replacement of trusted checks remain outside this source-code threat model.

Build admission permits the fixed production HTML and process entries, source/declaration roots plus classified runtime dependencies/virtual modules. A new executable location requires an explicit protected classification change. Source/type edges are checked before emit; complete graph/output admission and ASAR byte provenance supplement them. Development optimizer modules require audited dependency provenance. Shared retained data cannot mutate or escape as mutable state; function-local validation collections and immutable declarative schemas/constants remain supported. Every resolved shared edge preserves contract/schema direction and feature ID; feature Desktop types use the literal own namespace directly, including supported import aliases.

## Single-maintainer review workflow

The sole human maintainer reviews architecture changes. AC15 requires local exception validation, without CODEOWNERS, independent approval or hosted merge protection. Doctor performs local and Electron checks without GitHub settings queries. This changes no product adapter, process boundary, shared contract or ownership interface. Exception metadata cannot activate suppressions; active entries continue to fail closed pending an explicit owner-reviewed checker change. See [authorization](hosted-protection.md).
