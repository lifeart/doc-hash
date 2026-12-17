// Сбор файлов из выбора файлов, выбора папки и перетаскивания (задача 0.5).
// Без DOM-глобалов: браузерные объекты описаны структурно, поэтому обход тестируется в node
// на поддельных записях. Файлы не читаются — берутся только имя, размер и время изменения.

import {
  isSystemDir,
  isSystemFile,
  isSystemPath,
  joinPath,
  keyForPath,
  normalizeRelativePath,
} from './paths';

/** То, что нужно от File. `webkitRelativePath` непустой, если файл выбран через выбор папки. */
export interface FileLike {
  readonly name: string;
  readonly size: number;
  readonly lastModified: number;
  readonly webkitRelativePath?: string;
}

/** Файл и его путь в пакете ('/', первая часть — выбранная или перетащенная папка). */
export interface PickedFile<F extends FileLike = File> {
  file: F;
  relativePath: string;
}

export interface CollectResult<F extends FileLike = File> {
  files: PickedFile<F>[];
  /** Пути, которые не удалось прочитать при обходе (нет доступа, файл удалён во время обхода). */
  failed: string[];
}

/** Структурная часть FileSystemEntry (`DataTransferItem.webkitGetAsEntry()`). */
export interface EntryLike {
  readonly isFile: boolean;
  readonly isDirectory: boolean;
  readonly name: string;
}

interface FileEntryLike<F extends FileLike> extends EntryLike {
  file(success: (file: F) => void, error?: (err: unknown) => void): void;
}

interface DirectoryReaderLike {
  readEntries(success: (entries: EntryLike[]) => void, error?: (err: unknown) => void): void;
}

interface DirectoryEntryLike extends EntryLike {
  createReader(): DirectoryReaderLike;
}

/** Структурная часть DataTransferItem. */
export interface DataTransferItemLike<F extends FileLike = File> {
  readonly kind: string;
  webkitGetAsEntry(): EntryLike | null;
  getAsFile(): F | null;
}

/** Элемент перетаскивания, снятый синхронно в обработчике drop. */
export type Dropped<F extends FileLike = File> = { entry: EntryLike } | { file: F };

const collator = new Intl.Collator('ru', { numeric: true });

/** Сортирует по пути и убирает повторы пути (остаётся последний). */
export function uniqueByPath<F extends FileLike>(files: PickedFile<F>[]): PickedFile<F>[] {
  const byKey = new Map<string, PickedFile<F>>();
  for (const item of files) {
    byKey.set(keyForPath(item.relativePath), item);
  }
  return [...byKey.values()].sort((a, b) => collator.compare(a.relativePath, b.relativePath));
}

/** Путь файла из `<input type=file>`: `webkitRelativePath` при выборе папки, иначе имя. */
export function relativePathOf(file: FileLike): string {
  return normalizeRelativePath(file.webkitRelativePath || file.name);
}

/**
 * Файлы из `<input type=file multiple>` или `<input type=file webkitdirectory>`.
 * Служебные файлы ОС отбрасываются только у файлов из папки.
 */
export function fromFileList<F extends FileLike>(files: Iterable<F> | ArrayLike<F>): PickedFile<F>[] {
  const out: PickedFile<F>[] = [];
  for (const file of Array.from(files)) {
    const relativePath = relativePathOf(file);
    if (file.webkitRelativePath && isSystemPath(relativePath)) {
      continue;
    }
    out.push({ file, relativePath });
  }
  return uniqueByPath(out);
}

/**
 * Снимает элементы перетаскивания. Вызывать синхронно в обработчике `drop`: после первого
 * `await` браузер очищает DataTransfer и `webkitGetAsEntry()` возвращает null.
 */
export function takeDropped<F extends FileLike>(items: ArrayLike<DataTransferItemLike<F>>): Dropped<F>[] {
  const out: Dropped<F>[] = [];
  for (const item of Array.from(items)) {
    if (item.kind !== 'file') {
      continue;
    }
    const entry = item.webkitGetAsEntry();
    if (entry) {
      out.push({ entry });
      continue;
    }
    const file = item.getAsFile();
    if (file) {
      out.push({ file });
    }
  }
  return out;
}

function readFile<F extends FileLike>(entry: FileEntryLike<F>): Promise<F> {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

/** `readEntries` отдаёт записи порциями (в Chromium по 100), читать до пустой порции. */
async function readAllEntries(dir: DirectoryEntryLike): Promise<EntryLike[]> {
  const reader = dir.createReader();
  const all: EntryLike[] = [];
  for (;;) {
    const batch = await new Promise<EntryLike[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (batch.length === 0) {
      return all;
    }
    all.push(...batch);
  }
}

async function walk<F extends FileLike>(
  entry: EntryLike,
  parent: string,
  result: CollectResult<F>,
): Promise<void> {
  const path = joinPath(parent, entry.name);
  if (entry.isDirectory) {
    if (isSystemDir(entry.name)) {
      return;
    }
    let children: EntryLike[];
    try {
      children = await readAllEntries(entry as DirectoryEntryLike);
    } catch {
      result.failed.push(normalizeRelativePath(path));
      return;
    }
    for (const child of children) {
      await walk(child, path, result);
    }
    return;
  }
  if (!entry.isFile || (parent && isSystemFile(entry.name))) {
    return;
  }
  try {
    const file = await readFile(entry as FileEntryLike<F>);
    result.files.push({ file, relativePath: normalizeRelativePath(path) });
  } catch {
    result.failed.push(normalizeRelativePath(path));
  }
}

/** Обходит перетащенные файлы и папки. Путь начинается с имени перетащенной папки. */
export async function collectDropped<F extends FileLike>(dropped: Dropped<F>[]): Promise<CollectResult<F>> {
  const result: CollectResult<F> = { files: [], failed: [] };
  for (const item of dropped) {
    if ('entry' in item) {
      await walk(item.entry, '', result);
    } else {
      result.files.push({ file: item.file, relativePath: relativePathOf(item.file) });
    }
  }
  result.files = uniqueByPath(result.files);
  return result;
}
