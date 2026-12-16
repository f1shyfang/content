"""Address policy and public-DNS pinning tests."""

from __future__ import annotations

import pathlib
import socket
import sys
import unittest

_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from extractor import addressing, limits
from extractor.errors import OFFLINE, RESTRICTED, ExtractError
from tests.support import resolver_for


class ParseArticleAddressTests(unittest.TestCase):
    def test_normalises_host_and_strips_fragment(self):
        address = addressing.parse_article_address(
            "  https://Example.COM/Path/Article?b=2&a=1#section  "
        )
        self.assertEqual(address.url, "https://example.com/Path/Article?b=2&a=1")
        self.assertEqual(address.hostname, "example.com")
        self.assertEqual(address.port, limits.DEFAULT_PORT)
        self.assertEqual(address.target, "/Path/Article?b=2&a=1")

    def test_preserves_path_case_and_query_order(self):
        address = addressing.parse_article_address("https://example.com/A/b?z=1&a=2&a=3")
        self.assertEqual(address.url, "https://example.com/A/b?z=1&a=2&a=3")

    def test_default_port_is_dropped_and_missing_path_becomes_root(self):
        self.assertEqual(
            addressing.parse_article_address("https://example.com:443").url,
            "https://example.com/",
        )

    def test_rejects_private_and_reserved_addresses(self):
        for candidate in (
            "http://example.com/article",
            "https://user:secret@example.com/article",
            "https://example.com:8443/article",
            "https://127.0.0.1/article",
            "https://[::1]/article",
            "https://localhost/article",
            "https://intranet/article",
            "https://example.local/article",
            "https://10.0.0.7/article",
            "ftp://example.com/article",
        ):
            with self.subTest(candidate=candidate):
                with self.assertRaises(ExtractError) as caught:
                    addressing.parse_article_address(candidate)
                self.assertEqual(caught.exception.code, RESTRICTED)

    def test_rejects_secret_bearing_parameters(self):
        for query in (
            "token=abc",
            "X-Amz-Signature=abc",
            "x-amz-credential=abc",
            "access_token=abc",
            "expires=1700000000",
            "session_id=abc",
            "name=ok&api_key=abc",
        ):
            with self.subTest(query=query):
                with self.assertRaises(ExtractError) as caught:
                    addressing.parse_article_address(f"https://example.com/a?{query}")
                self.assertEqual(caught.exception.code, RESTRICTED)

    def test_keeps_ordinary_query_parameters(self):
        address = addressing.parse_article_address("https://example.com/a?id=7&page=2")
        self.assertEqual(address.query, "id=7&page=2")

    def test_rejects_malformed_input(self):
        for candidate in (None, 7, b"https://example.com/a", "", "   ", "https://"):
            with self.subTest(candidate=candidate):
                with self.assertRaises(ExtractError) as caught:
                    addressing.parse_article_address(candidate)
                self.assertEqual(caught.exception.code, RESTRICTED)

    def test_rejects_oversized_address(self):
        candidate = "https://example.com/" + ("a" * limits.MAX_URL_CHARS)
        with self.assertRaises(ExtractError) as caught:
            addressing.parse_article_address(candidate)
        self.assertEqual(caught.exception.code, RESTRICTED)

    def test_rejects_control_characters(self):
        with self.assertRaises(ExtractError) as caught:
            addressing.parse_article_address("https://example.com/a\nb")
        self.assertEqual(caught.exception.code, RESTRICTED)


class PublicAddressTests(unittest.TestCase):
    def test_public_unicast_is_admitted(self):
        for candidate in ("93.184.216.34", "8.8.8.8", "2606:4700::1111"):
            with self.subTest(candidate=candidate):
                self.assertTrue(addressing.is_public_address(candidate))

    def test_non_public_ranges_are_refused(self):
        for candidate in (
            "0.0.0.0",
            "10.1.2.3",
            "100.64.0.1",
            "127.0.0.1",
            "169.254.169.254",
            "172.16.5.4",
            "192.168.1.1",
            "192.0.2.9",
            "198.51.100.4",
            "203.0.113.4",
            "224.0.0.1",
            "240.0.0.1",
            "::1",
            "::",
            "fc00::1",
            "fe80::1",
            "ff02::1",
            "::ffff:10.0.0.1",
            "2001:db8::1",
            "not-an-address",
        ):
            with self.subTest(candidate=candidate):
                self.assertFalse(addressing.is_public_address(candidate))


class ResolvePublicAddressesTests(unittest.TestCase):
    def test_returns_validated_addresses(self):
        addresses = addressing.resolve_public_addresses(
            "example.com", resolver=resolver_for("93.184.216.34", "93.184.216.35")
        )
        self.assertEqual(addresses, ("93.184.216.34", "93.184.216.35"))

    def test_mixed_answers_are_refused(self):
        with self.assertRaises(ExtractError) as caught:
            addressing.resolve_public_addresses(
                "example.com", resolver=resolver_for("93.184.216.34", "10.0.0.5")
            )
        self.assertEqual(caught.exception.code, RESTRICTED)

    def test_empty_answers_report_offline(self):
        with self.assertRaises(ExtractError) as caught:
            addressing.resolve_public_addresses("example.com", resolver=resolver_for())
        self.assertEqual(caught.exception.code, OFFLINE)

    def test_resolver_failure_reports_offline(self):
        def failing(hostname, port):
            raise socket.gaierror("name resolution failed")

        with self.assertRaises(ExtractError) as caught:
            addressing.resolve_public_addresses("example.com", resolver=failing)
        self.assertEqual(caught.exception.code, OFFLINE)


if __name__ == "__main__":
    unittest.main()
