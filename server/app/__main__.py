"""python -m app [--reload]"""

import subprocess
import sys
from pathlib import Path


def serve() -> None:
    import uvicorn

    from .config import settings

    uvicorn.run(
        "app.main:app",
        host="0.0.0.0" if settings.is_production else "127.0.0.1",
        port=settings.port,
        access_log=False,  # its lines hold addresses and searches; http.py writes its own
        log_level="warning",
        server_header=False,
        proxy_headers=False,  # http.client_ip() decides which proxies to believe
        # Longer than the load balancer's idle timeout, so it never reuses a closed connection.
        timeout_keep_alive=65,
        timeout_graceful_shutdown=20,
    )


def serve_and_reload() -> None:
    """Restarts the API when its code or .env changes. uvicorn's own --reload sends Ctrl+C to the whole
    console on Windows, which would stop everything else that `npm run dev` started."""
    from watchfiles import PythonFilter, watch

    def start() -> subprocess.Popen:
        return subprocess.Popen([sys.executable, "-m", "app"])

    app = Path(__file__).parent
    watched = [path for path in (app, app.parent / ".env") if path.exists()]
    api = start()
    try:
        for _ in watch(*watched, watch_filter=PythonFilter(extra_extensions=(".env",)), raise_interrupt=False):
            print("The code or settings changed. Restarting the API.", flush=True)
            api.terminate()
            api.wait()
            api = start()
    finally:
        api.terminate()


if __name__ == "__main__":
    serve_and_reload() if "--reload" in sys.argv else serve()
