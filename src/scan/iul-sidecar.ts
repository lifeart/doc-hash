// Данные УЛ из файла `<имя без расширения>.ИУЛ.json` рядом с документом (формат — как в testdata).
// Пока нет разбора текста УЛ (1.3), это единственный источник `PackageEntry.iul` в сканере.

import type { IulData, IulSigner, PackageEntry } from '@/rules/types';
import { baseName, isIul, isSignature, stem } from '@/rules/files';

export const IUL_SIDECAR_SUFFIX = '.ИУЛ.json';

export const isIulSidecar = (path: string): boolean => path.endsWith(IUL_SIDECAR_SUFFIX);

const isString = (v: unknown): v is string => typeof v === 'string';
const isNullableString = (v: unknown): v is string | null => v === null || v === undefined || isString(v);

function isSigner(v: unknown): v is IulSigner {
  if (!v || typeof v !== 'object') return false;
  const s = v as Record<string, unknown>;
  return isString(s.role) && isString(s.name) && isString(s.date);
}

/** Проверяет форму данных УЛ; null — это не данные УЛ. */
export function parseIulData(value: unknown): IulData | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const strings = ['designation', 'title', 'file_name', 'algorithm', 'checksum'] as const;
  if (!strings.every((key) => isString(v[key]))) return null;
  if (!isNullableString(v.size) || !isNullableString(v.changed_at)) return null;
  if (!Array.isArray(v.signers) || !v.signers.every(isSigner)) return null;
  return {
    designation: v.designation as string,
    title: v.title as string,
    file_name: v.file_name as string,
    algorithm: v.algorithm as string,
    checksum: v.checksum as string,
    size: (v.size as string | null | undefined) ?? null,
    changed_at: (v.changed_at as string | null | undefined) ?? null,
    signers: v.signers.map(({ role, name, date }: IulSigner) => ({ role, name, date })),
  };
}

/**
 * Данные УЛ на несколько файлов: общие поля и `files: [{ file_name, checksum, size?, changed_at? }]`.
 * Возвращает по записи на файл; null — это не такой УЛ.
 */
export function parseMultiFileIul(value: unknown): IulData[] | null {
  if (!value || typeof value !== 'object' || !Array.isArray((value as { files?: unknown }).files)) return null;
  const { files, ...common } = value as { files: unknown[] };
  if (files.length === 0) return null;
  const out: IulData[] = [];
  for (const file of files) {
    if (!file || typeof file !== 'object') return null;
    const iul = parseIulData({ ...common, ...file });
    if (!iul) return null;
    out.push(iul);
  }
  return out;
}

export interface SidecarSource {
  relativePath: string;
  file: Pick<Blob, 'text'>;
}

/** Данные одного `.ИУЛ.json`: УЛ одного документа или список файлов одного УЛ. */
export type Sidecar = IulData | IulData[];

/**
 * Читает и разбирает `.ИУЛ.json` из набора. Ключ — путь файла данных.
 * Нечитаемые и не похожие на УЛ файлы пропускаются: они остаются в пакете обычными файлами.
 */
export async function readIulSidecars(files: Iterable<SidecarSource>): Promise<Map<string, Sidecar>> {
  const out = new Map<string, Sidecar>();
  for (const { relativePath, file } of files) {
    if (!isIulSidecar(relativePath)) continue;
    try {
      const value: unknown = JSON.parse(await file.text());
      const data = parseIulData(value) ?? parseMultiFileIul(value);
      if (data) out.set(relativePath, data);
    } catch {
      // не JSON — обычный файл пакета
    }
  }
  return out;
}

const folderOf = (path: string): string => path.slice(0, path.lastIndexOf('/') + 1);

/**
 * Убирает файлы данных УЛ из пакета (это не документы пакета) и записывает их данные в `iul` документа:
 * УЛ одного документа — документу с тем же путём без расширения, УЛ на несколько файлов — документам
 * той же папки, чьё имя есть в списке. Данные, уже записанные в `iul`, не заменяются.
 */
export function attachIulData(entries: PackageEntry[], sidecars: ReadonlyMap<string, Sidecar>): PackageEntry[] {
  const listed = new Map<string, IulData>();
  for (const [path, data] of sidecars) {
    if (!Array.isArray(data)) continue;
    for (const iul of data) listed.set(folderOf(path) + iul.file_name, iul);
  }
  return entries
    .filter((entry) => !sidecars.has(entry.path))
    .map((entry) => {
      if (entry.iul || isSignature(entry.path) || isIul(entry.path)) return entry;
      const own = sidecars.get(stem(entry.path) + IUL_SIDECAR_SUFFIX);
      const iul = own && !Array.isArray(own) ? own : listed.get(folderOf(entry.path) + baseName(entry.path));
      return iul ? { ...entry, iul } : entry;
    });
}
