// Справочник подписантов: правка списка, проверка записей и резервная копия в JSON.
// Резервная копия — просто данные: из файла ничего не выполняется, всё проверяется по схеме.
import { clampScale, SCALE_DEFAULT } from './fit';
import { isPng, readPngSize } from './png';
import type { Facsimile, Person } from './types';
import { t } from '@/utils/t';

export const BACKUP_FORMAT = 'doc-hash/people';
export const BACKUP_VERSION = 1;
/** Больше записей в одном файле не принимаем: защита от случайно выбранного огромного файла. */
export const BACKUP_MAX_PEOPLE = 2000;
/** Предел размера одной картинки факсимиле (PNG), байт. */
export const FACSIMILE_MAX_BYTES = 5 * 1024 * 1024;
/** Предел стороны картинки из резервной копии, px. */
export const FACSIMILE_MAX_SIDE = 4096;
const TEXT_MAX = 200;
const ID_MAX = 100;

export function newPersonId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createPerson(fields: Partial<Person> & { lastName: string }): Person {
  return {
    id: fields.id ?? newPersonId(),
    lastName: fields.lastName.trim(),
    initials: (fields.initials ?? '').trim(),
    position: (fields.position ?? '').trim(),
    defaultRole: (fields.defaultRole ?? '').trim(),
    facsimile: fields.facsimile ?? null,
    signatureScale: clampScale(fields.signatureScale ?? SCALE_DEFAULT),
    inactive: fields.inactive ?? false,
  };
}

/** Добавить или заменить запись с тем же id. */
export function upsertPerson(people: readonly Person[], person: Person): Person[] {
  const index = people.findIndex((p) => p.id === person.id);
  if (index < 0) return [...people, person];
  const next = [...people];
  next[index] = person;
  return next;
}

export function removePerson(people: readonly Person[], id: string): Person[] {
  return people.filter((p) => p.id !== id);
}

/** Сортировка для списка: активные сначала, затем по фамилии. */
export function sortPeople(people: readonly Person[]): Person[] {
  return [...people].sort(
    (a, b) =>
      Number(a.inactive) - Number(b.inactive) ||
      a.lastName.localeCompare(b.lastName, 'ru') ||
      a.initials.localeCompare(b.initials, 'ru'),
  );
}

// --- base64 без btoa/Buffer: одинаково в браузере и в node -------------------

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i] << 16;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + '==';
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + '=';
  }
  return out;
}

