import { tracked } from '@lifeart/gxt';
import { read } from './persisted';
import { AlgorithmType } from './constants';
import { formatFileDate } from './time-zone';
import type { PickedFile } from '@/scan/collect';
import { keyForPath, normalizeRelativePath } from '@/scan/paths';

const fileSet: Set<FileDTO> = new Set();

/**
 * Добавляет файлы с путями в набор. Ключ — путь: файлы с одним именем в разных папках —
 * разные записи; тот же путь с тем же размером и временем пропускается, а с другим —
 * заменяет прежнюю запись (файл изменился, суммы посчитаются заново). Запись, которую
 * не удалось прочитать (`hashError`), заменяется всегда: выбрать файл заново — это повтор.
 */
export function addPickedFiles(picked: PickedFile[]) {
  const byKey = new Map<string, FileDTO>();
  for (const model of fileSet) {
    byKey.set(model.key, model);
  }
  for (const { file, relativePath } of picked) {
    const existing = byKey.get(keyForPath(relativePath));
    if (
      existing &&
      !existing.hashError &&
      existing.fileSize === file.size &&
      existing.lastModified === file.lastModified
    ) {
      continue;
    }
    const model = new FileDTO(file, relativePath);
    byKey.set(model.key, model);
  }
  fileSet.clear();
  for (const model of byKey.values()) {
    fileSet.add(model);
  }
  return Array.from(fileSet);
}

export function removeFile(file: FileDTO) {
  fileSet.delete(file);
  return Array.from(fileSet);
}

export class DocumentDTO {
  @tracked objectName: string = '';
  @tracked
  designation: string = '';
  @tracked
  documentName: string = '';
  @tracked
  serialNumber: number | '' = '';
  @tracked
  lastChangeNumber: number = 1;
  get isInvalid() {
    return (
      !this.designation ||
      !this.documentName ||
      !this.lastChangeNumber
    );
  }
  constructor() {
    this.designation = read('designation', '');
    const sn = read('serialNumber', '');
    const snText = sn ? parseInt(sn) : '';
    this.serialNumber = typeof snText === 'number' && isNaN(snText) ? '' : snText;
    this.documentName = read('documentName', '');
    this.lastChangeNumber = parseInt(read('lastChangeNumber', '1'));
    this.objectName = read('objectName', '');
  }
}

export class FileDTO {
  key: string = '';
  /** Путь в пакете с '/': `webkitRelativePath` или путь из обхода папки; для одиночного файла — имя. */
  relativePath: string = '';
  @tracked
  file: null | File = null;
  @tracked
  hash = {
    [AlgorithmType.MD5]: '',
    [AlgorithmType.SHA1]: '',
    [AlgorithmType.SHA256]: '',
    [AlgorithmType.CRC32]: '',
  }
  @tracked fileSize: number = 0;
  @tracked fileName: string = '';
  @tracked lastModified: number = 0;
  /** Текст для пользователя, если файл не удалось прочитать при расчёте сумм. */
  @tracked hashError: string | undefined = undefined;
  /** Для `toPackageEntries` (`PackageFileSource`). */
  get size() {
    return this.fileSize;
  }
  get formattedSize() {
    return this.fileSize.toLocaleString('ru-RU');
  }
  get fileLastModified() {
    return this.file?.lastModified ? formatFileDate(this.file.lastModified) : '';
  }
  constructor(file: File, relativePath: string = file.webkitRelativePath || file.name) {
    this.relativePath = normalizeRelativePath(relativePath);
    this.key = keyForPath(this.relativePath);
    this.fileName = file.name;
    this.fileSize = file.size;
    this.lastModified = file.lastModified;
    this.file = file;
  }
}
