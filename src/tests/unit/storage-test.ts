// Браузерный тест задачи 0.2: готовый DOCX не попадает в localStorage.
import { module, test } from 'qunit';
import { AlgorithmType } from '@/utils/constants';
import { createAssuranceSheet } from '@/utils/document-creator';
import { DocumentDTO, FileDTO } from '@/utils/file-manager';
import { ObjectUrlHolder } from '@/utils/object-url';
import { onWriteError, removeLegacyKeys, write } from '@/utils/persisted';
import {
  isStorageAvailable,
  storageDelete,
  storageGet,
  storageKeys,
  storageSet,
} from '@/utils/storage';

const PREFIX = 'doc-hash-persisted/';
// Самое большое, что приложение пишет само: список ролей и поля формы.
const MAX_VALUE_LENGTH = 16 * 1024;

function persistedEntries(): [string, string][] {
  const entries: [string, string][] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(PREFIX)) {
      entries.push([key, localStorage.getItem(key) ?? '']);
    }
  }
  return entries;
}

function makeFiles(count: number): FileDTO[] {
  const files: FileDTO[] = [];
  for (let i = 0; i < count; i++) {
    const file = new File([`content ${i}`], `Раздел ПД №${i} АР.pdf`, {
      type: 'application/pdf',
      lastModified: Date.UTC(2026, 0, 1) + i * 1000,
    });
    const dto = new FileDTO(file);
    dto.hash = {
      [AlgorithmType.MD5]: '5eb63bbbe01eeed093cb22bb8f5acdc3',
      [AlgorithmType.SHA1]: '2aae6c35c94fcfb415dbe95f408b9ce91ee846ed',
      [AlgorithmType.SHA256]:
        'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9',
      [AlgorithmType.CRC32]: '0D4A1185',
    };
    files.push(dto);
  }
  return files;
}

module('Unit | storage | DOCX не в localStorage', function () {
  test('ИУЛ на 500 файлов отдаётся Blob-ссылкой, localStorage остаётся маленьким', async function (assert) {
    const doc = new DocumentDTO();
    doc.designation = 'ТЕСТ-01-АР';
    doc.documentName = 'Архитектурные решения';
    doc.objectName = 'Вымышленный объект';
    doc.lastChangeNumber = 1;

    const blob = await createAssuranceSheet({
      hashFunction: [AlgorithmType.MD5],
      users: [{ lastName: 'Иванов Иван Иванович', role: 'Эксперт' }],
      doc,
      files: makeFiles(500),
    });
    assert.true(blob instanceof Blob, 'createAssuranceSheet возвращает Blob');
    assert.true(blob.size > 0, 'документ не пустой');

    const holder = new ObjectUrlHolder();
    const url = holder.set(blob);
    assert.true(url.startsWith('blob:'), 'ссылка на скачивание — blob:, а не data URL');

    assert.strictEqual(
      localStorage.getItem(`${PREFIX}fileLink`),
      null,
      'ключа fileLink нет',
    );
    persistedEntries().forEach(([key, value]) => {
      assert.true(
        value.length <= MAX_VALUE_LENGTH,
        `${key}: ${value.length} символов`,
      );
      assert.false(value.startsWith('data:'), `${key} не data URL`);
    });

    holder.revoke();
    assert.strictEqual(holder.url, '');
  });

  test('removeLegacyKeys удаляет старый fileLink', function (assert) {
    localStorage.setItem(`${PREFIX}fileLink`, 'data:application/octet-stream;base64,AAAA');
    removeLegacyKeys();
    assert.strictEqual(localStorage.getItem(`${PREFIX}fileLink`), null);
  });

  test('ошибка записи не глотается, а передаётся подписчикам', function (assert) {
    const original = Storage.prototype.setItem;
    const originalConsoleError = console.error;
    const errors: string[] = [];
    const unsubscribe = onWriteError((key) => errors.push(key));
    Storage.prototype.setItem = function () {
      throw new DOMException('quota', 'QuotaExceededError');
    };
    console.error = () => {};
    try {
      assert.false(write('designation', 'x'), 'write возвращает false');
    } finally {
      Storage.prototype.setItem = original;
      console.error = originalConsoleError;
      unsubscribe();
    }
    assert.deepEqual(errors, ['designation']);

    const saved = localStorage.getItem(`${PREFIX}designation`);
    try {
      write('designation', 'y');
      assert.deepEqual(errors, ['designation'], 'после отписки не вызывается');
    } finally {
      if (saved === null) {
        localStorage.removeItem(`${PREFIX}designation`);
      } else {
        localStorage.setItem(`${PREFIX}designation`, saved);
      }
    }
  });
});

module('Unit | storage | IndexedDB', function () {
  test('storageSet / storageGet / storageDelete', async function (assert) {
    if (!isStorageAvailable()) {
      assert.true(true, 'IndexedDB недоступен — пропускаем');
      return;
    }
    const key = `test/${Date.now()}`;
    await storageSet(key, { name: 'Реестр', items: [1, 2, 3] });
    assert.deepEqual(await storageGet(key), { name: 'Реестр', items: [1, 2, 3] });
    assert.true((await storageKeys()).includes(key));
    await storageDelete(key);
    assert.strictEqual(await storageGet(key), undefined);
  });
});
