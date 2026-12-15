// Сообщения между основным потоком и hash.worker.ts (задача 0.3).
import type { HashAlgorithm, HashResult } from '@/utils/hash-core';

export type HashRequest = {
  id: number;
  file: Blob;
  algos: HashAlgorithm[];
};

export type HashResponse =
  | { id: number; type: 'progress'; bytesDone: number; bytesTotal: number }
  | { id: number; type: 'done'; result: HashResult }
  | { id: number; type: 'error'; name: string; message: string };
