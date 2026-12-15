// Перечень файлов для раздела 3.1.1 заключения экспертизы (задача 1.5; 341/пр, п. 12):
// путь, имя, формат, размер, дата изменения, CRC32 строчными и имя файла подписи. Чистая логика.
import type { PackageEntry } from '@/rules/types';
import { baseName, extension } from '@/rules/files';
import { signatureOverview } from '@/rules/signature-pairs';
import { formatCrc32 } from '@/utils/checksum';
import { t } from '@/utils/t';

export interface RegisterRow {
  /** Относительный путь от корневой папки пакета, с именем файла. */
  path: string;
  name: string;
  /** Расширение строчными, до 4 символов; '' — нет расширения. */
  format: string;
  size: number;
  /** Дата и время изменения в часовом поясе пользователя: «09.12.2026 12:00:00». */
  modified: string;
  /** CRC32, 8 знаков строчными, как в заключениях; '' — сумму не считали. */
  crc32: string;
  /** Имена файлов подписи этого файла через «, »; '' — подписи нет или это сама подпись. */
  signatures: string;
}

export const REGISTER_HEADERS: readonly string[] = [
  t.report_column_path,
  t.report_column_name,
  t.report_column_format,
  t.report_column_size,
  t.report_column_modified,
  t.report_column_crc32,
  t.report_column_signature,
];

/** Ширина колонок в XLSX, в символах. */
export const REGISTER_WIDTHS: readonly number[] = [60, 45, 8, 14, 20, 11, 45];

/** «09.12.2026 12:00:00» в поясе `timeZone`; '' — дата не разбирается. */
export function formatDateTime(iso: string | number, timeZone: string): string {
  const time = typeof iso === 'number' ? iso : Date.parse(iso);
  if (Number.isNaN(time)) return '';
  const parts = new Intl.DateTimeFormat('ru-RU', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(time));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('day')}.${part('month')}.${part('year')} ${part('hour')}:${part('minute')}:${part('second')}`;
}

function lowerCrc32(value: string | null): string {
  if (!value) return '';
  try {
    return formatCrc32(value, 'lower');
  } catch {
    return '';
  }
}

/** Строки перечня в порядке файлов пакета: документы, УЛ, подписи и заглушки — все файлы. */
export function registerRows(entries: readonly PackageEntry[], timeZone: string): RegisterRow[] {
  const signaturesOf = new Map(
    signatureOverview([...entries]).documents.map((doc) => [doc.path, doc.signatures.map((s) => baseName(s.path))]),
  );
  return entries.map((entry) => ({
    path: entry.path,
    name: baseName(entry.path),
    format: extension(entry.path).slice(0, 4),
    size: entry.size,
    modified: formatDateTime(entry.mtime, timeZone),
    crc32: lowerCrc32(entry.crc32),
    signatures: (signaturesOf.get(entry.path) ?? []).join(', '),
  }));
}

export const registerCells = (row: RegisterRow): (string | number)[] => [
  row.path,
  row.name,
  row.format,
  row.size,
  row.modified,
  row.crc32,
  row.signatures,
];

/** Сколько файлов без посчитанного CRC32 (колонка будет пустой). */
export const missingCrc32 = (rows: readonly RegisterRow[]): number => rows.filter((row) => !row.crc32).length;
