"""Loopback HTTP adapter for one POST /extract operation.

TLS termination, public reachability and any operator authentication belong to
the HTTPS gateway in front of this process. The adapter itself accepts only a
loopback peer that forwarded an HTTPS request, applies rate and concurrency
limits before doing work, and never logs addresses or page content.
"""

from __future__ import annotations

import json
import logging
import subprocess
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from . import limits
from .contract import error_payload, validate_result
from .errors import (
    BUSY,
    DENIED,
    LIMIT,
    TIMEOUT,
    UNREADABLE,
    UNSUPPORTED,
    ExtractError,
)


def isolated_extract(url):
    # Socket timeouts alone cannot bound DNS or a slowly trickling response.
    try:
        completed = subprocess.run(
            [sys.executable, "-B", "-m", "extractor.worker"],
            input=json.dumps(url).encode(), stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, timeout=limits.WORK_BUDGET_SECONDS,
            check=True, env={"LANG": "C.UTF-8"},
        )
    except subprocess.TimeoutExpired:
        raise ExtractError(TIMEOUT) from None
    result = json.loads(completed.stdout)
    if "error" in result:
        raise ExtractError(result["error"])
    return result


_LOOPBACK_PEERS = frozenset({"127.0.0.1", "::1", "::ffff:127.0.0.1"})
_LOGGER = logging.getLogger("extractor.service")


class RateLimiter:
    """Bounded token bucket per opaque client key."""

    def __init__(
        self,
        *,
        capacity=limits.RATE_LIMIT_BURST,
        refill_per_second=limits.RATE_LIMIT_REFILL_PER_SECOND,
        max_tracked=limits.MAX_RATE_LIMIT_CLIENTS,
        clock=time.monotonic,
    ) -> None:
        self.capacity = float(capacity)
        self.refill_per_second = float(refill_per_second)
        self.max_tracked = int(max_tracked)
        self._clock = clock
        self._buckets: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def admit(self, key: str) -> bool:
        now = self._clock()
        with self._lock:
            bucket = self._buckets.pop(key, None)
            if bucket is None:
                tokens = self.capacity
            else:
                elapsed = max(0.0, now - bucket[1])
                tokens = min(self.capacity, bucket[0] + elapsed * self.refill_per_second)
            allowed = tokens >= 1.0
            if allowed:
                tokens -= 1.0
            self._buckets[key] = [tokens, now]
            while len(self._buckets) > self.max_tracked:
                self._buckets.pop(next(iter(self._buckets)))
            return allowed


class _ExtractorState:
    def __init__(self, extractor, concurrency, concurrency_wait, limiter) -> None:
        self.extractor = extractor
        self.semaphore = threading.BoundedSemaphore(concurrency)
        self.concurrency_wait = concurrency_wait
        self.limiter = limiter
        self.logger = _LOGGER


class ExtractServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, address, state) -> None:
        self.state = state
        super().__init__(address, ExtractHandler)


