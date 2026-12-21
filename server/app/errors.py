class AppError(Exception):
    """An expected failure, with a message that is safe to show to visitors."""

    def __init__(self, status: int, code: str, message: str, *, details=None, headers: dict | None = None, extra=None):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message
        self.details, self.headers, self.extra = details, headers or {}, extra or {}


def bad_request(code: str, message: str, details=None) -> AppError:
    return AppError(400, code, message, details=details)


def unauthorized() -> AppError:
    return AppError(401, "UNAUTHORIZED", "Please sign in.")


def forbidden(message: str = "You do not have access to this.") -> AppError:
    return AppError(403, "FORBIDDEN", message)


def not_found(message: str = "Not found.") -> AppError:
    return AppError(404, "NOT_FOUND", message)


def describe_errors(errors) -> list[dict]:
    """Field names and messages only: never the value, which a visitor may have typed."""
    return [
        {
            "field": ".".join(str(part) for part in e["loc"] if part not in ("body", "query", "path")),
            "message": e["msg"].removeprefix("Value error, "),
        }
        for e in errors
    ]
