import os
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """App settings, read from environment variables or backend/.env."""

    model_config = SettingsConfigDict(env_file=os.environ.get("ENV_FILE", ".env"), extra="ignore")

    # Postgres connection string. On Supabase use the *Session pooler* string
    # (Connect button -> Session pooler), which works on IPv4 networks.
    database_url: str

    # e.g. https://abcdefghijkl.supabase.co (no trailing slash)
    supabase_url: str

    # Only needed by scripts/get_token.py, never by the API itself.
    supabase_publishable_key: str | None = None

    # Claude API key for the question generator and "why was I wrong?" explanations.
    # Lives in backend/.env locally and in Render's environment; never commit it.
    anthropic_api_key: str | None = None

    # "Why was I wrong?": explanations per player per 24 hours, and the most all
    # players together may spend on new ones per 24 hours (US dollars).
    explain_daily_limit: int = 10
    explain_daily_budget_usd: float = 1.0

    # Comma-separated list of frontend origins allowed to call the API.
    cors_origins: str = "http://localhost:5173"

    # Extra time allowed after a question's limit, to absorb network latency.
    answer_grace_ms: int = 1500

    # Don't serve a player any of the last N questions they've seen.
    recent_question_window: int = 50

    @property
    def jwks_url(self) -> str:
        return f"{self.supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json"

    @property
    def jwt_issuer(self) -> str:
        return f"{self.supabase_url.rstrip('/')}/auth/v1"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
