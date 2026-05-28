import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { WsClient, WsStatus } from '../lib/ws';
import { ScreenCapture } from '../lib/screen';
import { FilePanel } from '../components/FilePanel';
import { StatusBadge } from '../components/StatusBadge';
import { FileRecord } from '../lib/api';

export default function Host() {
  const { roomId = '' } = useParams();
  const nav = useNavigate();
  const token = useMemo(() => sessionStorage.getItem(`room:${roomId}:host_token`) || '', [roomId]);
  const otp = sessionStorage.getItem(`room:${roomId}:otp`) || '';

  const [status, setStatus] = useState<WsStatus>('connecting');
  const [viewers, setViewers] = useState(0);
  const [sharing, setSharing] = useState(false);
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [fps, setFps] = useState(12);
  const [quality, setQuality] = useState(0.7);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const wsRef = useRef<WsClient | null>(null);
  const captureRef = useRef<ScreenCapture | null>(null);

  useEffect(() => {
    if (!token) { nav('/'); return; }
    const ws = new WsClient({
      roomId, token, role: 'host',
      onStatus: setStatus,
      onError: (e) => setErr(e),
      onJson: (msg) => {
        switch (msg.type) {
          case 'joined':
          case 'participant_update':
            setViewers(msg.room?.viewer_count ?? 0);
            break;
          case 'file_manifest': setFiles(msg.files || []); break;
          case 'file_added':
            setFiles((prev) => [...prev.filter(f => f.file_id !== msg.file.file_id), msg.file]);
            break;
          case 'error': setErr(msg.message); break;
        }
      },
    });
    wsRef.current = ws;
    ws.connect();
    return () => { ws.close(); captureRef.current?.stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, token]);

  async function startShare() {
    setErr(null);
    const cap = new ScreenCapture({
      fps, quality,
      onFrame: async (blob) => {
        const buf = await blob.arrayBuffer();
        wsRef.current?.sendBinary(buf);
      },
      canSendFrame: () => (wsRef.current?.bufferedAmount() ?? 0) < 1_000_000,
      onStop: () => {
        setSharing(false);
        wsRef.current?.send({ type: 'share_stop' });
      },
    });
    try {
      await cap.start();
      captureRef.current = cap;
      setSharing(true);
      wsRef.current?.send({ type: 'share_start' });
    } catch (e: any) {
      setErr(e.message || 'Screen capture denied');
    }
  }

  function stopShare() {
    captureRef.current?.stop();
    captureRef.current = null;
    setSharing(false);
    wsRef.current?.send({ type: 'share_stop' });
  }

  function copyOtp() {
    navigator.clipboard.writeText(otp).then(() => {
      setCopied(true); setTimeout(() => setCopied(false), 1500);
    });
  }
  function copyLink() {
    const url = `${location.origin}/join?code=${otp}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopied(true); setTimeout(() => setCopied(false), 1500);
    });
  }
  function leave() {
    captureRef.current?.stop();
    wsRef.current?.close();
    sessionStorage.removeItem(`room:${roomId}:host_token`);
    sessionStorage.removeItem(`room:${roomId}:otp`);
    nav('/');
  }

  return (
    <div className="min-h-full flex flex-col">
      <header className="border-b border-line bg-panel/60 px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="font-bold text-lg">Share<span className="text-accent">Room</span></span>
          <span className="pill bg-accent/10 text-accent">Host</span>
          <StatusBadge status={status} />
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-muted">{viewers} viewer{viewers === 1 ? '' : 's'}</span>
          <button className="btn-danger" onClick={leave}>Leave</button>
        </div>
      </header>

      <main className="flex-1 grid lg:grid-cols-[1fr_360px] gap-4 p-4 min-h-0">
        <div className="flex flex-col gap-4 min-h-0">
          <div className="card p-5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6">
              <div>
                <div className="text-xs uppercase tracking-wider text-muted mb-1">Session code</div>
                <div className="font-mono text-4xl tracking-[0.3em] text-white">{otp}</div>
              </div>
              <div className="flex flex-col gap-2">
                <button className="btn-secondary" onClick={copyOtp}>{copied ? 'Copied!' : 'Copy code'}</button>
                <button className="btn-secondary" onClick={copyLink}>Copy join link</button>
              </div>
              <div className="flex-1" />
              <div className="text-xs text-muted">
                Share this code or link. Anyone with it can join as a viewer.
              </div>
            </div>
          </div>

          <div className="card p-5 flex-1 min-h-0 flex flex-col">
            <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
              <h3 className="font-semibold">Screen sharing</h3>
              <div className="flex items-center gap-3 flex-wrap">
                <label className="text-xs text-muted flex items-center gap-2">
                  FPS
                  <input type="range" min={5} max={20} value={fps}
                    onChange={(e) => setFps(+e.target.value)} className="accent-accent" />
                  <span className="w-6 text-white">{fps}</span>
                </label>
                <label className="text-xs text-muted flex items-center gap-2">
                  Quality
                  <input type="range" min={0.3} max={0.95} step={0.05} value={quality}
                    onChange={(e) => setQuality(+e.target.value)} className="accent-accent" />
                  <span className="w-8 text-white">{quality.toFixed(2)}</span>
                </label>
                {sharing ? (
                  <button className="btn-danger" onClick={stopShare}>Stop sharing</button>
                ) : (
                  <button className="btn-primary" onClick={startShare}>Start sharing</button>
                )}
              </div>
            </div>
            <div className="flex-1 min-h-0 rounded-lg border border-line bg-black/40 flex items-center justify-center">
              {sharing ? (
                <div className="text-center text-muted text-sm">
                  <div className="text-ok font-medium mb-1">● Live</div>
                  Streaming your screen to {viewers} viewer{viewers === 1 ? '' : 's'}.
                </div>
              ) : (
                <div className="text-muted text-sm text-center px-6">
                  Click "Start sharing" to select a screen, window, or tab to share.
                </div>
              )}
            </div>
            {err && <div className="text-err text-sm mt-3">{err}</div>}
          </div>
        </div>

        <aside className="min-h-0 lg:h-auto">
          <FilePanel roomId={roomId} token={token} files={files} />
        </aside>
      </main>
    </div>
  );
}
