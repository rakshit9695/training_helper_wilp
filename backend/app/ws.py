"""WebSocket handling: signaling + screen-frame relay.

Control protocol (JSON text frames):
  Server -> Client:
    {"type":"joined","role":"host"|"viewer","room":{...public_state...}}
    {"type":"participant_update","room":{...public_state...}}
    {"type":"share_start"} | {"type":"share_stop"}
    {"type":"file_added","file":{...}} | {"type":"file_removed","file_id":...}
    {"type":"file_manifest","files":[...]}
    {"type":"error","message":"..."}
    {"type":"pong","ts":...}
  Client -> Server:
    {"type":"share_start"} | {"type":"share_stop"}  (host only)
    {"type":"ping","ts":...}

Binary frames:
    Host -> Server: raw image bytes (JPEG/WebP) — each message is one full frame.
    Server -> Viewer: same bytes, fanned out. Per-viewer backpressure drops
    frames if the previous send is still in flight.
"""
from __future__ import annotations
import asyncio
import json
import logging
import time
import uuid
from typing import Optional

from fastapi import WebSocket, WebSocketDisconnect
from starlette.websockets import WebSocketState

from .auth import verify_token
from .rooms import Room, ViewerConn, room_manager
from .config import settings

log = logging.getLogger("ws")


async def _safe_send_json(ws: WebSocket, msg: dict) -> bool:
    try:
        if ws.application_state == WebSocketState.CONNECTED:
            await ws.send_text(json.dumps(msg))
            return True
    except Exception:
        pass
    return False


async def broadcast_json(room: Room, msg: dict, include_host: bool = True) -> None:
    targets = []
    if include_host and room.host_ws is not None:
        targets.append(room.host_ws)
    targets.extend(v.ws for v in room.viewers.values())
    await asyncio.gather(*(_safe_send_json(t, msg) for t in targets), return_exceptions=True)


async def push_participant_update(room: Room) -> None:
    await broadcast_json(room, {"type": "participant_update", "room": room.public_state()})


async def _relay_frame_to_viewer(viewer: ViewerConn, data: bytes) -> None:
    # Backpressure: drop if previous send is still inflight beyond the queue cap.
    if viewer.frame_inflight >= settings.frame_queue_max:
        return
    viewer.frame_inflight += 1
    try:
        await viewer.ws.send_bytes(data)
    except Exception:
        pass
    finally:
        viewer.frame_inflight -= 1


async def fanout_frame(room: Room, data: bytes) -> None:
    if not room.viewers:
        return
    # Snapshot to avoid mutation during iteration
    targets = list(room.viewers.values())
    await asyncio.gather(*(_relay_frame_to_viewer(v, data) for v in targets), return_exceptions=True)


async def handle_host(ws: WebSocket, room: Room) -> None:
    async with room.lock:
        if room.host_ws is not None and room.host_ws.application_state == WebSocketState.CONNECTED:
            await _safe_send_json(ws, {"type": "error", "message": "host already connected"})
            await ws.close(code=4001)
            return
        room.host_ws = ws
        room.host_disconnected_at = None
        room.touch()

    await _safe_send_json(ws, {"type": "joined", "role": "host", "room": room.public_state()})
    await _safe_send_json(ws, {"type": "file_manifest", "files": [f.to_dict() for f in room.files]})
    await push_participant_update(room)

    try:
        while True:
            msg = await ws.receive()
            if msg["type"] == "websocket.disconnect":
                break
            if (b := msg.get("bytes")) is not None:
                # Screen frame from host — relay if sharing flag is on
                if room.sharing:
                    room.touch()
                    await fanout_frame(room, b)
            elif (t := msg.get("text")) is not None:
                try:
                    payload = json.loads(t)
                except json.JSONDecodeError:
                    continue
                mtype = payload.get("type")
                if mtype == "share_start":
                    room.sharing = True
                    room.touch()
                    await broadcast_json(room, {"type": "share_start"}, include_host=False)
                elif mtype == "share_stop":
                    room.sharing = False
                    room.touch()
                    await broadcast_json(room, {"type": "share_stop"}, include_host=False)
                elif mtype == "ping":
                    await _safe_send_json(ws, {"type": "pong", "ts": payload.get("ts")})
    except WebSocketDisconnect:
        pass
    except Exception as e:
        log.exception("host ws error: %s", e)
    finally:
        async with room.lock:
            if room.host_ws is ws:
                room.host_ws = None
                room.host_disconnected_at = time.time()
                room.sharing = False
        await broadcast_json(room, {"type": "share_stop"}, include_host=False)
        await push_participant_update(room)


async def handle_viewer(ws: WebSocket, room: Room) -> None:
    if len(room.viewers) >= settings.max_viewers_per_room:
        await _safe_send_json(ws, {"type": "error", "message": "room full"})
        await ws.close(code=4002)
        return

    viewer_id = uuid.uuid4().hex[:8]
    viewer = ViewerConn(ws=ws, viewer_id=viewer_id)
    async with room.lock:
        room.viewers[viewer_id] = viewer
        room.touch()

    await _safe_send_json(ws, {"type": "joined", "role": "viewer",
                               "viewer_id": viewer_id, "room": room.public_state()})
    await _safe_send_json(ws, {"type": "file_manifest", "files": [f.to_dict() for f in room.files]})
    if room.sharing:
        await _safe_send_json(ws, {"type": "share_start"})
    await push_participant_update(room)

    try:
        while True:
            msg = await ws.receive()
            if msg["type"] == "websocket.disconnect":
                break
            # Viewers may only send pings / control messages — ignore binary
            if (t := msg.get("text")) is not None:
                try:
                    payload = json.loads(t)
                except json.JSONDecodeError:
                    continue
                if payload.get("type") == "ping":
                    await _safe_send_json(ws, {"type": "pong", "ts": payload.get("ts")})
    except WebSocketDisconnect:
        pass
    except Exception as e:
        log.exception("viewer ws error: %s", e)
    finally:
        async with room.lock:
            room.viewers.pop(viewer_id, None)
            room.touch()
        await push_participant_update(room)


async def ws_endpoint(ws: WebSocket, room_id: str, token: str, role: str) -> None:
    room = room_manager.get_by_id(room_id)
    if room is None:
        await ws.accept()
        await _safe_send_json(ws, {"type": "error", "message": "room not found"})
        await ws.close(code=4404)
        return
    try:
        verify_token(token, room_id, role)
    except ValueError as e:
        await ws.accept()
        await _safe_send_json(ws, {"type": "error", "message": f"auth: {e}"})
        await ws.close(code=4401)
        return

    await ws.accept()
    if role == "host":
        await handle_host(ws, room)
    else:
        await handle_viewer(ws, room)
