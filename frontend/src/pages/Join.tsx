import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';

export default function Join() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [code, setCode] = useState(params.get('code') || '');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    const otp = code.replace(/\D/g, '').slice(0, 6);
    if (otp.length !== 6) { setErr('Code must be 6 digits'); return; }
    setLoading(true); setErr(null);
    try {
      const r = await api.joinRoom(otp);
      sessionStorage.setItem(`room:${r.room_id}:viewer_token`, r.viewer_token);
      nav(`/viewer/${r.room_id}`);
    } catch (e: any) {
      setErr(e.message || 'Failed to join');
    } finally { setLoading(false); }
  }

  // Auto-submit if code came from URL
  useEffect(() => {
    if (params.get('code') && code.length === 6) submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="min-h-full flex items-center justify-center p-6">
      <form onSubmit={submit} className="card p-6 w-full max-w-sm">
        <h2 className="text-xl font-semibold mb-1">Join a session</h2>
        <p className="text-muted text-sm mb-5">Enter the 6-digit code from your host.</p>
        <input
          autoFocus
          className="input text-center text-2xl tracking-[0.5em] font-mono"
          inputMode="numeric"
          maxLength={6}
          placeholder="••••••"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        />
        {err && <div className="text-err text-sm mt-3">{err}</div>}
        <button className="btn-primary w-full mt-5" disabled={loading || code.length !== 6}>
          {loading ? 'Joining…' : 'Join'}
        </button>
        <button type="button" className="text-muted text-sm mt-3 w-full hover:text-white" onClick={() => nav('/')}>
          Cancel
        </button>
      </form>
    </div>
  );
}
