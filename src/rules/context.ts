// Индекс пакета, который правила используют вместо перебора всех файлов.
import type { PackageEntry, Profile, RuleOptions } from './types';
import { baseName, fragmentOf, isIul, isSignature, looseKey, packageOf, stem } from './files';

export interface RuleContext {
  profile: Profile;
  /** Часовой пояс для даты изменения файла. */
  timeZone: string;
  /** Есть ли в пакете файл с таким путём. */
  has(path: string): boolean;
  /**
   * Подписи `base.sig`, `base.p7s`… в порядке пакета: расширение подписи — без учёта
   * регистра (`X.pdf.SIG`), остальное имя — точно (rules.md, «Классы файлов»).
   */
  signaturesOf(base: string): readonly string[];
  /** Есть ли не-подпись `prefix` или `prefix.*` (цель подписи `prefix.sig`). */
  hasSignatureTarget(prefix: string): boolean;
  /** То же, но имя файла сравнивается без учёта регистра и пробелов (папки — точно). */
  hasLooseSignatureTarget(prefix: string): boolean;
  /** Сколько не-подписей с этим именем в том же пакете (корневой папке). */
  sameNameCount(path: string): number;
  /** Есть ли файл УЛ `<путь без расширения>.ИУЛ.*` для документа. */
  hasIulFile(documentPath: string): boolean;
  /** Есть ли не-подпись — фрагмент `n` того же документа (fragmentOf). */
  hasFragment(key: string, n: number): boolean;
}

export function createContext(entries: PackageEntry[], options: RuleOptions = {}): RuleContext {
  const paths = new Set<string>();
  const targetPrefixes = new Set<string>();
  const looseTargets = new Set<string>();
  const iulStems = new Set<string>();
  const names = new Map<string, number>();
  const fragments = new Set<string>();
  const signatures = new Map<string, string[]>();
  const nameKey = (path: string) => `${packageOf(path)}\u0000${baseName(path)}`;

  for (const { path } of entries) {
    paths.add(path);
    if (isSignature(path)) {
      // Расширения подписи без точек внутри: stem отрезает ровно его.
      const base = stem(path);
      signatures.set(base, [...(signatures.get(base) ?? []), path]);
      continue;
    }
    looseTargets.add(looseKey(path));
    // `x.startsWith(prefix + '.')` для всех префиксов сразу: части пути до каждой точки.
    for (let i = path.indexOf('.'); i !== -1; i = path.indexOf('.', i + 1)) {
      targetPrefixes.add(path.slice(0, i));
      looseTargets.add(looseKey(path.slice(0, i)));
    }
    if (isIul(path)) iulStems.add(stem(path));
    names.set(nameKey(path), (names.get(nameKey(path)) ?? 0) + 1);
    const fragment = fragmentOf(path);
    if (fragment) fragments.add(`${fragment.key}\u0000${fragment.n}`);
  }

  return {
    profile: options.profile ?? 'federal',
    timeZone: options.timeZone ?? 'Europe/Moscow',
    has: (path) => paths.has(path),
    signaturesOf: (base) => signatures.get(base) ?? [],
    hasSignatureTarget: (prefix) => paths.has(prefix) || targetPrefixes.has(prefix),
    hasLooseSignatureTarget: (prefix) => looseTargets.has(looseKey(prefix)),
    sameNameCount: (path) => names.get(nameKey(path)) ?? 0,
    hasIulFile: (documentPath) => iulStems.has(`${stem(documentPath)}.ИУЛ`),
    hasFragment: (key, n) => fragments.has(`${key}\u0000${n}`),
  };
}
