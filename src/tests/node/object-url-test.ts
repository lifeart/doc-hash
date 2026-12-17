// Чистый тест (node и браузер): blob:-ссылка на готовый документ.
import { module, test } from 'qunit';
import { ObjectUrlHolder, type ObjectUrlApi } from '@/utils/object-url';

function fakeApi() {
  const created: string[] = [];
  const revoked: string[] = [];
  let counter = 0;
  const api: ObjectUrlApi = {
    createObjectURL() {
      const url = `blob:test/${++counter}`;
      created.push(url);
      return url;
    },
    revokeObjectURL(url: string) {
      revoked.push(url);
    },
  };
  return { api, created, revoked };
}

module('Node | utils | ObjectUrlHolder', function () {
  test('выдаёт ссылку на Blob', function (assert) {
    const { api } = fakeApi();
    const holder = new ObjectUrlHolder(api);
    assert.strictEqual(holder.url, '');
    const url = holder.set(new Blob(['docx']));
    assert.strictEqual(url, 'blob:test/1');
    assert.strictEqual(holder.url, 'blob:test/1');
  });

  test('освобождает прежнюю ссылку при замене документа', function (assert) {
    const { api, revoked } = fakeApi();
    const holder = new ObjectUrlHolder(api);
    holder.set(new Blob(['v1']));
    holder.set(new Blob(['v2']));
    assert.deepEqual(revoked, ['blob:test/1']);
    assert.strictEqual(holder.url, 'blob:test/2');
  });

  test('set(null) и revoke() убирают ссылку один раз', function (assert) {
    const { api, revoked } = fakeApi();
    const holder = new ObjectUrlHolder(api);
    holder.set(new Blob(['v1']));
    assert.strictEqual(holder.set(null), '');
    holder.revoke();
    holder.set(null);
    assert.deepEqual(revoked, ['blob:test/1']);
    assert.strictEqual(holder.url, '');
  });

  test('по умолчанию работает с настоящим URL', function (assert) {
    const holder = new ObjectUrlHolder();
    const url = holder.set(new Blob(['docx']));
    assert.true(url.startsWith('blob:'), url);
    holder.revoke();
    assert.strictEqual(holder.url, '');
  });
});
