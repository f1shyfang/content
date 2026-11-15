# AC12 amendment — approved 2026-11-15

Status: APPROVED by the user in this Codex chat on 2026-11-15. The authoritative handoff section 4.3 and AC12 negative assertion now incorporate the narrow amendment below. Fresh production, canonical-boundary, full E2E and packaged-foundation verification pass; see [retained results](evidence/ac12-approval/summary.json).

Reason: Astra AUD AC12 determination B independently observed Electron 45.3.2 / Chromium 156 canonicalizing custom standard-scheme ports, credentials and dot segments before the request/frame hooks. Node's parser and browser entry points differ. The original raw-spelling requirement cannot be established from discarded information. Full audit: [section D](astra-independent-audit.md).

Approved replacement for AC12's negative assertion:

> At the first application-observable boundary, require the canonical application authority and exact allowed document/asset mapping. Reject credentials, ports, malformed encoding and prohibited path components whenever observable. If the platform irreversibly canonicalizes a raw spelling before that boundary, the spelling may resolve only to the same allowlisted packaged resource and must not change sender/session/frame/grant authorization or expose any other resource. Test and record these equivalence classes separately from forbidden-resource and forbidden-principal tests. Traversal to nonassets, encoded separators, malformed encoding, wrong hosts, userData paths, unknown assets, unauthorized navigation/new windows, network, permission and download attempts remain denied.

The same qualification applies to section 4.3's URL checks; its strict raw parser remains required whenever original syntax is observable. No other criterion changes.

This proves canonical resource confinement and independent IPC principal authorization on the tested platform. It does not prove rejection of the original spelling after Chromium discarded it, feature-level Renderer confidentiality, absence of all future canonicalization equivalences, or other-platform support. A registered window reloading the identical canonical packaged document retains only its existing grant; an unregistered window at that canonical URL remains forbidden.

The foundation assertion now checks byte-identical canonical document/JS/CSS resources separately from forbidden requests. The independent real Electron regression suite covers browser URL construction/navigation, Main fetch, observed request hooks, equivalent-resource bytes, wrong-host/nonasset controls and an unregistered window with the actual production Preload. Raw predicate negatives, CSP, network denial, exact asset allowlist and sender/session/frame/grant checks remain required. Historical failures under the original wording remain in docs/evidence/remediation; new verification is recorded separately in docs/evidence/ac12-approval.

Approval record: the user explicitly instructed, “Go with option 1. I approve the narrow AC12 amendment—update the docs and test, then rerun verification.” This authorizes only the amendment and local implementation/verification. It does not establish independent hosted review or authorize AC15 administrative changes.
