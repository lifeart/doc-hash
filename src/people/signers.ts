// Подписанты ИУЛ: разбор сохранённого списка (со старым форматом), подстановка
// данных из справочника, дата подписания. Без DOM — проверяется в node.
import type { User } from '@/utils/constants';
import { clampScale } from './fit';
import { facsimileDataUrl } from './directory';
import type { Facsimile, Person, SigningDateMode } from './types';

export type ResolvedSigner = {
  role: string;
  name: string;
  /** «ДД.ММ.ГГГГ» или пусто. */
  date: string;
  facsimile: (Facsimile & { scale: number }) | null;
};

const DATE_MODES: readonly SigningDateMode[] = ['empty', 'today', 'manual'];

const str = (v: unknown, max = 300): string | null =>
  typeof v === 'string' ? v.slice(0, max) : null;

/** Одна запись из localStorage → User; мусор → null. Старый формат `{ role, lastName }` подходит как есть. */
export function sanitizeUser(raw: unknown): User | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const role = str(r.role);
  const lastName = str(r.lastName);
  if (role === null || lastName === null) return null;
  const user: User = { role, lastName };
  const personId = str(r.personId, 100);
  if (personId) user.personId = personId;
  if (typeof r.dateMode === 'string' && (DATE_MODES as readonly string[]).includes(r.dateMode)) {
    user.dateMode = r.dateMode as SigningDateMode;
  }
  const date = str(r.date, 10);
  if (date && isIsoDate(date)) user.date = date;
  if (typeof r.facsimile === 'boolean') user.facsimile = r.facsimile;
  return user;
}

/** Сохранённый список подписантов (JSON); битый JSON — пустой список. */
export function parseUsers(json: string): User[] {
  try {
    const data: unknown = JSON.parse(json);
    if (!Array.isArray(data)) return [];
    return data.map(sanitizeUser).filter((u): u is User => u !== null);
  } catch {
    return [];
  }
}

/** «Иванов И.И.» — фамилия и инициалы через пробел. */
export function personDisplayName(person: Pick<Person, 'lastName' | 'initials'>): string {
  return [person.lastName.trim(), person.initials.trim()].filter(Boolean).join(' ');
}

/**
 * Подписант из справочника: роль по умолчанию — роль человека. Галочка «вставить факсимиле»
 * не записывается (`facsimile` не задан = да): если картинку добавят позже, она сразу попадёт в ИУЛ.
 */
export function userFromPerson(person: Person, role?: string): User {
  return {
    role: (role ?? '').trim() || person.defaultRole,
    lastName: personDisplayName(person),
    personId: person.id,
    dateMode: 'empty',
  };
}

/** «Иванов Иван Иванович» / «Иванов И.И.» → фамилия и остальное: для «В справочник» из старой записи. */
export function splitFullName(fullName: string): { lastName: string; initials: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  return { lastName: parts[0] ?? '', initials: parts.slice(1).join(' ') };
}

export function isIsoDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** «2026-12-16» → «16.12.2026»; неверная дата → ''. */
export function isoToRuDate(value: string | undefined): string {
  if (!value || !isIsoDate(value)) return '';
  const [y, m, d] = value.split('-');
  return `${d}.${m}.${y}`;
}

/** Сегодня в поясе пользователя: «16.12.2026». */
export function formatToday(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('ru-RU', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('day')}.${get('month')}.${get('year')}`;
}

/** Сегодня в поясе пользователя в формате input type=date: «2026-12-16». */
export function todayIso(now: Date, timeZone: string): string {
  const [d, m, y] = formatToday(now, timeZone).split('.');
  return `${y}-${m}-${d}`;
}

export function signingDate(user: User, today: string): string {
  switch (user.dateMode) {
    case 'today':
      return today;
    case 'manual':
      return isoToRuDate(user.date);
    default:
      return '';
  }
}

export function findPerson(people: readonly Person[], id: string | undefined): Person | undefined {
  return id ? people.find((p) => p.id === id) : undefined;
}

/** Будет ли вставлено факсимиле: человек найден, картинка есть и галочка не снята. */
export function usesFacsimile(user: User, people: readonly Person[]): boolean {
  if (user.facsimile === false) return false;
  return !!findPerson(people, user.personId)?.facsimile;
}

/**
 * Строки подписантов для ИУЛ. Имя берётся из справочника (правки там сразу видны в ИУЛ),
 * если человека уже нет — из снимка `lastName`.
 */
export function resolveSigners(
  users: readonly User[],
  people: readonly Person[] = [],
  today = '',
): ResolvedSigner[] {
  return users.map((user) => {
    const person = findPerson(people, user.personId);
    const facsimile =
      person?.facsimile && user.facsimile !== false
        ? { ...person.facsimile, scale: clampScale(person.signatureScale) }
        : null;
    return {
      role: user.role,
      name: person ? personDisplayName(person) : user.lastName,
      date: signingDate(user, today),
      facsimile,
    };
  });
}

const dataUrls = new WeakMap<Uint8Array, string>();

/** data:-ссылка на PNG факсимиле (CSP разрешает data: в img-src); кэшируется по массиву байтов. */
export function facsimileSrc(facsimile: Facsimile): string {
  let url = dataUrls.get(facsimile.png);
  if (!url) {
    url = facsimileDataUrl(facsimile);
    dataUrls.set(facsimile.png, url);
  }
  return url;
}
