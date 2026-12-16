// Обработка картинки факсимиле: чистые функции над массивами RGBA (без DOM),
// чтобы проверять их в node. Браузер только раскодирует файл в RGBA (decode.ts).
import { encodePng } from './png';
import type { Facsimile } from './types';

export type RgbaImage = {
  width: number;
  height: number;
  /** RGBA, по 4 байта на пиксель, строка за строкой. */
  data: Uint8Array | Uint8ClampedArray;
};

export type Rect = { x: number; y: number; width: number; height: number };

/** Порог «почти белого» по яркости (0–255): светлее — фон. */
export const DEFAULT_WHITE_THRESHOLD = 235;
/** Пиксели прозрачнее этого (0–255) считаются фоном. */
export const DEFAULT_ALPHA_THRESHOLD = 16;
/** Поле вокруг подписи после обрезки, пикселей. */
export const DEFAULT_TRIM_PADDING = 4;
/** Длинная сторона сохранённой картинки не больше, пикселей. */
export const MAX_STORED_SIDE = 1200;
/**
 * Мягкий край при удалении фона: от `BG_SOFT_LOW` (непрозрачно) до `BG_SOFT_HIGH` (прозрачно).
 * Нижняя граница низкая намеренно: сглаженные края штрихов (яркость 110–240) становятся
 * полупрозрачными с «отделённым» от белого цветом и на белом выглядят ровно как в скане,
 * а на сером не дают светлой каймы. Чернила ручки темнее 110 и остаются как есть.
 */
export const BG_SOFT_LOW = 110;
export const BG_SOFT_HIGH = 240;

const luminance = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

export function createImage(width: number, height: number): RgbaImage {
  return { width, height, data: new Uint8Array(width * height * 4) };
}

/** Рамка, в которой есть «чернила»: непрозрачные и не почти белые пиксели. `null` — картинка пустая. */
export function findContentBounds(
  image: RgbaImage,
  opts: { whiteThreshold?: number; alphaThreshold?: number } = {},
): Rect | null {
  const white = opts.whiteThreshold ?? DEFAULT_WHITE_THRESHOLD;
  const alphaMin = opts.alphaThreshold ?? DEFAULT_ALPHA_THRESHOLD;
  const { width, height, data } = image;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i + 3] <= alphaMin) continue;
      if (luminance(data[i], data[i + 1], data[i + 2]) >= white) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

export function crop(image: RgbaImage, rect: Rect): RgbaImage {
  const out = createImage(rect.width, rect.height);
  for (let y = 0; y < rect.height; y++) {
    const from = ((rect.y + y) * image.width + rect.x) * 4;
    out.data.set(image.data.subarray(from, from + rect.width * 4), y * rect.width * 4);
  }
  return out;
}

/**
 * Обрезает белые и прозрачные поля, оставляя `padding` пикселей вокруг подписи
 * (в пределах исходной картинки). Пустая картинка возвращается как есть.
 */
