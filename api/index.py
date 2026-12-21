"""Vercel runs this for every /api request (see vercel.json). The API itself is in server/app."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))

from app.main import app

__all__ = ["app"]
