/**
 * Captures the screen via getDisplayMedia and emits encoded image frames at a
 * target FPS. Each frame is drawn to an offscreen canvas, then encoded via
 * canvas.toBlob with configurable quality. Caller decides what to do with
 * the resulting Blob (typically: send over WebSocket).
 */
export interface ScreenCaptureOptions {
  fps: number;
  quality: number;       // 0..1
  mime?: string;         // 'image/jpeg' | 'image/webp'
  onFrame: (blob: Blob) => void;
  onStop?: () => void;
  canSendFrame?: () => boolean; // backpressure hook
}

export class ScreenCapture {
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private timer: number | null = null;
  private busy = false;

  constructor(private opts: ScreenCaptureOptions) {}

  async start(): Promise<MediaStream> {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: this.opts.fps },
      audio: false,
    });
    this.stream = stream;
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    await video.play();
    this.video = video;

    const track = stream.getVideoTracks()[0];
    const { width = 1280, height = 720 } = track.getSettings();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');

    track.onended = () => this.stop();

    const interval = Math.max(33, Math.floor(1000 / this.opts.fps));
    this.timer = window.setInterval(() => this._tick(), interval);
    return stream;
  }

  stop() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video = null;
    this.canvas = null;
    this.ctx = null;
    this.opts.onStop?.();
  }

  isRunning() { return this.timer !== null; }

  private _tick() {
    if (this.busy) return;
    if (this.opts.canSendFrame && !this.opts.canSendFrame()) return;
    const v = this.video, c = this.canvas, ctx = this.ctx;
    if (!v || !c || !ctx || v.readyState < 2) return;
    this.busy = true;
    try { ctx.drawImage(v, 0, 0, c.width, c.height); }
    catch { this.busy = false; return; }
    c.toBlob(
      (blob) => {
        this.busy = false;
        if (blob) this.opts.onFrame(blob);
      },
      this.opts.mime || 'image/jpeg',
      this.opts.quality,
    );
  }
}
