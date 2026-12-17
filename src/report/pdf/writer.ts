// Минимальный писатель PDF 1.7 (задача 1.5): страницы A4, текст встроенным TrueType-шрифтом
// (Type0 / CIDFontType2, Identity-H, ToUnicode — текст ищется и копируется, кириллица без потерь),
// линии и цвет. Потоки сжаты FlateDecode (fflate). Без сторонних PDF-библиотек, без сети и eval.
import { zlibSync } from 'fflate';
import type { TtfFont } from './ttf';

export const A4 = { width: 595.28, height: 841.89 } as const;

export type Rgb = readonly [number, number, number];

export interface PdfInfo {
  title: string;
  subject?: string;
  creationDate: Date;
}

class EmbeddedFont {
  /** Глиф → текст, который он изображает (для ToUnicode). */
  readonly used = new Map<number, string>();
  private readonly fallback: number;

  constructor(
    readonly resourceName: string,
    readonly font: TtfFont,
  ) {
    this.fallback = font.glyphOf(0x3f); // «?» вместо символа, которого нет в шрифте
  }

  glyphs(text: string): { glyph: number; char: string }[] {
    const out: { glyph: number; char: string }[] = [];
    for (const char of text) {
      const cp = char.codePointAt(0) ?? 0;
      if (cp < 0x20 && cp !== 0x09) continue;
      const glyph = cp === 0x09 ? this.font.glyphOf(0x20) : this.font.glyphOf(cp) || this.fallback;
      out.push({ glyph, char: glyph === this.fallback && cp !== 0x3f ? '?' : char === '\t' ? ' ' : char });
    }
    return out;
  }

  /** Ширина текста в пунктах при размере `size`. */
  measure(text: string, size: number): number {
    let units = 0;
    for (const { glyph } of this.glyphs(text)) units += this.font.advanceOf(glyph);
    return (units / this.font.unitsPerEm) * size;
  }

  /** Строка для оператора Tj: <hex номеров глифов>. */
  encode(text: string): string {
    let hex = '';
    for (const { glyph, char } of this.glyphs(text)) {
      if (!this.used.has(glyph)) this.used.set(glyph, char);
      hex += glyph.toString(16).padStart(4, '0');
    }
    return `<${hex}>`;
  }

  width(glyph: number): number {
    return Math.round((this.font.advanceOf(glyph) * 1000) / this.font.unitsPerEm);
  }
}

const num = (n: number) => (Math.round(n * 100) / 100).toString();
const color = (c: Rgb) => c.map(num).join(' ');

/** Строка PDF в UTF-16BE с BOM, шестнадцатерично: подходит для любого текста. */
function textString(text: string): string {
  let hex = 'FEFF';
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `<${hex}>`;
}

/** D:YYYYMMDDHHmmSSZ (UTC). */
function pdfDate(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return (
    `D:${date.getUTCFullYear()}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}` +
    `${p(date.getUTCHours())}${p(date.getUTCMinutes())}${p(date.getUTCSeconds())}Z`
  );
}

function toUnicodeCMap(used: Map<number, string>): string {
  const entries = [...used].sort((a, b) => a[0] - b[0]);
  const blocks: string[] = [];
  for (let i = 0; i < entries.length; i += 100) {
    const chunk = entries.slice(i, i + 100);
    blocks.push(
      `${chunk.length} beginbfchar\n` +
        chunk
          .map(([glyph, text]) => {
            let hex = '';
            for (let j = 0; j < text.length; j++) hex += text.charCodeAt(j).toString(16).padStart(4, '0');
            return `<${glyph.toString(16).padStart(4, '0')}> <${hex}>`;
          })
          .join('\n') +
        '\nendbfchar',
    );
  }
  return (
    '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n' +
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n' +
    '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n' +
    '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n' +
    blocks.join('\n') +
    '\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend'
  );
}

/** Массив /W: подряд идущие глифы одной группой «первый [ширины…]». */
function widthsArray(font: EmbeddedFont): string {
  const glyphs = [...font.used.keys()].sort((a, b) => a - b);
  const groups: string[] = [];
  let i = 0;
  while (i < glyphs.length) {
    const start = glyphs[i];
    const widths = [font.width(start)];
    while (i + 1 < glyphs.length && glyphs[i + 1] === glyphs[i] + 1) {
      i++;
      widths.push(font.width(glyphs[i]));
    }
    groups.push(`${start} [${widths.join(' ')}]`);
    i++;
  }
  return `[${groups.join(' ')}]`;
}

const encoder = new TextEncoder();
/** Байты строки из одних ASCII-символов (всё, кроме двоичных потоков, у нас ASCII). */
const ascii = (text: string) => encoder.encode(text);

export class PdfWriter {
  private readonly fonts = new Map<string, EmbeddedFont>();
  private readonly pages: string[][] = [];

  constructor(fonts: Record<string, TtfFont>) {
    Object.entries(fonts).forEach(([key, font], i) => this.fonts.set(key, new EmbeddedFont(`F${i + 1}`, font)));
  }

  get pageCount(): number {
    return this.pages.length;
  }

  addPage(): number {
    this.pages.push([]);
    return this.pages.length - 1;
  }

