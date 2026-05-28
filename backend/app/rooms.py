"""In-memory room registry.

Each Room holds:
  - the host WebSocket (single) and viewer WebSockets (many)
  - a per-room asyncio.Lock guarding mutations to the connection sets
  - a file manifest list (FileRecord)
  - lifecycle timestamps used by the janitor task
"""
from __future__ import annotations
import asyncio
import secrets
import string
import time
import uuid
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Set

from fastapi import WebSocket

from .config import settings


@dataclass
class FileRecord:
    file_id: str
    filename: str
    size: int
    uploader: str  # 'host' or 'viewer:<short-id>'
    content_type: str
    uploaded_at: float

    def to_dict(self) -> dict:
        return {
            "file_id": self.file_id,
            "filename": self.filename,
            "size": self.size,
            "uploader": self.uploader,
            "content_type": self.content_type,
            "uploaded_at": self.uploaded_at,
        }


@dataclass
class ViewerConn:
    ws: WebSocket
    viewer_id: str
    # frame_inflight protects against unbounded buffering: if a viewer's last
    # send hasn't drained, we drop new frames for that viewer (backpressure).
    frame_inflight: int = 0


@dataclass
class Room:
    room_id: str
    otp: str
    created_at: float = field(default_factory=time.time)
    last_activity: float = field(default_factory=time.time)
    host_ws: Optional[WebSocket] = None
    host_disconnected_at: Optional[float] = None
    sharing: bool = False
    viewers: Dict[str, ViewerConn] = field(default_factory=dict)
    files: List[FileRecord] = field(default_factory=list)
    total_bytes: int = 0
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    def touch(self) -> None:
        self.last_activity = time.time()

    def participant_count(self) -> int:
        return (1 if self.host_ws is not None else 0) + len(self.viewers)

    def public_state(self) -> dict:
        return {
            "room_id": self.room_id,
            "sharing": self.sharing,
            "host_connected": self.host_ws is not None,
            "viewer_count": len(self.viewers),
            "viewers": [{"id": v.viewer_id} for v in self.viewers.values()],
        }


class RoomManager:
    def __init__(self) -> None:
        self._rooms: Dict[str, Room] = {}
        self._otp_index: Dict[str, str] = {}  # otp -> room_id
        self._lock = asyncio.Lock()

    def _gen_otp(self, taken: Set[str]) -> str:
        # 6-digit numeric OTP; collision-check against active rooms
        for _ in range(50):
            otp = "".join(secrets.choice(string.digits) for _ in range(6))
            if otp not in taken:
                return otp
        raise RuntimeError("could not allocate OTP (too many active rooms)")

    async def create_room(self) -> Room:
        async with self._lock:
            otp = self._gen_otp(set(self._otp_index.keys()))
            room_id = uuid.uuid4().hex[:16]
            room = Room(room_id=room_id, otp=otp)
            self._rooms[room_id] = room
            self._otp_index[otp] = room_id
            return room

    def get_by_id(self, room_id: str) -> Optional[Room]:
        return self._rooms.get(room_id)

    def get_by_otp(self, otp: str) -> Optional[Room]:
        rid = self._otp_index.get(otp)
        return self._rooms.get(rid) if rid else None

    async def remove(self, room_id: str) -> Optional[Room]:
        async with self._lock:
            room = self._rooms.pop(room_id, None)
            if room:
                self._otp_index.pop(room.otp, None)
            return room

    def all(self) -> List[Room]:
        return list(self._rooms.values())


room_manager = RoomManager()
