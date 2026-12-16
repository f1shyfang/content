"""Address policy and public-DNS pinning.

The desktop rejects obvious private addresses, but the service is the boundary
that has a network. It decides which publisher addresses are admissible before
contacting anything, and it binds each connection to an address it validated.
"""

from __future__ import annotations

import ipaddress
import socket
import re
from dataclasses import dataclass
from typing import Callable, Iterable, Sequence
from urllib.parse import parse_qsl, urlsplit, urlunsplit

from . import limits
from .errors import OFFLINE, RESTRICTED, ExtractError

_BLOCKED_QUERY_NAMES = frozenset(
    {
        "access_token",
        "accesstoken",
        "apikey",
        "api_key",
        "api-key",
        "auth",
        "authorization",
        "client_secret",
        "code",
        "credential",
        "credentials",
        "expires",
        "id_token",
        "jwt",
        "key",
        "key-pair-id",
        "password",
        "passwd",
        "policy",
        "pwd",
        "refresh_token",
        "sas",
        "secret",
        "session",
        "session_id",
        "sessionid",
        "sig",
        "signature",
        "token",
    }
)
_BLOCKED_QUERY_PREFIXES = ("x-amz-", "x-goog-")
_BLOCKED_QUERY_SUFFIXES = ("_token", "_secret", "_signature", "_sig", "_key")

_RESERVED_HOST_SUFFIXES = (
    ".arpa",
    ".corp",
    ".example",
    ".home",
    ".internal",
    ".intranet",
    ".invalid",
    ".lan",
    ".local",
    ".localdomain",
    ".localhost",
    ".onion",
    ".private",
    ".test",
)

_BLOCKED_V4 = tuple(
    ipaddress.ip_network(network)
    for network in (
        "0.0.0.0/8",
        "10.0.0.0/8",
        "100.64.0.0/10",
        "127.0.0.0/8",
        "169.254.0.0/16",
        "172.16.0.0/12",
        "192.0.0.0/24",
        "192.0.2.0/24",
        "192.88.99.0/24",
        "192.168.0.0/16",
        "198.18.0.0/15",
        "198.51.100.0/24",
        "203.0.113.0/24",
        "224.0.0.0/4",
        "240.0.0.0/4",
    )
)
_BLOCKED_V6 = tuple(
    ipaddress.ip_network(network)
    for network in (
        "::/128",
        "::1/128",
        "64:ff9b::/96",
        "100::/64",
        "2001::/23",
        "3fff::/20",
        "2001:db8::/32",
        "2002::/16",
        "fc00::/7",
        "fe80::/10",
        "ff00::/8",
    )
)


@dataclass(frozen=True)
class ArticleAddress:
    """One admissible publisher address."""

    url: str
    hostname: str
    port: int
    path: str
    query: str

    @property
    def target(self) -> str:
        """Return the origin-form request target."""
        return self.path + (f"?{self.query}" if self.query else "")


def parse_article_address(raw) -> ArticleAddress:
    """Validate one article address and return its normalized form."""
    if not isinstance(raw, str):
        raise ExtractError(RESTRICTED)
    candidate = raw.strip()
    if not candidate or len(candidate) > limits.MAX_URL_CHARS:
        raise ExtractError(RESTRICTED)
    if not candidate.isascii() or re.search(r"\s|\\|%(?![a-fA-F0-9]{2})", candidate):
        raise ExtractError(RESTRICTED)
    if any(character < " " or character == "\x7f" for character in candidate):
        raise ExtractError(RESTRICTED)

    try:
        parts = urlsplit(candidate)
        port = parts.port
        hostname = parts.hostname
    except ValueError:
        raise ExtractError(RESTRICTED) from None

    if parts.scheme.lower() != "https":
        raise ExtractError(RESTRICTED)
    if parts.username or parts.password or "@" in parts.netloc:
        raise ExtractError(RESTRICTED)
    if port is not None and port != limits.DEFAULT_PORT:
        raise ExtractError(RESTRICTED)
    if not hostname:
        raise ExtractError(RESTRICTED)

    if not re.fullmatch(r"[a-zA-Z0-9.-]+(?::443)?", parts.netloc):
        raise ExtractError(RESTRICTED)
    host = _normalise_hostname(hostname)
    query = parts.query
    _reject_secret_parameters(query)
    path = parts.path or "/"
    if not path.startswith("/"):
        raise ExtractError(RESTRICTED)

    url = urlunsplit(("https", host, path, query, ""))
    return ArticleAddress(
        url=url,
        hostname=host,
        port=limits.DEFAULT_PORT,
        path=path,
        query=query,
    )


