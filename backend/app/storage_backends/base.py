from __future__ import annotations
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import AsyncIterator, BinaryIO


@dataclass
class StoredFile:
    file_id: str
    room_id: str
    filename: str
    size: int
    content_type: str


class StorageBackend(ABC):
    """Abstract storage backend. Implement this for S3, GCS, Azure Blob, etc.

    Files are namespaced per room_id so deletion on room expiry is a simple
    `delete_room` call.
    """

    @abstractmethod
    async def save(self, room_id: str, file_id: str, filename: str,
                   content_type: str, source: BinaryIO) -> StoredFile: ...

    @abstractmethod
    async def open(self, room_id: str, file_id: str) -> AsyncIterator[bytes]: ...

    @abstractmethod
    async def delete_room(self, room_id: str) -> None: ...

    @abstractmethod
    async def size(self, room_id: str, file_id: str) -> int: ...
