"""Bounded HTTPS retrieval with public-address pinning.

Scripts never run, linked resources are never fetched, forms are never
submitted, and each connection goes to an address validated in this process
while TLS still verifies the publisher hostname.
"""

from __future__ import annotations

import http.client
import re
import socket
import ssl
import time
import zlib
from dataclasses import dataclass
from typing import Callable
from urllib.parse import urljoin

from . import limits
from .addressing import ArticleAddress, parse_article_address, resolve_public_addresses
from .errors import (
    BUSY,
    DENIED,
    LIMIT,
    OFFLINE,
    TIMEOUT,
    UNREADABLE,
    UNSUPPORTED,
    ExtractError,
)

REQUEST_HEADERS = {
    "Accept": "text/html,application/xhtml+xml;q=0.9",
    "Accept-Encoding": "gzip, deflate",
    "Accept-Language": "en",
    "Connection": "close",
    "User-Agent": "ContentExtractor/1 (+article extraction)",
}

REDIRECT_STATUSES = frozenset({301, 302, 303, 307, 308})
DENIED_STATUSES = frozenset({401, 402, 403, 407, 451})
ALLOWED_MEDIA_TYPES = frozenset({"text/html", "application/xhtml+xml"})

_CHARSET_PARAMETER = re.compile(r"charset\s*=\s*\"?([a-zA-Z0-9_.:-]+)", re.IGNORECASE)
_CHARSET_SNIFF = re.compile(rb"charset\s*=\s*[\"']?([a-zA-Z0-9_.:-]+)", re.IGNORECASE)


@dataclass(frozen=True)
class FetchedDocument:
    """One retrieved HTML document."""

    final_url: str
    text: str
    media_type: str


class PinnedHTTPSConnection(http.client.HTTPSConnection):
    """HTTPS connection that dials a pre-validated address for a fixed host."""

    def __init__(self, host, pinned_address, *, port, timeout, context):
        super().__init__(host=host, port=port, timeout=timeout, context=context)
        self._pinned_address = pinned_address

    def connect(self):
        sock = socket.create_connection(
            (self._pinned_address, self.port), self.timeout, self.source_address
        )
        self.sock = self._context.wrap_socket(sock, server_hostname=self.host)


def _tls_context() -> ssl.SSLContext:
    context = ssl.create_default_context()
    context.check_hostname = True
    context.verify_mode = ssl.CERT_REQUIRED
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    return context


_TLS_CONTEXT = _tls_context()


def _default_connection(host, pinned_address, port, timeout):
    return PinnedHTTPSConnection(
        host, pinned_address, port=port, timeout=timeout, context=_TLS_CONTEXT
    )


def fetch_document(
    address: ArticleAddress,
    *,
    deadline: float,
    resolver=None,
    connection_factory=None,
    clock: Callable[[], float] = time.monotonic,
) -> FetchedDocument:
    """Retrieve one article document inside the shared work budget."""
    factory = connection_factory or _default_connection
    visited: list[str] = []
    current = address
    redirects = 0

    while True:
        remaining = deadline - clock()
        if remaining <= 0:
            raise ExtractError(TIMEOUT)
        if current.url in visited:
            raise ExtractError(LIMIT)
        visited.append(current.url)

        pinned = resolve_public_addresses(current.hostname, resolver=resolver)[0]
        remaining = deadline - clock()
        if remaining <= 0:
            raise ExtractError(TIMEOUT)
        timeout = max(0.05, min(remaining, limits.SOCKET_TIMEOUT_SECONDS))
        try:
            connection = factory(current.hostname, pinned, current.port, timeout)
        except socket.timeout:
            raise ExtractError(TIMEOUT) from None
        except OSError:
            raise ExtractError(OFFLINE) from None

        try:
            try:
                connection.request("GET", current.target, headers=REQUEST_HEADERS)
                response = connection.getresponse()
            except socket.timeout:
                raise ExtractError(TIMEOUT) from None
            except ssl.SSLError:
                raise ExtractError(UNREADABLE) from None
            except OSError:
                raise ExtractError(UNREADABLE) from None

            status = int(getattr(response, "status", 0))
            location = None
            body = b""
            if status in REDIRECT_STATUSES:
                location = _header(response, "location")
            elif status == 200:
                content_type = _header(response, "content-type") or ""
                media_type = _media_type(content_type)
                if media_type not in ALLOWED_MEDIA_TYPES:
                    raise ExtractError(UNSUPPORTED)
                body = _read_bounded(response, deadline, clock)
            else:
                raise _status_error(status)

            content_type = _header(response, "content-type") or ""
            content_encoding = (_header(response, "content-encoding") or "").strip().lower()
        finally:
            try:
                connection.close()
            except OSError:
                pass

        if status in REDIRECT_STATUSES:
            if not location:
                raise ExtractError(UNREADABLE)
            redirects += 1
            if redirects > limits.MAX_REDIRECTS:
                raise ExtractError(LIMIT)
            current = parse_article_address(urljoin(current.url, location.strip()))
            continue

        media_type = _media_type(content_type)
        decoded = _decode_content(body, content_encoding)
        if len(decoded) > limits.MAX_DECODED_BYTES:
            raise ExtractError(LIMIT)
        return FetchedDocument(
            final_url=current.url,
            text=decode_html(decoded, content_type),
            media_type=media_type,
        )


