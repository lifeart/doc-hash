// Факты о файлах пакета для движка правил (вход checkPackage из задачи 1.1).

import type { PackageEntry } from '@/rules/types';
import { keyForPath, normalizeRelativePath } from './paths';
import { DEFAULT_TIME_ZONE } from '@/utils/time-zone';

/** Что нужно знать о файле, чтобы получить PackageEntry без чтения содержимого. */
export interface PackageFileSource {
  relativePath: string;
  size: number;
  /** Время изменения, мс от эпохи (`File.lastModified`). */
  lastModified: number;
}

export interface PackageEntryOptions {
  /** Часовой пояс, в котором записывается время изменения; по умолчанию Europe/Moscow. */
  timeZone?: string;
}

const pad = (n: number, width = 2) => String(Math.abs(n)).padStart(width, '0');

/**
 * Время в ISO 8601 со смещением пояса, с точностью до секунды:
 * `toIsoWithOffset(Date.UTC(2026, 11, 9, 9), 'Europe/Moscow') === '2026-12-09T12:00:00+03:00'`.
 */
export function toIsoWithOffset(ms: number, timeZone = DEFAULT_TIME_ZONE): string {
  const seconds = Math.floor(ms / 1000) * 1000;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(seconds));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hour = get('hour');
  const minute = get('minute');
  const second = get('second');
  const offsetMinutes = Math.round(
    (Date.UTC(year, month - 1, day, hour, minute, second) - seconds) / 60000,
  );
  const sign = offsetMinutes < 0 ? '-' : '+';
  const offset = `${sign}${pad(Math.trunc(offsetMinutes / 60))}:${pad(offsetMinutes % 60)}`;
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:${pad(second)}${offset}`;
}

/**
 * Файлы набора → PackageEntry[]. `crc32`, `hasTextLayer` и `iul` пустые: их заполнят
 * хэширование (0.3), разбор PDF (1.3) и разбор УЛ. Повторы пути убираются (остаётся последний),
 * порядок — как у первых вхождений.
 */
export function toPackageEntries(
  files: Iterable<PackageFileSource>,
  options: PackageEntryOptions = {},
): PackageEntry[] {
  const timeZone = options.timeZone ?? DEFAULT_TIME_ZONE;
  const byKey = new Map<string, PackageEntry>();
  for (const file of files) {
    const path = normalizeRelativePath(file.relativePath);
    byKey.set(keyForPath(path), {
      path,
      size: file.size,
      mtime: toIsoWithOffset(file.lastModified, timeZone),
      crc32: null,
      hasTextLayer: null,
      iul: null,
    });
  }
  return [...byKey.values()];
}
