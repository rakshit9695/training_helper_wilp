from __future__ import annotations
import asyncio
import logging
import re
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, UploadFile, File, Form, Header, WebSocket, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, JSONResponse

from .config import settings
from .auth import issue_token, verify_token
from .rooms import room_manager, FileRecord
from .storage_backends import get_storage_backend
from .ws import ws_endpoint, broadcast_json
from .janitor import janitor_loop

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

storage = get_storage_backend()


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = asyncio.create_task(janitor_loop())
    try:
        yield
    finally:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass


app = FastAPI(title="ShareRoom", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


_SAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9._\- ]+")


def _sanitize_filename(name: str) -> str:
    name = (name or "file").strip().replace("\\", "/").split("/")[-1]
    name = _SAFE_FILENAME_RE.sub("_", name)
    return name[:200] or "file"


def _auth_from_header(authorization: str | None, room_id: str) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="missing bearer token")
    token = authorization.split(" ", 1)[1].strip()
    try:
        return verify_token(token, room_id)
    except ValueError as e:
        raise HTTPException(status_code=401, detail=str(e))


@app.get("/healthz")
async def healthz():
    return {"ok": True, "rooms": len(room_manager.all())}


@app.post("/rooms")
async def create_room():
    room = await room_manager.create_room()
    token = issue_token(room.room_id, "host")
    return {"room_id": room.room_id, "otp": room.otp, "host_token": token}


@app.post("/rooms/{otp}/join")
async def join_room(otp: str):
    room = room_manager.get_by_otp(otp)
    if room is None:
        raise HTTPException(status_code=404, detail="invalid or expired OTP")
    if len(room.viewers) >= settings.max_viewers_per_room:
        raise HTTPException(status_code=409, detail="room full")
    token = issue_token(room.room_id, "viewer")
    return {"room_id": room.room_id, "viewer_token": token}


@app.get("/rooms/{room_id}/files")
async def list_files(room_id: str, authorization: str | None = Header(default=None)):
    _auth_from_header(authorization, room_id)
    room = room_manager.get_by_id(room_id)
    if room is None:
        raise HTTPException(status_code=404, detail="room not found")
    return {"files": [f.to_dict() for f in room.files]}


@app.post("/rooms/{room_id}/files")
async def upload_file(
    room_id: str,
    file: UploadFile = File(...),
    authorization: str | None = Header(default=None),
):
    role = _auth_from_header(authorization, room_id)
    room = room_manager.get_by_id(room_id)
    if room is None:
        raise HTTPException(status_code=404, detail="room not found")

    # Read into memory in chunks while enforcing size cap; for very large
    # files in a production deployment, switch to a streaming-to-disk pattern.
    max_bytes = settings.max_file_size_bytes
    quota_remaining = settings.room_quota_bytes - room.total_bytes
    if quota_remaining <= 0:
        raise HTTPException(status_code=413, detail="room quota exceeded")

    tmp_id = uuid.uuid4().hex
    import io
    buf = io.BytesIO()
    total = 0
    while True:
        chunk = await file.read(1024 * 64)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(status_code=413, detail=f"file exceeds {settings.max_file_size_mb}MB")
        if total > quota_remaining:
            raise HTTPException(status_code=413, detail="room quota exceeded")
        buf.write(chunk)
    buf.seek(0)

    safe_name = _sanitize_filename(file.filename or "file")
    stored = await storage.save(
        room_id=room_id, file_id=tmp_id, filename=safe_name,
        content_type=file.content_type or "application/octet-stream",
        source=buf,
    )

    record = FileRecord(
        file_id=stored.file_id,
        filename=stored.filename,
        size=stored.size,
        uploader=role,
        content_type=stored.content_type,
        uploaded_at=time.time(),
    )
    async with room.lock:
        room.files.append(record)
        room.total_bytes += stored.size
        room.touch()

    await broadcast_json(room, {"type": "file_added", "file": record.to_dict()})
    return record.to_dict()


@app.get("/rooms/{room_id}/files/{file_id}")
async def download_file(
    room_id: str,
    file_id: str,
    token: str | None = Query(default=None),
    authorization: str | None = Header(default=None),
):
    # Allow auth either via header or `?token=` (so plain <a href> works)
    auth = authorization
    if auth is None and token:
        auth = f"Bearer {token}"
    _auth_from_header(auth, room_id)

    room = room_manager.get_by_id(room_id)
    if room is None:
        raise HTTPException(status_code=404, detail="room not found")
    record = next((f for f in room.files if f.file_id == file_id), None)
    if record is None:
        raise HTTPException(status_code=404, detail="file not found")

    async def gen():
        async for chunk in storage.open(room_id, file_id):
            yield chunk

    safe = record.filename.replace('"', "")
    headers = {
        "Content-Disposition": f'attachment; filename="{safe}"',
        "Content-Length": str(record.size),
    }
    return StreamingResponse(gen(), media_type=record.content_type, headers=headers)


@app.websocket("/ws/{room_id}")
async def ws_route(websocket: WebSocket, room_id: str,
                   token: str = Query(...), role: str = Query(...)):
    await ws_endpoint(websocket, room_id, token, role)


@app.exception_handler(HTTPException)
async def http_exc_handler(_req, exc: HTTPException):
    return JSONResponse(status_code=exc.status_code, content={"error": exc.detail})