  private font(key: string): EmbeddedFont {
    const font = this.fonts.get(key);
    if (!font) throw new Error(`PDF: unknown font ${key}`);
    return font;
  }

  measure(text: string, font: string, size: number): number {
    return this.font(font).measure(text, size);
  }

  /** Строка текста; (x, y) — начало базовой линии, от левого нижнего угла страницы. */
  text(page: number, x: number, y: number, text: string, font: string, size: number, rgb: Rgb = [0, 0, 0]): void {
    const f = this.font(font);
    this.pages[page].push(`BT ${color(rgb)} rg /${f.resourceName} ${num(size)} Tf ${num(x)} ${num(y)} Td ${f.encode(text)} Tj ET`);
  }

  line(page: number, x1: number, y1: number, x2: number, y2: number, width = 0.5, rgb: Rgb = [0, 0, 0]): void {
    this.pages[page].push(`${color(rgb)} RG ${num(width)} w ${num(x1)} ${num(y1)} m ${num(x2)} ${num(y2)} l S`);
  }

  toBytes(info: PdfInfo): Uint8Array {
    const chunks: Uint8Array[] = [];
    const offsets: number[] = [];
    let length = 0;
    const push = (bytes: Uint8Array) => {
      chunks.push(bytes);
      length += bytes.length;
    };
    let nextId = 1;
    const reserve = () => nextId++;
    const object = (id: number, body: string) => {
      offsets[id] = length;
      push(ascii(`${id} 0 obj\n${body}\nendobj\n`));
    };
    const stream = (id: number, dict: string, data: Uint8Array) => {
      offsets[id] = length;
      push(ascii(`${id} 0 obj\n<< ${dict} /Length ${data.length} >>\nstream\n`));
      push(data);
      push(ascii('\nendstream\nendobj\n'));
    };

    push(ascii('%PDF-1.7\n'));
    push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // двоичный комментарий: файл не текстовый

    const catalogId = reserve();
    const pagesId = reserve();
    const infoId = reserve();
    const used = [...this.fonts.values()].filter((f) => f.used.size > 0);
    const fontIds = new Map(used.map((f) => [f, reserve()]));
    const pageIds = this.pages.map(() => reserve());
    const contentIds = this.pages.map(() => reserve());

    object(catalogId, `<< /Type /Catalog /Pages ${pagesId} 0 R /Lang (ru-RU) >>`);
    object(pagesId, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`);
    object(
      infoId,
      `<< /Title ${textString(info.title)}${info.subject ? ` /Subject ${textString(info.subject)}` : ''}` +
        ` /Producer (doc-hash) /CreationDate (${pdfDate(info.creationDate)}) >>`,
    );

    const resources = `<< /Font << ${used.map((f) => `/${f.resourceName} ${fontIds.get(f)} 0 R`).join(' ')} >> >>`;
    this.pages.forEach((ops, i) => {
      object(
        pageIds[i],
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${A4.width} ${A4.height}] ` +
          `/Resources ${resources} /Contents ${contentIds[i]} 0 R >>`,
      );
      stream(contentIds[i], '/Filter /FlateDecode', zlibSync(ascii(ops.join('\n')), { level: 6 }));
    });

    for (const f of used) {
      const { font } = f;
      const scale = (v: number) => Math.round((v * 1000) / font.unitsPerEm);
      const cidId = reserve();
      const descriptorId = reserve();
      const fileId = reserve();
      const toUnicodeId = reserve();
      const name = font.postScriptName;
      object(
        fontIds.get(f)!,
        `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H ` +
          `/DescendantFonts [${cidId} 0 R] /ToUnicode ${toUnicodeId} 0 R >>`,
      );
      object(
        cidId,
        `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} ` +
          '/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> ' +
          `/FontDescriptor ${descriptorId} 0 R /DW 1000 /W ${widthsArray(f)} /CIDToGIDMap /Identity >>`,
      );
      object(
        descriptorId,
        `<< /Type /FontDescriptor /FontName /${name} /Flags 32 ` +
          `/FontBBox [${font.bbox.map(scale).join(' ')}] /ItalicAngle ${num(font.italicAngle)} ` +
          `/Ascent ${scale(font.ascent)} /Descent ${scale(font.descent)} /CapHeight ${scale(font.capHeight)} ` +
          `/StemV ${font.bold ? 140 : 80} /FontFile2 ${fileId} 0 R >>`,
      );
      stream(fileId, `/Filter /FlateDecode /Length1 ${font.bytes.length}`, zlibSync(font.bytes, { level: 6 }));
      stream(toUnicodeId, '/Filter /FlateDecode', zlibSync(ascii(toUnicodeCMap(f.used)), { level: 6 }));
    }

    const xrefAt = length;
    const count = nextId;
    let xref = `xref\n0 ${count}\n0000000000 65535 f \n`;
    for (let id = 1; id < count; id++) xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
    push(ascii(xref));
    push(ascii(`trailer\n<< /Size ${count} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`));

    const out = new Uint8Array(length);
    let at = 0;
    for (const chunk of chunks) {
      out.set(chunk, at);
      at += chunk.length;
    }
    return out;
  }
}
