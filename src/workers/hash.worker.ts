// Web Worker: обёртка над hash-core (задача 0.3). Один файл за раз;
// отмена — terminate() со стороны пула.
import { hashBlob } from '@/utils/hash-core';
import type { HashRequest, HashResponse } from './hash-protocol';

/** Не чаще одного сообщения о прогрессе за этот интервал, мс. */
const PROGRESS_INTERVAL = 100;

type WorkerScope = {
  onmessage: ((event: MessageEvent<HashRequest>) => void) | null;
  postMessage(message: HashResponse): void;
};

const scope = self as unknown as WorkerScope;

scope.onmessage = async ({ data }) => {
  const { id, file, algos } = data;
  let lastPost = 0;
  try {
    const result = await hashBlob(file, algos, (bytesDone, bytesTotal) => {
      const now = Date.now();
      if (now - lastPost < PROGRESS_INTERVAL && bytesDone < bytesTotal) return;
      lastPost = now;
      scope.postMessage({ id, type: 'progress', bytesDone, bytesTotal });
    });
    scope.postMessage({ id, type: 'done', result });
  } catch (e) {
    const error = e instanceof Error ? e : new Error(String(e));
    scope.postMessage({
      id,
      type: 'error',
      name: error.name,
      message: error.message,
    });
  }
};
