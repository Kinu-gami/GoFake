import asyncio
import contextlib
import logging
import os

from fastapi import BackgroundTasks, Depends, FastAPI
from fastapi.exceptions import RequestValidationError
from pymongo.errors import ConnectionFailure, PyMongoError
from starlette.exceptions import HTTPException
from starlette.middleware.cors import CORSMiddleware
from starlette.middleware.gzip import GZipMiddleware

from . import http
from .cache import store
from .config import settings
from .database import db
from .errors import AppError
from .jobs import run_due_jobs, running_jobs
from .logs import configure_logging, log
from .monitoring import init_monitoring
from .outbound import http_client
from .routes import admin, people, public
from .services.messages import recheck_waiting


async def connect_database() -> None:
    """On your own computer this waits until MongoDB is started. In production the host restarts the API instead."""
    while True:
        try:
            return await db.connect()
        except PyMongoError as error:
            await db.close()
            if settings.serverless:  # the next request tries again
                detail = str(error).split(", Timeout:")[0][:300]  # names hosts, never the password
                log(logging.CRITICAL, "Could not connect to MongoDB.", reason=type(error).__name__, detail=detail)
                raise AppError(503, "UNAVAILABLE", "We couldn't reach the server. Please try again.") from error
            waits = isinstance(error, ConnectionFailure) and not settings.is_production
            hint = "Start it, and this continues by itself." if waits else "Check MONGODB_URI and that it is running."
            log(logging.CRITICAL, f"Could not connect to MongoDB. {hint}", reason=type(error).__name__)
            if not waits:
                os._exit(1)  # nothing has started yet, so there is nothing to close
        await asyncio.sleep(2)


async def start() -> None:
    configure_logging()
    init_monitoring()
    await connect_database()
    await store.connect()
    if settings.moderation_provider == "rules":
        publishes = settings.moderation_rules_only_action == "approve"
        effect = "messages that pass the basic rules are published" if publishes else "every message waits for an admin"
        log(logging.WARNING, f"AI moderation is NOT configured: {effect}.")
    await recheck_waiting(only_outdated=True)


_started = False
_starting = asyncio.Lock()


async def serverless(background: BackgroundTasks) -> None:
    """Vercel: the first request starts everything, and requests take turns at the jobs once they have answered."""
    global _started
    if not _started:
        async with _starting:
            if not _started:
                await start()
                _started = True
    if settings.jobs_enabled:
        background.add_task(run_due_jobs)


@contextlib.asynccontextmanager
async def lifespan(_app: FastAPI):
    if settings.serverless:  # a lifespan may not run there at all
        yield
        return
    await start()
    log(logging.INFO, f"GoFake API is ready on port {settings.port}")
    async with running_jobs() if settings.jobs_enabled else contextlib.nullcontext():
        yield
    log(logging.INFO, "Shutting down")
    await db.close()
    await store.close()
    await http_client.aclose()


def create_app() -> FastAPI:
    app = FastAPI(
        title="GoFake API",
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        redirect_slashes=False,
        dependencies=[Depends(serverless)] if settings.serverless else None,
    )
    app.add_exception_handler(AppError, http.handle_app_error)
    app.add_exception_handler(RequestValidationError, http.handle_validation_error)
    app.add_exception_handler(HTTPException, http.handle_http_error)

    # The last one added runs first.
    app.add_middleware(GZipMiddleware, minimum_size=1024)
    app.add_middleware(http.Guard)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.client_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["content-type"],
        max_age=600,
    )
    app.add_middleware(http.RequestContext)

    @app.api_route("/api/health", methods=["GET", "HEAD"])
    async def health():
        return http.Json({"status": "ok"})

    @app.api_route("/api/health/ready", methods=["GET", "HEAD"])
    async def ready():
        # The site still works without Redis, so only the database decides readiness.
        checks = {"database": await db.ready(), "redis": store.ready()}
        up = checks["database"]
        return http.Json({"status": "ready" if up else "unavailable", "checks": checks}, 200 if up else 503)

    app.include_router(admin.router)
    app.include_router(people.router)
    app.include_router(public.router)
    return app


app = create_app()
