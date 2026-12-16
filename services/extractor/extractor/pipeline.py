"""One extraction from an address to the agreed result object."""

from __future__ import annotations

import time
from datetime import datetime, timezone

from . import limits
from .addressing import parse_article_address
from .contract import validate_result
from .extracting import extract_document
from .fetching import fetch_document


def extract_article(url, *, fetcher=None, clock=None):
    """Validate, retrieve and extract one public HTTPS article address."""
    address = parse_article_address(url)
    deadline = time.monotonic() + limits.WORK_BUDGET_SECONDS
    document = (fetcher or fetch_document)(address, deadline=deadline)
    article = extract_document(document.text, final_url=document.final_url)
    moment = clock or _utc_now
    result = {
        "version": limits.RESULT_VERSION,
        "finalUrl": document.final_url,
        "title": article.title,
        "byline": article.byline,
        "date": article.date,
        "retrievedAt": _iso_utc(moment()),
        "extractorVersion": limits.EXTRACTOR_VERSION,
        "coverage": article.coverage,
        "limitations": article.limitations,
        "blocks": list(article.blocks),
    }
    validate_result(result)
    return result


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _iso_utc(moment: datetime) -> str:
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


__all__ = ["extract_article"]
