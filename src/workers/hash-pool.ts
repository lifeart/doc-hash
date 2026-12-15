// Пул воркеров хэширования (задача 0.3): по файлу на воркер,
// max(1, hardwareConcurrency - 1) воркеров, отмена — terminate() и пересоздание.
// Из hash-core — только типы: hash-wasm грузится в воркере, а не в основном бандле.
import type {
  HashAlgorithm,
  HashProgress,
  HashResult,
} from '@/utils/hash-core';
import type { HashRequest, HashResponse } from './hash-protocol';

type Task = HashRequest & {
  onProgress?: HashProgress;
  signal?: AbortSignal;
  onAbort: () => void;
  resolve: (result: HashResult) => void;
  reject: (reason: unknown) => void;
};

type Slot = { worker: Worker | null; task: Task | null };

function abortError() {
  return new DOMException('Hashing was cancelled', 'AbortError');
}

export function isAbortError(e: unknown) {
  return (e as { name?: unknown } | null)?.name === 'AbortError';
}

export function defaultPoolSize() {
  const cores =
    typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
  return Math.max(1, cores - 1);
}

function createHashWorker() {
  // Литерал new URL(...) нужен Vite, чтобы собрать воркер отдельным файлом.
  return new Worker(new URL('./hash.worker.ts', import.meta.url), {
    type: 'module',
  });
}

export class HashPool {
  private slots: Slot[];
  private queue: Task[] = [];
  private nextId = 1;
  private createWorker: () => Worker;
  /** Нет Web Worker (node, старые окружения) — считаем в текущем потоке. */
  private inPlace: boolean;
  /**
   * Воркер не создаётся (new Worker() бросил: скрипт с другого origin,
   * CSP worker-src): дальше очередь считается в текущем потоке по одному файлу.
   */
  private workersFailed = false;
  /** Задачи, которые сейчас считаются в текущем потоке, и их отмена. */
  private inPlaceRunning = new Map<Task, AbortController>();

  constructor(size = defaultPoolSize(), createWorker?: () => Worker) {
    this.createWorker = createWorker ?? createHashWorker;
    this.inPlace = !createWorker && typeof Worker === 'undefined';
    this.slots = Array.from({ length: Math.max(1, size) }, () => ({
      worker: null,
      task: null,
    }));
  }

  /** Хэширует файл в свободном воркере; суммы — как у hashBlob. */
  hash(
    file: Blob,
    algos: HashAlgorithm[],
    onProgress?: HashProgress,
    signal?: AbortSignal,
  ): Promise<HashResult> {
    if (signal?.aborted) return Promise.reject(abortError());
    if (this.inPlace) return hashInPlace(file, algos, onProgress, signal);

    return new Promise<HashResult>((resolve, reject) => {
      const task: Task = {
        id: this.nextId++,
        file,
        algos,
        onProgress,
        signal,
        resolve,
        reject,
        onAbort: () => this.abort(task),
      };
      signal?.addEventListener('abort', task.onAbort, { once: true });
      this.queue.push(task);
      this.pump();
    });
  }

  /** Останавливает все воркеры; незавершённые вызовы отклоняются с AbortError. */
  terminate() {
    const tasks = [
      ...this.queue,
      ...this.slots.map((s) => s.task),
      ...this.inPlaceRunning.keys(),
    ];
    this.queue = [];
    for (const slot of this.slots) this.reset(slot);
    for (const ctrl of this.inPlaceRunning.values()) ctrl.abort();
    this.inPlaceRunning.clear();
    for (const task of tasks) if (task) this.settle(task, abortError());
  }

  private pump() {
    if (this.workersFailed) return this.pumpInPlace();
    for (const slot of this.slots) {
      if (slot.task) continue;
      const task = this.queue.shift();
      if (!task) return;
      let worker = slot.worker;
      if (!worker) {
        try {
          worker = this.spawn(slot);
        } catch (e) {
          // Слот не занимаем: иначе он «занят» навсегда и очередь не сдвинется.
          console.warn('Hash worker unavailable, hashing in place', e);
          this.reset(slot);
          this.workersFailed = true;
          this.queue.unshift(task);
          return this.pumpInPlace();
        }
      }
      slot.task = task;
      const request: HashRequest = {
        id: task.id,
        file: task.file,
        algos: task.algos,
      };
      try {
        worker.postMessage(request);
      } catch (e) {
        this.reset(slot);
        this.settle(task, e);
      }
    }
  }

  /** Очередь без воркеров: по одному файлу в текущем потоке. */
  private pumpInPlace() {
    while (this.inPlaceRunning.size === 0 && this.queue.length > 0) {
      const task = this.queue.shift()!;
      const ctrl = new AbortController();
      this.inPlaceRunning.set(task, ctrl);
      hashInPlace(task.file, task.algos, task.onProgress, ctrl.signal).then(
        (result) => this.finishInPlace(task, null, result),
        (error: unknown) => this.finishInPlace(task, error),
      );
    }
  }

  private finishInPlace(task: Task, error: unknown, result?: HashResult) {
    // Отменённая задача уже отклонена в abort() или terminate().
    if (!this.inPlaceRunning.delete(task)) return;
    if (!error) task.onProgress?.(task.file.size, task.file.size);
    this.settle(task, error, result);
    this.pumpInPlace();
  }

  private spawn(slot: Slot) {
    const worker = this.createWorker();
    worker.onmessage = (event: MessageEvent<HashResponse>) => {
      const message = event.data;
      const task = slot.task;
      if (!task || task.id !== message.id) return;
      if (message.type === 'progress') {
        task.onProgress?.(message.bytesDone, message.bytesTotal);
        return;
      }
      slot.task = null;
      if (message.type === 'done') {
        task.onProgress?.(task.file.size, task.file.size);
        this.settle(task, null, message.result);
      } else {
        const error = new Error(message.message);
        error.name = message.name;
        this.settle(task, error);
      }
      this.pump();
    };
    worker.onerror = (event) => {
      // Воркер не загрузился или упал: пересоздаём его для следующих файлов.
      event.preventDefault();
      const task = slot.task;
      this.reset(slot);
      if (task)
        this.settle(task, new Error(event.message || 'Hash worker failed'));
      this.pump();
    };
    slot.worker = worker;
    return worker;
  }

  private abort(task: Task) {
    const queued = this.queue.indexOf(task);
    const inPlace = this.inPlaceRunning.get(task);
    if (queued !== -1) {
      this.queue.splice(queued, 1);
    } else if (inPlace) {
      inPlace.abort();
      this.inPlaceRunning.delete(task);
    } else {
      const slot = this.slots.find((s) => s.task === task);
      if (!slot) return;
      this.reset(slot);
    }
    this.settle(task, abortError());
    this.pump();
  }

  private reset(slot: Slot) {
    slot.worker?.terminate();
    slot.worker = null;
    slot.task = null;
  }

  private settle(task: Task, error: unknown, result?: HashResult) {
    task.signal?.removeEventListener('abort', task.onAbort);
    if (error) task.reject(error);
    else task.resolve(result ?? {});
  }
}

async function hashInPlace(
  file: Blob,
  algos: HashAlgorithm[],
  onProgress?: HashProgress,
  signal?: AbortSignal,
) {
  const { hashBlob } = await import('@/utils/hash-core');
  return hashBlob(file, algos, onProgress, signal);
}

let sharedPool: HashPool | null = null;

/** Общий пул приложения, создаётся при первом обращении. */
export function getHashPool() {
  sharedPool ??= new HashPool();
  return sharedPool;
}
