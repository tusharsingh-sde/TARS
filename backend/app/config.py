from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from TARS_-prefixed environment variables."""

    model_config = SettingsConfigDict(env_prefix="TARS_", env_file=".env", extra="ignore")

    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.8-live"
    database_url: str = "sqlite:///./tars.db"
    seed_data_dir: Path | None = None
    outlet_match_threshold: float = 0.85
    sku_match_threshold: float = 0.80
    allowed_origins: str = "http://localhost:5173,http://127.0.0.1:5173"


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()

