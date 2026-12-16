// Файлы выгрузки результатов проверки (задача 1.5): CSV и XLSX перечня, PDF отчёта. Без DOM и сети:
// шрифты для PDF передаёт вызывающий (в приложении — export.ts, в тестах — с диска).
import type { Finding, PackageEntry, Profile } from '@/rules/types';
import { t } from '@/utils/t';
import { REGISTER_HEADERS, REGISTER_WIDTHS, registerCells, registerRows } from './register';
import { toCsv } from './csv';
import { buildXlsx, XLSX_MIME } from './xlsx';
import { FINDING_HEADERS, FINDING_WIDTHS, findingRows, readinessReport } from './readiness';
import { readinessPdf, type ReportFonts } from './readiness-pdf';

export type ExportKind = 'csv' | 'xlsx' | 'pdf';

export interface ExportInput {
  entries: readonly PackageEntry[];
  findings: readonly Finding[];
  profile: Profile;
  /** Время проверки, мс от эпохи. */
  checkedAt: number;
  timeZone: string;
}

export interface ExportFile {
  blob: Blob;
  fileName: string;
}

/** «2026-12-15» — дата проверки для имени файла. */
function day(time: number, timeZone: string): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(time);
}

export async function buildExport(
  kind: ExportKind,
  input: ExportInput,
  loadFonts: () => Promise<ReportFonts>,
): Promise<ExportFile> {
  const date = day(input.checkedAt, input.timeZone);
  const register = () => registerRows(input.entries, input.timeZone).map(registerCells);
  if (kind === 'csv') {
    return {
      blob: new Blob([toCsv(REGISTER_HEADERS, register())], { type: 'text/csv;charset=utf-8' }),
      fileName: `${t.report_file_register} ${date}.csv`,
    };
  }
  const report = readinessReport(input);
  if (kind === 'xlsx') {
    const bytes = buildXlsx([
      { name: t.report_sheet_register, headers: REGISTER_HEADERS, widths: REGISTER_WIDTHS, rows: register() },
      { name: t.report_sheet_findings, headers: FINDING_HEADERS, widths: FINDING_WIDTHS, rows: findingRows(report), wrap: true },
    ]);
    return { blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: XLSX_MIME }), fileName: `${t.report_file_register} ${date}.xlsx` };
  }
  const bytes = readinessPdf(report, await loadFonts());
  return { blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), fileName: `${t.report_file_report} ${date}.pdf` };
}
