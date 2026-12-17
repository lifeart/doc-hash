// Задача 0.3. Ядро хэширования: один проход, независимые хэшеры, отмена.
import { module, test } from 'qunit';
import { hashBlob } from '@/utils/hash-core';

const blob = (s: string | Uint8Array<ArrayBuffer>) => new Blob([s]);

module('Spec | utils | hash-core', function () {
  test('эталонные векторы', async function (assert) {
    const r = await hashBlob(blob('123456789'), ['crc32', 'md5', 'sha1', 'sha256']);
    assert.strictEqual(r.crc32, 'cbf43926');
    assert.strictEqual(r.md5, '25f9e794323b453885f5181f1b624d0b');
    assert.strictEqual(r.sha1, 'f7c3bc1d808e04732adf679965ccc34ca7ae3441');
    assert.strictEqual(r.sha256, '15e2b0d3c33891ebb0f1ef609ec419420c20e320ce94c65fbc8c3312448eb225');
  });

  test('совпадает со старыми тестами hash-function-test.ts', async function (assert) {
    const r = await hashBlob(blob('hello world'), ['md5', 'sha1', 'crc32']);
    assert.deepEqual(r, {
      md5: '5eb63bbbe01eeed093cb22bb8f5acdc3',
      sha1: '2aae6c35c94fcfb415dbe95f408b9ce91ee846ed',
      crc32: '0d4a1185',
    });
  });

  test('пустой файл', async function (assert) {
    const r = await hashBlob(blob(''), ['crc32', 'md5']);
    assert.deepEqual(r, { crc32: '00000000', md5: 'd41d8cd98f00b204e9800998ecf8427e' });
  });

  test('параллельные вызовы не мешают друг другу', async function (assert) {
    const big = new Uint8Array(3 * 1024 * 1024).map((_, i) => i % 251);
    const [a, b, c] = await Promise.all([
      hashBlob(blob(big), ['crc32', 'sha256']),
      hashBlob(blob('hello world'), ['crc32']),
      hashBlob(blob(big), ['crc32', 'sha256']),
    ]);
    assert.strictEqual(b.crc32, '0d4a1185');
    assert.deepEqual(a, c);
  });

  test('прогресс в байтах доходит до размера файла', async function (assert) {
    const data = new Uint8Array(2 * 1024 * 1024 + 7);
    let last = 0;
    await hashBlob(blob(data), ['crc32'], (done, total) => {
      assert.ok(done >= last, 'прогресс не убывает');
      last = done;
      assert.strictEqual(total, data.byteLength);
    });
    assert.strictEqual(last, data.byteLength);
  });

  test('отмена', async function (assert) {
    const ctrl = new AbortController();
    ctrl.abort();
    await assert.rejects(hashBlob(blob('x'), ['crc32'], undefined, ctrl.signal));
  });
});
