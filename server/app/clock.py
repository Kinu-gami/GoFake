from datetime import UTC, datetime, timedelta


def now() -> datetime:
    """The current time with milliseconds, which is the precision MongoDB keeps."""
    current = datetime.now(UTC)
    return current.replace(microsecond=current.microsecond // 1000 * 1000)


def days_from_now(days: float) -> datetime:
    return now() + timedelta(days=days)


def week_of(day: datetime) -> str:
    """Such as 2026-W51. Weeks run from Monday to Sunday, UTC."""
    year, week, _ = day.isocalendar()
    return f"{year}-W{week:02}"


def last_week() -> str:
    return week_of(now() - timedelta(days=7))


def iso(value: datetime) -> str:
    return value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")
