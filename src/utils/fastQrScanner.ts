import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import jsQR from 'jsqr';

interface DetectedBarcode {
  rawValue?: string;
}

interface NativeBarcodeDetector {
  detect(source: ImageBitmapSource): Promise<DetectedBarcode[]>;
}

interface BarcodeDetectorCtor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

let detectorChecked = false;
let nativeDetector: NativeBarcodeDetector | null = null;

async function getNativeQrDetector(): Promise<NativeBarcodeDetector | null> {
  if (detectorChecked) return nativeDetector;
  detectorChecked = true;

  if (typeof window === 'undefined' || !('BarcodeDetector' in window)) {
    return null;
  }

  try {
    const Ctor = (window as unknown as { BarcodeDetector: BarcodeDetectorCtor }).BarcodeDetector;
    if (typeof Ctor.getSupportedFormats === 'function') {
      const formats = await Ctor.getSupportedFormats();
      if (!formats.includes('qr_code')) {
        return null;
      }
    }
    nativeDetector = new Ctor({ formats: ['qr_code'] });
    return nativeDetector;
  } catch {
    nativeDetector = null;
    return null;
  }
}

function boostContrastInPlace(data: Uint8ClampedArray): void {
  let minLum = 255;
  let maxLum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    if (lum < minLum) minLum = lum;
    if (lum > maxLum) maxLum = lum;
  }

  const range = maxLum - minLum;
  if (range < 12) return;

  const scale = 255 / range;
  for (let i = 0; i < data.length; i += 4) {
    const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    const stretched = Math.min(255, Math.max(0, Math.round((lum - minLum) * scale)));
    data[i] = stretched;
    data[i + 1] = stretched;
    data[i + 2] = stretched;
  }
}

export class QrVideoFrameScanner {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private frameCount = 0;
  private nativeDisabled = false;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
  }

  async scanFrame(video: HTMLVideoElement): Promise<string | null> {
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return null;

    this.frameCount += 1;

    // 1. Hardware-accelerated native BarcodeDetector (1–3ms)
    if (!this.nativeDisabled) {
      const detector = await getNativeQrDetector();
      if (detector) {
        try {
          const results = await detector.detect(video);
          for (const item of results) {
            const val = item.rawValue?.trim();
            if (val) return val;
          }
        } catch {
          this.nativeDisabled = true;
        }
      }
    }

    if (!this.ctx) return null;

    // 2. Fast full-frame jsQR decode on downscaled canvas (max 640px)
    const maxDim = 640;
    const scale = Math.min(1, maxDim / Math.max(vw, vh));
    const targetW = Math.max(120, Math.round(vw * scale));
    const targetH = Math.max(120, Math.round(vh * scale));

    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    this.ctx.drawImage(video, 0, 0, targetW, targetH);
    const fullImage = this.ctx.getImageData(0, 0, targetW, targetH);
    const inversionMode =
      this.frameCount % 3 === 0 ? 'attemptBoth' : 'dontInvert';

    const decoded = jsQR(fullImage.data, targetW, targetH, {
      inversionAttempts: inversionMode,
    });
    if (decoded?.data?.trim()) {
      return decoded.data.trim();
    }

    // 3. Center-region crop on alternate frames for distant/small QR badges
    if (this.frameCount % 2 === 0 && Math.min(vw, vh) >= 420) {
      const cropSize = Math.round(Math.min(vw, vh) * 0.62);
      const sx = Math.round((vw - cropSize) / 2);
      const sy = Math.round((vh - cropSize) / 2);
      const cropOut = 520;

      if (this.canvas.width !== cropOut || this.canvas.height !== cropOut) {
        this.canvas.width = cropOut;
        this.canvas.height = cropOut;
      }

      this.ctx.drawImage(video, sx, sy, cropSize, cropSize, 0, 0, cropOut, cropOut);
      const cropData = this.ctx.getImageData(0, 0, cropOut, cropOut);
      const cropDecoded = jsQR(cropData.data, cropOut, cropOut, {
        inversionAttempts: 'dontInvert',
      });
      if (cropDecoded?.data?.trim()) {
        return cropDecoded.data.trim();
      }
    }

    return null;
  }
}

async function loadImageSource(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback ke HTMLImageElement
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal memuat gambar.'));
      el.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

function tryJsQrOnCanvas(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
  enhanceContrast: boolean
): string | null {
  canvas.width = dw;
  canvas.height = dh;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, dw, dh);
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, dw, dh);

  const imgData = ctx.getImageData(0, 0, dw, dh);
  if (enhanceContrast) {
    boostContrastInPlace(imgData.data);
  }
  const res = jsQR(imgData.data, dw, dh, {
    inversionAttempts: 'attemptBoth',
  });
  return res?.data?.trim() || null;
}

export async function decodeQrFromImageFile(
  file: File,
  fallbackElementId: string = 'qr-file-reader'
): Promise<string> {
  const loaded = await loadImageSource(file);

  try {
    // 1. Native hardware BarcodeDetector (<10ms)
    const detector = await getNativeQrDetector();
    if (detector) {
      try {
        const results = await detector.detect(loaded.source as ImageBitmapSource);
        for (const item of results) {
          const val = item.rawValue?.trim();
          if (val) return val;
        }
      } catch {
        // Lanjut ke jsQR
      }
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    if (ctx && loaded.width > 0 && loaded.height > 0) {
      const w = loaded.width;
      const h = loaded.height;

      // 2. Full image pass up to 1024px
      const s1 = Math.min(1, 1024 / Math.max(w, h));
      const direct = tryJsQrOnCanvas(
        canvas,
        ctx,
        loaded.source,
        0,
        0,
        w,
        h,
        Math.max(64, Math.round(w * s1)),
        Math.max(64, Math.round(h * s1)),
        false
      );
      if (direct) return direct;

      // 3. High-contrast pass up to 1600px (foto buram / redup / silau)
      const s2 = Math.min(1, 1600 / Math.max(w, h));
      const boosted = tryJsQrOnCanvas(
        canvas,
        ctx,
        loaded.source,
        0,
        0,
        w,
        h,
        Math.max(64, Math.round(w * s2)),
        Math.max(64, Math.round(h * s2)),
        true
      );
      if (boosted) return boosted;

      // 4. Center crop pass (kartu identitas dengan margin besar)
      const cropW = Math.round(w * 0.68);
      const cropH = Math.round(h * 0.68);
      const sx = Math.round((w - cropW) / 2);
      const sy = Math.round((h - cropH) / 2);
      const s3 = Math.min(1, 1200 / Math.max(cropW, cropH));
      const cropped = tryJsQrOnCanvas(
        canvas,
        ctx,
        loaded.source,
        sx,
        sy,
        cropW,
        cropH,
        Math.max(64, Math.round(cropW * s3)),
        Math.max(64, Math.round(cropH * s3)),
        true
      );
      if (cropped) return cropped;
    }
  } finally {
    loaded.cleanup();
  }

  // 5. Fallback terakhir via html5-qrcode (ZXing) untuk perspektif miring
  let fileScanner: Html5Qrcode | null = null;
  try {
    fileScanner = new Html5Qrcode(fallbackElementId, {
      formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
      verbose: false,
    });
    const decoded = await fileScanner.scanFile(file, false);
    if (decoded?.trim()) {
      return decoded.trim();
    }
  } finally {
    try {
      fileScanner?.clear();
    } catch {
      // Abaikan error pembersihan
    }
  }

  throw new Error('QR Code tidak terbaca.');
}