/** base64 → байты; не base64 → null. */
export function base64ToBytes(text: string): Uint8Array | null {
  const clean = text.replace(/\s+/g, '');
  if (clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) return null;
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((clean.length / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (B64.indexOf(clean[i]) << 18) |
      (B64.indexOf(clean[i + 1]) << 12) |
      ((clean[i + 2] === '=' ? 0 : B64.indexOf(clean[i + 2])) << 6) |
      (clean[i + 3] === '=' ? 0 : B64.indexOf(clean[i + 3]));
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

export function facsimileDataUrl(facsimile: Facsimile): string {
  return `data:image/png;base64,${bytesToBase64(facsimile.png)}`;
}

// --- проверка записей ------------------------------------------------------

export class DirectoryError extends Error {}

const fail = (index: number, message: string) =>
  new DirectoryError(`${t.people_backup_record} ${index + 1}: ${message}`);

function text(value: unknown, field: string, index: number, required = false): string {
  if (value === undefined || value === null) {
    if (required) throw fail(index, `${t.people_err_missing_field} «${field}»`);
    return '';
  }
  if (typeof value !== 'string') throw fail(index, `«${field}» — ${t.people_err_not_string}`);
  const trimmed = value.trim();
  if (required && !trimmed) throw fail(index, `${t.people_err_empty_field} «${field}»`);
  if (trimmed.length > (field === 'id' ? ID_MAX : TEXT_MAX)) {
    throw fail(index, `«${field}» — ${t.people_err_too_long}`);
  }
  return trimmed;
}

/** Проверяет картинку: настоящий PNG, размер в пределах, размер в заголовке. */
export function checkFacsimile(png: Uint8Array, index = 0): Facsimile {
  if (png.length > FACSIMILE_MAX_BYTES) throw fail(index, t.people_err_image_too_large);
  if (!isPng(png)) throw fail(index, t.people_err_not_png);
  const size = readPngSize(png);
  if (!size || size.width > FACSIMILE_MAX_SIDE || size.height > FACSIMILE_MAX_SIDE) {
    throw fail(index, t.people_err_image_size);
  }
  return { png, width: size.width, height: size.height };
}

/** Запись из резервной копии или из IndexedDB → Person. Ошибка — DirectoryError с номером записи. */
export function parsePerson(raw: unknown, index: number, imageFrom: 'base64' | 'bytes'): Person {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw fail(index, t.people_err_not_object);
  }
  const r = raw as Record<string, unknown>;
  let facsimile: Facsimile | null = null;
  if (r.facsimile !== undefined && r.facsimile !== null) {
    if (typeof r.facsimile !== 'object') throw fail(index, t.people_err_bad_image);
    const f = r.facsimile as Record<string, unknown>;
    let png: Uint8Array | null = null;
    if (imageFrom === 'base64') {
      if (f.type !== undefined && f.type !== 'image/png') {
        throw fail(index, t.people_err_not_png);
      }
      png = typeof f.data === 'string' ? base64ToBytes(f.data) : null;
    } else {
      png = f.png instanceof Uint8Array ? f.png : null;
    }
    if (!png) throw fail(index, t.people_err_bad_image);
    facsimile = checkFacsimile(png, index);
  }
  if (r.inactive !== undefined && typeof r.inactive !== 'boolean') {
    throw fail(index, `«inactive» — ${t.people_err_not_boolean}`);
  }
  return {
    id: text(r.id, 'id', index, true),
    lastName: text(r.lastName, 'lastName', index, true),
    initials: text(r.initials, 'initials', index),
    position: text(r.position, 'position', index),
    defaultRole: text(r.defaultRole, 'defaultRole', index),
    facsimile,
    signatureScale: clampScale(r.signatureScale ?? SCALE_DEFAULT),
    inactive: r.inactive === true,
  };
}

/** Записи из IndexedDB: битые пропускаются, а не роняют справочник целиком. */
export function sanitizeStoredPeople(raw: unknown): Person[] {
  if (!Array.isArray(raw)) return [];
  const out: Person[] = [];
  raw.forEach((item, index) => {
    try {
      out.push(parsePerson(item, index, 'bytes'));
    } catch (e) {
      console.error('doc-hash: запись справочника пропущена', e);
    }
  });
  return out;
}

// --- резервная копия ------------------------------------------------------

export type DirectoryBackup = {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  people: Array<
    Omit<Person, 'facsimile'> & {
      facsimile: { type: 'image/png'; width: number; height: number; data: string } | null;
    }
  >;
};

export function exportDirectory(people: readonly Person[], now: Date = new Date()): string {
  const backup: DirectoryBackup = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    people: people.map((p) => ({
      id: p.id,
      lastName: p.lastName,
      initials: p.initials,
      position: p.position,
      defaultRole: p.defaultRole,
      signatureScale: p.signatureScale,
      inactive: p.inactive,
      facsimile: p.facsimile
        ? { type: 'image/png', width: p.facsimile.width, height: p.facsimile.height, data: bytesToBase64(p.facsimile.png) }
        : null,
    })),
  };
  return JSON.stringify(backup, null, 2);
}

/** Разбор резервной копии. Любое несоответствие схеме — DirectoryError с понятным текстом. */
export function parseDirectoryBackup(json: string): Person[] {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new DirectoryError(t.people_err_not_json);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new DirectoryError(t.people_err_format);
  const d = data as Record<string, unknown>;
  if (d.format !== BACKUP_FORMAT) throw new DirectoryError(t.people_err_format);
  if (d.version !== BACKUP_VERSION) throw new DirectoryError(`${t.people_err_version}: ${String(d.version)}`);
  if (!Array.isArray(d.people)) throw new DirectoryError(t.people_err_no_list);
  if (d.people.length > BACKUP_MAX_PEOPLE) throw new DirectoryError(t.people_err_too_many);
  const people = d.people.map((raw, index) => parsePerson(raw, index, 'base64'));
  const ids = new Set<string>();
  for (const p of people) {
    if (ids.has(p.id)) throw new DirectoryError(`${t.people_err_duplicate_id} «${p.id}»`);
    ids.add(p.id);
  }
  return people;
}

function sameFacsimile(a: Facsimile | null, b: Facsimile | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.width !== b.width || a.height !== b.height || a.png.length !== b.png.length) return false;
  return a.png.every((byte, i) => byte === b.png[i]);
}

export function samePerson(a: Person, b: Person): boolean {
  return (
    a.id === b.id &&
    a.lastName === b.lastName &&
    a.initials === b.initials &&
    a.position === b.position &&
    a.defaultRole === b.defaultRole &&
    a.signatureScale === b.signatureScale &&
    a.inactive === b.inactive &&
    sameFacsimile(a.facsimile, b.facsimile)
  );
}

/** Записи из файла, у которых id совпал с имеющимися, но данные другие. */
export function findConflicts(existing: readonly Person[], incoming: readonly Person[]): Person[] {
  const byId = new Map(existing.map((p) => [p.id, p]));
  return incoming.filter((p) => {
    const current = byId.get(p.id);
    return current !== undefined && !samePerson(current, p);
  });
}

export type MergeResult = { people: Person[]; added: number; replaced: number; kept: number };

/**
 * Слияние: новые id добавляются; одинаковые записи пропускаются; при расхождении
 * `onConflict` решает — заменить своими из файла или оставить имеющиеся.
 */
export function mergePeople(
  existing: readonly Person[],
  incoming: readonly Person[],
  onConflict: 'replace' | 'keep',
): MergeResult {
  let people = [...existing];
  let added = 0;
  let replaced = 0;
  let kept = 0;
  const byId = new Map(existing.map((p) => [p.id, p]));
  for (const p of incoming) {
    const current = byId.get(p.id);
    if (!current) {
      people.push(p);
      added++;
    } else if (samePerson(current, p)) {
      continue;
    } else if (onConflict === 'replace') {
      people = upsertPerson(people, p);
      replaced++;
    } else {
      kept++;
    }
  }
  return { people, added, replaced, kept };
}
