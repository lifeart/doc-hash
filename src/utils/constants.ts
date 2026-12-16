import { t } from '@/utils/t';
import type { Progress } from './progress';
import { formatCrc32, type HexCase } from './checksum';
import type { SigningDateMode } from '@/people/types';

export enum AlgorithmType {
  MD5 = 'md5',
  SHA1 = 'sha1',
  SHA256 = 'sha256',
  CRC32 = 'crc32',
}

/**
 * Подписант в ИУЛ. Старые записи — только `role` и `lastName` (localStorage `users`),
 * новые могут ссылаться на человека из справочника (`personId`).
 */
export type User = {
  role: string;
  /** ФИО в графе «Фамилия»; для человека из справочника — снимок на момент добавления. */
  lastName: string;
  personId?: string;
  /** Дата подписания: пусто (по умолчанию), сегодня или `date`. */
  dateMode?: SigningDateMode;
  /** Дата для `dateMode: 'manual'`, ГГГГ-ММ-ДД (как в input type=date). */
  date?: string;
  /** Вставлять факсимиле, если оно есть у человека; по умолчанию да. */
  facsimile?: boolean;
};

export type DocumentField =
  | 'lastChangeNumber'
  | 'serialNumber'
  | 'documentName'
  | 'designation';

export const algos = [
  { label: 'MD5', value: AlgorithmType.MD5 },
  { label: 'SHA1', value: AlgorithmType.SHA1 },
  { label: 'SHA-256', value: AlgorithmType.SHA256 },
  { label: 'CRC32', value: AlgorithmType.CRC32 },
];

export const defaultAlgo = AlgorithmType.MD5;

function isAlgorithm(value: unknown): value is AlgorithmType {
  return algos.some((a) => a.value === value);
}

/** Выбранные алгоритмы в порядке списка `algos`, без повторов и неизвестных. */
function inListOrder(selected: readonly string[]): AlgorithmType[] {
  return algos.map((a) => a.value).filter((value) => selected.includes(value));
}

/**
 * Разбирает сохранённый выбор (ключ `algo`). Новый формат — JSON-массив
 * `["md5","crc32"]`; старый — одно имя `md5`. Пустой или испорченный выбор —
 * алгоритм по умолчанию.
 */
export function parseAlgoSelection(raw: string | null | undefined): AlgorithmType[] {
  let values: unknown[] = [];
  const text = (raw ?? '').trim();
  if (text.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (Array.isArray(parsed)) values = parsed;
    } catch {
      values = [];
    }
  } else {
    values = [text];
  }
  const selected = inListOrder(values.filter(isAlgorithm));
  return selected.length ? selected : [defaultAlgo];
}

/** Галочка: добавляет или убирает алгоритм. Последний выбранный не снимается. */
export function toggleAlgo(
  selected: readonly AlgorithmType[],
  algo: AlgorithmType,
): AlgorithmType[] {
  const next = selected.includes(algo)
    ? selected.filter((value) => value !== algo)
    : [...selected, algo];
  return next.length ? inListOrder(next) : inListOrder(selected);
}

/** Регистр CRC32 из сохранённой настройки; по умолчанию заглавные, как в ИУЛ. */
export function parseHexCase(raw: string | null | undefined): HexCase {
  return raw === 'lower' ? 'lower' : 'upper';
}

/**
 * Сумма для ИУЛ, DOCX и печати. CRC32 — 8 знаков в выбранном регистре,
 * остальные — как отдаёт hash-wasm (строчными). Ещё не посчитанная — пустая строка.
 */
export function formatHash(
  algo: AlgorithmType,
  value: string | undefined,
  crc32Case: HexCase = 'upper',
): string {
  if (!value) return '';
  if (algo !== AlgorithmType.CRC32) return value;
  try {
    return formatCrc32(value, crc32Case);
  } catch {
    return value;
  }
}

export const defaultRoles = [
  t.role_creator,
  t.role_gip,
  t.role_gap,
  t.role_general_director,
  t.role_chief_engineer,
  t.role_scientific_control,
  t.role_developer,
  t.role_verifier,
  t.role_composer,
];

export const roles = [
  ...defaultRoles.map((role) => ({ label: role, value: role })),
];

/**
 * Один алгоритм для одного файла в текущем потоке. Оставлена для совместимости:
 * приложение считает все алгоритмы за одно чтение через hash-pool (задача 0.3).
 */
export async function getHash(
  file: File,
  algorithm: AlgorithmType,
  loader: Progress,
) {
  const { hashBlob } = await import('./hash-core');
  const controller = new AbortController();
  const result = await hashBlob(
    file,
    [algorithm],
    (bytesDone, bytesTotal) => {
      if (!loader.isActual()) controller.abort();
      if (bytesTotal) loader.done = (bytesDone / bytesTotal) * loader.total;
    },
    loader.isActual() ? controller.signal : AbortSignal.abort(),
  );
  return result[algorithm] ?? '';
}
