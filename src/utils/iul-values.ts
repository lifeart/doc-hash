// Разбор значений, как их реально пишут в ИУЛ/УЛ (см. src/tests/fixtures/real-samples.json).

const MONTHS: Record<string, number> = {
  января: 1, февраля: 2, марта: 3, апреля: 4, мая: 5, июня: 6,
  июля: 7, августа: 8, сентября: 9, октября: 10, ноября: 11, декабря: 12,
};

/** «40 371 557», «547 423», «2402924», с неразрывными и узкими пробелами. */
export function parseSize(input: string): number | null {
  const digits = input.replace(/[\s   ]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  return Number(digits);
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Дата изменения файла из УЛ. Возвращает локальное время без зоны:
 * 'YYYY-MM-DDTHH:MM:SS' или 'YYYY-MM-DD', если время не указано.
 * Форматы: «31.03.2022 14:25:12», «07.09.2022 15:43», «28.07.2021»,
 * «6 июля 2022 г., 16:52:29».
 */
export function parseChangedAt(input: string): string | null {
  const s = input.trim().replace(/\s+/g, ' ');
  let y: number, m: number, d: number;
  let rest = '';
  let match = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(.*)$/);
  if (match) {
    d = +match[1]; m = +match[2]; y = +match[3]; rest = match[4];
  } else {
    match = s.match(/^(\d{1,2}) ([а-яё]+) (\d{4})(?: ?г\.?)?(.*)$/i);
    if (!match || !MONTHS[match[2].toLowerCase()]) return null;
    d = +match[1]; m = MONTHS[match[2].toLowerCase()]; y = +match[3]; rest = match[4];
  }
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = `${y}-${pad(m)}-${pad(d)}`;
  const time = rest.replace(/^[,\s]+/, '').match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!rest.replace(/[,\s]/g, '')) return date;
  if (!time) return null;
  return `${date}T${pad(+time[1])}:${time[2]}:${time[3] ?? '00'}`;
}

/**
 * Дата подписи → 'YYYY-MM-DD'. Те же форматы, что у `parseChangedAt`:
 * «16.03.2022», «16.03.2022 10:00», «16.03.2022 10:00:15», «6 июля 2022 г.»;
 * время, если указано, отбрасывается (E04 сравнивает по календарному дню).
 */
export function parseSignDate(input: string): string | null {
  const v = parseChangedAt(input);
  return v ? v.slice(0, 10) : null;
}
