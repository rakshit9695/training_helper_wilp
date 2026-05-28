export const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';
export const WS_BASE = import.meta.env.VITE_WS_BASE || 'ws://localhost:8000';

export interface CreateRoomResponse { room_id: string; otp: string; host_token: string; }
export interface JoinRoomResponse { room_id: string; viewer_token: string; }
export interface FileRecord {
  file_id: string; filename: string; size: number; uploader: string;
  content_type: string; uploaded_at: number;
}

async function handle<T>(r: Response): Promise<T> {
  if (!r.ok) {
    let msg = `HTTP ${r.status}`;
    try { const j = await r.json(); msg = j.error || j.detail || msg; } catch {}
    throw new Error(msg);
  }
  return r.json() as Promise<T>;
}

export const api = {
  createRoom: () => fetch(`${API_BASE}/rooms`, { method: 'POST' }).then(handle<CreateRoomResponse>),
  joinRoom: (otp: string) =>
    fetch(`${API_BASE}/rooms/${encodeURIComponent(otp)}/join`, { method: 'POST' })
      .then(handle<JoinRoomResponse>),
  listFiles: (roomId: string, token: string) =>
    fetch(`${API_BASE}/rooms/${roomId}/files`, { headers: { Authorization: `Bearer ${token}` } })
      .then(handle<{ files: FileRecord[] }>),
  uploadFile: async (roomId: string, token: string, file: File, onProgress?: (pct: number) => void) => {
    return new Promise<FileRecord>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE}/rooms/${roomId}/files`);
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) onProgress((e.loaded / e.total) * 100);
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try { resolve(JSON.parse(xhr.responseText)); } catch (e) { reject(e); }
        } else {
          let msg = `HTTP ${xhr.status}`;
          try { msg = JSON.parse(xhr.responseText).error || msg; } catch {}
          reject(new Error(msg));
        }
      };
      xhr.onerror = () => reject(new Error('network error'));
      const fd = new FormData();
      fd.append('file', file);
      xhr.send(fd);
    });
  },
  downloadUrl: (roomId: string, fileId: string, token: string) =>
    `${API_BASE}/rooms/${roomId}/files/${fileId}?token=${encodeURIComponent(token)}`,
};
