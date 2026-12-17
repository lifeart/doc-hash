// Задача 0.3. Пул воркеров: очередь, прогресс, отмена с пересозданием воркера.
// Воркер подменён на объект, который считает hashBlob в этом же потоке.
import { module, test } from 'qunit';
import { hashBlob } from '@/utils/hash-core';
import { HashPool, isAbortError } from '@/workers/hash-pool';
import type { HashRequest, HashResponse } from '@/workers/hash-protocol';

class FakeWorker {
  static created = 0;
  static terminated = 0;
  static running = 0;
  static maxRunning = 0;
  onmessage: ((event: MessageEvent<HashResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  private stopped = false;
  constructor() {
    FakeWorker.created++;
  }
  postMessage({ id, file, algos }: HashRequest) {
    FakeWorker.running++;
    FakeWorker.maxRunning = Math.max(FakeWorker.maxRunning, FakeWorker.running);
    const send = (data: HashResponse) => {
      if (data.type !== 'progress') FakeWorker.running--;
      if (!this.stopped)
        this.onmessage?.({ data } as MessageEvent<HashResponse>);
    };
    hashBlob(file, algos, (bytesDone, bytesTotal) =>
      send({ id, type: 'progress', bytesDone, bytesTotal }),
    )
      .then((result) => send({ id, type: 'done', result }))
      .catch((e: Error) =>
        send({ id, type: 'error', name: e.name, message: e.message }),
      );
  }
  terminate() {
    this.stopped = true;
    FakeWorker.terminated++;
  }
  static reset() {
    FakeWorker.created =
      FakeWorker.terminated =
      FakeWorker.running =
      FakeWorker.maxRunning =
        0;
  }
}

const createFake = () => new FakeWorker() as unknown as Worker;
const big = () =>
  new Blob([new Uint8Array(4 * 1024 * 1024).map((_, i) => i % 251)]);

module('Node | workers | hash-pool', function (hooks) {
  hooks.beforeEach(() => FakeWorker.reset());

  test('считает все алгоритмы, не больше size воркеров одновременно', async function (assert) {
    const pool = new HashPool(2, createFake);
    const files = [1, 2, 3, 4, 5].map(() => new Blob(['hello world']));
    const results = await Promise.all(
      files.map((f) => pool.hash(f, ['md5', 'crc32'])),
    );
    for (const r of results) {
      assert.deepEqual(r, {
        md5: '5eb63bbbe01eeed093cb22bb8f5acdc3',
        crc32: '0d4a1185',
      });
    }
    assert.strictEqual(FakeWorker.created, 2, 'воркеры переиспользуются');
    assert.ok(FakeWorker.maxRunning <= 2);
    pool.terminate();
  });

  test('прогресс доходит до размера файла', async function (assert) {
    const pool = new HashPool(1, createFake);
    const file = big();
    let last = 0;
    await pool.hash(file, ['crc32'], (done) => (last = done));
    assert.strictEqual(last, file.size);
    pool.terminate();
  });

  test('отмена: воркер останавливается и пересоздаётся, очередь идёт дальше', async function (assert) {
    const pool = new HashPool(1, createFake);
    const ctrl = new AbortController();
    const first = pool.hash(big(), ['sha256'], () => ctrl.abort(), ctrl.signal);
    const second = pool.hash(new Blob(['hello world']), ['crc32']);
    try {
      await first;
      assert.ok(false, 'должно отклониться');
    } catch (e) {
      assert.ok(isAbortError(e), 'AbortError');
    }
    assert.deepEqual(await second, { crc32: '0d4a1185' });
    assert.strictEqual(FakeWorker.terminated, 1);
    assert.strictEqual(FakeWorker.created, 2);
    pool.terminate();
  });

  test('отмена файла в очереди не трогает воркер', async function (assert) {
    const pool = new HashPool(1, createFake);
    const ctrl = new AbortController();
    const first = pool.hash(new Blob(['hello world']), ['md5']);
    const queued = pool.hash(new Blob(['x']), ['md5'], undefined, ctrl.signal);
    ctrl.abort();
    await assert.rejects(queued);
    assert.strictEqual((await first).md5, '5eb63bbbe01eeed093cb22bb8f5acdc3');
    assert.strictEqual(FakeWorker.terminated, 0);
    pool.terminate();
  });

  test('без Web Worker считает в текущем потоке', async function (assert) {
    const pool = new HashPool(1);
    const r = await pool.hash(new Blob(['123456789']), ['crc32']);
    assert.strictEqual(r.crc32, 'cbf43926');
  });

  test('new Worker() бросает (CSP, другой origin): все файлы считаются в текущем потоке', async function (assert) {
    let attempts = 0;
    const throwing = () => {
      attempts++;
      throw new DOMException('blocked by CSP worker-src', 'SecurityError');
    };
    const pool = new HashPool(2, throwing);
    const results = await Promise.all(
      [1, 2, 3, 4].map(() =>
        pool.hash(new Blob(['hello world']), ['md5', 'crc32']),
      ),
    );
    for (const r of results) {
      assert.deepEqual(r, {
        md5: '5eb63bbbe01eeed093cb22bb8f5acdc3',
        crc32: '0d4a1185',
      });
    }
    assert.strictEqual(attempts, 1, 'после первой неудачи воркер не создаётся');
    assert.deepEqual(
      await pool.hash(new Blob(['123456789']), ['crc32']),
      { crc32: 'cbf43926' },
      'и следующие вызовы тоже считаются',
    );
    pool.terminate();
  });

  test('без воркеров отмена и terminate() отклоняют вызовы', async function (assert) {
    const pool = new HashPool(1, () => {
      throw new Error('no workers');
    });
    const ctrl = new AbortController();
    const first = pool.hash(big(), ['sha256'], () => ctrl.abort(), ctrl.signal);
    const second = pool.hash(new Blob(['hello world']), ['crc32']);
    try {
      await first;
      assert.ok(false, 'должно отклониться');
    } catch (e) {
      assert.ok(isAbortError(e), 'AbortError');
    }
    assert.deepEqual(await second, { crc32: '0d4a1185' });
    const third = pool.hash(big(), ['sha256']);
    pool.terminate();
    try {
      await third;
      assert.ok(false, 'должно отклониться');
    } catch (e) {
      assert.ok(isAbortError(e), 'AbortError после terminate()');
    }
  });
});
