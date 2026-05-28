from .base import StorageBackend, StoredFile
from .local import LocalStorageBackend
from ..config import settings


def get_storage_backend() -> StorageBackend:
    if settings.storage_backend == "local":
        return LocalStorageBackend(settings.storage_path)
    raise NotImplementedError(
        f"storage backend '{settings.storage_backend}' not implemented; "
        "implement StorageBackend interface (see base.py) — S3 backend is a drop-in."
    )


__all__ = ["StorageBackend", "StoredFile", "LocalStorageBackend", "get_storage_backend"]
