"""Logging. Never log what people wrote, who they are, or credentials."""

import json
import logging
import sys
from datetime import UTC, datetime

from .config import settings

logger = logging.getLogger("relief")


class _JsonLines(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        entry = {
            "time": datetime.fromtimestamp(record.created, UTC).isoformat(timespec="milliseconds"),
            "level": record.levelname.lower(),
            "message": record.getMessage(),
            **getattr(record, "data", {}),
        }
        if record.exc_info:
            entry["error"] = self.formatException(record.exc_info)
        return json.dumps(entry, default=str)


class _Readable(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        data = " ".join(f"{k}={v}" for k, v in getattr(record, "data", {}).items())
        line = f"{self.formatTime(record, '%H:%M:%S')} {record.levelname:<7} {record.getMessage()} {data}".rstrip()
        return f"{line}\n{self.formatException(record.exc_info)}" if record.exc_info else line


def configure_logging() -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(_JsonLines() if settings.is_production else _Readable())
    logging.basicConfig(level=logging.WARNING, handlers=[handler], force=True)
    logger.setLevel(settings.log_level.upper())
    # HTTP libraries log full request addresses, and GIPHY's contains the key and the search.
    for name in ("httpx", "httpx2", "httpcore", "httpcore2", "anthropic"):
        logging.getLogger(name).setLevel(logging.WARNING)


def log(level: int, message: str, *, exc_info=None, **data) -> None:
    logger.log(level, message, exc_info=exc_info, extra={"data": data})
