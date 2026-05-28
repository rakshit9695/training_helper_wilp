from __future__ import annotations
import os
import shutil
import aiofiles
from typing import AsyncIterator, BinaryIO
from .base import StorageBackend, StoredFile


class LocalStorageBackend(StorageBackend):
    """Stores files on the local filesystem under {root}/{room_id}/{file_id}.

    Filenames are NOT used as on-disk names — we use generated ids — so any
    user-supplied filename is safe from path traversal. We persist the
    original filename in the room manifest (in memory), not on disk.
    """

    def __init__(self, root: str):
        self.root = os.path.abspath(root)
        os.makedirs(self.root, exist_ok=True)

    def _room_dir(self, room_id: str) -> str:
        return os.path.join(self.root, room_id)

    def _path(self, room_id: str, file_id: str) -> str:
        return os.path.join(self._room_dir(room_id), file_id)

    async def save(self, room_id: str, file_id: str, filename: str,
                   content_type: str, source: BinaryIO) -> StoredFile:
        os.makedirs(self._room_dir(room_id), exist_ok=True)
        path = self._path(room_id, file_id)
        total = 0
        async with aiofiles.open(path, "wb") as out:
            while True:
                chunk = source.read(1024 * 64)
                if not chunk:
                    break
                await out.write(chunk)
                total += len(chunk)
        return StoredFile(
            file_id=file_id, room_id=room_id, filename=filename,
            size=total, content_type=content_type,
        )

    async def open(self, room_id: str, file_id: str) -> AsyncIterator[bytes]:
        path = self._path(room_id, file_id)
        async with aiofiles.open(path, "rb") as f:
            while True:
                chunk = await f.read(1024 * 64)
                if not chunk:
                    break
                yield chunk

    async def delete_room(self, room_id: str) -> None:
        d = self._room_dir(room_id)
        if os.path.isdir(d):
            shutil.rmtree(d, ignore_errors=True)

    async def size(self, room_id: str, file_id: str) -> int:
        try:
            return os.path.getsize(self._path(room_id, file_id))
        except OSError:
            return 0
