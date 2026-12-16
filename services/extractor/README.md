# Article extractor service (E02 stage A)

Isolated, fixed-purpose HTTP service that turns one public HTTPS article address
into bounded plain text for Content web capture. Python 3 standard library only.
It imports nothing from Electron, Node, Vite or the desktop process roots, keeps
no durable state, and never labels material as captured on its own.

Scope: stage A of [the web capture and research spec](../../docs/e02-web-capture-and-research-spec.md).
Deployment, operator identity, funding and privacy terms remain open release
decisions; this tree is the service implementation, not a deployment.

## Operation

TLS termination, public reachability and any operator authentication belong to
the HTTPS gateway in front of the process. The service:

- binds a loopback address only (`python3 -m extractor --host 127.0.0.1 --port 8787`);
- accepts a request only from a loopback peer that sent `X-Forwarded-Proto: https`;
- uses `X-Forwarded-For` (first entry, as set by the gateway) as the rate-limit key.

Run from this directory on Linux with Python 3.10+ and `python3 -B -m extractor`.
The forwarded headers are assertions from the gateway. Any process sharing
loopback could forge them. Run the gateway and extractor in a dedicated
network namespace with no other workloads. Strip incoming forwarding headers,
set them from the TLS connection, cap requests and connection counts, and
disable gateway URL, body and header logging, caching and tracing. The desktop
sends no service credentials. Apply public admission and rate limits at the
gateway as well as in this process.

Run as an unprivileged user with a read-only service tree, no mounted secrets,
no cloud identity and no access to other services. Set an independent outbound
firewall to default deny, allow DNS only to the designated resolver and TCP
443 only to public unicast destinations. Exclude infrastructure and metadata
ranges, internal routes, translation tunnels and the service's own addresses
for both IP families. Verify these rules in the target environment before
enabling the desktop endpoint. Each extraction runs in a disposable worker
with a clean environment, a 256 MiB address-space limit and a 20 second parent
deadline. Process limits alone cannot enforce network isolation.

## Contract

`POST /extract` with `{"url": "https://publisher.example.org/article"}` and
`Content-Type: application/json`. Exactly one key, one string.

Success (`200`) returns:

```json
{
  "version": 1,
  "finalUrl": "https://publisher.example.org/article",
  "title": "Reported title",
  "byline": null,
  "date": null,
  "retrievedAt": "2026-11-20T10:00:00Z",
  "extractorVersion": "content-extractor/1",
  "coverage": "extracted",
  "limitations": "",
  "blocks": ["First paragraph.", "Second paragraph."]
}
```

Failure returns `{"error": "<code>"}` with one of `restricted`, `denied`,
`unsupported`, `unreadable`, `limit`, `timeout`, `busy`, `offline`. Codes:

| Code | Meaning |
| --- | --- |
| `restricted` | Address fails policy: not HTTPS, credentials, literal IP, non-default port, private or reserved host, secret-bearing query parameter, unresolved mixed DNS answer |
| `denied` | Publisher refused the request or the page is a login, consent, paywall or challenge page |
| `unsupported` | Not HTML (for example a PDF) or an unsupported content encoding |
| `unreadable` | Transport, TLS, encoding or parse failure, or no usable article text |
| `limit` | Size, redirect, block or text bound exceeded; nothing is truncated |
| `timeout` | The 20 second work budget or a socket deadline expired |
| `busy` | Rate limited or concurrency saturated |
| `offline` | The publisher could not be resolved or connected to |

HTTP statuses are 200 success, 400 bad request, 403 gateway header
or peer refused, 404 unknown path, 405 other method, 413 request too large,
415 wrong content type, 422 publisher-side failure, 429 busy, 504 timeout.

## Retrieval policy

- Public HTTPS only, default port, at most 2,000 characters, fragments removed,
  path case and query order preserved.
- Every connection resolves the host, requires all answers to be public unicast
  addresses, and dials the validated address while TLS still verifies the
  hostname. Each redirect (at most three) is re-validated the same way.
- No scripts run, no linked resource is fetched, no form is submitted, no cookie,
  session or credential is sent, and no access control is bypassed.
- At most 4 concurrent extractions, 10 burst / 30 per minute per gateway client,
  a 20 second budget, 2 MiB transferred and 2 MiB decoded, 300 blocks and 48,000
  UTF-16 code units.
- Navigation, footers, advertising, forms, hidden elements, embedded media,
  scripts and tables are dropped; decorations are reported in `limitations`
  instead of being silently discarded. `coverage` is `partial` whenever content
  may be missing, never as a promise of a complete page.
- Logs contain an opaque request id, the outcome code and a duration. Request
  addresses, page text and headers are never logged or retained.

## Tests

```
cd services/extractor
python3 -B -m unittest discover
```

Fixtures use injected DNS answers and faked connections: no network access, no
TLS material and no secrets are needed. Coverage spans address policy, public
address checks, redirect and size bounds, encoding, conservative extraction,
wire-contract validation, gateway admission, rate and concurrency limits, safe
error mapping and log hygiene. These unit fixtures do not establish live
publisher behavior; that remains an E02 acceptance step.
