// Числа и списки, которые меняются вместе с требованиями экспертизы. Источники — docs/agents/rules.md.
// Поменяли требование — поменяйте значение здесь и дату RULES_VERSION.
import type { Profile } from './types';

/** Дата версии правил (YYYY-MM-DD): когда значения ниже последний раз сверены с требованиями. */
export const RULES_VERSION = '2026-12-15';

/** E08: допустимые расширения, строчными, без точки (783/пр; проверка ЕГРЗ с 03.12.2026). */
export const ALLOWED_EXTENSIONS: ReadonlySet<string> = new Set([
  'pdf', 'doc', 'docx', 'odt', 'xls', 'xlsx', 'ods', 'xml', 'gge', 'ifc', 'zip',
  'sig', 'p7s', 'sgn', 'sign',
]);

/** E09: больше этого размера файл делят на части «Фрагмент N» (783/пр). */
export const MAX_FILE_BYTES = 80 * 1024 * 1024;

/** W01: предел длины имени файла в символах по профилям; нет записи — без предела. */
export const MAX_NAME_LENGTH: Readonly<Partial<Record<Profile, number>>> = {
  crimea: 44, // правила загрузки экспертизы Республики Крым
};
