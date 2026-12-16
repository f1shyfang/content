import gzip
import unittest
from unittest.mock import patch

from extractor import limits
from extractor.addressing import parse_article_address, is_public_address
from extractor.errors import ExtractError
from extractor.extracting import extract_document
from extractor.fetching import _decode_content
from extractor.server import isolated_extract


class Bounds(unittest.TestCase):
    def test_restricted_worker_without_network(self):
        with self.assertRaisesRegex(ExtractError, 'restricted'):
            isolated_extract("https://localhost/")
        with patch.object(limits, "WORK_BUDGET_SECONDS", 0):
            with self.assertRaisesRegex(ExtractError, 'timeout'):
                isolated_extract("https://localhost/")

    def test_rejects_ambiguous_hosts_and_parameters(self):
        for value in ["127.0.0.1", "0x7f.0x1", "user@domain.org", "a.b:443:443",
                      "a.b/%zz", "a.b/?ok=1;access%5ftoken=2", "a.b/?code=123"]:
            with self.subTest(value=value), self.assertRaisesRegex(ExtractError, "restricted"):
                parse_article_address("https://" + value)
        for ip in ["64:ff9b::808:808", "2002:0808:0808::1", "::ffff:8.8.8.8", "100.64.0.1"]:
            self.assertFalse(is_public_address(ip))

    def test_decoded_limits_and_incomplete_stream(self):
        compressed = gzip.compress(b"a" * limits.MAX_DECODED_BYTES)
        self.assertEqual(len(_decode_content(compressed, 'gzip')), limits.MAX_DECODED_BYTES)
        with self.assertRaisesRegex(ExtractError, "limit"):
            _decode_content(gzip.compress(b"a" * (limits.MAX_DECODED_BYTES + 1)), "gzip")
        with self.assertRaisesRegex(ExtractError, "unreadable"):
            _decode_content(compressed[:-5], "gzip")

    def test_exact_limits_and_nested_order(self):
        def article(body):
            return extract_document("<article>" + body + "</article>", final_url="https://example.org/")
        self.assertEqual(len(article("<p>ok</p>" * 300).blocks), 300)
        self.assertEqual(article("<p>" + "🙂" * 24000 + "</p>").blocks[0], "🙂" * 24000)
        with self.assertRaisesRegex(ExtractError, "limit"):
            article("<p>" + "🙂" * 24000 + "x</p>")
        self.assertEqual(list(article("Before<p>During</p>After").blocks), ["Before", "During", "After"])
        with self.assertRaisesRegex(ExtractError, "unreadable"):
            article("<h1>Title only</h1>")
        for wall in ['<form><input type="password"></form>', '<div class="paywall">Continue</div>', '<p>Subscribe to read</p>']:
            with self.assertRaisesRegex(ExtractError, "denied"):
                article("<p>" + "x" * 500 + "</p>" + wall)
