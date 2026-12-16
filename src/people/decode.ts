// Браузерная часть: файл → RGBA через холст. Вся обработка — в image.ts (чистые функции).
import { downscaleSize, type RgbaImage } from './image';
import { checkUploadedImage } from './upload-check';
import { t } from '@/utils/t';

/** Огромные сканы сначала уменьшает сам браузер, чтобы не держать в памяти десятки мегапикселей. */
export const DECODE_MAX_SIDE = 2400;

export class FacsimileError extends Error {}

type Drawable = CanvasImageSource & { width: number; height: number };

async function loadDrawable(file: Blob): Promise<{ source: Drawable; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    return { source: bitmap, close: () => bitmap.close() };
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return {
      source: Object.assign(img, { width: img.naturalWidth, height: img.naturalHeight }),
      close: () => URL.revokeObjectURL(url),
    };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/** PNG/JPEG → RGBA. Ошибки — FacsimileError с текстом для пользователя. */
export async function decodeImageFile(file: Blob): Promise<RgbaImage> {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const problem = checkUploadedImage(file.size, head);
  if (problem) throw new FacsimileError(problem);
  let loaded: { source: Drawable; close: () => void };
  try {
    loaded = await loadDrawable(file);
  } catch {
    throw new FacsimileError(t.facsimile_unreadable);
  }
  try {
    const { source } = loaded;
    if (!source.width || !source.height) throw new FacsimileError(t.facsimile_unreadable);
    const size = downscaleSize(source.width, source.height, DECODE_MAX_SIDE);
    return canvasToRgba(size.width, size.height, (ctx) => {
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, 0, 0, size.width, size.height);
    });
  } finally {
    loaded.close();
  }
}

export function canvasToRgba(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): RgbaImage {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new FacsimileError(t.facsimile_unreadable);
  draw(ctx);
  const data = ctx.getImageData(0, 0, width, height).data;
  return { width, height, data };
}

/** Снимок холста подписи. */
export function readCanvas(canvas: HTMLCanvasElement): RgbaImage {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new FacsimileError(t.facsimile_unreadable);
  return { width: canvas.width, height: canvas.height, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
}
