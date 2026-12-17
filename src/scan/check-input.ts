// Вход экрана «Проверка пакета»: выбранные файлы → PackageEntry[] для checkPackage.

import type { PackageEntry } from '@/rules/types';
import { formatCrc32 } from '@/utils/checksum';
import { attachIulData, readIulSidecars } from './iul-sidecar';
import { normalizeRelativePath } from './paths';
import { toPackageEntries, type PackageEntryOptions, type PackageFileSource } from './package-entries';

export interface CheckSource extends PackageFileSource {
  /** Содержимое нужно только у `.ИУЛ.json`; остальные файлы не читаются. */
  file: Pick<Blob, 'text'> | null;
  /** CRC32, если уже посчитан (в любом регистре); пусто — не считали. */
  crc32?: string | null;
}

function normalizedCrc32(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return formatCrc32(value);
  } catch {
    return null;
  }
}

/**
 * Факты о файлах: путь, размер, время, CRC32 (если посчитан) и данные УЛ из `.ИУЛ.json` рядом
 * с документом. Сами `.ИУЛ.json` в пакет не входят. `hasTextLayer` пока null (задача 1.3).
 */
export async function collectEntries(files: CheckSource[], options: PackageEntryOptions = {}): Promise<PackageEntry[]> {
  const crcByPath = new Map<string, string | null>();
  const entries = toPackageEntries(files, options);
  for (const file of files) {
    crcByPath.set(normalizeRelativePath(file.relativePath), normalizedCrc32(file.crc32));
  }
  const withCrc = entries.map((entry) => ({ ...entry, crc32: crcByPath.get(entry.path) ?? null }));
  const sidecars = await readIulSidecars(
    files.flatMap(({ relativePath, file }) =>
      file ? [{ relativePath: normalizeRelativePath(relativePath), file }] : [],
    ),
  );
  return attachIulData(withCrc, sidecars);
}
