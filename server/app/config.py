"""Settings from environment variables, or from server/.env during development."""

import os
from collections.abc import Mapping
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from dotenv import dotenv_values
from pydantic import BaseModel, Field, ValidationError, field_validator

ENV_FILE = Path(__file__).resolve().parents[1] / ".env"


class Settings(BaseModel):
    app_env: Literal["development", "test", "production"] = "development"
    port: int = Field(4000, ge=0)
    log_level: Literal["debug", "info", "warning", "error"] = "info"
    mongodb_uri: str = "mongodb://127.0.0.1:27017/relief"
    redis_url: str | None = None
    client_origins: list[str] = ["http://localhost:5173"]
    # Number of reverse proxies in front of the app. Too high lets visitors forge their IP.
    trust_proxy: int = Field(0, ge=0)
    session_secret: str = Field(min_length=32)
    anon_session_days: int = Field(30, ge=1)
    admin_session_hours: int = Field(12, ge=1)
    cookie_secure: bool | None = None

    giphy_api_key: str | None = None
    giphy_base_url: str = "https://api.giphy.com"
    gif_rating: Literal["g", "pg", "pg-13"] = "pg"
    gif_cache_seconds: int = Field(300, ge=0)

    moderation_provider: Literal["anthropic", "openai", "rules"] = "rules"
    moderation_rules_only_action: Literal["review", "approve"] = "review"
    moderation_timeout_ms: int = Field(12_000, ge=1)
    moderation_max_attempts: int = Field(6, ge=1)
    anthropic_api_key: str | None = None
    anthropic_base_url: str | None = None
    anthropic_moderation_model: str = "claude-opus-5-5"
    openai_api_key: str | None = None
    openai_base_url: str = "https://api.openai.com"

    turnstile_site_key: str | None = None
    turnstile_secret_key: str | None = None
    turnstile_verify_url: str = "https://challenges.cloudflare.com/turnstile/v0/siteverify"

    rate_limit_multiplier: float = Field(1, ge=0.01)
    report_auto_hide_threshold: int = Field(5, ge=1)
    retention_rejected_days: int = Field(30, ge=1)
    retention_log_days: int = Field(180, ge=1)
    retention_audit_days: int = Field(365, ge=1)

    jobs_enabled: bool = True
    # Nothing runs between requests (Vercel): connect on the first request, and run jobs after requests.
    serverless: bool = False
    sentry_dsn: str | None = None

    @field_validator("log_level", mode="before")
    @classmethod
    def _older_name(cls, value):
        return "warning" if value == "warn" else value

    @field_validator("client_origins", mode="before")
    @classmethod
    def _split_origins(cls, value):
        if isinstance(value, str):
            return [part.strip().rstrip("/") for part in value.split(",") if part.strip()]
        return value

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"

    @property
    def secure_cookies(self) -> bool:
        return self.is_production if self.cookie_secure is None else self.cookie_secure

    @property
    def captcha_enabled(self) -> bool:
        return bool(self.turnstile_secret_key)

    @property
    def gifs_enabled(self) -> bool:
        return bool(self.giphy_api_key)


def _problems(s: Settings) -> list[str]:
    found = []
    if s.moderation_provider == "anthropic" and not s.anthropic_api_key:
        found.append("ANTHROPIC_API_KEY: required when MODERATION_PROVIDER=anthropic")
    if s.moderation_provider == "openai" and not s.openai_api_key:
        found.append("OPENAI_API_KEY: required when MODERATION_PROVIDER=openai")
    if bool(s.turnstile_site_key) != bool(s.turnstile_secret_key):
        found.append("TURNSTILE_SECRET_KEY: set both Turnstile keys or neither")
    if s.is_production:
        if not s.redis_url:
            found.append("REDIS_URL: required in production: rate limits must be shared between instances")
        if "127.0.0.1" in s.mongodb_uri or "localhost" in s.mongodb_uri:
            found.append("MONGODB_URI: points at localhost in production")
        if not s.client_origins or any(urlsplit(o).scheme != "https" for o in s.client_origins):
            found.append("CLIENT_ORIGINS: must be https:// origins in production")
    return found


def parse_settings(source: Mapping[str, str | None]) -> Settings:
    """Builds settings, or explains everything that is wrong at once. Blank means unset."""
    # Values pasted into a dashboard often end with a space or a line break.
    stripped = {key.lower(): value.strip() for key, value in source.items() if value is not None}
    values = {key: value for key, value in stripped.items() if value}
    try:
        settings = Settings.model_validate({k: v for k, v in values.items() if k in Settings.model_fields})
        found = _problems(settings)
    except ValidationError as error:
        # `input` is left out of these lines: it could be a secret.
        found = [f"{'.'.join(map(str, e['loc'])).upper()}: {e['msg']}" for e in error.errors()]
        if any(line.startswith("SESSION_SECRET") for line in found):
            found.append("(run `npm run setup` to create server/.env with a random SESSION_SECRET)")
    if found:
        raise SystemExit("Invalid configuration:\n" + "\n".join(f"  - {line}" for line in found))
    return settings


def vercel_defaults(env: Mapping[str, str | None]) -> dict[str, str]:
    """On Vercel the site and the API share one address, which Vercel puts in the environment."""
    if env.get("VERCEL") != "1":
        return {}
    hosts = [env.get(key) for key in ("VERCEL_PROJECT_PRODUCTION_URL", "VERCEL_BRANCH_URL", "VERCEL_URL")]
    origins = ",".join(dict.fromkeys(f"https://{host}" for host in hosts if host))
    return {"APP_ENV": "production", "CLIENT_ORIGINS": origins, "SERVERLESS": "true"}


def _load() -> Settings:
    from_file = {} if os.environ.get("APP_ENV") == "test" or not ENV_FILE.exists() else dotenv_values(ENV_FILE)
    return parse_settings({**vercel_defaults(os.environ), **from_file, **os.environ})


settings = _load()
