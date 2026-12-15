// Минимальный разбор ASN.1 BER/DER для открепленных подписей (задача 1.4). Только чтение,
// без криптографии и без сети. Понимает неопределённую длину (0x80), которую пишут некоторые
// программы подписи, и многобайтовые номера тегов.

export interface DerNode {
  /** Класс тега: 0 universal, 1 application, 2 context-specific, 3 private. */
  cls: number;
  constructed: boolean;
  /** Номер тега внутри класса. */
  tag: number;
  /** Начало заголовка. */
  start: number;
  /** Начало и конец содержимого (без маркера конца 00 00 при неопределённой длине). */
  contentStart: number;
  contentEnd: number;
  /** Конец элемента целиком. */
  end: number;
}

export class DerError extends Error {}

/** Глубже настоящие подписи не бывают; ограничение защищает от испорченных файлов. */
const MAX_DEPTH = 64;

export const UNIVERSAL = {
  BOOLEAN: 1,
  INTEGER: 2,
  BIT_STRING: 3,
  OCTET_STRING: 4,
  NULL: 5,
  OID: 6,
  UTF8_STRING: 12,
  SEQUENCE: 16,
  SET: 17,
  NUMERIC_STRING: 18,
  PRINTABLE_STRING: 19,
  TELETEX_STRING: 20,
  IA5_STRING: 22,
  UTC_TIME: 23,
  GENERALIZED_TIME: 24,
  UNIVERSAL_STRING: 28,
  BMP_STRING: 30,
} as const;

/** Читает один элемент, начиная с `pos`; `limit` — граница, за которую он не может выходить. */
export function readNode(bytes: Uint8Array, pos: number, limit = bytes.length, depth = 0): DerNode {
  if (depth > MAX_DEPTH) throw new DerError('слишком глубокая вложенность');
  const start = pos;
  const byte = (): number => {
    if (pos >= limit) throw new DerError('неожиданный конец данных');
    return bytes[pos++];
  };
  const first = byte();
  const cls = first >> 6;
  const constructed = (first & 0x20) !== 0;
  let tag = first & 0x1f;
  if (tag === 0x1f) {
    tag = 0;
    let b: number;
    do {
      b = byte();
      tag = tag * 128 + (b & 0x7f);
      if (tag > 0xffffff) throw new DerError('слишком большой номер тега');
    } while (b & 0x80);
  }
  const lengthByte = byte();
  if (lengthByte === 0x80) {
    if (!constructed) throw new DerError('неопределённая длина у простого элемента');
    const contentStart = pos;
    while (true) {
      if (pos + 1 < limit && bytes[pos] === 0 && bytes[pos + 1] === 0) {
        return { cls, constructed, tag, start, contentStart, contentEnd: pos, end: pos + 2 };
      }
      pos = readNode(bytes, pos, limit, depth + 1).end;
    }
  }
  let length = lengthByte;
  if (lengthByte & 0x80) {
    const count = lengthByte & 0x7f;
    if (count > 4) throw new DerError('слишком длинное поле длины');
    length = 0;
    for (let i = 0; i < count; i++) length = length * 256 + byte();
  }
  const contentStart = pos;
  const end = contentStart + length;
  if (end > limit) throw new DerError('длина выходит за границы данных');
  return { cls, constructed, tag, start, contentStart, contentEnd: end, end };
}

/** Вложенные элементы составного элемента. */
export function children(bytes: Uint8Array, node: DerNode, depth = 0): DerNode[] {
  if (!node.constructed) throw new DerError('элемент не составной');
  const out: DerNode[] = [];
  for (let pos = node.contentStart; pos < node.contentEnd; ) {
    const child = readNode(bytes, pos, node.contentEnd, depth + 1);
    out.push(child);
    pos = child.end;
  }
  return out;
}

export const isUniversal = (node: DerNode | undefined, tag: number): node is DerNode =>
  !!node && node.cls === 0 && node.tag === tag;

