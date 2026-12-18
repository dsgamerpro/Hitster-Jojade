// QR-Scanner: nutzt den eingebauten BarcodeDetector (z. B. Chrome/Android),
// sonst jsQR als Fallback (z. B. iPhone/Safari).
import { JSQR_URL, loadScript } from './common.js?v=10';

let decoderPromise = null;

async function createDecoder() {
  if ('BarcodeDetector' in window) {
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats();
      if (formats.includes('qr_code')) {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        return {
          native: true,
          async decode(source) {
            const res = await detector.detect(source);
            return res.length ? res[0].rawValue : null;
          },
        };
      }
    } catch { /* weiter mit jsQR */ }
  }
  await loadScript(JSQR_URL);
  return {
    native: false,
    async decode(source, { thorough = false } = {}) {
      const canvas = source;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const res = window.jsQR(img.data, img.width, img.height, { inversionAttempts: thorough ? 'attemptBoth' : 'dontInvert' });
      return res ? res.data : null;
    },
  };
}

function getDecoder() {
  if (!decoderPromise) decoderPromise = createDecoder().catch((e) => { decoderPromise = null; throw e; });
  return decoderPromise;
}

/** QR-Code aus einem Foto (File/Blob) lesen. */
export async function decodeImageFile(file) {
  const decoder = await getDecoder();
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d', { willReadFrequently: true }).drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close && bitmap.close();
  return decoder.decode(canvas, { thorough: true });
}

export class Scanner {
  constructor(video, { onCode }) {
    this.video = video;
    this.onCode = onCode;
    this.stream = null;
    this.running = false;
    this.canvas = document.createElement('canvas');
    this.lastTick = 0;
    this.busy = false;
  }

  async start() {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      const err = new Error('Die Kamera geht nur über eine https-Adresse.');
      err.name = 'InsecureContext';
      throw err;
    }
    this.decoder = await getDecoder();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
    this.video.srcObject = this.stream;
    this.video.setAttribute('playsinline', '');
    this.video.muted = true;
    await this.video.play();
    this.running = true;
    this.loop();
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  get torchSupported() {
    const track = this.stream?.getVideoTracks()[0];
    const caps = track?.getCapabilities ? track.getCapabilities() : {};
    return !!caps.torch;
  }

  async setTorch(on) {
    const track = this.stream?.getVideoTracks()[0];
    if (!track) return;
    try { await track.applyConstraints({ advanced: [{ torch: on }] }); } catch { /* egal */ }
  }

  loop() {
    if (!this.running) return;
    this.raf = requestAnimationFrame(() => this.loop());
    const now = performance.now();
    const interval = this.decoder.native ? 120 : 220;
    if (this.busy || now - this.lastTick < interval) return;
    const v = this.video;
    if (v.readyState < 2 || !v.videoWidth) return;
    this.lastTick = now;
    this.busy = true;
    this.scanFrame().then((text) => {
      this.busy = false;
      if (text && this.running) this.onCode(text);
    }, () => { this.busy = false; });
  }

  async scanFrame() {
    const v = this.video;
    if (this.decoder.native) return this.decoder.decode(v);
    // Mittleres Quadrat ausschneiden und verkleinern – schneller und robuster.
    const side = Math.min(v.videoWidth, v.videoHeight) * 0.8;
    const sx = (v.videoWidth - side) / 2;
    const sy = (v.videoHeight - side) / 2;
    const size = Math.min(520, Math.round(side));
    this.canvas.width = size;
    this.canvas.height = size;
    this.canvas.getContext('2d', { willReadFrequently: true }).drawImage(v, sx, sy, side, side, 0, 0, size, size);
    return this.decoder.decode(this.canvas);
  }
}
