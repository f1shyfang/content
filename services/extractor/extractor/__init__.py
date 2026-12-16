"""Content article extraction service (E02 stage A).

Standard library only. No Electron, Vite or Node module is imported here, and
the process never stores request addresses or page content.
"""

from .contract import validate_result
from .limits import EXTRACTOR_VERSION
from .pipeline import extract_article

__all__ = ["EXTRACTOR_VERSION", "extract_article", "validate_result"]
