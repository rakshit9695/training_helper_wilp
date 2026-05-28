"""Background task that expires rooms.

A room is removed if:
  - the host has been disconnected longer than the grace period AND no viewers
    can keep it alive without a host, OR
  - it has been idle longer than the idle TTL.
"""
from __future__ import annotations
import asyncio
import logging
import time

from .config import settings
from .rooms import room_manager
from .storage_backends import get_storage_backend

log = logging.getLogger("janitor")


async def janitor_loop() -> None:
    storage = get_storage_backend()
    while True:
        try:
            now = time.time()
            for room in list(room_manager.all()):
                expired = False
                if room.host_disconnected_at is not None:
                    if now - room.host_disconnected_at >= settings.host_disconnect_grace_seconds:
                        expired = True
                if now - room.last_activity >= settings.room_idle_ttl_seconds:
                    expired = True
                if expired:
                    log.info("expiring room %s (otp=%s)", room.room_id, room.otp)
                    await room_manager.remove(room.room_id)
                    try:
                        await storage.delete_room(room.room_id)
                    except Exception:
                        log.exception("storage cleanup failed for %s", room.room_id)
        except Exception:
            log.exception("janitor iteration failed")
        await asyncio.sleep(5)
