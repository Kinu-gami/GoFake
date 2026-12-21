"""Runs the real app against a private, temporary MongoDB. Never touches a database you already run."""

import asyncio
import contextlib
import json
import os
import secrets
import shutil
import socket
import subprocess
import tempfile
import time
import uuid
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest

# Before the app is imported: it reads its settings then. Individual tests change `settings`.
os.environ |= {
    "APP_ENV": "test",
    "SESSION_SECRET": "test-only-secret-that-is-long-enough-for-validation",
    "CLIENT_ORIGINS": "http://localhost:5173",
    "MODERATION_PROVIDER": "rules",
    "MODERATION_RULES_ONLY_ACTION": "approve",
    "RATE_LIMIT_MULTIPLIER": "1000",
    "REDIS_URL": os.environ.get("TEST_REDIS_URL", ""),
}

from app.cache import store
from app.clock import now
from app.config import settings
from app.database import INDEXES, db
from app.logs import configure_logging
from app.main import create_app
from app.moderation.providers import get_provider
from app.security import hash_password


def _find_mongod() -> str | None:
    windows = sorted(Path("C:/Program Files/MongoDB/Server").glob("*/bin/mongod.exe"), reverse=True)
    return os.environ.get("MONGOD") or shutil.which("mongod") or (str(windows[0]) if windows else None)


@pytest.fixture(scope="session")
def mongo_uri():
    if uri := os.environ.get("TEST_MONGODB_URI"):
        yield uri.rstrip("/")
        return
    mongod = _find_mongod()
    if not mongod:
        pytest.exit("The tests need MongoDB: install it, or set MONGOD or TEST_MONGODB_URI. See README.md.")
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    folder = tempfile.mkdtemp(prefix="relief-test-")
    process = subprocess.Popen(
        [mongod, "--dbpath", folder, "--port", str(port), "--bind_ip", "127.0.0.1"], stdout=subprocess.DEVNULL
    )
    yield f"mongodb://127.0.0.1:{port}"
    process.terminate()
    process.wait(20)
    time.sleep(0.2)
    shutil.rmtree(folder, ignore_errors=True)


@pytest.fixture(scope="session")
async def app(mongo_uri):
    configure_logging()
    await db.connect(f"{mongo_uri}/relief_test_{secrets.token_hex(6)}")
    await store.connect()
    yield create_app()
    await db.client.drop_database(db.raw.name)
    await db.close()
    await store.close()


@pytest.fixture
async def visitor(app):
    """Makes browsers. Each has its own cookies, so each is a different person."""
    for name in INDEXES:
        await db.raw[name].delete_many({})
    store.clear_memory()
    if store.redis:
        await store.redis.flushdb()
    get_provider.cache_clear()
    opened = []

    def make(**options) -> httpx.AsyncClient:
        transport = httpx.ASGITransport(app=app, client=("127.0.0.1", 5000))
        opened.append(httpx.AsyncClient(transport=transport, base_url="http://api.test", **options))
        return opened[-1]

    yield make
    for client in opened:
        await client.aclose()
    get_provider.cache_clear()


@pytest.fixture
def configure(monkeypatch):
    def change(**values):
        for name, value in values.items():
            assert name in type(settings).model_fields
            monkeypatch.setattr(settings, name, value)

    return change


def submission(**changes) -> dict:
    return {"content": "A quiet morning, finally.", "submissionId": str(uuid.uuid4()), **changes}


async def post(client: httpx.AsyncClient, expect: int | None = None, **changes) -> httpx.Response:
    response = await client.post("/api/messages", json=submission(**changes))
    if expect:
        assert response.status_code == expect, response.text
    return response


async def stored_message(**changes) -> dict:
    """Puts a published message straight into the database."""
    message = {
        "displayName": "Anonymous",
        "content": "Stored",
        "status": "APPROVED",
        "submissionKey": str(uuid.uuid4()),
        "publishedAt": now(),
        "createdAt": now(),
        **changes,
    }
    message["_id"] = (await db.messages.insert_one(message)).inserted_id
    return message


async def create_admin(role: str = "admin") -> dict:
    email, password = f"{role}@example.test", secrets.token_hex(12)
    await db.admins.insert_one({"email": email, "role": role, "passwordHash": await hash_password(password)})
    return {"email": email, "password": password}


async def sign_in(client: httpx.AsyncClient, role: str = "admin") -> httpx.AsyncClient:
    response = await client.post("/api/admin/auth/login", json=await create_admin(role))
    assert response.status_code == 200
    return client


@contextlib.asynccontextmanager
async def stub_server(handler):
    """A stand-in for an external HTTP service. `await handler(url, body)` returns (status, body)."""
    stub = SimpleNamespace(handler=handler, calls=[], url="")

    async def serve(reader, writer):
        with contextlib.suppress(ConnectionError, asyncio.IncompleteReadError):
            head = (await reader.readuntil(b"\r\n\r\n")).decode().split("\r\n")
            headers = {k.lower(): v for k, v in (line.split(": ", 1) for line in head[1:] if line)}
            raw = await reader.readexactly(int(headers.get("content-length", 0)))
            url, body = head[0].split(" ")[1], json.loads(raw) if raw else None
            stub.calls.append(SimpleNamespace(url=url, headers=headers, body=body))
            status, reply = await stub.handler(url, body)
            data = json.dumps(reply).encode()
            start = f"HTTP/1.1 {status} X\r\ncontent-type: application/json\r\nconnection: close\r\n"
            writer.write(f"{start}content-length: {len(data)}\r\n\r\n".encode() + data)
            await writer.drain()
        writer.close()

    server = await asyncio.start_server(serve, "127.0.0.1", 0)
    stub.url = f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}"
    try:
        yield stub
    finally:
        server.close()


def giphy_item(gif_id: str, **changes) -> dict:
    base = f"https://media1.giphy.com/media/{gif_id}"
    return {
        "id": gif_id,
        "title": f"{gif_id} GIF",
        "rating": "g",
        "username": "artist",
        "url": f"https://giphy.com/gifs/{gif_id}",
        "images": {
            "downsized": {"url": f"{base}/giphy.gif", "width": "400", "height": "300"},
            "fixed_width": {"url": f"{base}/200w.gif", "width": "200", "height": "150"},
            "fixed_width_still": {"url": f"{base}/200w_s.gif"},
        },
        **changes,
    }
