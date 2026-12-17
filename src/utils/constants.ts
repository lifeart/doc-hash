import { t } from '@/utils/t';
import type { Progress } from './progress';

export enum AlgorithmType {
  MD5 = 'md5',
  SHA1 = 'sha1',
  CRC32 = 'crc32',
}

export type User = { role: string; lastName: string };

export type DocumentField =
  | 'lastChangeNumber'
  | 'serialNumber'
  | 'documentName'
  | 'designation';

export const algos = [
  { label: 'MD5', value: AlgorithmType.MD5 },
  { label: 'SHA1', value: AlgorithmType.SHA1 },
  { label: 'CRC32', value: AlgorithmType.CRC32 },
];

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
