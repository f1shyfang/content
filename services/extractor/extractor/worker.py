"""One disposable Linux worker per request, including DNS, TLS and HTML parsing."""
import json
import resource
import sys

from .errors import ExtractError, UNREADABLE
from .pipeline import extract_article


def main():
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_AS, (256 << 20, 256 << 20))
    try:
        result = extract_article(json.load(sys.stdin))
    except ExtractError as error:
        result = {"error": error.code}
    except Exception:
        result = {"error": UNREADABLE}
    print(json.dumps(result))


if __name__ == "__main__":
    main()
