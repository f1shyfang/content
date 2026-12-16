"""Conservative extraction tests over controlled HTML fixtures."""

from __future__ import annotations

import pathlib
import sys
import unittest

_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from extractor import limits
from extractor.errors import DENIED, LIMIT, UNREADABLE, ExtractError
from extractor.extracting import extract_document

ARTICLE = """<!doctype html>
<html><head>
<title>Fallback title</title>
<meta property="og:title" content="Report on participants">
<meta name="author" content="Dana Writer">
<meta property="article:published_time" content="2026-11-01T09:30:00Z">
</head><body>
<nav class="site-nav"><a href="/">Home</a></nav>
<div class="cookie-banner">We use cookies.</div>
<article>
<h1>Report on participants</h1>
<p>41 of 80 participants returned.</p>
<ul><li>First point</li><li>Second point</li></ul>
<blockquote>Quoted &ldquo;punctuation&rdquo; stays.</blockquote>
<p>Hidden text<span hidden>secret</span> and visible.</p>
</article>
<footer>Copyright 2026</footer>
<script>var tracking = 1;</script>
</body></html>"""

MINIMAL = (
    "<html><head><title>Story</title></head><body><article>"
    "<h1>Story</h1><p>Body text.</p></article></body></html>"
)


class ExtractDocumentTests(unittest.TestCase):
    def extract(self, html, final_url="https://example.com/article"):
        return extract_document(html, final_url=final_url)

    def test_unrelated_text_does_not_make_a_title_only_article_usable(self):
        with self.assertRaises(ExtractError) as caught:
            extract_document("<p>Promotion</p><article><h1>Title</h1></article>",
                             final_url="https://example.org/story")
        self.assertEqual(caught.exception.code, UNREADABLE)

    def test_keeps_reading_order_and_reported_metadata(self):
        article = self.extract(ARTICLE)
        self.assertEqual(article.title, "Report on participants")
        self.assertEqual(article.byline, "Dana Writer")
        self.assertEqual(article.date, "2026-11-01")
        self.assertEqual(
            list(article.blocks),
            [
                "Report on participants",
                "41 of 80 participants returned.",
                "First point",
                "Second point",
                "Quoted \u201cpunctuation\u201d stays.",
                "Hidden text and visible.",
            ],
        )

    def test_drops_boilerplate_and_reports_it(self):
        article = self.extract(ARTICLE)
        joined = "\n".join(article.blocks)
        for dropped in ("Home", "We use cookies.", "Copyright 2026", "var tracking"):
            self.assertNotIn(dropped, joined)
        self.assertEqual(article.coverage, "partial")
        self.assertEqual(
            article.limitations,
            "1 embedded media or script element omitted; "
            "2 navigation or footer elements omitted; "
            "1 advertising or boilerplate element omitted; "
            "1 hidden element omitted",
        )

    def test_blocks_are_trimmed(self):
        article = self.extract(ARTICLE)
        for block in article.blocks:
            self.assertEqual(block, block.strip())
            self.assertTrue(block)

    def test_missing_metadata_is_reported_without_partial_coverage(self):
        article = self.extract(MINIMAL)
        self.assertEqual(article.title, "Story")
        self.assertIsNone(article.byline)
        self.assertIsNone(article.date)
        self.assertEqual(article.coverage, "extracted")
        self.assertEqual(
            article.limitations, "reported byline unavailable; reported date unavailable"
        )

    def test_json_ld_supplies_missing_metadata(self):
        article = self.extract(
            '<html><head><script type="application/ld+json">'
            '{"@type":"NewsArticle","headline":"LD headline",'
            '"author":{"name":"LD Author"},"datePublished":"2026-10-05T08:00:00+02:00"}'
            "</script></head><body><article><p>Body.</p></article></body></html>"
        )
        self.assertEqual(article.title, "LD headline")
        self.assertEqual(article.byline, "LD Author")
        self.assertEqual(article.date, "2026-10-05")
        self.assertEqual(article.coverage, "extracted")
        self.assertEqual(article.limitations, "")

    def test_byline_element_is_used_when_no_meta_exists(self):
        article = self.extract(
            '<html><body><article><p>Text body here.</p>'
            '<div class="byline">By A. Writer</div></article></body></html>'
        )
        self.assertEqual(article.byline, "By A. Writer")

    def test_url_valued_byline_is_discarded(self):
        article = self.extract(
            '<html><head><meta name="author" content="https://example.com/author"></head>'
            "<body><article><p>Body.</p></article></body></html>"
        )
        self.assertIsNone(article.byline)

    def test_entities_and_unicode_are_preserved(self):
        article = self.extract(
            "<html><body><article><p>Caf&eacute; &amp; &#8220;quotes&#8221; &mdash; dash</p>"
            "</article></body></html>"
        )
        self.assertEqual(list(article.blocks), ["Café & \u201cquotes\u201d \u2014 dash"])

    def test_whitespace_is_collapsed(self):
        article = self.extract("<html><body><article><p>\n  A   b\tc\n</p></article></body></html>")
        self.assertEqual(list(article.blocks), ["A b c"])

    def test_paywall_title_is_denied(self):
        with self.assertRaises(ExtractError) as caught:
            self.extract(
                "<html><head><title>Subscribe to continue reading</title></head>"
                "<body><article><p>Some text.</p></article></body></html>"
            )
        self.assertEqual(caught.exception.code, DENIED)

    def test_challenge_text_in_short_document_is_denied(self):
        with self.assertRaises(ExtractError) as caught:
            self.extract(
                "<html><body><article><p>Enable JavaScript and cookies to continue.</p>"
                "</article></body></html>"
            )
        self.assertEqual(caught.exception.code, DENIED)

    def test_empty_document_is_unreadable(self):
        with self.assertRaises(ExtractError) as caught:
            self.extract("<html><body><article><p>   </p></article></body></html>")
        self.assertEqual(caught.exception.code, UNREADABLE)

    def test_tables_mark_the_document_partial(self):
        article = self.extract(
            "<html><body><article><p>Intro text.</p>"
            "<table><tr><td>Cell</td></tr></table></article></body></html>"
        )
        self.assertEqual(list(article.blocks), ["Intro text."])
        self.assertEqual(article.coverage, "partial")
        self.assertIn("1 table omitted", article.limitations)

    def test_missing_container_marks_the_document_partial(self):
        article = self.extract("<html><body><p>Loose paragraph.</p></body></html>")
        self.assertEqual(list(article.blocks), ["Loose paragraph."])
        self.assertEqual(article.coverage, "partial")
        self.assertIn("no article container detected", article.limitations)

    def test_block_count_limit_is_enforced(self):
        paragraphs = "".join(f"<p>Paragraph {index}</p>" for index in range(limits.MAX_BLOCKS + 1))
        with self.assertRaises(ExtractError) as caught:
            self.extract(f"<html><body><article>{paragraphs}</article></body></html>")
        self.assertEqual(caught.exception.code, LIMIT)

    def test_text_unit_limit_is_enforced(self):
        paragraph = "x" * 10000
        paragraphs = "".join(f"<p>{paragraph}</p>" for _ in range(5))
        with self.assertRaises(ExtractError) as caught:
            self.extract(f"<html><body><article>{paragraphs}</article></body></html>")
        self.assertEqual(caught.exception.code, LIMIT)

    def test_no_truncation_below_the_limit(self):
        paragraphs = "".join(f"<p>Paragraph {index}</p>" for index in range(limits.MAX_BLOCKS))
        article = self.extract(f"<html><body><article>{paragraphs}</article></body></html>")
        self.assertEqual(len(article.blocks), limits.MAX_BLOCKS)


if __name__ == "__main__":
    unittest.main()
