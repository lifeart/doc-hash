// Классы файлов пакета и разбор путей для правил (docs/agents/rules.md, «Классы файлов»).

export const SIGNATURE_EXTENSIONS = ['.sig', '.p7s', '.sgn', '.sign'];

const PLACEHOLDER = /(удал[её]н|аннулирован)/iu;
/** «ИУЛ» или «УЛ» отдельным словом (заглавными: «ул.» в адресе не в счёт) или «удостоверяющий лист». */
const IUL_LIKE = /(^|[^А-ЯЁа-яё])И?УЛ([^А-ЯЁа-яё]|$)/u;
const IUL_WORDS = /удостоверяющ/iu;
const FRAGMENT_NUMBER = /фрагмент\s*№?\s*(\d+)/iu;

/**
 * signature — подпись, iul — УЛ, iul-unnamed — похоже на УЛ, но без «.ИУЛ.» в имени (экспертиза его не распознает),
 * placeholder — заглушка удалённого раздела, document — остальное.
 */
export type FileKind = 'signature' | 'iul' | 'iul-unnamed' | 'placeholder' | 'document';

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

/**
 * Ключ для сравнения имени без учёта регистра и пробелов: папки остаются как есть,
 * в имени файла — строчные буквы без пробельных символов.
 */
export function looseKey(path: string): string {
  const dir = path.slice(0, path.lastIndexOf('/') + 1);
  return dir + baseName(path).toLowerCase().replace(/\s+/gu, '');
}

/** Корневая папка пакета — первая часть пути; '' для файла без папки. */
export const packageOf = (path: string): string => (path.includes('/') ? path.slice(0, path.indexOf('/')) : '');

export const isSignature = (path: string): boolean =>
  SIGNATURE_EXTENSIONS.some((ext) => path.toLowerCase().endsWith(ext));

export const isIul = (path: string): boolean => baseName(path).includes('.ИУЛ.') && !isSignature(path);

/** УЛ, названный без «.ИУЛ.»: «… ПЗ-УЛ.pdf», «… ИУЛ.pdf», «… Удостоверяющий лист.pdf». Пока только по имени. */
export const looksLikeIul = (path: string): boolean =>
  !isSignature(path) && !isIul(path) && (IUL_LIKE.test(stem(baseName(path))) || IUL_WORDS.test(baseName(path)));

export function fileKind(path: string, size: number): FileKind {
  if (isSignature(path)) return 'signature';
  // Заглушка важнее УЛ: пустой «… Удалён.ИУЛ.pdf» — тоже заглушка (как в tools/testset/check.py).
  if (size === 0 && PLACEHOLDER.test(baseName(path))) return 'placeholder';
  if (isIul(path)) return 'iul';
  if (looksLikeIul(path)) return 'iul-unnamed';
  return 'document';
}

/**
 * Фрагмент большого файла: номер и ключ документа (путь, где номер заменён на #), например
 * `П/Раздел ПД №5 Фрагмент 3.pdf` → `{ key: 'п/раздел пд №5 фрагмент #.pdf', n: 3 }`; null — не фрагмент.
 */
export function fragmentOf(path: string): { key: string; n: number } | null {
  const name = baseName(path);
  const m = FRAGMENT_NUMBER.exec(name);
  if (!m) return null;
  const dir = path.slice(0, path.length - name.length);
  const key = `${dir}${name.slice(0, m.index)}фрагмент #${name.slice(m.index + m[0].length)}`;
  return { key: key.toLowerCase(), n: Number(m[1]) };
}
