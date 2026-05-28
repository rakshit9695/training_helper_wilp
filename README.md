# ShareRoom — OTP-based screen & file sharing

Ephemeral screen sharing and file sharing over a 6-digit code. One host streams
their screen to many viewers; everyone can drop files into a shared panel.
Local-first, cloud-ready.

- **Frontend:** React 18 + Vite + TypeScript + Tailwind
- **Backend:** FastAPI + native WebSockets (Uvicorn)
- **Screen sharing:** server-relayed JPEG/WebP frames over WebSocket (NOT WebRTC)
- **Files:** uploaded to backend storage (local FS by default), fanned out via WS events

## Quick start (local dev)

### Backend
```bash
cd backend
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

### Frontend
```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```
Open http://localhost:5173.

### One-command (Docker)
```bash
docker compose up --build
# frontend: http://localhost:8080
# backend:  http://localhost:8000
```

## Architecture

```
┌──────────┐  getDisplayMedia → canvas.toBlob (JPEG)
│   Host   │  ──────── WS binary frames ────────┐
└──────────┘                                    ▼
                                          ┌──────────┐
                                          │ FastAPI  │  in-memory room registry
                                          │  relay   │  ──► per-room file storage
                                          └──────────┘     (LocalStorageBackend)
                                                ▲
┌──────────┐  WS binary frames ──────────────────┘
│ Viewers  │  ◄── JSON control messages (file_added, participant_update, …)
└──────────┘
```

Key design points:
- **In-memory room registry** keyed by `room_id`. OTP → room_id index for join lookups.
- **Per-room asyncio.Lock** guards mutations to connection sets and file manifest.
- **Backpressure:** per-viewer in-flight counter caps queued frames at `FRAME_QUEUE_MAX` (default 2). Slow viewers drop frames instead of stalling the host fan-out.
- **Storage abstraction:** `StorageBackend` ABC with a `LocalStorageBackend` default; an `S3StorageBackend` can implement the same four methods (`save`, `open`, `delete_room`, `size`).
- **Janitor task** runs every 5s, expiring rooms after host disconnect grace OR idle TTL and wiping their storage.
- **Auth:** signed timestamped tokens (`itsdangerous`) binding a connection to `(room_id, role)`.

## REST + WebSocket contract

| Method | Path | Purpose |
|--------|------|---------|
| `POST` | `/rooms` | Create a room. Returns `{ room_id, otp, host_token }`. |
| `POST` | `/rooms/{otp}/join` | Validate OTP, returns `{ room_id, viewer_token }`. |
| `GET`  | `/rooms/{room_id}/files` | List file manifest (auth: `Bearer <token>`). |
| `POST` | `/rooms/{room_id}/files` | Upload (multipart `file`). |
| `GET`  | `/rooms/{room_id}/files/{file_id}` | Download. Token via header or `?token=`. |
| `WS`   | `/ws/{room_id}?token=…&role=host\|viewer` | Signaling + frame relay. |

### WebSocket protocol

**JSON control messages (text frames):**

Server → client:
- `{"type":"joined","role":"host"|"viewer","room":{…public_state…}}`
- `{"type":"participant_update","room":{…}}`
- `{"type":"share_start"}` / `{"type":"share_stop"}`
- `{"type":"file_manifest","files":[…]}`
- `{"type":"file_added","file":{…}}`
- `{"type":"error","message":"…"}`
- `{"type":"pong","ts":…}`

Client → server:
- `{"type":"share_start"}` / `{"type":"share_stop"}` (host only)
- `{"type":"ping","ts":…}`

**Binary frames:**
- Host → server: a complete encoded image (JPEG/WebP). One WS message = one frame.
- Server → viewer: the same bytes, fanned out. Per-viewer backpressure may drop frames.

## Configuration

All tunables read from environment (see `backend/.env.example`):
`APP_SECRET`, `CORS_ORIGINS`, `STORAGE_BACKEND`, `STORAGE_PATH`,
`MAX_VIEWERS_PER_ROOM`, `MAX_FILE_SIZE_MB`, `ROOM_QUOTA_MB`,
`ROOM_IDLE_TTL_SECONDS`, `HOST_DISCONNECT_GRACE_SECONDS`,
`FRAME_QUEUE_MAX`, `TOKEN_TTL_SECONDS`.

Frontend reads `VITE_API_BASE` and `VITE_WS_BASE`.

## Cloud deployment

1. **Reverse proxy (nginx / Caddy / Cloudflare):** terminate TLS, forward
   `/ws/*` with `Upgrade: websocket` headers, raise client_max_body_size
   to at least `MAX_FILE_SIZE_MB`. Disable buffering for the WS path.
2. **Swap to S3 storage:** implement `StorageBackend` (see
   `backend/app/storage_backends/base.py`) using `aioboto3`; register it in
   `storage_backends/__init__.py::get_storage_backend()` under
   `STORAGE_BACKEND=s3` with `S3_BUCKET`, `S3_REGION` env vars. The local
   implementation is a reference for chunked save/stream.
3. **Secrets:** set a strong `APP_SECRET` (32+ random bytes). Without it,
   tokens are trivially forgeable.
4. **CORS:** restrict `CORS_ORIGINS` to your production frontend origin.
5. **Scaling:** rooms live in-process; a single backend instance owns each
   room's WebSockets. To scale horizontally, either (a) route each room to a
   fixed backend by `room_id` hash (sticky / consistent hashing at the LB), or
   (b) move room state to Redis + use Redis pub/sub for fan-out.
6. **Persistence:** file storage on a single host = ephemeral; mount a volume
   or use S3 for durability across restarts.

## Known limitations & when to migrate to WebRTC

- **Server-relayed video is CPU-/bandwidth-heavy.** At N viewers, the server
  egresses N × per-frame bytes. A 1080p screen at 12fps/quality 0.7 is roughly
  ~200–400 KB/s per viewer; 50 viewers ≈ 10–20 MB/s of egress per host.
- **Latency** is higher than WebRTC (~one extra hop + encode/decode), typically
  150–500 ms depending on network.
- **No audio** in this build (screen frame relay only). Adding audio is doable
  but bloats bandwidth further.
- **When to migrate:** if you outgrow ~20–30 simultaneous viewers per host or
  need sub-200ms latency, move to WebRTC with an SFU (mediasoup, Janus, LiveKit).
  This codebase keeps signaling on the same WS endpoint, so the migration is
  contained to the screen-share path.

## Security

- Filenames sanitized; on-disk files use generated UUIDs (no path traversal).
- Upload size cap (`MAX_FILE_SIZE_MB`) and per-room quota (`ROOM_QUOTA_MB`).
- Tokens are signed + timestamped (`TOKEN_TTL_SECONDS`).
- WS messages: viewers cannot push binary frames; only host frames are
  relayed and only while `sharing=true`.
- No persistence beyond the room lifetime — files are deleted on expiry.

## License
MIT.