class ExtractHandler(BaseHTTPRequestHandler):
    timeout = 5
    protocol_version = "HTTP/1.1"
    server_version = "content-extractor"
    sys_version = ""

    def do_GET(self):
        self._reject(405, UNSUPPORTED)

    def do_HEAD(self):
        self._reject(405, UNSUPPORTED)

    def do_PUT(self):
        self._reject(405, UNSUPPORTED)

    def do_PATCH(self):
        self._reject(405, UNSUPPORTED)

    def do_DELETE(self):
        self._reject(405, UNSUPPORTED)

    def do_OPTIONS(self):
        self._reject(405, UNSUPPORTED)

    def do_POST(self):
        started = time.monotonic()
        request_id = uuid.uuid4().hex
        code = "internal"
        try:
            code = self._handle_extract()
        except Exception:
            code = "internal"
            self._respond(500, UNREADABLE)
        finally:
            duration_ms = int((time.monotonic() - started) * 1000)
            self.server.state.logger.info(
                "extract id=%s code=%s duration_ms=%d", request_id, code, duration_ms
            )

    def log_message(self, format, *args):
        """Suppress the default access log so request data never reaches logs."""
        return

    # -- request handling -------------------------------------------------

    def _handle_extract(self):
        if self.path != "/extract":
            return self._reject(404, UNSUPPORTED)
        if not self._gateway_trusted():
            return self._reject(403, DENIED)
        if not self.server.state.limiter.admit(self._client_key()):
            return self._reject(429, BUSY)
        if not self._is_json_request():
            return self._reject(415, UNSUPPORTED)

        length = self._declared_length()
        if length is None:
            return self._reject(400, UNSUPPORTED)
        if length > limits.MAX_REQUEST_BYTES:
            return self._reject(413, LIMIT)

        url = self._read_url(self.rfile.read(length))
        if url is None:
            return self._respond(400, UNSUPPORTED)

        state = self.server.state
        if not state.semaphore.acquire(timeout=state.concurrency_wait):
            return self._respond(429, BUSY)
        try:
            result = state.extractor(url)
            validate_result(result)
        except ExtractError as error:
            return self._respond(_error_status(error.code), error.code)
        except Exception:
            return self._respond(500, UNREADABLE)
        finally:
            state.semaphore.release()
        return self._respond(200, result)

    def _gateway_trusted(self):
        if self.headers.get("X-Forwarded-Proto", "").strip().lower() != "https":
            return False
        peer = self.client_address[0] if self.client_address else ""
        return peer in _LOOPBACK_PEERS

    def _client_key(self):
        forwarded = self.headers.get("X-Forwarded-For", "")
        candidate = forwarded.split(",", 1)[0].strip()[:64]
        if candidate:
            return candidate
        peer = self.client_address[0] if self.client_address else ""
        return peer or "unknown"

    def _is_json_request(self):
        content_type = self.headers.get("Content-Type", "")
        return content_type.split(";", 1)[0].strip().lower() == "application/json"

    def _declared_length(self):
        if self.headers.get("Transfer-Encoding") or len(self.headers.get_all("Content-Length", [])) != 1:
            return None
        header = self.headers.get("Content-Length")
        if header is None:
            return None
        value = header.strip()
        return int(value) if len(value) <= 16 and value.isascii() and value.isdigit() else None

    def _read_url(self, body):
        try:
            def unique_object(pairs):
                if len(pairs) != len(dict(pairs)):
                    raise ValueError("duplicate property")
                return dict(pairs)
            payload = json.loads(body.decode("utf-8"), object_pairs_hook=unique_object)
        except (UnicodeDecodeError, ValueError):
            return None
        if not isinstance(payload, dict) or set(payload) != {"url"}:
            return None
        url = payload["url"]
        return url if isinstance(url, str) else None

    # -- responses --------------------------------------------------------

    def _reject(self, status, code):
        """Answer before reading the request body, after draining it safely."""
        self._drain()
        return self._respond(status, code)

    def _drain(self):
        length = self._declared_length()
        if length is None:
            return
        remaining = min(length, limits.MAX_REQUEST_BYTES * 4)
        try:
            while remaining > 0:
                chunk = self.rfile.read(min(remaining, 4096))
                if not chunk:
                    break
                remaining -= len(chunk)
        except OSError:
            pass

    def _respond(self, status, payload):
        if isinstance(payload, str):
            code = payload
            body = json.dumps(error_payload(code), ensure_ascii=False).encode("utf-8")
        else:
            code = "ok"
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        try:
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Connection", "close")
            self.end_headers()
            self.wfile.write(body)
        except OSError:
            pass
        self.close_connection = True
        return code


def _error_status(code):
    if code == BUSY:
        return 429
    if code == TIMEOUT:
        return 504
    return 422


def create_server(
    *,
    host="127.0.0.1",
    port=0,
    extractor=None,
    concurrency=limits.MAX_CONCURRENT_EXTRACTIONS,
    concurrency_wait=limits.CONCURRENCY_WAIT_SECONDS,
    limiter=None,
):
    """Build a loopback server; the caller owns binding and shutdown."""
    if host != "127.0.0.1":
        raise ValueError("loopback only")
    state = _ExtractorState(
        extractor or isolated_extract,
        concurrency,
        concurrency_wait,
        limiter or RateLimiter(),
    )
    return ExtractServer((host, port), state)
