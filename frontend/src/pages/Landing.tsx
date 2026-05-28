import { Link, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../lib/api';

export default function Landing() {
  const nav = useNavigate();
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function startSession() {
    setLoading(true); setErr(null);
    try {
      const r = await api.createRoom();
      sessionStorage.setItem(`room:${r.room_id}:host_token`, r.host_token);
      sessionStorage.setItem(`room:${r.room_id}:otp`, r.otp);
      nav(`/host/${r.room_id}`);
    } catch (e: any) {
      setErr(e.message || 'failed to start session');
    } finally { setLoading(false); }
  }

  return (
    <div className="min-h-full flex items-center justify-center p-6">
      <div className="w-full max-w-3xl">
        <div className="text-center mb-10">
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight">
            Share<span className="text-accent">Room</span>
          </h1>
          <p className="text-muted mt-3">
            Ephemeral screen and file sharing — no accounts, just a 6-digit code.
          </p>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="card p-6">
            <h2 className="text-lg font-semibold mb-2">Start a session</h2>
            <p className="text-sm text-muted mb-5">
              Host your screen and share files. You'll get a code to share.
            </p>
            <button className="btn-primary w-full" onClick={startSession} disabled={loading}>
              {loading ? 'Creating…' : 'Start a Session'}
            </button>
            {err && <div className="text-err text-sm mt-3">{err}</div>}
          </div>
          <div className="card p-6">
            <h2 className="text-lg font-semibold mb-2">Join with code</h2>
            <p className="text-sm text-muted mb-5">
              Enter the 6-digit code shared with you.
            </p>
            <Link to="/join" className="btn-secondary w-full">Join with Code</Link>
          </div>
        </div>
        <div className="text-center text-xs text-muted mt-10">
          Rooms expire when the host leaves. Files are deleted on expiry.
        </div>
      </div>
    </div>
  );
}
