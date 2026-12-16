"""HTTP adapter tests against a real loopback server with a stubbed extractor."""

from __future__ import annotations

import http.client
import json
import pathlib
import sys
import threading
import unittest

_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from extractor import limits
from extractor.errors import DENIED, ExtractError
from extractor.server import RateLimiter, create_server
from tests.support import build_result

REQUEST_URL = "https://example.com/article"


class ServerTestCase(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.server, self.port = self.start_server(extractor=self.stub_extractor)

    def start_server(self, **kwargs):
        server = create_server(**kwargs)
        thread = threading.Thread(
            target=server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True
        )
        thread.start()
        self.addCleanup(thread.join, 5)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return server, server.server_address[1]

    def stub_extractor(self, url):
        self.calls.append(url)
        return build_result(finalUrl=url)

    def request(
        self,
        *,
        port=None,
        path="/extract",
        method="POST",
        body=None,
        headers=None,
        content_type="application/json",
        forwarded_proto="https",
    ):
        payload = body if body is not None else json.dumps({"url": REQUEST_URL}).encode("utf-8")
        request_headers = {
            "Content-Type": content_type,
            "X-Forwarded-Proto": forwarded_proto,
            "X-Forwarded-For": "203.0.113.7",
        }
        request_headers.update(headers or {})
        connection = http.client.HTTPConnection("127.0.0.1", port or self.port, timeout=10)
        try:
            connection.request(method, path, body=payload, headers=request_headers)
            response = connection.getresponse()
            raw = response.read()
            return response.status, json.loads(raw)
        finally:
            connection.close()

    # -- admission -------------------------------------------------------

    def test_extracts_through_the_gateway(self):
        status, payload = self.request()
        self.assertEqual(status, 200)
        self.assertEqual(payload, build_result(finalUrl=REQUEST_URL))
        self.assertEqual(self.calls, [REQUEST_URL])

    def test_requires_the_https_gateway_marker(self):
        status, payload = self.request(forwarded_proto="http")
        self.assertEqual(status, 403)
        self.assertEqual(payload, {"error": "denied"})
        self.assertEqual(self.calls, [])

    def test_rejects_unknown_paths(self):
        status, payload = self.request(path="/")
        self.assertEqual(status, 404)
        self.assertEqual(payload, {"error": "unsupported"})

    def test_rejects_other_methods(self):
        status, payload = self.request(method="GET")
        self.assertEqual(status, 405)
        self.assertEqual(payload, {"error": "unsupported"})

    def test_requires_json_content_type(self):
        status, payload = self.request(content_type="text/plain")
        self.assertEqual(status, 415)
        self.assertEqual(payload, {"error": "unsupported"})

    def test_rejects_oversized_requests(self):
        body = b" " * (limits.MAX_REQUEST_BYTES + 1)
        status, payload = self.request(body=body)
        self.assertEqual(status, 413)
        self.assertEqual(payload, {"error": "limit"})

    def test_rejects_malformed_payloads(self):
        cases = (
            b"not json",
            b'{"url":"https://example.org/", "url":"https://example.com/"}',
            b"[]",
            json.dumps({"url": 7}).encode("utf-8"),
            json.dumps({"url": REQUEST_URL, "extra": 1}).encode("utf-8"),
            json.dumps({}).encode("utf-8"),
        )
        for body in cases:
            with self.subTest(body=body):
                status, payload = self.request(body=body)
                self.assertEqual(status, 400)
                self.assertEqual(payload, {"error": "unsupported"})
        self.assertEqual(self.calls, [])

    # -- limits ----------------------------------------------------------

    def test_rate_limited_clients_are_busy(self):
        limiter = RateLimiter(capacity=2, refill_per_second=0.0, max_tracked=4)
        _server, port = self.start_server(extractor=self.stub_extractor, limiter=limiter)
        self.assertEqual(self.request(port=port)[0], 200)
        self.assertEqual(self.request(port=port)[0], 200)
        status, payload = self.request(port=port)
        self.assertEqual(status, 429)
        self.assertEqual(payload, {"error": "busy"})

    def test_saturated_concurrency_is_busy(self):
        started = threading.Event()
        release = threading.Event()

        def slow(url):
            started.set()
            release.wait(5)
            return build_result(finalUrl=url)

        _server, port = self.start_server(
            extractor=slow, concurrency=1, concurrency_wait=0.05
        )
        outcome = {}

        def first_request():
            outcome["first"] = self.request(port=port)

        worker = threading.Thread(target=first_request, daemon=True)
        worker.start()
        self.assertTrue(started.wait(5))
        try:
            status, payload = self.request(port=port)
        finally:
            release.set()
        worker.join(5)
        self.assertEqual(status, 429)
        self.assertEqual(payload, {"error": "busy"})
        self.assertEqual(outcome["first"][0], 200)

    # -- failure mapping and diagnostics ---------------------------------

    def test_known_failures_map_to_safe_codes(self):
        def denied(url):
            raise ExtractError(DENIED)

        _server, port = self.start_server(extractor=denied)
        status, payload = self.request(port=port)
        self.assertEqual(status, 422)
        self.assertEqual(payload, {"error": "denied"})

    def test_invalid_extractor_output_is_not_forwarded(self):
        def broken(url):
            result = build_result(finalUrl=url)
            result["html"] = "<html></html>"
            return result

        _server, port = self.start_server(extractor=broken)
        status, payload = self.request(port=port)
        self.assertEqual(status, 500)
        self.assertEqual(payload, {"error": "unreadable"})

    def test_unexpected_failures_stay_opaque(self):
        def exploding(url):
            raise RuntimeError("internal detail that must not leak")

        _server, port = self.start_server(extractor=exploding)
        status, payload = self.request(port=port)
        self.assertEqual(status, 500)
        self.assertEqual(payload, {"error": "unreadable"})

    def test_diagnostics_never_contain_the_request_address(self):
        with self.assertLogs("extractor.service", level="INFO") as captured:
            self.request()
        output = "\n".join(captured.output)
        self.assertIn("code=ok", output)
        self.assertNotIn("example.com", output)
        self.assertNotIn(REQUEST_URL, output)


if __name__ == "__main__":
    unittest.main()