def _header(response, name: str):
    getter = getattr(response, "getheader", None)
    if getter is None:
        return None
    value = getter(name)
    return value


def _status_error(status: int) -> ExtractError:
    if status in DENIED_STATUSES:
        return ExtractError(DENIED)
    if status == 429:
        return ExtractError(BUSY)
    if status == 408:
        return ExtractError(TIMEOUT)
    return ExtractError(UNREADABLE)


def _media_type(content_type: str) -> str:
    return content_type.split(";", 1)[0].strip().lower()


def _read_bounded(response, deadline: float, clock: Callable[[], float]) -> bytes:
    declared = _header(response, "content-length")
    if declared and declared.strip().isdigit():
        if int(declared) > limits.MAX_TRANSFERRED_BYTES:
            raise ExtractError(LIMIT)
    chunks: list[bytes] = []
    total = 0
    while True:
        if clock() > deadline:
            raise ExtractError(TIMEOUT)
        try:
            chunk = response.read(limits.READ_CHUNK_BYTES)
        except socket.timeout:
            raise ExtractError(TIMEOUT) from None
        except OSError:
            raise ExtractError(UNREADABLE) from None
        if not chunk:
            break
        total += len(chunk)
        if total > limits.MAX_TRANSFERRED_BYTES:
            raise ExtractError(LIMIT)
        chunks.append(chunk)
    if declared and declared.strip().isdigit() and int(declared) != total:
        raise ExtractError(UNREADABLE)
    return b"".join(chunks)


def _decode_content(body: bytes, content_encoding: str) -> bytes:
    if content_encoding in ("", "identity"):
        return body
    if content_encoding in ("gzip", "x-gzip"):
        return _inflate(body, 16 + zlib.MAX_WBITS)
    if content_encoding == "deflate":
        try:
            return _inflate(body, zlib.MAX_WBITS)
        except ExtractError as error:
            if error.code == LIMIT:
                raise
            return _inflate(body, -zlib.MAX_WBITS)
    raise ExtractError(UNSUPPORTED)


def _inflate(body: bytes, window_bits: int) -> bytes:
    try:
        decompressor = zlib.decompressobj(window_bits)
        output = decompressor.decompress(body, limits.MAX_DECODED_BYTES + 1)
    except zlib.error:
        raise ExtractError(UNREADABLE) from None
    if len(output) > limits.MAX_DECODED_BYTES:
        raise ExtractError(LIMIT)
    if not decompressor.eof and decompressor.unconsumed_tail:
        raise ExtractError(LIMIT)
    if not decompressor.eof or decompressor.unused_data:
        raise ExtractError(UNREADABLE)
    return output


def decode_html(body: bytes, content_type: str) -> str:
    """Decode the document with the declared charset, then common fallbacks."""
    candidates = [
        _charset_from_content_type(content_type),
        _sniff_charset(body[:4096]),
        "utf-8",
        "cp1252",
        "latin-1",
    ]
    for candidate in candidates:
        if candidate not in {"utf-8", "utf8", "iso-8859-1", "latin-1", "windows-1252", "cp1252", "ascii"}:
            continue
        try:
            return body.decode(candidate)
        except (LookupError, UnicodeDecodeError):
            continue
    raise ExtractError(UNREADABLE)


def _charset_from_content_type(content_type: str):
    match = _CHARSET_PARAMETER.search(content_type or "")
    return match.group(1).lower() if match else None


def _sniff_charset(head: bytes):
    match = _CHARSET_SNIFF.search(head)
    if not match:
        return None
    try:
        return match.group(1).decode("ascii").lower()
    except UnicodeDecodeError:
        return None


__all__ = [
    "FetchedDocument",
    "REQUEST_HEADERS",
    "decode_html",
    "fetch_document",
]
