// Вход экрана «Проверка пакета»: выбранные файлы → PackageEntry[] для checkPackage.

import type { PackageEntry } from '@/rules/types';
import { extension, fileKind } from '@/rules/files';
import { formatCrc32 } from '@/utils/checksum';
import { isSignature } from '@/rules/files';
import type { PdfFacts } from './pdf-facts';
import { attachIulData, readIulSidecars } from './iul-sidecar';
import { readSignature } from './signature-info';
import { normalizeRelativePath } from './paths';
import { toPackageEntries, type PackageEntryOptions, type PackageFileSource } from './package-entries';

export interface CheckSource extends PackageFileSource {
  /**
   * Содержимое нужно у `.ИУЛ.json`, у файлов подписи (они маленькие, читаются целиком)
   * и у PDF-документов (если передан `inspectPdf`); остальные файлы не читаются.
   */
  file: Blob | null;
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

export interface CollectOptions extends PackageEntryOptions {
  /**
   * Разбор PDF (задача 1.3): в приложении — `inspectPdfFile` из pdf-loader.ts (pdfjs в воркере).
   * Не задан — `hasTextLayer` остаётся null, страницы и закладки не заполняются.
   */
  inspectPdf?: (file: Blob) => Promise<PdfFacts>;
}

/** PDF, для которых нужны факты: только документы (у УЛ, подписей и заглушек E03/W06 не проверяются). */
const needsPdfFacts = (entry: PackageEntry): boolean =>
  extension(entry.path) === 'pdf' && entry.size > 0 && fileKind(entry.path, entry.size) === 'document';

/**
 * Факты о файлах: путь, размер, время, CRC32 (если посчитан), данные УЛ из `.ИУЛ.json` рядом
 * с документом, содержимое файлов подписи (`signature`, только у подписей с доступным файлом)
 * и, если передан `inspectPdf`, текстовый слой, страницы и закладки PDF-документов.
 * Сами `.ИУЛ.json` в пакет не входят.
 */
export async function collectEntries(files: CheckSource[], options: CollectOptions = {}): Promise<PackageEntry[]> {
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
  const withIul = await attachSignatures(attachIulData(withCrc, sidecars), files);
  const { inspectPdf } = options;
  if (!inspectPdf) return withIul;
  const fileByPath = new Map<string, Blob>();
  for (const { relativePath, file } of files) {
    if (file) fileByPath.set(normalizeRelativePath(relativePath), file);
  }
  // По одному: разбор идёт в одном воркере pdfjs, параллельность его не ускорит.
  const result: PackageEntry[] = [];
  for (const entry of withIul) {
    const file = needsPdfFacts(entry) ? fileByPath.get(entry.path) : undefined;
    result.push(file ? { ...entry, ...(await inspectPdf(file)) } : entry);
  }
  return result;
}

/** Разбор файлов подписи без сети: кто подписал, алгоритм, время (signature-info.ts). */
async function attachSignatures(entries: PackageEntry[], files: CheckSource[]): Promise<PackageEntry[]> {
  const fileByPath = new Map<string, CheckSource['file']>();
  for (const source of files) fileByPath.set(normalizeRelativePath(source.relativePath), source.file);
  const out: PackageEntry[] = [];
  for (const entry of entries) {
    const file = isSignature(entry.path) ? fileByPath.get(entry.path) : null;
    if (!file) {
      out.push(entry);
      continue;
    }
    try {
      out.push({ ...entry, signature: await readSignature(file) });
    } catch {
      out.push(entry); // файл не прочитался (удалён, нет доступа) — подпись остаётся без сведений
    }
  }
  return out;
}
