// Движок правил: чистая функция над фактами о файлах, без чтения файлов и без DOM.
import type { Finding, PackageEntry, RuleCode, RuleOptions, Severity } from './types';
import { createContext } from './context';
import { fileKind } from './files';
import { RULES, type Rule } from './rules';

/** E.. — ошибка, из-за которой пакет вернут; W.. — предупреждение (decisions.md, п. 4). */
export const severityOf = (code: RuleCode): Severity => (code.startsWith('E') ? 'error' : 'warning');

/**
 * Проверяет пакет. Замечания идут в порядке файлов, для одного файла — в порядке RULES.
 * `rules` — для тестов и отладки; по умолчанию все правила.
 */
export function checkPackage(
  entries: PackageEntry[],
  options: RuleOptions = {},
  rules: readonly Rule[] = RULES,
): Finding[] {
  const ctx = createContext(entries, options);
  const active = rules.filter((rule) => !rule.profiles || rule.profiles.includes(ctx.profile));
  const findings: Finding[] = [];
  for (const entry of entries) {
    const kind = fileKind(entry.path, entry.size);
    for (const rule of active) {
      if (rule.appliesTo.includes(kind) && rule.test(entry, ctx)) {
        findings.push({ path: entry.path, code: rule.code, severity: severityOf(rule.code) });
      }
    }
  }
  return findings;
}
