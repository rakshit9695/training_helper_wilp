/**
 * Robust WebSocket client with auto-reconnect (exponential backoff) and a
 * pluggable message handler. Reconnects until `close()` is invoked.
 */
import { WS_BASE } from './api';

export type WsStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface WsClientOptions {
  roomId: string;
  token: string;
  role: 'host' | 'viewer';
  onStatus?: (s: WsStatus) => void;
  onJson?: (msg: any) => void;
  onBinary?: (buf: ArrayBuffer) => void;
  onError?: (e: string) => void;
}

export class WsClient {
  private ws: WebSocket | null = null;
  private closedByUser = false;
  private attempts = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;

  constructor(private opts: WsClientOptions) {}

  connect() {
    this.closedByUser = false;
    this._open();
  }

  close() {
    this.closedByUser = true;
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
    if (this.ws) { try { this.ws.close(); } catch {} this.ws = null; }
    this.opts.onStatus?.('disconnected');
  }

  send(obj: any) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj));
    }
  }

  sendBinary(buf: ArrayBuffer | Blob) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(buf as any);
  }

  bufferedAmount(): number {
    return this.ws?.bufferedAmount ?? 0;
  }

  private _open() {
    this.opts.onStatus?.(this.attempts === 0 ? 'connecting' : 'reconnecting');
    const url = `${WS_BASE}/ws/${this.opts.roomId}?token=${encodeURIComponent(this.opts.token)}&role=${this.opts.role}`;
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onopen = () => {
      this.attempts = 0;
      this.opts.onStatus?.('connected');
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => this.send({ type: 'ping', ts: Date.now() }), 15000);
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        try { this.opts.onJson?.(JSON.parse(ev.data)); } catch {}
      } else if (ev.data instanceof ArrayBuffer) {
        this.opts.onBinary?.(ev.data);
      }
    };
    ws.onerror = () => this.opts.onError?.('websocket error');
    ws.onclose = () => {
      if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
      if (this.closedByUser) return;
      this.attempts += 1;
      const delay = Math.min(1000 * 2 ** Math.min(this.attempts, 6), 15000);
      this.opts.onStatus?.('reconnecting');
      this.reconnectTimer = window.setTimeout(() => this._open(), delay);
    };
  }
}
