// Пути файлов пакета (задача 0.5). Чистая логика, без DOM: тестируется в node.

/**
 * Приводит относительный путь к виду пакета: разделитель '/', без ведущего '/' и './',
 * без пустых сегментов и '.', Unicode NFC (macOS отдаёт имена в NFD, «й» и «ё» иначе
 * не совпадут с теми же именами из Windows).
 */
export function normalizeRelativePath(path: string): string {
  return path
    .normalize('NFC')
    .replace(/\\/g, '/')
    .split('/')
    .filter((part) => part !== '' && part !== '.')
    .join('/');
}

/** Последняя часть пути — имя файла. */
export function baseName(path: string): string {
  const i = path.lastIndexOf('/');
  return i === -1 ? path : path.slice(i + 1);
}

/** Соединяет папку и имя: `joinPath('', 'a.pdf') === 'a.pdf'`. */
export function joinPath(dir: string, name: string): string {
  return dir ? `${dir}/${name}` : name;
}

/**
 * Служебные файлы ОС, которые не входят в пакет. Пропускаются только при обходе папок:
 * файл, выбранный пользователем явно, не отбрасывается.
 */
const SYSTEM_FILES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);
const SYSTEM_DIRS = new Set(['__macosx']);

export function isSystemFile(name: string): boolean {
  return SYSTEM_FILES.has(name.toLowerCase()) || name.startsWith('._');
}

export function isSystemDir(name: string): boolean {
  return SYSTEM_DIRS.has(name.toLowerCase());
}

/** Путь содержит служебную папку или заканчивается служебным файлом. */
export function isSystemPath(path: string): boolean {
  const parts = path.split('/');
  const name = parts.pop() ?? '';
  return isSystemFile(name) || parts.some(isSystemDir);
}

/**
 * Ключ файла в наборе. Путь однозначно определяет файл пакета: два файла с одним именем
 * в разных папках — разные записи, а повторно добавленный файл по тому же пути — тот же.
 */
export function keyForPath(relativePath: string): string {
  return normalizeRelativePath(relativePath);
}