export const isContext = (node: DerNode | undefined, tag: number): node is DerNode =>
  !!node && node.cls === 2 && node.tag === tag;

export const content = (bytes: Uint8Array, node: DerNode): Uint8Array =>
  bytes.subarray(node.contentStart, node.contentEnd);

/** Весь элемент вместе с заголовком. */
export const raw = (bytes: Uint8Array, node: DerNode): Uint8Array => bytes.subarray(node.start, node.end);

export function readOid(bytes: Uint8Array, node: DerNode): string {
  if (!isUniversal(node, UNIVERSAL.OID)) throw new DerError('ожидался OID');
  const data = content(bytes, node);
  if (!data.length) throw new DerError('пустой OID');
  const parts: number[] = [];
  let value = 0;
  for (const b of data) {
    value = value * 128 + (b & 0x7f);
    if (!(b & 0x80)) {
      parts.push(value);
      value = 0;
    }
  }
  const first = parts.shift() ?? 0;
  const head = first < 80 ? [Math.floor(first / 40), first % 40] : [2, first - 80];
  return [...head, ...parts].join('.');
}

export const toHex = (data: Uint8Array): string =>
  Array.from(data, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

const latin1 = (data: Uint8Array): string => Array.from(data, (b) => String.fromCharCode(b)).join('');

/** Строковые типы ASN.1 → текст; null — не строка. */
export function readString(bytes: Uint8Array, node: DerNode): string | null {
  if (node.cls !== 0) return null;
  const data = content(bytes, node);
  switch (node.tag) {
    case UNIVERSAL.UTF8_STRING:
      return new TextDecoder('utf-8').decode(data);
    case UNIVERSAL.PRINTABLE_STRING:
    case UNIVERSAL.IA5_STRING:
    case UNIVERSAL.NUMERIC_STRING:
    case UNIVERSAL.TELETEX_STRING:
      return latin1(data);
    case UNIVERSAL.BMP_STRING: {
      let s = '';
      for (let i = 0; i + 1 < data.length; i += 2) s += String.fromCharCode((data[i] << 8) | data[i + 1]);
      return s;
    }
    case UNIVERSAL.UNIVERSAL_STRING: {
      let s = '';
      for (let i = 0; i + 3 < data.length; i += 4) {
        s += String.fromCodePoint(((data[i] << 24) | (data[i + 1] << 16) | (data[i + 2] << 8) | data[i + 3]) >>> 0);
      }
      return s;
    }
    default:
      return null;
  }
}

const TIME = /^(\d{2}|\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:[.,](\d+))?(Z|[+-]\d{4})?$/;

/** UTCTime или GeneralizedTime → ISO 8601 в UTC (`2026-12-10T09:00:00Z`); null — не время. */
export function readTime(bytes: Uint8Array, node: DerNode): string | null {
  if (!isUniversal(node, UNIVERSAL.UTC_TIME) && !isUniversal(node, UNIVERSAL.GENERALIZED_TIME)) return null;
  const m = TIME.exec(latin1(content(bytes, node)));
  if (!m) return null;
  const [, y, mo, d, h, mi, s = '00', frac, zone = 'Z'] = m;
  if ((node.tag === UNIVERSAL.UTC_TIME) !== (y.length === 2)) return null;
  // UTCTime: годы 50–99 — 1900-е, 00–49 — 2000-е (RFC 5280, 4.1.2.5.1)
  const year = y.length === 2 ? (Number(y) >= 50 ? 1900 : 2000) + Number(y) : Number(y);
  const ms = frac ? Math.round(Number(`0.${frac}`) * 1000) : 0;
  let t = Date.UTC(year, Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s), ms);
  if (zone !== 'Z') {
    const sign = zone[0] === '-' ? -1 : 1;
    t -= sign * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(3, 5))) * 60_000;
  }
  if (Number.isNaN(t)) return null;
  return new Date(t).toISOString().replace('.000Z', 'Z');
}
