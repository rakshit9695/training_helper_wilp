import { WsStatus } from '../lib/ws';

export function StatusBadge({ status }: { status: WsStatus }) {
  const map: Record<WsStatus, { label: string; cls: string; dot: string }> = {
    connecting:   { label: 'Connecting',  cls: 'bg-warn/10 text-warn',  dot: 'bg-warn' },
    connected:    { label: 'Connected',   cls: 'bg-ok/10 text-ok',      dot: 'bg-ok' },
    reconnecting: { label: 'Reconnecting',cls: 'bg-warn/10 text-warn',  dot: 'bg-warn animate-pulse' },
    disconnected: { label: 'Disconnected',cls: 'bg-err/10 text-err',    dot: 'bg-err' },
  };
  const s = map[status];
  return (
    <span className={`pill ${s.cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}
