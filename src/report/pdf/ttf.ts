// Разбор TrueType ровно настолько, чтобы встроить шрифт в PDF (задача 1.5): символ → номер глифа
// (cmap, форматы 4 и 12), ширины глифов (hmtx) и метрики для FontDescriptor.

export interface TtfFont {
  /** Имя PostScript (name ID 6), например DejaVuSans-Bold. */
  postScriptName: string;
  bytes: Uint8Array;
  unitsPerEm: number;
  numGlyphs: number;
  /** [xMin, yMin, xMax, yMax] в единицах шрифта. */
  bbox: [number, number, number, number];
  ascent: number;
  descent: number;
  capHeight: number;
  italicAngle: number;
  bold: boolean;
  /** Номер глифа символа; 0 — в шрифте нет. */
  glyphOf(codePoint: number): number;
  /** Ширина глифа в единицах шрифта. */
  advanceOf(glyph: number): number;
}

interface TableRecord {
  offset: number;
  length: number;
}

export function parseTtf(bytes: Uint8Array): TtfFont {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => view.getUint16(at);
  const i16 = (at: number) => view.getInt16(at);
  const u32 = (at: number) => view.getUint32(at);
  const version = u32(0);
  if (version !== 0x00010000 && version !== 0x74727565) throw new Error('TTF: not a TrueType font');

  const tables = new Map<string, TableRecord>();
  const numTables = u16(4);
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    const tag = String.fromCharCode(bytes[rec], bytes[rec + 1], bytes[rec + 2], bytes[rec + 3]);
    tables.set(tag, { offset: u32(rec + 8), length: u32(rec + 12) });
  }
  const table = (tag: string): number => {
    const rec = tables.get(tag);
    if (!rec) throw new Error(`TTF: no ${tag} table`);
    return rec.offset;
  };

  const head = table('head');
  const unitsPerEm = u16(head + 18);
  const bbox: [number, number, number, number] = [i16(head + 36), i16(head + 38), i16(head + 40), i16(head + 42)];
  const macStyle = u16(head + 44);
  const hhea = table('hhea');
  const numberOfHMetrics = u16(hhea + 34);
  let ascent = i16(hhea + 4);
  let descent = i16(hhea + 6);
  const numGlyphs = u16(table('maxp') + 4);
  const hmtx = table('hmtx');

  let capHeight = ascent;
  const os2 = tables.get('OS/2');
  if (os2) {
    const os2Version = u16(os2.offset);
    ascent = i16(os2.offset + 68); // sTypoAscender
    descent = i16(os2.offset + 70); // sTypoDescender
    if (os2Version >= 2 && os2.length >= 90) capHeight = i16(os2.offset + 88);
  }
  const post = tables.get('post');
  const italicAngle = post ? view.getInt32(post.offset + 4) / 65536 : 0;

  const cmap = parseCmap(view, table('cmap'));

  return {
    postScriptName: readPostScriptName(bytes, view, tables.get('name')) ?? 'Font',
    bytes,
    unitsPerEm,
    numGlyphs,
    bbox,
    ascent,
    descent,
    capHeight,
    italicAngle,
    bold: (macStyle & 1) === 1,
    glyphOf: (codePoint) => cmap(codePoint),
    advanceOf(glyph) {
      const index = Math.min(glyph, numberOfHMetrics - 1);
      return u16(hmtx + index * 4);
    },
  };
}

function parseCmap(view: DataView, cmap: number): (codePoint: number) => number {
  const u16 = (at: number) => view.getUint16(at);
  const u32 = (at: number) => view.getUint32(at);
  let format4 = -1;
  let format12 = -1;
  const count = u16(cmap + 2);
  for (let i = 0; i < count; i++) {
    const rec = cmap + 4 + i * 8;
    const platform = u16(rec);
    const encoding = u16(rec + 2);
    const sub = cmap + u32(rec + 4);
    const format = u16(sub);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!unicode) continue;
    if (format === 12) format12 = sub;
    if (format === 4) format4 = sub;
  }
  if (format12 >= 0) {
    const groups = u32(format12 + 12);
    return (cp) => {
      for (let i = 0; i < groups; i++) {
        const g = format12 + 16 + i * 12;
        const start = u32(g);
        if (cp >= start && cp <= u32(g + 4)) return u32(g + 8) + (cp - start);
      }
      return 0;
    };
  }
  if (format4 < 0) throw new Error('TTF: no Unicode cmap');
  const segX2 = u16(format4 + 6);
  const ends = format4 + 14;
  const starts = ends + segX2 + 2;
  const deltas = starts + segX2;
  const rangeOffsets = deltas + segX2;
  return (cp) => {
    if (cp > 0xffff) return 0;
    for (let i = 0; i < segX2; i += 2) {
      if (cp > u16(ends + i)) continue;
      const start = u16(starts + i);
      if (cp < start) return 0;
      const delta = u16(deltas + i);
      const rangeOffset = u16(rangeOffsets + i);
      if (rangeOffset === 0) return (cp + delta) & 0xffff;
      const glyph = u16(rangeOffsets + i + rangeOffset + (cp - start) * 2);
      return glyph === 0 ? 0 : (glyph + delta) & 0xffff;
    }
    return 0;
  };
}

function readPostScriptName(bytes: Uint8Array, view: DataView, name: TableRecord | undefined): string | null {
  if (!name) return null;
  const count = view.getUint16(name.offset + 2);
  const strings = name.offset + view.getUint16(name.offset + 4);
  for (let i = 0; i < count; i++) {
    const rec = name.offset + 6 + i * 12;
    const platform = view.getUint16(rec);
    const nameId = view.getUint16(rec + 6);
    if (nameId !== 6) continue;
    const length = view.getUint16(rec + 8);
    const start = strings + view.getUint16(rec + 10);
    const raw = bytes.subarray(start, start + length);
    let text = '';
    if (platform === 3 || platform === 0) {
      for (let j = 0; j + 1 < raw.length; j += 2) text += String.fromCharCode((raw[j] << 8) | raw[j + 1]);
    } else {
      text = String.fromCharCode(...raw);
    }
    // В имени PostScript допустимы только печатные ASCII без пробелов и разделителей PDF.
    const clean = text.replace(/[^\x21-\x7e]|[()<>[\]{}/%#]/g, '');
    if (clean) return clean;
  }
  return null;
}
