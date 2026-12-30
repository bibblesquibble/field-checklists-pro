export const MAX_LOGO_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_LOGO_WIDTH = 600;
export const MAX_LOGO_HEIGHT = 300;

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/svg+xml',
]);

const ALLOWED_EXTENSIONS = /\.(png|jpe?g|webp|svg)$/i;

export interface ProcessedLogoResult {
  dataUrl: string;
  width: number;
  height: number;
  trimmed: boolean;
}

export function processLogoImageSource(
  img: HTMLImageElement | HTMLCanvasElement,
): ProcessedLogoResult {
  const srcWidth =
    img instanceof HTMLImageElement ? img.naturalWidth || img.width : img.width;
  const srcHeight =
    img instanceof HTMLImageElement ? img.naturalHeight || img.height : img.height;

  if (!srcWidth || !srcHeight) {
    throw new Error('Logo image has invalid dimensions.');
  }

  // Cap intermediate scan canvas to avoid excessive memory on huge uploads while preserving aspect ratio
  const maxScanDim = 2000;
  const scanScale = Math.min(1, maxScanDim / Math.max(srcWidth, srcHeight));
  const scanW = Math.max(1, Math.round(srcWidth * scanScale));
  const scanH = Math.max(1, Math.round(srcHeight * scanScale));

  // 1. Draw onto transparent canvas to inspect original alpha channel
  const origCanvas = document.createElement('canvas');
  origCanvas.width = scanW;
  origCanvas.height = scanH;
  const origCtx = origCanvas.getContext('2d');
  if (!origCtx) {
    throw new Error('Canvas 2D context is unavailable.');
  }
  origCtx.clearRect(0, 0, scanW, scanH);
  origCtx.drawImage(img, 0, 0, scanW, scanH);
  const origData = origCtx.getImageData(0, 0, scanW, scanH).data;

  // 2. Draw onto white #ffffff canvas (fixes transparent PNGs cleanly for JPEG output)
  const compCanvas = document.createElement('canvas');
  compCanvas.width = scanW;
  compCanvas.height = scanH;
  const compCtx = compCanvas.getContext('2d');
  if (!compCtx) {
    throw new Error('Canvas 2D context is unavailable.');
  }
  compCtx.fillStyle = '#ffffff';
  compCtx.fillRect(0, 0, scanW, scanH);
  compCtx.drawImage(img, 0, 0, scanW, scanH);
  const compData = compCtx.getImageData(0, 0, scanW, scanH).data;

  // 3. Scan pixels to auto-trim transparent / near-white outer padding
  // A pixel is foreground if alpha > 12 on original AND composited luminance < 248.
  let minX = scanW;
  let minY = scanH;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < scanH; y += 1) {
    const rowOffset = y * scanW * 4;
    for (let x = 0; x < scanW; x += 1) {
      const i = rowOffset + x * 4;
      const origAlpha = origData[i + 3];
      if (origAlpha <= 12) continue;

      const r = compData[i];
      const g = compData[i + 1];
      const b = compData[i + 2];
      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;

      if (luminance < 248) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  let trimmed = false;
  let cropX = 0;
  let cropY = 0;
  let cropW = scanW;
  let cropH = scanH;

  if (maxX >= minX && maxY >= minY) {
    cropX = minX;
    cropY = minY;
    cropW = maxX - minX + 1;
    cropH = maxY - minY + 1;
    trimmed = cropX > 0 || cropY > 0 || cropW < scanW || cropH < scanH;
  }

  // 4. Preserve ~2% (min 4 px) clean white margin so stacked 4:3 logos & ® marks never clip
  const margin = Math.max(4, Math.round(Math.max(cropW, cropH) * 0.02));
  const paddedW = cropW + margin * 2;
  const paddedH = cropH + margin * 2;

  // 5. Downscale preserving exact aspect ratio to max 600x300 px
  const outScale = Math.min(1, MAX_LOGO_WIDTH / paddedW, MAX_LOGO_HEIGHT / paddedH);
  const outW = Math.max(1, Math.round(paddedW * outScale));
  const outH = Math.max(1, Math.round(paddedH * outScale));

  const destMarginX = Math.round(margin * outScale);
  const destMarginY = Math.round(margin * outScale);
  const destDrawW = Math.max(1, outW - destMarginX * 2);
  const destDrawH = Math.max(1, outH - destMarginY * 2);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    throw new Error('Canvas 2D context is unavailable.');
  }

  outCtx.fillStyle = '#ffffff';
  outCtx.fillRect(0, 0, outW, outH);
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';
  outCtx.drawImage(
    compCanvas,
    cropX,
    cropY,
    cropW,
    cropH,
    destMarginX,
    destMarginY,
    destDrawW,
    destDrawH,
  );

  const dataUrl = outCanvas.toDataURL('image/jpeg', 0.92);

  return {
    dataUrl,
    width: outW,
    height: outH,
    trimmed,
  };
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read logo file.'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Unable to decode logo image.'));
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export async function processCompanyLogo(file: File): Promise<ProcessedLogoResult> {
  if (!file) {
    throw new Error('No logo file selected.');
  }

  const mime = (file.type || '').toLowerCase();
  const hasAllowedType = ALLOWED_MIME_TYPES.has(mime) || ALLOWED_EXTENSIONS.test(file.name || '');
  if (!hasAllowedType) {
    throw new Error('Unsupported logo format. Please upload PNG, JPG, WEBP, or SVG.');
  }

  if (file.size > MAX_LOGO_FILE_BYTES) {
    throw new Error('Logo file exceeds the 5 MB size limit.');
  }

  const img = await loadImageFromFile(file);
  return processLogoImageSource(img);
}
