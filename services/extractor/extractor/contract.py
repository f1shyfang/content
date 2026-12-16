"""Wire contract for one extraction result.

Main validates the result again, but the service refuses to emit anything that
does not match the agreed shape.
"""

import re

from . import limits
from .errors import ERROR_CODES, ExtractError
from .addressing import parse_article_address

RESULT_KEYS = (
    "version",
    "finalUrl",
    "title",
    "byline",
    "date",
    "retrievedAt",
    "extractorVersion",
    "coverage",
    "limitations",
    "blocks",
)

COVERAGE_VALUES = ("extracted", "partial")

_RETRIEVED_AT = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")



def error_payload(code):
    """Return the only error shape the service sends."""
    if code not in ERROR_CODES:
        raise ValueError(f"unknown extractor code: {code!r}")
    return {"error": code}


def validate_result(result):
    """Raise ValueError when a result would break the wire contract."""
    if not isinstance(result, dict):
        raise ValueError("result must be an object")
    if set(result) != set(RESULT_KEYS):
        raise ValueError("result keys do not match the contract")
    if type(result["version"]) is not int or result["version"] != limits.RESULT_VERSION:
        raise ValueError("unsupported result version")
    for key in ("finalUrl", "retrievedAt", "extractorVersion", "coverage", "limitations"):
        if not isinstance(result[key], str):
            raise ValueError(f"{key} must be a string")
    for key in ("title", "byline", "date"):
        if result[key] is not None and not isinstance(result[key], str):
            raise ValueError(f"{key} must be a string or null")
    if result["coverage"] not in COVERAGE_VALUES:
        raise ValueError("unsupported coverage value")
    if result["coverage"] == "partial" and not result["limitations"].strip():
        raise ValueError("missing partial coverage reason")
    for key in ("title", "byline", "date"):
        if result[key] and len(result[key].encode("utf-16-le")) // 2 > limits.MAX_METADATA_CHARS:
            raise ValueError("metadata exceeds bound")
    try:
        if parse_article_address(result["finalUrl"]).url != result["finalUrl"]:
            raise ValueError("noncanonical final address")
    except ExtractError:
        raise ValueError("restricted final address") from None
    if not _RETRIEVED_AT.match(result["retrievedAt"]):
        raise ValueError("retrievedAt must be an ISO UTC instant ending in Z")
    if len(result["limitations"]) > limits.MAX_LIMITATIONS_CHARS:
        raise ValueError("limitations exceed the agreed bound")
    blocks = result["blocks"]
    if not isinstance(blocks, list) or not blocks:
        raise ValueError("blocks must be a list")
    if len(blocks) > limits.MAX_BLOCKS:
        raise ValueError("too many blocks")
    for block in blocks:
        if not isinstance(block, str) or not block:
            raise ValueError("blocks must be nonempty strings")
        if block != block.strip():
            raise ValueError("blocks must be trimmed")
    units = len("\n\n".join(blocks).encode("utf-16-le")) // 2
    if units > limits.MAX_TEXT_UNITS:
        raise ValueError("block text exceeds the agreed bound")
    return result
