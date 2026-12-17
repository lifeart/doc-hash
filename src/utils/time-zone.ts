// Часовой пояс для дат в ИУЛ и в имени файла (задача 0.4). Пока по умолчанию
// Europe/Moscow (docs/agents/open-questions.md); значение берётся из настройки
// `timeZone`, экран для неё — позже.
import { read } from './persisted';

export const DEFAULT_TIME_ZONE = 'Europe/Moscow';

/** Проверяет имя пояса IANA; пустое или неизвестное — пояс по умолчанию. */
export function resolveTimeZone(candidate: string | null | undefined): string {
  const zone = (candidate ?? '').trim();
  if (!zone) return DEFAULT_TIME_ZONE;
  try {
    new Intl.DateTimeFormat('ru-RU', { timeZone: zone });
    return zone;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

/** Пояс пользователя из сохранённой настройки. */
export function currentTimeZone(): string {
  return resolveTimeZone(read('timeZone', DEFAULT_TIME_ZONE));
}

/** Дата и время изменения файла для ИУЛ: «07.09.2022, 15:43». */
export function formatFileDate(
  timestamp: number,
  timeZone: string = currentTimeZone(),
): string {
  return new Date(timestamp).toLocaleString('ru-RU', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
