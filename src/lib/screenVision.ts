/**
 * Invisible 30 FPS screen capture & frame-diff motion analyzer.
 * Keeps the <video> element strictly hidden offscreen — zero UI preview.
 */
export class EvScreenVision {
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private diffCanvas: HTMLCanvasElement;
  private diffCtx: CanvasRenderingContext2D | null;
  private encodeCanvas: HTMLCanvasElement;
  private encodeCtx: CanvasRenderingContext2D | null;
  private prevFrame: Uint8ClampedArray | null = null;
  private intervalId: number | null = null;
  private lastSendAt = 0;

  public active = false;

  constructor() {
    this.diffCanvas = document.createElement('canvas');
    this.diffCanvas.width = 64;
    this.diffCanvas.height = 36;
    this.diffCtx = this.diffCanvas.getContext('2d', { willReadFrequently: true });

    this.encodeCanvas = document.createElement('canvas');
    this.encodeCanvas.width = 960;
    this.encodeCanvas.height = 540;
    this.encodeCtx = this.encodeCanvas.getContext('2d');
  }

  async start(
    onFrame: (jpegBase64: string, motion: number) => void,
    onMotion: (motion: number) => void,
    onStop: () => void
  ): Promise<boolean> {
    if (this.active) return true;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 30, max: 30 },
        },
        audio: false,
      });

      this.stream = stream;
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      // Keep strictly hidden offscreen
      video.style.position = 'fixed';
      video.style.left = '-99999px';
      video.style.top = '-99999px';
      video.style.width = '1px';
      video.style.height = '1px';
      video.style.opacity = '0';
      video.style.pointerEvents = 'none';
      document.body.appendChild(video);
      await video.play();
      this.video = video;
      this.active = true;
      this.prevFrame = null;

      const track = stream.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          this.stop();
          onStop();
        };
      }

      // 30 FPS offscreen capture & motion-diff loop (~33ms)
      this.intervalId = window.setInterval(() => {
        if (!this.active || !this.video || this.video.readyState < 2) return;

        let motion = 0;
        if (this.diffCtx) {
          this.diffCtx.drawImage(this.video, 0, 0, 64, 36);
          const curr = this.diffCtx.getImageData(0, 0, 64, 36).data;
          if (this.prevFrame) {
            let diffSum = 0;
            const total = curr.length / 4;
            for (let i = 0; i < curr.length; i += 4) {
              diffSum += Math.abs(curr[i] - this.prevFrame[i]);
              diffSum += Math.abs(curr[i + 1] - this.prevFrame[i + 1]);
              diffSum += Math.abs(curr[i + 2] - this.prevFrame[i + 2]);
            }
            motion = Math.min(1, diffSum / (total * 3 * 40));
          }
          this.prevFrame = new Uint8ClampedArray(curr);
          onMotion(motion);
        }

        const now = performance.now();
        // Send JPEG frames cleanly at adaptive cadence (faster when screen changes)
        const minGap = motion > 0.04 ? 220 : 650;
        if (this.encodeCtx && now - this.lastSendAt >= minGap) {
          this.lastSendAt = now;
          const vw = this.video.videoWidth || 1280;
          const vh = this.video.videoHeight || 720;
          const scale = Math.min(1, 960 / vw);
          const ew = Math.max(320, Math.round(vw * scale));
          const eh = Math.max(180, Math.round(vh * scale));
          this.encodeCanvas.width = ew;
          this.encodeCanvas.height = eh;
          this.encodeCtx.drawImage(this.video, 0, 0, ew, eh);
          const dataUrl = this.encodeCanvas.toDataURL('image/jpeg', 0.62);
          const comma = dataUrl.indexOf(',');
          if (comma > -1) {
            onFrame(dataUrl.slice(comma + 1), motion);
          }
        }
      }, 33);

      return true;
    } catch {
      this.stop();
      return false;
    }
  }

  stop(): void {
    this.active = false;
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
      this.video.remove();
      this.video = null;
    }
    this.prevFrame = null;
  }
}
