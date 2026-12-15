// Отчёт о готовности пакета (задача 1.5): сводка, замечания по файлам с текстом и нормой, дата
// проверки, версия правил и профиль. Чистая модель: её рисуют PDF (readiness-pdf.ts) и лист XLSX.
import type { Finding, PackageEntry, Profile, RuleCode } from '@/rules/types';
import { RULE_MESSAGES } from '@/rules/messages';
import { RULES_VERSION } from '@/rules/config';
import { t } from '@/utils/t';
import { formatDateTime } from './register';

export interface ReportFinding {
  code: RuleCode;
  severity: Finding['severity'];
  /** «Ошибка» или «Предупреждение». */
  label: string;
  title: string;
  hint: string;
  source: string;
}

export interface ReadinessReport {
  /** Дата и время проверки в поясе пользователя. */
  checkedAt: string;
  timeZone: string;
  /** Версия правил «15.12.2026». */
  rulesVersion: string;
  profile: string;
  fileCount: number;
  errorCount: number;
  warningCount: number;
  /** Файлы с замечаниями, в порядке пакета. */
  files: { path: string; findings: ReportFinding[] }[];
  /** Файлы, отмеченные как сканы с бумажного оригинала (E03 для них не проверялся). */
  scanned: string[];
}

export const PROFILE_LABELS: Record<Profile, string> = {
  federal: t.profile_federal,
  crimea: t.profile_crimea,
};

/** «2026-12-15» → «15.12.2026». */
export const displayRulesVersion = (version: string = RULES_VERSION): string => version.split('-').reverse().join('.');

export interface ReadinessInput {
  entries: readonly PackageEntry[];
  findings: readonly Finding[];
  profile: Profile;
  /** Время проверки, мс от эпохи. */
  checkedAt: number;
  timeZone: string;
}

export function readinessReport({ entries, findings, profile, checkedAt, timeZone }: ReadinessInput): ReadinessReport {
  const byPath = new Map<string, ReportFinding[]>();
  for (const finding of findings) {
    const message = RULE_MESSAGES[finding.code];
    const list = byPath.get(finding.path) ?? [];
    list.push({
      code: finding.code,
      severity: finding.severity,
      label: finding.severity === 'error' ? t.severity_error : t.severity_warning,
      title: message.title,
      hint: message.hint,
      source: message.since ? `${message.source}. ${t.rule_since} ${message.since}` : message.source,
    });
    byPath.set(finding.path, list);
  }
  return {
    checkedAt: formatDateTime(checkedAt, timeZone),
    timeZone,
    rulesVersion: displayRulesVersion(),
    profile: PROFILE_LABELS[profile],
    fileCount: entries.length,
    errorCount: findings.filter((f) => f.severity === 'error').length,
    warningCount: findings.filter((f) => f.severity === 'warning').length,
    files: [...byPath].map(([path, list]) => ({ path, findings: list })),
    scanned: entries.filter((e) => e.scannedOriginal).map((e) => e.path),
  };
}

export const FINDING_HEADERS: readonly string[] = [
  t.report_column_path,
  t.report_column_severity,
  t.report_column_code,
  t.report_column_finding,
  t.report_column_hint,
  t.report_column_source,
];

export const FINDING_WIDTHS: readonly number[] = [50, 15, 30, 40, 60, 40];

/** Замечания строками таблицы — для второго листа XLSX. */
export function findingRows(report: ReadinessReport): string[][] {
  return report.files.flatMap(({ path, findings }) =>
    findings.map((f) => [path, f.label, f.code, f.title, f.hint, f.source]),
  );
}
