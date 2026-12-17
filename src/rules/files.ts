// Классы файлов пакета и разбор путей для правил (docs/agents/rules.md, «Классы файлов»).

export const SIGNATURE_EXTENSIONS = ['.sig', '.p7s', '.sgn', '.sign'];

const PLACEHOLDER = /(удал[её]н|аннулирован)/iu;

/** signature — подпись, iul — УЛ, placeholder — заглушка удалённого раздела, document — остальное. */
export type FileKind = 'signature' | 'iul' | 'placeholder' | 'document';

/** Имя файла — последняя часть пути. */
export const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/** Расширение строчными, без точки; '' — нет расширения. */
export function extension(path: string): string {
  const name = baseName(path);
  return name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
}

/** Путь без последнего расширения: `a/X.pdf` → `a/X`. */
export const stem = (path: string): string =>
  baseName(path).includes('.') ? path.slice(0, path.lastIndexOf('.')) : path;

/** Корневая папка пакета — первая часть пути; '' для файла без папки. */
export const packageOf = (path: string): string => (path.includes('/') ? path.slice(0, path.indexOf('/')) : '');

export const isSignature = (path: string): boolean =>
  SIGNATURE_EXTENSIONS.some((ext) => path.toLowerCase().endsWith(ext));

export const isIul = (path: string): boolean => baseName(path).includes('.ИУЛ.') && !isSignature(path);

export function fileKind(path: string, size: number): FileKind {
  if (isSignature(path)) return 'signature';
  // Заглушка важнее УЛ: пустой «… Удалён.ИУЛ.pdf» — тоже заглушка (как в tools/testset/check.py).
  if (size === 0 && PLACEHOLDER.test(baseName(path))) return 'placeholder';
  if (isIul(path)) return 'iul';
  return 'document';
}
