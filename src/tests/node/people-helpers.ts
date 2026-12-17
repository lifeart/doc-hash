// Помощники тестов справочника: синтетические картинки RGBA и чтение PNG (фильтры 0 и 1).
import { unzlibSync } from 'fflate';
import type { RgbaImage } from '@/people/image';

export function blank(width: number, height: number, rgba: [number, number, number, number] = [255, 255, 255, 255]): RgbaImage {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { width, height, data };
}

export function fillRect(
  image: RgbaImage,
  x: number,
  y: number,
  w: number,
  h: number,
  rgba: [number, number, number, number],
): RgbaImage {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) image.data.set(rgba, (yy * image.width + xx) * 4);
  }
  return image;
}

export function pixel(image: RgbaImage, x: number, y: number): number[] {
  const i = (y * image.width + x) * 4;
  return Array.from(image.data.subarray(i, i + 4));
}

/** Разбор PNG, который пишет encodePng (RGBA 8 бит, фильтры None/Sub). */
export function decodePng(bytes: Uint8Array): RgbaImage {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  let width = 0;
  let height = 0;
  const idat: Uint8Array[] = [];
  while (offset < bytes.length) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(offset + 8);
      height = view.getUint32(offset + 12);
    } else if (type === 'IDAT') {
      idat.push(data);
    }
    offset += 12 + length;
  }
  const joined = new Uint8Array(idat.reduce((a, b) => a + b.length, 0));
  let o = 0;
  for (const part of idat) {
    joined.set(part, o);
    o += part.length;
  }
  const raw = unzlibSync(joined);
  const stride = width * 4;
  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const left = filter === 1 && x >= 4 ? out[y * stride + x - 4] : 0;
      out[y * stride + x] = (v + left) & 0xff;
    }
  }
  return { width, height, data: out };
}
