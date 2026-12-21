"""Running on Vercel, where nothing runs between requests."""

from pathlib import Path

import httpx
from starlette.requests import Request

from app import jobs, main
from app.config import parse_settings, settings, vercel_defaults
from app.http import client_ip
from app.jobs import Job, run_due_jobs


def test_vercel_gives_the_address_and_production():
    env = {
        "VERCEL": "1",
        "VERCEL_PROJECT_PRODUCTION_URL": "gofake.vercel.app",
        "VERCEL_URL": "gofake-abc123.vercel.app",
    }
    found = vercel_defaults(env)
    assert found["APP_ENV"] == "production"
    assert found["CLIENT_ORIGINS"] == "https://gofake.vercel.app,https://gofake-abc123.vercel.app"
    assert found["SERVERLESS"] == "true"
    assert vercel_defaults({}) == {}


def _request(headers: dict) -> Request:
    raw = [(k.encode(), v.encode()) for k, v in headers.items()]
    return Request({"type": "http", "headers": raw, "client": ("10.0.0.1", 1234)})


def test_the_address_on_vercel_is_the_one_vercel_sets(monkeypatch):
    monkeypatch.setattr(settings, "serverless", True)
    assert client_ip(_request({"x-real-ip": "203.0.113.9", "x-forwarded-for": "1.2.3.4"})) == "203.0.113.9"
    monkeypatch.setattr(settings, "serverless", False)
    assert client_ip(_request({"x-real-ip": "203.0.113.9"})) == "10.0.0.1"


async def test_requests_take_turns_at_the_jobs(app, monkeypatch):
    runs = []

    async def work():
        runs.append(1)
        return 0

    monkeypatch.setattr(jobs, "JOBS", [Job("test-turns", 60, work)])
    monkeypatch.setattr(jobs, "_next_try", {})
    await run_due_jobs()
    await run_due_jobs()  # not due again on this instance
    jobs._next_try.clear()
    await run_due_jobs()  # due here, but another instance already took it
    assert runs == [1]


async def test_the_first_request_starts_everything(app, monkeypatch):
    started, turns = [], []

    async def start():
        started.append(1)

    async def turn():
        turns.append(1)

    monkeypatch.setattr(settings, "serverless", True)
    monkeypatch.setattr(main, "start", start)
    monkeypatch.setattr(main, "run_due_jobs", turn)
    monkeypatch.setattr(main, "_started", False)
    served = main.create_app()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=served), base_url="http://test") as client:
        for _ in range(3):
            assert (await client.get("/api/health")).status_code == 200
    assert (started, len(turns)) == ([1], 3)


def test_pasted_settings_lose_stray_spaces_and_line_breaks():
    found = parse_settings(
        {"SESSION_SECRET": " " + "x" * 40 + "\n", "MODERATION_PROVIDER": "rules\r\n", "LOG_LEVEL": "  "}
    )
    assert (found.session_secret, found.moderation_provider, found.log_level) == ("x" * 40, "rules", "info")


def test_vercel_installs_the_same_packages():
    def packages(path: Path) -> list[str]:
        return [line for line in path.read_text().splitlines() if line and not line.startswith("#")]

    root = Path(__file__).resolve().parents[2]
    assert packages(root / "requirements.txt") == packages(root / "server" / "requirements.txt")
