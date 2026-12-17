// Ядро хэширования (задача 0.3): один проход по потоку, все выбранные алгоритмы
// на каждом куске, свои экземпляры хэшеров на каждый вызов. Без DOM и GXT —
// работает в воркере, в основном потоке и в node.
import { createCRC32, createMD5, createSHA1, createSHA256 } from 'hash-wasm';

export type HashAlgorithm = 'md5' | 'sha1' | 'sha256' | 'crc32';

export type HashResult = Partial<Record<HashAlgorithm, string>>;

export type HashProgress = (bytesDone: number, bytesTotal: number) => void;

const factories = {
  md5: createMD5,
  sha1: createSHA1,
  sha256: createSHA256,
  crc32: createCRC32,
} as const;

function abortError() {
  return new DOMException('Hashing was cancelled', 'AbortError');
}

/**
 * Считает все `algos` за одно чтение `blob` потоком: память не зависит от
 * размера файла. Суммы — в нижнем регистре, как отдаёт hash-wasm
 * (форматирование для УЛ — задача 0.4).
 */
export async function hashBlob(
  blob: Blob,
  algos: HashAlgorithm[],
  onProgress?: HashProgress,
  signal?: AbortSignal,
): Promise<HashResult> {
  if (signal?.aborted) throw abortError();
  const unique = [...new Set(algos)];
  const hashers = await Promise.all(unique.map((algo) => factories[algo]()));
  hashers.forEach((hasher) => hasher.init());

  const reader = blob.stream().getReader();
  let bytesDone = 0;
  let finished = false;
  try {
    for (;;) {
      if (signal?.aborted) throw abortError();
      const chunk = await reader.read();
      if (chunk.done) break;
      for (const hasher of hashers) hasher.update(chunk.value);
      bytesDone += chunk.value.byteLength;
      onProgress?.(bytesDone, blob.size);
    }
    finished = true;
  } finally {
    if (finished) {
      reader.releaseLock();
    } else {
      // Ошибка или отмена: закрываем поток, чтобы не дочитывать файл.
      reader.cancel().catch(() => undefined);
    }
  }
  if (signal?.aborted) throw abortError();

  const result: HashResult = {};
  unique.forEach((algo, i) => (result[algo] = hashers[i].digest()));
  return result;
}
