"""Conservative HTML article extraction.

The extractor keeps reading-order block text and reported metadata. It removes
embedded, navigational and advertising markup, records every removal it made,
and never summarizes, rewrites or silently truncates the publisher's words.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from datetime import date
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser

from . import limits
from .errors import DENIED, LIMIT, UNREADABLE, ExtractError

_WHITESPACE = re.compile(r"[ \t\r\n\f\v]+")
_PRE_WHITESPACE = re.compile(r"[ \t\f\v]+")
_MULTI_NEWLINE = re.compile(r"\n{3,}")
_TOKEN_SPLIT = re.compile(r"[^a-z0-9]+")
_URL_LIKE = re.compile(r"^[a-z][a-z0-9+.-]*://", re.IGNORECASE)
_ISO_DATE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})")



_BLOCK_TAGS = frozenset(
    {
        "article",
        "blockquote",
        "caption",
        "dd",
        "div",
        "dt",
        "figcaption",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "li",
        "main",
        "p",
        "pre",
        "section",
        "summary",
    }
)

_VOID_TAGS = frozenset(
    {
        "area",
        "base",
        "br",
        "col",
        "embed",
        "hr",
        "img",
        "input",
        "link",
        "meta",
        "param",
        "source",
        "track",
        "wbr",
    }
)

_STRUCTURE_TAGS = frozenset({"aside", "dialog", "fieldset", "footer", "form", "menu", "nav"})

_EMBEDDED_TAGS = frozenset(
    {
        "button",
        "canvas",
        "colgroup",
        "embed",
        "frame",
        "frameset",
        "iframe",
        "map",
        "marquee",
        "math",
        "noscript",
        "object",
        "optgroup",
        "option",
        "picture",
        "script",
        "select",
        "style",
        "svg",
        "template",
        "textarea",
        "track",
        "video",
    }
)

_SUPPRESSED_ROLES = frozenset(
    {
        "alert",
        "alertdialog",
        "banner",
        "complementary",
        "contentinfo",
        "dialog",
        "menu",
        "menubar",
        "navigation",
        "search",
        "toolbar",
    }
)

_STRONG_BOILERPLATE_TOKENS = frozenset(
    {
        "ad",
        "ads",
        "advert",
        "adverts",
        "advertisement",
        "advertising",
        "breadcrumb",
        "breadcrumbs",
        "consent",
        "cookie",
        "cookies",
        "gdpr",
        "masthead",
        "modal",
        "newsletter",
        "overlay",
        "paywall",
        "popup",
        "promo",
        "promos",
        "promotion",
        "recirc",
        "regwall",
        "related",
        "share",
        "sharing",
        "sidebar",
        "skiplink",
        "social",
        "sponsor",
        "sponsored",
        "subscribe",
        "subscription",
        "toolbar",
    }
)

_WEAK_BOILERPLATE_TOKENS = frozenset(
    {
        "banner",
        "comments",
        "footer",
        "header",
        "login",
        "menu",
        "nav",
        "navbar",
        "navigation",
        "search",
        "searchbar",
        "signin",
        "signup",
    }
)

_BYLINE_TOKENS = frozenset(
    {"author", "authors", "byline", "contributor", "contributors", "writer", "writers"}
)

_META_KEYS = {
    "og:title": "og_title",
    "twitter:title": "twitter_title",
    "author": "author",
    "article:author": "article_author",
    "article:published_time": "published_date",
    "og:article:published_time": "published_date",
    "date": "published_date",
    "datepublished": "published_date",
    "dc.date": "published_date",
    "dc.date.issued": "published_date",
    "publication_date": "published_date",
    "publish-date": "published_date",
    "publish_date": "published_date",
    "pubdate": "published_date",
}

_DENIAL_MARKERS = (
    "access denied",
    "page not found",
    "404 not found",
    "service unavailable",
    "please sign in",
    "please log in",
    "sign in to read",
    "accept cookies to continue",
    "already a subscriber",
    "are you a robot",
    "before you continue",
    "captcha",
    "checking your browser",
    "consent to the use of cookies",
    "create a free account",
    "enable javascript",
    "forbidden",
    "log in to continue",
    "login to continue",
    "manage your privacy choices",
    "not available in your region",
    "register to continue",
    "sign in to continue",
    "subscribe to continue",
    "subscribe to read",
    "this content is for subscribers",
    "to continue reading",
    "verify you are human",
    "we value your privacy",
    "you have reached your limit",
)

_COUNTER_LABELS = (
    ("embedded", "embedded media or script element"),
    ("structure", "navigation or footer element"),
    ("boilerplate", "advertising or boilerplate element"),
    ("hidden", "hidden element"),
    ("table", "table"),
)

_METADATA_LABELS = (("title", "reported title"), ("byline", "reported byline"), ("date", "reported date"))


@dataclass(frozen=True)
class Article:
    """One extracted article."""

    title: str | None
    byline: str | None
    date: str | None
    coverage: str
    limitations: str
    blocks: tuple[str, ...]


@dataclass
class _Element:
    tag: str
    suppresses: bool = False
    container: bool = False
    block: dict | None = None
    text_target: list | None = None


def extract_document(html: str, *, final_url: str) -> Article:
    """Extract one article from already-decoded HTML."""
    parser = _ArticleParser()
    try:
        parser.feed(html)
        parser.close()
        parser.finish()
    except ExtractError:
        raise
    except Exception:
        raise ExtractError(UNREADABLE) from None

    page_title = _clean_text("".join(parser.title_parts), limits.MAX_METADATA_CHARS)
    for candidate in (page_title, parser.first_h1):
        if candidate and _has_denial_marker(candidate):
            raise ExtractError(DENIED)

    container_blocks = [text for text, in_container in parser.blocks if in_container]
    container_found = bool(container_blocks)
    selected = container_blocks or [text for text, _ in parser.blocks]
    if not selected:
        raise ExtractError(UNREADABLE)
    if len(selected) > limits.MAX_BLOCKS:
        raise ExtractError(LIMIT)

    body_text = "\n\n".join(selected)
    units = _text_units(body_text)
    if units > limits.MAX_TEXT_UNITS:
        raise ExtractError(LIMIT)
    if _has_denial_marker(body_text):
        raise ExtractError(DENIED)

    if container_found not in parser.body_locations or (len(selected) == 1 and _URL_LIKE.match(selected[0])):
        raise ExtractError(UNREADABLE)
    metadata = _collect_metadata(parser, page_title)
    coverage, limitations = _describe(parser, container_found, metadata)
    return Article(
        title=metadata["title"],
        byline=metadata["byline"],
        date=metadata["date"],
        coverage=coverage,
        limitations=limitations,
        blocks=tuple(selected),
    )


class _ArticleParser(HTMLParser):
    def __init__(self) -> None:
        self.body_locations: set[bool] = set()
        super().__init__(convert_charrefs=True)
        self.stack: list[_Element] = []
        self.suppressed = 0
        self.container_depth = 0
        self.blocks: list[tuple[str, bool]] = []
        self.open_blocks: list[dict] = []
        self.implicit: list[str] = []
        self.counters = {
            "structure": 0,
            "boilerplate": 0,
            "hidden": 0,
            "table": 0,
            "embedded": 0,
            "container_omitted": 0,
        }
        self.title_parts: list[str] = []
        self.ld_parts: list[list[str]] = []
        self.first_h1: str | None = None
        self.byline_parts: list[str] = []
        self.time_values: list[str] = []
        self.meta: dict[str, str] = {}
        self._title_depth = 0
        self._ld_target: list[str] | None = None
        self._byline_open = 0

    # -- tag handling ----------------------------------------------------

    def handle_starttag(self, tag, attrs):
        name = tag.lower()
        attributes = {key.lower(): (value or "") for key, value in attrs}
        if name == "input" and attributes.get("type", "").lower() == "password":
            raise ExtractError(DENIED)
        if _tokens(attributes) & {"paywall", "captcha", "challenge", "consentwall"}:
            raise ExtractError(DENIED)
        self._read_metadata(name, attributes)

        if name == "title":
            self.stack.append(_Element(name))
            self._title_depth += 1
            return

        if name == "script" and attributes.get("type", "").strip().lower() == "application/ld+json":
            target: list[str] = []
            self.ld_parts.append(target)
            element = _Element(name, suppresses=True, text_target=target)
            self.stack.append(element)
            self.suppressed += 1
            self._ld_target = target
            return

        if name in _VOID_TAGS:
            if name == "br" and self.suppressed == 0:
                self._append_text("\n")
            return

        in_container = self.container_depth > 0
        suppresses = False
        if self.suppressed == 0:
            reason = self._suppression_reason(name, attributes, in_container)
            if reason is not None:
                self.counters[reason] += 1
                if in_container:
                    self.counters["container_omitted"] += 1
                suppresses = True

        container = name in ("article", "main") or attributes.get("role", "").strip().lower() == "main"
        element = _Element(name, suppresses=suppresses, container=container and not suppresses)
        if suppresses:
            self.suppressed += 1
        if element.container:
            self.container_depth += 1

        if self.suppressed == 0 and name in _BLOCK_TAGS:
            if self.open_blocks:
                parent = self.open_blocks[-1]
                self._emit_block(parent)
                parent["parts"] = []
            self._flush_implicit()
            block = {"tag": name, "parts": [], "pre": name == "pre", "container": self.container_depth > 0}
            element.block = block
            self.open_blocks.append(block)

        tokens = _tokens(attributes)
        itemprop = attributes.get("itemprop", "").strip().lower()
        if self.suppressed == 0 and self._byline_open == 0 and (tokens & _BYLINE_TOKENS or itemprop == "author"):
            element.text_target = self.byline_parts
            self._byline_open += 1

        self.stack.append(element)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)

    def handle_endtag(self, tag):
        name = tag.lower()
        for position in range(len(self.stack) - 1, -1, -1):
            if self.stack[position].tag == name:
                while len(self.stack) > position:
                    self._close(self.stack.pop())
                return

    def handle_data(self, data):
        if self._ld_target is not None:
            self._ld_target.append(data)
            return
        if self._title_depth:
            self.title_parts.append(data)
            return
        if self.suppressed:
            return
        if self._byline_open:
            self.byline_parts.append(data)
        self._append_text(data)

    def finish(self) -> None:
        while self.stack:
            self._close(self.stack.pop())
        self._flush_implicit()

    # -- internals -------------------------------------------------------

    def _append_text(self, data: str) -> None:
        if self.suppressed:
            return
        if self.open_blocks:
            self.open_blocks[-1]["parts"].append(data)
        else:
            self.implicit.append(data)

    def _close(self, element: _Element) -> None:
        if element.tag == "title":
            self._title_depth = max(0, self._title_depth - 1)
        if element.text_target is not None:
            if element.text_target is self._ld_target:
                self._ld_target = None
            if element.text_target is self.byline_parts:
                self._byline_open = max(0, self._byline_open - 1)
        if element.suppresses:
            self.suppressed = max(0, self.suppressed - 1)
        if element.container:
            self.container_depth = max(0, self.container_depth - 1)
        if element.block is not None:
            if self.open_blocks and self.open_blocks[-1] is element.block:
                self.open_blocks.pop()
            self._emit_block(element.block)

    def _emit_block(self, block: dict) -> None:
        text = _render_block(block)
        if not text:
            return
        if block["tag"] == "h1" and self.first_h1 is None:
            self.first_h1 = text
        if block["tag"] not in {"h1", "h2", "h3", "h4", "h5", "h6"}:
            self.body_locations.add(bool(block["container"]))
        self.blocks.append((text, block["container"]))

    def _flush_implicit(self) -> None:
        if not self.implicit:
            return
        text = _render_block({"parts": self.implicit, "pre": False})
        self.implicit = []
        if text:
            self.blocks.append((text, False))

    def _suppression_reason(self, name, attributes, in_container):
        if "hidden" in attributes:
            return "hidden"
        if attributes.get("aria-hidden", "").strip().lower() == "true":
            return "hidden"
        style = attributes.get("style", "").replace(" ", "").lower()
        if "display:none" in style or "visibility:hidden" in style:
            return "hidden"
        if name == "table":
            return "table"
        if name in _STRUCTURE_TAGS:
            return "structure"
        if name == "header" and not in_container:
            return "structure"
        if name in _EMBEDDED_TAGS:
            return "embedded"
        if attributes.get("role", "").strip().lower() in _SUPPRESSED_ROLES:
            return "structure"
        tokens = _tokens(attributes)
        if tokens & _STRONG_BOILERPLATE_TOKENS:
            return "boilerplate"
        if not in_container and tokens & _WEAK_BOILERPLATE_TOKENS:
            return "boilerplate"
        return None

    def _read_metadata(self, name, attributes) -> None:
        if name == "meta":
            key = (
                attributes.get("property") or attributes.get("name") or attributes.get("itemprop") or ""
            ).strip().lower()
            content = attributes.get("content")
            field_name = _META_KEYS.get(key)
            if field_name and content is not None:
                self._remember(field_name, content)
            return
        if name == "time" and attributes.get("datetime"):
            self.time_values.append(attributes["datetime"])
        itemprop = attributes.get("itemprop", "").strip().lower()
        if itemprop == "datepublished":
            value = attributes.get("content") or attributes.get("datetime")
            if value:
                self._remember("published_date", value)
        elif itemprop == "author" and attributes.get("content"):
            self._remember("author", attributes["content"])

    def _remember(self, field_name: str, value: str) -> None:
        if field_name in self.meta:
            return
        text = _clean_text(value, limits.MAX_METADATA_CHARS)
        if text:
            self.meta[field_name] = text


def _tokens(attributes) -> set[str]:
    raw = " ".join(filter(None, (attributes.get("class", ""), attributes.get("id", ""))))
    return {token for token in _TOKEN_SPLIT.split(raw.lower()) if token}


def _render_block(block: dict) -> str:
    raw = "".join(block["parts"]).replace("\xa0", " ")
    if block["pre"]:
        text = _PRE_WHITESPACE.sub(" ", raw)
        text = _MULTI_NEWLINE.sub("\n\n", text)
    else:
        text = _WHITESPACE.sub(" ", raw)
    return text.strip()


def _clean_text(value, limit: int):
    if not value:
        return None
    text = _WHITESPACE.sub(" ", str(value).replace("\xa0", " ")).strip()
    if not text:
        return None
    if _text_units(text) > limit:
        raise ExtractError(LIMIT)
    return text


def _text_units(text: str) -> int:
    return len(text.encode("utf-16-le")) // 2


def _has_denial_marker(text: str) -> bool:
    lowered = _WHITESPACE.sub(" ", text).lower()
    return any(marker in lowered for marker in _DENIAL_MARKERS)


def _collect_metadata(parser: _ArticleParser, page_title) -> dict:
    ld = _json_ld_metadata(parser.ld_parts)
    title = (
        parser.meta.get("og_title")
        or parser.meta.get("twitter_title")
        or parser.first_h1
        or page_title
        or ld.get("title")
    )
    byline = (
        parser.meta.get("author")
        or parser.meta.get("article_author")
        or _clean_text("".join(parser.byline_parts), limits.MAX_METADATA_CHARS)
        or ld.get("byline")
    )
    if byline and _URL_LIKE.match(byline):
        byline = None
    reported_date = None
    for candidate in [parser.meta.get("published_date"), ld.get("date"), *parser.time_values]:
        normalised = _normalise_date(candidate)
        if normalised:
            reported_date = normalised
            break
    return {
        "title": _clean_text(title, limits.MAX_METADATA_CHARS),
        "byline": _clean_text(byline, limits.MAX_METADATA_CHARS),
        "date": reported_date,
    }


def _json_ld_metadata(parts) -> dict:
    found: dict[str, str] = {}
    for raw in parts:
        text = "".join(raw).strip()
        if not text or len(text) > limits.MAX_JSON_LD_CHARS:
            continue
        try:
            data = json.loads(text)
        except (ValueError, RecursionError):
            continue
        for node in _json_ld_nodes(data):
            if "title" not in found:
                headline = node.get("headline") or node.get("name")
                if isinstance(headline, str):
                    candidate = _clean_text(headline, limits.MAX_METADATA_CHARS)
                    if candidate:
                        found["title"] = candidate
            if "byline" not in found:
                author = _json_ld_author(node.get("author"))
                if author:
                    found["byline"] = author
            if "date" not in found:
                published = node.get("datePublished") or node.get("dateCreated")
                normalised = _normalise_date(published)
                if normalised:
                    found["date"] = normalised
    return found


def _json_ld_nodes(data):
    if isinstance(data, dict):
        graph = data.get("@graph")
        if isinstance(graph, list):
            for entry in graph:
                if isinstance(entry, dict):
                    yield entry
        yield data
    elif isinstance(data, list):
        for entry in data:
            if isinstance(entry, dict):
                yield entry


def _json_ld_author(value):
    if isinstance(value, str):
        return _clean_text(value, limits.MAX_METADATA_CHARS)
    if isinstance(value, dict):
        return _clean_text(value.get("name"), limits.MAX_METADATA_CHARS)
    if isinstance(value, list):
        for entry in value:
            author = _json_ld_author(entry)
            if author:
                return author
    return None


def _normalise_date(value):
    if not isinstance(value, str):
        return None
    text = _WHITESPACE.sub(" ", value).strip()
    if not text:
        return None
    iso = _ISO_DATE.match(text)
    if iso:
        try:
            return date(int(iso.group(1)), int(iso.group(2)), int(iso.group(3))).isoformat()
        except ValueError:
            return None
    try:
        parsed = parsedate_to_datetime(text)
    except (TypeError, ValueError):
        return None
    if parsed is None:
        return None
    return parsed.date().isoformat()


def _describe(parser: _ArticleParser, container_found: bool, metadata: dict):
    reasons: list[str] = []
    partial = False
    if not container_found:
        reasons.append("no article container detected")
        partial = True
    if parser.counters["container_omitted"] or parser.counters["table"]:
        partial = True
    for key, label in _COUNTER_LABELS:
        count = parser.counters[key]
        if count:
            suffix = "" if count == 1 else "s"
            reasons.append(f"{count} {label}{suffix} omitted")
    for key, label in _METADATA_LABELS:
        if not metadata[key]:
            reasons.append(f"{label} unavailable")
    limitations = "; ".join(reasons)[: limits.MAX_LIMITATIONS_CHARS].strip()
    return ("partial" if partial else "extracted"), limitations
