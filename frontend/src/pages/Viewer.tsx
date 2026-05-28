import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { WsClient, WsStatus } from '../lib/ws';
import { FilePanel } from '../components/FilePanel';
import { StatusBadge } from '../components/StatusBadge';
import { FileRecord } from '../lib/api';

export default function Viewer() {
  const { roomId = '' } = useParams();
  const nav = useNavigate();
  const token = useMemo(() => sessionStorage.getItem(`room:${roomId}:viewer_token`) || '', [roomId]);

  const [status, setStatus] = useState<WsStatus>('connecting');
  const [sharing, setSharing] = useState(false);
  const [viewers, setViewers] = useState(0);
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [err, setErr] = useState<string | null>(null);

  const imgRef = useRef<HTMLImageElement>(null);
  const prevUrlRef = useRef<string | null>(null);
  const wsRef = useRef<WsClient | null>(null);

  useEffect(() => {
    if (!token) { nav('/'); return; }
    const ws = new WsClient({
      roomId, token, role: 'viewer',
      onStatus: setStatus,
      onError: (e) => setErr(e),
      onJson: (msg) => {
        switch (msg.type) {
          case 'joined':
          case 'participant_update':
            setViewers(msg.room?.viewer_count ?? 0);
            break;
          case 'share_start': setSharing(true); break;
          case 'share_stop':
            setSharing(false);
            if (prevUrlRef.current) { URL.revokeObjectURL(prevUrlRef.current); prevUrlRef.current = null; }
            if (imgRef.current) imgRef.current.src = '';
            break;
          case 'file_manifest': setFiles(msg.files || []); break;
          case 'file_added':
            setFiles((prev) => [...prev.filter(f => f.file_id !== msg.file.file_id), msg.file]);
            break;
          case 'error': setErr(msg.message); break;
        }
      },
      onBinary: (buf) => {
        // Render frame; revoke previous object URL to avoid memory leaks
        const blob = new Blob([buf], { type: 'image/jpeg' });
        const url = URL.createObjectURL(blob);
        if (imgRef.current) imgRef.current.src = url;
        if (prevUrlRef.current) URL.revokeObjectURL(prevUrlRef.current);
        prevUrlRef.current = url;
      },
    });
    wsRef.current = ws;
    ws.connect();
    return () => {
      ws.close();
      if (prevUrlRef.current) URL.revokeObjectURL(prevUrlRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, token]);

  function leave() {
    wsRef.current?.close();
    sessionStorage.removeItem(`room:${roomId}:viewer_token`);
    nav('/');
  }

  return (
    <div className="min-h-full flex flex-col">
      <header className="border-b border-line bg-panel/60 px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="font-bold text-lg">Share<span className="text-accent">Room</span></span>
          <span className="pill bg-accent2/10 text-accent2">Viewer</span>
          <StatusBadge status={status} />
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-muted">{viewers + 1} in room</span>
          <button className="btn-danger" onClick={leave}>Leave</button>
        </div>
      </header>

      <main className="flex-1 grid lg:grid-cols-[1fr_360px] gap-4 p-4 min-h-0">
        <div className="card p-3 min-h-0 flex items-center justify-center bg-black/60">
          {sharing ? (
            <img ref={imgRef} alt="Host screen" className="max-w-full max-h-full object-contain" />
          ) : (
            <div className="text-muted text-center">
              <div className="text-lg mb-2">Host is not sharing</div>
              <div className="text-xs">The stream will appear here when the host starts sharing.</div>
            </div>
          )}
        </div>
        <aside className="min-h-0">
          <FilePanel roomId={roomId} token={token} files={files} />
        </aside>
      </main>
      {err && <div className="fixed bottom-4 right-4 bg-err/90 text-white text-sm px-4 py-2 rounded-lg">{err}</div>}
    </div>
  );
}
