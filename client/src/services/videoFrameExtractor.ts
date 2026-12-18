export interface ExtractedFrame {
  file: File;
  previewUrl: string;
  timestampSec: number;
}

export interface CropRect {
  left: number;   // 0..0.8
  top: number;    // 0..0.8
  right: number;  // 0.2..1
  bottom: number; // 0.2..1
}

export const CROP_PRESETS: Record<string, { label: string; rect: CropRect }> = {
  full: {
    label: 'Toàn màn hình',
    rect: { left: 0, top: 0, right: 1, bottom: 1 },
  },
  tablet: {
    label: 'Khung Tablet giữa',
    rect: { left: 0.14, top: 0.08, right: 0.86, bottom: 0.92 },
  },
  tableZoom: {
    label: 'Zoom sát bảng EMS (rõ cả tab Hôm nay)',
    rect: { left: 0.24, top: 0.17, right: 0.78, bottom: 0.85 },
  },
};

export interface VideoExtractionResult {
  frames: ExtractedFrame[];
  duration: number;
  totalSampled: number;
  skippedDuplicates: number;
}

/**
 * Extracts razor-sharp HD frames from a scrolling video with optional exact
 * CropRect (zooming tightly onto the EMS table!) and smart duplicate skipping.
 */
export async function extractFramesFromVideo(
  videoFile: File,
  options: {
    intervalSec?: number;
    maxFrames?: number;
    skipDuplicates?: boolean;
    cropRect?: CropRect;
    onProgress?: (pct: number) => void;
  } = {}
): Promise<VideoExtractionResult> {
  const intervalSec = options.intervalSec ?? 1.2;
  const maxFrames = options.maxFrames ?? 18;
  const skipDuplicates = options.skipDuplicates ?? true;
  const rect = options.cropRect ?? CROP_PRESETS.full.rect;

  const videoUrl = URL.createObjectURL(videoFile);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = videoUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () =>
        reject(new Error('Không thể đọc tệp video này. Vui lòng thử định dạng MP4/WebM.'));
    });

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;

    const timestamps: number[] = [];
    const effectiveInterval = Math.max(intervalSec, duration / Math.max(maxFrames * 1.8, 40));
    for (let t = 0.15; t < duration; t += effectiveInterval) {
      timestamps.push(Math.min(t, Math.max(0, duration - 0.1)));
    }
    if (timestamps.length === 0) {
      timestamps.push(0);
    } else if (duration > 1 && duration - timestamps[timestamps.length - 1] > 0.4) {
      timestamps.push(Math.max(0, duration - 0.12));
    }

    const left = Math.max(0, Math.min(0.85, rect.left));
    const top = Math.max(0, Math.min(0.85, rect.top));
    const right = Math.max(left + 0.12, Math.min(1, rect.right));
    const bottom = Math.max(top + 0.12, Math.min(1, rect.bottom));

    const sx = Math.round(video.videoWidth * left);
    const sy = Math.round(video.videoHeight * top);
    const sw = Math.max(32, Math.round(video.videoWidth * (right - left)));
    const sh = Math.max(32, Math.round(video.videoHeight * (bottom - top)));

    // Crisp 1600px width across cropped table = high precision digits + fast upload!
    const targetMaxWidth = 1600;
    const scale = sw > targetMaxWidth ? targetMaxWidth / sw : Math.min(1.4, targetMaxWidth / sw);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ Canvas 2D để cắt khung hình.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const diffW = 80;
    const diffH = 45;
    const diffCanvas = document.createElement('canvas');
    diffCanvas.width = diffW;
    diffCanvas.height = diffH;
    const diffCtx = diffCanvas.getContext('2d', { willReadFrequently: true });

    let prevLuma: Uint8Array | null = null;
    const frames: ExtractedFrame[] = [];
    let skippedDuplicates = 0;

    for (let i = 0; i < timestamps.length; i++) {
      if (frames.length >= maxFrames) break;
      const ts = timestamps[i];

      await new Promise<void>((resolve) => {
        const onSeeked = () => {
          video.removeEventListener('seeked', onSeeked);
          resolve();
        };
        video.addEventListener('seeked', onSeeked);
        video.currentTime = ts;
      });

      let isDuplicate = false;
      if (skipDuplicates && diffCtx) {
        diffCtx.drawImage(video, sx, sy, sw, sh, 0, 0, diffW, diffH);
        const pixels = diffCtx.getImageData(0, 0, diffW, diffH).data;
        const currLuma = new Uint8Array(diffW * diffH);
        for (let p = 0, idx = 0; p < pixels.length; p += 4, idx++) {
          currLuma[idx] = (pixels[p] * 77 + pixels[p + 1] * 150 + pixels[p + 2] * 29) >> 8;
        }
        if (prevLuma) {
          let totalDiff = 0;
          for (let idx = 0; idx < currLuma.length; idx++) {
            totalDiff += Math.abs(currLuma[idx] - prevLuma[idx]);
          }
          const avgDiff = totalDiff / currLuma.length;
          if (avgDiff < 2.2) {
            isDuplicate = true;
          }
        }
        if (!isDuplicate) {
          prevLuma = currLuma;
        }
      }

      if (isDuplicate) {
        skippedDuplicates++;
        options.onProgress?.(Math.round(((i + 1) / timestamps.length) * 100));
        continue;
      }

      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Lỗi nén khung hình video.'))),
          'image/jpeg',
          0.92
        );
      });

      const file = new File(
        [blob],
        `frame_${String(frames.length + 1).padStart(2, '0')}_${ts.toFixed(1)}s.jpg`,
        { type: 'image/jpeg' }
      );
      const previewUrl = URL.createObjectURL(blob);
      frames.push({ file, previewUrl, timestampSec: ts });
      options.onProgress?.(Math.round(((i + 1) / timestamps.length) * 100));
    }

    return {
      frames,
      duration,
      totalSampled: timestamps.length,
      skippedDuplicates,
    };
  } finally {
    URL.revokeObjectURL(videoUrl);
  }
}
