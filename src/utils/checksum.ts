// Контрольная сумма CRC32 для ИУЛ и заключения (задача 0.4).
// CRC32 здесь — CRC-32/IEEE (как в zip, zlib и hash-wasm createCRC32).
// В ИУЛ её пишут 8 знаками заглавными, в заключениях — строчными.

export type HexCase = 'upper' | 'lower';

export type ChecksumComparison =
  | 'match'
  | 'leading-zero-dropped'
  | 'mismatch'
  | 'invalid';

/** Нормализует CRC32 к 8 hex-символам с ведущими нулями. */
export function formatCrc32(value: string | number, hexCase: HexCase = 'upper'): string {
  const hex =
    typeof value === 'number'
      ? (value >>> 0).toString(16)
      : value.replace(/[\s ]/g, '').replace(/^0x/i, '');
  if (!/^[0-9a-f]{1,8}$/i.test(hex)) {
    throw new Error(`Not a CRC32 value: ${value}`);
  }
  const padded = hex.padStart(8, '0');
  return hexCase === 'upper' ? padded.toUpperCase() : padded.toLowerCase();
}

/** Сравнивает сумму, записанную в УЛ, с посчитанной по файлу. */
export function compareCrc32(written: string, actual: string): ChecksumComparison {
  const w = written.replace(/[\s ]/g, '').toUpperCase();
  const a = actual.replace(/[\s ]/g, '').toUpperCase();
  if (!/^[0-9A-F]{1,8}$/.test(w) || !/^[0-9A-F]{8}$/.test(a)) return 'invalid';
  if (w === a) return 'match';
  if (w.length < 8 && w.padStart(8, '0') === a) return 'leading-zero-dropped';
  return 'mismatch';
}
