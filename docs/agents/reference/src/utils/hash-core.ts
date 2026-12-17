// Ядро хэширования для воркера (задача 0.3): один проход по потоку, свои хэшеры на каждый вызов.
import { createCRC32, createMD5, createSHA1, createSHA256 } from 'hash-wasm';

export type HashAlgorithm = 'md5' | 'sha1' | 'sha256' | 'crc32';

const factories = {
  md5: createMD5,
  sha1: createSHA1,
  sha256: createSHA256,
  crc32: createCRC32,
} as const;

export type HashResult = Partial<Record<HashAlgorithm, string>>;

/** Возвращает суммы в нижнем регистре; форматирование для УЛ — formatCrc32. */
export async function hashBlob(
  blob: Blob,
  algos: HashAlgorithm[],
  onProgress?: (bytesDone: number, bytesTotal: number) => void,
  signal?: AbortSignal,
): Promise<HashResult> {
  const unique = [...new Set(algos)];
  const hashers = await Promise.all(unique.map((a) => factories[a]()));
  hashers.forEach((h) => h.init());
  const reader = blob.stream().getReader();
  let done = 0;
  try {
    for (;;) {
      if (signal?.aborted) throw new DOMException('Hashing was cancelled', 'AbortError');
      const { value, done: finished } = await reader.read();
      if (finished) break;
      for (const h of hashers) h.update(value);
      done += value.byteLength;
      onProgress?.(done, blob.size);
    }
  } finally {
    reader.releaseLock();
  }
  const out: HashResult = {};
  unique.forEach((a, i) => (out[a] = hashers[i].digest()));
  return out;
}