def _normalise_hostname(hostname: str) -> str:
    host = hostname.strip().rstrip(".").lower()
    if not host or len(host) > 253:
        raise ExtractError(RESTRICTED)
    if host.startswith("[") or host.endswith("]"):
        raise ExtractError(RESTRICTED)
    try:
        ipaddress.ip_address(host)
    except ValueError:
        pass
    else:
        raise ExtractError(RESTRICTED)
    if host == "localhost":
        raise ExtractError(RESTRICTED)
    if "." not in host:
        raise ExtractError(RESTRICTED)
    if not host[-1].isalpha() or any(
        not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label)
        for label in host.split(".")
    ):
        raise ExtractError(RESTRICTED)
    if host.endswith(_RESERVED_HOST_SUFFIXES):
        raise ExtractError(RESTRICTED)
    try:
        host.encode("idna")
    except UnicodeError:
        raise ExtractError(RESTRICTED) from None
    return host


def _reject_secret_parameters(query: str) -> None:
    if not query:
        return
    for name, _value in parse_qsl(query.replace(";", "&"), keep_blank_values=True):
        lowered = name.strip().lower()
        if re.search(r"token|secret|passw|signature|credential|authorization|session|api[_-]?key", lowered):
            raise ExtractError(RESTRICTED)
        if lowered in _BLOCKED_QUERY_NAMES:
            raise ExtractError(RESTRICTED)
        if lowered.startswith(_BLOCKED_QUERY_PREFIXES):
            raise ExtractError(RESTRICTED)
        if lowered.endswith(_BLOCKED_QUERY_SUFFIXES):
            raise ExtractError(RESTRICTED)


def is_public_address(text: str) -> bool:
    """Return True only for a globally routable unicast address."""
    try:
        address = ipaddress.ip_address(str(text).split("%", 1)[0])
    except ValueError:
        return False
    if isinstance(address, ipaddress.IPv6Address):
        if address not in ipaddress.ip_network("2000::/3") or address.sixtofour or address.teredo:
            return False
    if (
        not address.is_global
        or address.is_private
        or address.is_loopback
        or address.is_link_local
        or address.is_multicast
        or address.is_reserved
        or address.is_unspecified
    ):
        return False
    networks = _BLOCKED_V4 if isinstance(address, ipaddress.IPv4Address) else _BLOCKED_V6
    return not any(address in network for network in networks)


def _system_resolver(hostname: str, port: int) -> Sequence[tuple]:
    return socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)


def resolve_public_addresses(
    hostname: str,
    *,
    resolver: Callable[[str, int], Iterable[tuple]] | None = None,
) -> tuple[str, ...]:
    """Resolve a publisher host to validated public addresses."""
    resolve = resolver or _system_resolver
    try:
        infos = list(resolve(hostname, limits.DEFAULT_PORT))
    except socket.gaierror:
        raise ExtractError(OFFLINE) from None
    except OSError:
        raise ExtractError(OFFLINE) from None

    addresses: list[str] = []
    for info in infos:
        try:
            candidate = str(info[4][0]).split("%", 1)[0]
        except (IndexError, TypeError):
            raise ExtractError(RESTRICTED) from None
        if not is_public_address(candidate):
            raise ExtractError(RESTRICTED)
        if candidate not in addresses:
            addresses.append(candidate)
    if not addresses:
        raise ExtractError(OFFLINE)
    return tuple(addresses)
