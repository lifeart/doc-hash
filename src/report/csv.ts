// CSV для Excel с русской локалью (задача 1.5): UTF-8 с BOM (иначе Excel читает кириллицу как
// cp1251), разделитель «;» (в русской локали «,» — десятичный знак), строки через CRLF (RFC 4180).

export type CsvCell = string | number | null;

const BOM = '﻿';
/** С этих символов Excel начинает формулу: такие ячейки экранируем апострофом (CSV injection). */
const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: CsvCell, separator = ';'): string {
  if (value === null) return '';
  let text = String(value);
  if (typeof value === 'string' && FORMULA_START.test(text)) text = `'${text}`;
  const needsQuotes =
    text.includes(separator) || text.includes('"') || /[\r\n]/.test(text) || text !== text.trim();
  return needsQuotes ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Таблица в CSV: заголовок, строки, BOM в начале, CRLF после каждой строки. */
export function toCsv(headers: readonly string[], rows: readonly (readonly CsvCell[])[], separator = ';'): string {
  const line = (cells: readonly CsvCell[]) => cells.map((c) => csvCell(c, separator)).join(separator) + '\r\n';
  return BOM + line(headers) + rows.map(line).join('');
}
