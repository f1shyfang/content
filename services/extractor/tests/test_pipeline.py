"""End-to-end pipeline and wire-contract tests."""

from __future__ import annotations

import pathlib
import sys
import unittest
from datetime import datetime, timezone

_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from extractor import contract, limits
from extractor.errors import OFFLINE, RESTRICTED, ExtractError
from extractor.fetching import FetchedDocument
from extractor.pipeline import extract_article

ARTICLE = (
    '<html><head><meta name="author" content="Dana Writer">'
    '<meta property="article:published_time" content="2026-11-01"></head>'
    "<body><article><h1>Report on participants</h1>"
    "<p>41 of 80 participants returned.</p></article></body></html>"
)

FIXED_CLOCK = datetime(2026, 11, 20, 10, 0, tzinfo=timezone.utc)


def _document(text=ARTICLE, final_url="https://example.com/final"):
    return FetchedDocument(final_url=final_url, text=text, media_type="text/html")


class ExtractArticleTests(unittest.TestCase):
    def test_returns_the_agreed_result_shape(self):
        result = extract_article(
            "https://example.com/article",
            fetcher=lambda address, *, deadline: _document(),
            clock=lambda: FIXED_CLOCK,
        )
        self.assertEqual(set(result), set(contract.RESULT_KEYS))
        self.assertEqual(result["version"], limits.RESULT_VERSION)
        self.assertEqual(result["finalUrl"], "https://example.com/final")
        self.assertEqual(result["title"], "Report on participants")
        self.assertEqual(result["byline"], "Dana Writer")
        self.assertEqual(result["date"], "2026-11-01")
        self.assertEqual(result["retrievedAt"], "2026-11-20T10:00:00Z")
        self.assertEqual(result["extractorVersion"], limits.EXTRACTOR_VERSION)
        self.assertEqual(result["coverage"], "extracted")
        self.assertEqual(result["limitations"], "")
        self.assertEqual(
            result["blocks"], ["Report on participants", "41 of 80 participants returned."]
        )
        contract.validate_result(result)

    def test_restricted_address_never_fetches(self):
        def fetcher(address, *, deadline):
            raise AssertionError("the fetcher must not run for a rejected address")

        with self.assertRaises(ExtractError) as caught:
            extract_article("http://example.com/article", fetcher=fetcher)
        self.assertEqual(caught.exception.code, RESTRICTED)

    def test_fetch_failures_propagate(self):
        def fetcher(address, *, deadline):
            raise ExtractError(OFFLINE)

        with self.assertRaises(ExtractError) as caught:
            extract_article("https://example.com/article", fetcher=fetcher)
        self.assertEqual(caught.exception.code, OFFLINE)


class ValidateResultTests(unittest.TestCase):
    def _valid(self, **overrides):
        result = {
            "version": 1,
            "finalUrl": "https://example.com/a",
            "title": "Title",
            "byline": None,
            "date": None,
            "retrievedAt": "2026-11-20T10:00:00Z",
            "extractorVersion": "content-extractor/1",
            "coverage": "extracted",
            "limitations": "",
            "blocks": ["A block."],
        }
        result.update(overrides)
        return result

    def test_accepts_a_valid_result(self):
        contract.validate_result(self._valid())

    def test_rejects_broken_shapes(self):
        cases = (
            self._valid(version=2),
            self._valid(version=True),
            self._valid(finalUrl="https://localhost/"),
            self._valid(coverage="partial"),
            self._valid(blocks=[]),
            self._valid(title="🙂" * 251),
            self._valid(finalUrl="http://example.com/a"),
            self._valid(retrievedAt="2026-11-20T10:00:00+00:00"),
            self._valid(coverage="complete"),
            self._valid(blocks=[" padded "]),
            self._valid(blocks=[""]),
            self._valid(blocks="one block"),
            self._valid(title=7),
        )
        for case in cases:
            with self.subTest(case=case):
                with self.assertRaises(ValueError):
                    contract.validate_result(case)

    def test_rejects_extra_and_missing_keys(self):
        extra = self._valid()
        extra["html"] = "<html></html>"
        with self.assertRaises(ValueError):
            contract.validate_result(extra)
        missing = self._valid()
        del missing["retrievedAt"]
        with self.assertRaises(ValueError):
            contract.validate_result(missing)


if __name__ == "__main__":
    unittest.main()
