"""Fixtures shared by the extractor unit tests. Standard library only.

No network access, no TLS material and no secrets are used: connections are
faked and DNS answers are injected.
"""

from __future__ import annotations

import pathlib
import sys

_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))


def build_result(**overrides):
    """Return a valid wire result for adapter tests."""
    result = {
        "version": 1,
        "finalUrl": "https://example.com/article",
        "title": "Example report",
        "byline": None,
        "date": None,
        "retrievedAt": "2026-11-20T10:00:00Z",
        "extractorVersion": "content-extractor/1",
        "coverage": "extracted",
        "limitations": "",
        "blocks": ["First paragraph."],
    }
    result.update(overrides)
    return result


class FakeResponse:
    """Minimal stand-in for http.client.HTTPResponse."""

    def __init__(self, status=200, headers=None, body=b""):
        self.status = status
        self._headers = {key.lower(): value for key, value in (headers or {}).items()}
        self._body = body
        self._offset = 0

    def getheader(self, name, default=None):
        return self._headers.get(name.lower(), default)

    def read(self, amount=-1):
        if self._offset >= len(self._body):
            return b""
        if amount is None or amount < 0:
            size = len(self._body) - self._offset
        else:
            size = min(amount, len(self._body) - self._offset)
        start = self._offset
        self._offset = start + size
        return self._body[start:self._offset]


class FakeConnection:
    """Minimal stand-in for a pinned HTTPS connection."""

    def __init__(self, response):
        self.response = response
        self.requests = []
        self.closed = False

    def request(self, method, target, headers=None):
        self.requests.append((method, target, dict(headers or {})))

    def getresponse(self):
        return self.response

    def close(self):
        self.closed = True


class ConnectionFactory:
    """Hand out queued fake connections and record dial arguments."""

    def __init__(self, *responses):
        self._responses = list(responses)
        self.calls = []
        self.connections = []

    def __call__(self, host, pinned_address, port, timeout):
        self.calls.append((host, pinned_address, port, timeout))
        if not self._responses:
            raise AssertionError("unexpected extra connection")
        connection = FakeConnection(self._responses.pop(0))
        self.connections.append(connection)
        return connection


def resolver_for(*addresses):
    """Return a resolver that answers with the supplied addresses."""
    def resolve(hostname, port):
        return [(2, 1, 6, "", (address, port)) for address in addresses]

    return resolve


def resolver_map(mapping):
    """Return a resolver keyed by hostname with a public default answer."""
    def resolve(hostname, port):
        address = mapping.get(hostname, "93.184.216.34")
        return [(2, 1, 6, "", (address, port))]

    return resolve
