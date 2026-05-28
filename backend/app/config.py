from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import Field
from typing import List


class Settings(BaseSettings):
    """Application settings loaded from environment variables / .env file."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_secret: str = "dev-insecure-secret-change-me"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    storage_backend: str = "local"
    storage_path: str = "./storage"

    max_viewers_per_room: int = 50
    max_file_size_mb: int = 100
    room_quota_mb: int = 1024
    room_idle_ttl_seconds: int = 7200
    host_disconnect_grace_seconds: int = 30
    frame_queue_max: int = 2
    token_ttl_seconds: int = 14400

    s3_bucket: str = ""
    s3_region: str = ""

    @property
    def cors_origins_list(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def max_file_size_bytes(self) -> int:
        return self.max_file_size_mb * 1024 * 1024

    @property
    def room_quota_bytes(self) -> int:
        return self.room_quota_mb * 1024 * 1024


settings = Settings()
