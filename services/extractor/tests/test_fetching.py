"""Bounded retrieval tests with faked connections and injected DNS."""

from __future__ import annotations

import gzip
import pathlib
import socket
import sys
import time
import unittest

_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from extractor import addressing, fetching, limits
from extractor.errors import (
    BUSY,
    DENIED,
    LIMIT,
    OFFLINE,
    TIMEOUT,
    UNREADABLE,
    UNSUPPORTED,
    ExtractError,
)
from tests.support import ConnectionFactory, FakeResponse, resolver_for, resolver_map

ADDRESS = addressing.parse_article_address("https://example.com/article")
PUBLIC = resolver_for("93.184.216.34")
HTML = b"<html><body><article><p>Body.</p></article></body></html>"


class _NoConnection:
    def __init__(self, error):
        self.error = error
        self.calls = []

    def __call__(self, host, pinned_address, port, timeout):
        self.calls.append((host, pinned_address, port, timeout))
        raise self.error


class _SlowReadResponse(FakeResponse):
    def read(self, amount=-1):
        raise socket.timeout("read timed out")


class FetchDocumentTests(unittest.TestCase):
    def setUp(self):
        self.deadline = time.monotonic() + 5.0

    def fetch(self, factory, *, resolver=PUBLIC, **kwargs):
        return fetching.fetch_document(
            ADDRESS,
            deadline=self.deadline,
            resolver=resolver,
            connection_factory=factory,
            **kwargs,
        )

    def assert_code(self, code, factory, *, resolver=PUBLIC, **kwargs):
        with self.assertRaises(ExtractError) as caught:
            self.fetch(factory, resolver=resolver, **kwargs)
        self.assertEqual(caught.exception.code, code)

    def test_dials_the_validated_address(self):
        factory = ConnectionFactory(
            FakeResponse(200, {"Content-Type": "text/html; charset=utf-8"}, HTML)
        )
        document = self.fetch(factory)
        self.assertEqual(document.final_url, "https://example.com/article")
        self.assertIn("Body.", document.text)
        self.assertEqual(document.media_type, "text/html")
        host, pinned, port, timeout = factory.calls[0]
        self.assertEqual((host, pinned, port), ("example.com", "93.184.216.34", 443))
        self.assertLessEqual(timeout, limits.SOCKET_TIMEOUT_SECONDS)

    def test_request_carries_no_credentials_or_cookies(self):
        factory = ConnectionFactory(
            FakeResponse(200, {"Content-Type": "text/html"}, HTML)
        )
        self.fetch(factory)
        method, target, headers = factory.connections[0].requests[0]
        self.assertEqual(method, "GET")
        self.assertEqual(target, "/article")
        self.assertEqual(sorted(headers), sorted(fetching.REQUEST_HEADERS))
        self.assertEqual(
            [name for name in headers if name.lower() in {"cookie", "authorization"}], []
        )

    def test_closes_every_connection(self):
        factory = ConnectionFactory(
            FakeResponse(200, {"Content-Type": "text/html"}, HTML)
        )
        self.fetch(factory)
        self.assertTrue(factory.connections[0].closed)

    def test_non_public_answer_never_connects(self):
        factory = ConnectionFactory()
        self.assert_code(
            "restricted", factory, resolver=resolver_for("10.0.0.5")
        )
        self.assertEqual(factory.calls, [])

    def test_redirect_to_private_address_is_restricted(self):
        factory = ConnectionFactory(FakeResponse(302, {"Location": "https://private.example/x"}))
        self.assert_code(
            "restricted", factory, resolver=resolver_map({"private.example": "10.9.9.9"})
        )
        self.assertEqual(len(factory.calls), 1)

    def test_redirect_chain_is_limited(self):
        factory = ConnectionFactory(
            FakeResponse(302, {"Location": "/next-1"}),
            FakeResponse(302, {"Location": "/next-2"}),
            FakeResponse(302, {"Location": "/next-3"}),
            FakeResponse(302, {"Location": "/next-4"}),
        )
        self.assert_code("limit", factory)
        self.assertEqual(len(factory.calls), limits.MAX_REDIRECTS + 1)

    def test_redirect_loop_is_limited(self):
        factory = ConnectionFactory(FakeResponse(302, {"Location": "/article"}))
        self.assert_code("limit", factory)
        self.assertEqual(len(factory.calls), 1)

    def test_redirect_without_location_is_unreadable(self):
        factory = ConnectionFactory(FakeResponse(302))
        self.assert_code("unreadable", factory)

    def test_publisher_status_codes(self):
        cases = (
            (403, DENIED),
            (402, DENIED),
            (451, DENIED),
            (429, BUSY),
            (404, UNREADABLE),
            (500, UNREADABLE),
        )
        for status, code in cases:
            with self.subTest(status=status):
                factory = ConnectionFactory(FakeResponse(status, {"Content-Type": "text/html"}))
                self.assert_code(code, factory)

    def test_non_html_media_type_is_unsupported(self):
        factory = ConnectionFactory(
            FakeResponse(200, {"Content-Type": "application/pdf"}, b"%PDF-1.7")
        )
        self.assert_code("unsupported", factory)

    def test_declared_length_over_bound_is_limited(self):
        factory = ConnectionFactory(
            FakeResponse(
                200,
                {
                    "Content-Type": "text/html",
                    "Content-Length": str(limits.MAX_TRANSFERRED_BYTES + 1),
                },
                HTML,
            )
        )
        self.assert_code("limit", factory)

    def test_streamed_body_over_bound_is_limited(self):
        body = b"x" * (limits.MAX_TRANSFERRED_BYTES + 1)
        factory = ConnectionFactory(FakeResponse(200, {"Content-Type": "text/html"}, body))
        self.assert_code("limit", factory)

    def test_gzip_body_is_decoded(self):
        factory = ConnectionFactory(
            FakeResponse(
                200,
                {"Content-Type": "text/html", "Content-Encoding": "gzip"},
                gzip.compress(HTML),
            )
        )
        document = self.fetch(factory)
        self.assertIn("Body.", document.text)

    def test_unsupported_encoding_is_unsupported(self):
        factory = ConnectionFactory(
            FakeResponse(200, {"Content-Type": "text/html", "Content-Encoding": "br"}, HTML)
        )
        self.assert_code("unsupported", factory)

    def test_read_timeout_is_a_timeout(self):
        factory = ConnectionFactory(_SlowReadResponse(200, {"Content-Type": "text/html"}))
        self.assert_code("timeout", factory)

    def test_expired_budget_is_a_timeout(self):
        factory = ConnectionFactory(FakeResponse(200, {"Content-Type": "text/html"}, HTML))
        with self.assertRaises(ExtractError) as caught:
            fetching.fetch_document(
                ADDRESS,
                deadline=time.monotonic() - 1.0,
                resolver=PUBLIC,
                connection_factory=factory,
            )
        self.assertEqual(caught.exception.code, TIMEOUT)
        self.assertEqual(factory.calls, [])

    def test_connect_timeout_and_refusal(self):
        self.assert_code("timeout", _NoConnection(socket.timeout("connect timed out")))
        self.assert_code("offline", _NoConnection(ConnectionRefusedError("refused")))

    def test_unknown_charset_falls_back(self):
        factory = ConnectionFactory(
            FakeResponse(
                200,
                {"Content-Type": "text/html"},
                b"<html><body><article><p>caf\xe9</p></article></body></html>",
            )
        )
        document = self.fetch(factory)
        self.assertIn("café", document.text)

    def test_declared_charset_wins(self):
        factory = ConnectionFactory(
            FakeResponse(
                200,
                {"Content-Type": "text/html; charset=iso-8859-1"},
                b"<html><body><article><p>caf\xe9</p></article></body></html>",
            )
        )
        document = self.fetch(factory)
        self.assertIn("café", document.text)


if __name__ == "__main__":
    unittest.main()
