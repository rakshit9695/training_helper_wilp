import { useEffect, useRef, useState } from 'react';
import { api, FileRecord } from '../lib/api';

interface Props {
  roomId: string;
  token: string;
  files: FileRecord[];
}

function fmt(size: number) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  if (size < 1024 * 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`;
  return `${(size / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function FilePanel({ roomId, token, files }: Props) {
  const [uploading, setUploading] = useState<{ name: string; pct: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(t);
  }, [error]);

  async function onUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading({ name: file.name, pct: 0 });
    setError(null);
    try {
      await api.uploadFile(roomId, token, file, (pct) =>
        setUploading({ name: file.name, pct })
      );
    } catch (err: any) {
      setError(err.message || 'upload failed');
    } finally {
      setUploading(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div className="card p-4 flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold">Shared files</h3>
        <span className="text-xs text-muted">{files.length} item{files.length === 1 ? '' : 's'}</span>
      </div>
      <input ref={inputRef} type="file" className="hidden" onChange={onUpload} />
      <button
        className="btn-secondary mb-3"
        disabled={!!uploading}
        onClick={() => inputRef.current?.click()}
      >
        {uploading ? `Uploading ${uploading.name}… ${uploading.pct.toFixed(0)}%` : 'Upload file'}
      </button>
      {error && <div className="text-err text-sm mb-2">{error}</div>}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
        {files.length === 0 && (
          <div className="text-muted text-sm py-6 text-center">No files yet.</div>
        )}
        {files.map((f) => (
          <a
            key={f.file_id}
            href={api.downloadUrl(roomId, f.file_id, token)}
            className="flex items-center justify-between rounded-lg border border-line bg-panel2 hover:bg-line/60 px-3 py-2 transition-colors"
            download={f.filename}
          >
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">{f.filename}</div>
              <div className="text-xs text-muted">
                {fmt(f.size)} · {f.uploader} · {new Date(f.uploaded_at * 1000).toLocaleTimeString()}
              </div>
            </div>
            <span className="text-accent text-xs ml-3 shrink-0">Download</span>
          </a>
        ))}
      </div>
    </div>
  );
}