export function trimImage(
  image: RgbaImage,
  opts: { whiteThreshold?: number; alphaThreshold?: number; padding?: number } = {},
): RgbaImage {
  const bounds = findContentBounds(image, opts);
  if (!bounds) return image;
  const pad = Math.max(0, Math.floor(opts.padding ?? DEFAULT_TRIM_PADDING));
  const x0 = Math.max(0, bounds.x - pad);
  const y0 = Math.max(0, bounds.y - pad);
  const x1 = Math.min(image.width, bounds.x + bounds.width + pad);
  const y1 = Math.min(image.height, bounds.y + bounds.height + pad);
  if (x0 === 0 && y0 === 0 && x1 === image.width && y1 === image.height) return image;
  return crop(image, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
}

/**
 * «Убрать фон»: почти белое становится прозрачным. Между `low` и `high` — мягкий край:
 * прозрачность растёт плавно, а цвет «отделяется» от белого (как «цвет в альфу»),
 * поэтому сглаженные края штрихов не дают белого ореола на сером или цветном фоне.
 */
export function removeBackground(
  image: RgbaImage,
  opts: { low?: number; high?: number } = {},
): RgbaImage {
  const low = opts.low ?? BG_SOFT_LOW;
  const high = Math.max(low + 1, opts.high ?? BG_SOFT_HIGH);
  const out = createImage(image.width, image.height);
  const src = image.data;
  const dst = out.data;
  for (let i = 0; i < src.length; i += 4) {
    const r = src[i];
    const g = src[i + 1];
    const b = src[i + 2];
    const a = src[i + 3];
    const l = luminance(r, g, b);
    if (l >= high) {
      // прозрачный пиксель: цвет обнуляем, чтобы не тащить белое в масштабирование
      continue;
    }
    if (l <= low) {
      dst[i] = r;
      dst[i + 1] = g;
      dst[i + 2] = b;
      dst[i + 3] = a;
      continue;
    }
    const f = (high - l) / (high - low); // 0..1 — доля «чернил»
    const unblend = (c: number) => Math.max(0, Math.min(255, Math.round((c - 255 * (1 - f)) / f)));
    dst[i] = unblend(r);
    dst[i + 1] = unblend(g);
    dst[i + 2] = unblend(b);
    dst[i + 3] = Math.round(a * f);
  }
  return out;
}

/** Размер после уменьшения до `maxSide` по длинной стороне. Не увеличивает. */
export function downscaleSize(
  width: number,
  height: number,
  maxSide: number = MAX_STORED_SIDE,
): { width: number; height: number } {
  const longer = Math.max(width, height);
  if (longer <= maxSide) return { width, height };
  const k = maxSide / longer;
  return {
    width: Math.max(1, Math.round(width * k)),
    height: Math.max(1, Math.round(height * k)),
  };
}

/** Усреднение по площади в одном направлении, на предумноженной альфе (без тёмных/светлых каёмок). */
function resampleAxis(
  src: Float32Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  horizontal: boolean,
): Float32Array {
  const out = new Float32Array(dstW * dstH * 4);
  const srcLen = horizontal ? srcW : srcH;
  const dstLen = horizontal ? dstW : dstH;
  const lines = horizontal ? srcH : srcW;
  const scale = srcLen / dstLen;
  for (let line = 0; line < lines; line++) {
    for (let d = 0; d < dstLen; d++) {
      const start = d * scale;
      const end = start + scale;
      let acc0 = 0;
      let acc1 = 0;
      let acc2 = 0;
      let acc3 = 0;
      for (let s = Math.floor(start); s < Math.min(srcLen, Math.ceil(end)); s++) {
        const w = Math.min(end, s + 1) - Math.max(start, s);
        if (w <= 0) continue;
        const i = (horizontal ? line * srcW + s : s * srcW + line) * 4;
        acc0 += src[i] * w;
        acc1 += src[i + 1] * w;
        acc2 += src[i + 2] * w;
        acc3 += src[i + 3] * w;
      }
      const o = (horizontal ? line * dstW + d : d * dstW + line) * 4;
      out[o] = acc0 / scale;
      out[o + 1] = acc1 / scale;
      out[o + 2] = acc2 / scale;
      out[o + 3] = acc3 / scale;
    }
  }
  return out;
}

/** Уменьшение до `width`×`height` усреднением по площади. Для увеличения не предназначено. */
export function resize(image: RgbaImage, width: number, height: number): RgbaImage {
  if (width === image.width && height === image.height) return image;
  const n = image.width * image.height;
  const pre = new Float32Array(n * 4);
  for (let i = 0; i < n * 4; i += 4) {
    const a = image.data[i + 3] / 255;
    pre[i] = image.data[i] * a;
    pre[i + 1] = image.data[i + 1] * a;
    pre[i + 2] = image.data[i + 2] * a;
    pre[i + 3] = image.data[i + 3];
  }
  const h = resampleAxis(pre, image.width, image.height, width, image.height, true);
  const v = resampleAxis(h, width, image.height, width, height, false);
  const out = createImage(width, height);
  for (let i = 0; i < width * height * 4; i += 4) {
    const alpha = v[i + 3];
    out.data[i + 3] = Math.round(alpha);
    if (alpha > 0) {
      const k = 255 / alpha;
      out.data[i] = Math.min(255, Math.round(v[i] * k));
      out.data[i + 1] = Math.min(255, Math.round(v[i + 1] * k));
      out.data[i + 2] = Math.min(255, Math.round(v[i + 2] * k));
    }
  }
  return out;
}

/** Уменьшает так, чтобы длинная сторона была не больше `maxSide`. Маленькие картинки не трогает. */
export function downscale(image: RgbaImage, maxSide: number = MAX_STORED_SIDE): RgbaImage {
  const size = downscaleSize(image.width, image.height, maxSide);
  return resize(image, size.width, size.height);
}

export type ProcessOptions = {
  /** Сделать почти белый фон прозрачным. */
  removeBackground?: boolean;
  /** Порог «почти белого» для обрезки полей. */
  whiteThreshold?: number;
  padding?: number;
  maxSide?: number;
};

export type ProcessResult =
  | { ok: true; image: RgbaImage }
  | { ok: false; reason: 'empty' };

/** Весь конвейер: убрать фон (по желанию) → обрезать поля → уменьшить. */
export function processFacsimile(image: RgbaImage, opts: ProcessOptions = {}): ProcessResult {
  let current = opts.removeBackground ? removeBackground(image) : image;
  if (!findContentBounds(current, { whiteThreshold: opts.whiteThreshold })) {
    return { ok: false, reason: 'empty' };
  }
  current = trimImage(current, { whiteThreshold: opts.whiteThreshold, padding: opts.padding });
  current = downscale(current, opts.maxSide ?? MAX_STORED_SIDE);
  return { ok: true, image: current };
}

export function toFacsimile(image: RgbaImage): Facsimile {
  return { png: encodePng(image.data, image.width, image.height), width: image.width, height: image.height };
}
