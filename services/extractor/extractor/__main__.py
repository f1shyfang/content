"""Run the loopback extraction service."""

from __future__ import annotations

import argparse
import logging
import sys

from .server import create_server

_LOOPBACK_HOSTS = ("127.0.0.1",)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(
        description=(
            "Content article extraction service. Bind on loopback and terminate "
            "HTTPS in the gateway in front of this process."
        )
    )
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8787)
    args = parser.parse_args(argv)
    if args.host not in _LOOPBACK_HOSTS:
        parser.error("the extractor binds to a loopback address only")
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    server = create_server(host=args.host, port=args.port)
    logging.getLogger("extractor.service").info(
        "listening on %s:%d", args.host, server.server_address[1]
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
