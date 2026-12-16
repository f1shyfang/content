"""Closed set of safe failure codes.

The desktop accepts only these codes, so no exception message, path or page
text may travel with them.
"""

RESTRICTED = "restricted"
DENIED = "denied"
UNSUPPORTED = "unsupported"
UNREADABLE = "unreadable"
LIMIT = "limit"
TIMEOUT = "timeout"
BUSY = "busy"
OFFLINE = "offline"

ERROR_CODES = frozenset(
    {RESTRICTED, DENIED, UNSUPPORTED, UNREADABLE, LIMIT, TIMEOUT, BUSY, OFFLINE}
)


class ExtractError(Exception):
    """A failure the caller may report verbatim."""

    def __init__(self, code: str) -> None:
        if code not in ERROR_CODES:
            raise ValueError(f"unknown extractor code: {code!r}")
        super().__init__(code)
        self.code = code
