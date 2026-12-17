// Справочник подписантов: правка списка, резервная копия (туда и обратно), отказ на чужих файлах, слияние.
import { module, test } from 'qunit';
import {
  base64ToBytes,
  bytesToBase64,
  createPerson,
  DirectoryError,
  exportDirectory,
  findConflicts,
  mergePeople,
  parseDirectoryBackup,
  removePerson,
  sanitizeStoredPeople,
  sortPeople,
  upsertPerson,
  BACKUP_FORMAT,
} from '@/people/directory';
import { encodePng } from '@/people/png';
import type { Person } from '@/people/types';
import { blank, fillRect } from './people-helpers';

const png = () => {
  const img = fillRect(blank(30, 10, [0, 0, 0, 0]), 2, 2, 20, 5, [0, 0, 0, 255]);
  return { png: encodePng(img.data, 30, 10), width: 30, height: 10 };
};

const ivanov = (): Person =>
  createPerson({ id: 'p1', lastName: ' Иванов ', initials: 'И.И.', position: 'ГИП', defaultRole: 'ГИП', facsimile: png(), signatureScale: 120 });
const petrov = (): Person => createPerson({ id: 'p2', lastName: 'Петров', inactive: true });

function throwsDirectoryError(assert: Assert, fn: () => unknown, pattern: RegExp, label: string) {
  try {
    fn();
    assert.ok(false, `${label}: ошибки нет`);
  } catch (e) {
    assert.ok(e instanceof DirectoryError && pattern.test(e.message), `${label}: ${(e as Error).message}`);
  }
}

module('Node | people | справочник', function () {
  test('создание, правка, удаление, сортировка', function (assert) {
    const a = ivanov();
    assert.strictEqual(a.lastName, 'Иванов', 'пробелы убраны');
    assert.strictEqual(a.signatureScale, 120);
    assert.strictEqual(createPerson({ lastName: 'X', signatureScale: 900 }).signatureScale, 150);
    assert.ok(createPerson({ lastName: 'X' }).id.length > 0, 'id выдаётся');
    let people = upsertPerson([], a);
    people = upsertPerson(people, petrov());
    people = upsertPerson(people, { ...a, position: 'Гл.инженер' });
    assert.deepEqual(people.map((p) => p.position), ['Гл.инженер', '']);
    const c = createPerson({ id: 'p3', lastName: 'Абрамов' });
    assert.deepEqual(sortPeople([...people, c]).map((p) => p.id), ['p3', 'p1', 'p2'], 'неактивные в конце');
    assert.deepEqual(removePerson(people, 'p1').map((p) => p.id), ['p2']);
  });

  test('base64 туда и обратно', function (assert) {
    for (const len of [0, 1, 2, 3, 4, 5, 255]) {
      const bytes = new Uint8Array(len).map((_, i) => (i * 73) & 255);
      assert.deepEqual(Array.from(base64ToBytes(bytesToBase64(bytes)) ?? []), Array.from(bytes), `длина ${len}`);
    }
    assert.strictEqual(bytesToBase64(new TextEncoder().encode('Man')), 'TWFu');
    assert.strictEqual(base64ToBytes('не base64'), null);
    assert.strictEqual(base64ToBytes('abc'), null);
  });

  test('резервная копия: туда и обратно, картинки — base64', function (assert) {
    const people = [ivanov(), petrov()];
    const json = exportDirectory(people, new Date('2026-12-16T10:00:00Z'));
    const data = JSON.parse(json);
    assert.strictEqual(data.format, BACKUP_FORMAT);
    assert.strictEqual(data.version, 1);
    assert.strictEqual(data.exportedAt, '2026-12-16T10:00:00.000Z');
    assert.strictEqual(typeof data.people[0].facsimile.data, 'string');
    assert.strictEqual(data.people[1].facsimile, null);
    const back = parseDirectoryBackup(json);
    assert.strictEqual(back.length, 2);
    assert.deepEqual(back[0].facsimile?.png && Array.from(back[0].facsimile.png), Array.from(people[0].facsimile!.png));
    assert.deepEqual({ ...back[0], facsimile: null }, { ...people[0], facsimile: null });
    assert.deepEqual(back[1], people[1]);
    assert.deepEqual(findConflicts(people, back), [], 'одинаковые записи — не конфликт');
  });

  test('резервная копия: чужие и битые файлы отклоняются', function (assert) {
    const good = JSON.parse(exportDirectory([ivanov()]));
    const variant = (patch: (d: typeof good) => void) => {
      const d = structuredClone(good);
      patch(d);
      return JSON.stringify(d);
    };
    throwsDirectoryError(assert, () => parseDirectoryBackup('{не json'), /JSON/, 'не JSON');
    throwsDirectoryError(assert, () => parseDirectoryBackup('[]'), /не резервная копия/, 'массив');
    throwsDirectoryError(assert, () => parseDirectoryBackup(variant((d) => (d.format = 'other'))), /не резервная копия/, 'формат');
    throwsDirectoryError(assert, () => parseDirectoryBackup(variant((d) => (d.version = 2))), /версия/, 'версия');
    throwsDirectoryError(assert, () => parseDirectoryBackup(variant((d) => (d.people = {}))), /списка/, 'нет списка');
    throwsDirectoryError(assert, () => parseDirectoryBackup(variant((d) => (d.people[0].lastName = ''))), /Запись 1: пустое поле/, 'пустая фамилия');
    throwsDirectoryError(assert, () => parseDirectoryBackup(variant((d) => delete d.people[0].id)), /нет поля «id»/, 'нет id');
    throwsDirectoryError(assert, () => parseDirectoryBackup(variant((d) => (d.people[0].position = 5))), /не строка/, 'не строка');
    throwsDirectoryError(assert, () => parseDirectoryBackup(variant((d) => (d.people[0].lastName = 'x'.repeat(500)))), /длинное/, 'длинное');
    throwsDirectoryError(assert, () => parseDirectoryBackup(variant((d) => (d.people[0].inactive = 'да'))), /да\/нет/, 'inactive');
    throwsDirectoryError(assert, () => parseDirectoryBackup(variant((d) => (d.people[0].facsimile.data = 'PHN2Zz48L3N2Zz4='))), /не в формате PNG/, 'SVG вместо PNG');
    throwsDirectoryError(assert, () => parseDirectoryBackup(variant((d) => (d.people[0].facsimile.type = 'image/svg+xml'))), /не в формате PNG/, 'тип SVG');
    throwsDirectoryError(assert, () => parseDirectoryBackup(variant((d) => (d.people[0].facsimile.data = '%%%'))), /не читается/, 'не base64');
    throwsDirectoryError(assert, () => parseDirectoryBackup(variant((d) => d.people.push(d.people[0]))), /повторяется id/, 'двойной id');
    throwsDirectoryError(assert, () => parseDirectoryBackup(variant((d) => (d.people[0] = 'Иванов'))), /не объект/, 'строка вместо записи');
  });

  test('лишние поля и «скрипты» в файле — просто данные', function (assert) {
    const d = JSON.parse(exportDirectory([createPerson({ id: 'p7', lastName: 'X' })]));
    d.people[0].lastName = '<img src=x onerror=alert(1)>';
    d.people[0].onload = 'alert(1)';
    const text = JSON.stringify(d).replace('"onload"', '"__proto__":{"inactive":true,"polluted":1},"onload"');
    const [p] = parseDirectoryBackup(text);
    assert.strictEqual(p.inactive, false);
    assert.strictEqual(Object.getPrototypeOf(p), Object.prototype, '__proto__ из файла не меняет прототип');
    assert.strictEqual(({} as Record<string, unknown>).polluted, undefined);
    assert.strictEqual(p.lastName, '<img src=x onerror=alert(1)>', 'текст как есть, отображается как текст');
    assert.notOk('onload' in p, 'лишние поля отброшены');
    assert.deepEqual(Object.keys(p).sort(), ['defaultRole', 'facsimile', 'id', 'inactive', 'initials', 'lastName', 'position', 'signatureScale']);
  });

  test('слияние: новые добавляются, одинаковые пропускаются, расхождения — по выбору', function (assert) {
    const mine = [ivanov(), petrov()];
    const theirs = [{ ...ivanov(), position: 'Гл.инженер' }, petrov(), createPerson({ id: 'p9', lastName: 'Сидоров' })];
    assert.deepEqual(findConflicts(mine, theirs).map((p) => p.id), ['p1']);
    const keep = mergePeople(mine, theirs, 'keep');
    assert.deepEqual([keep.added, keep.replaced, keep.kept], [1, 0, 1]);
    assert.strictEqual(keep.people.find((p) => p.id === 'p1')?.position, 'ГИП');
    const replace = mergePeople(mine, theirs, 'replace');
    assert.deepEqual([replace.added, replace.replaced, replace.kept], [1, 1, 0]);
    assert.strictEqual(replace.people.find((p) => p.id === 'p1')?.position, 'Гл.инженер');
    assert.strictEqual(replace.people.length, 3);
  });

  test('из IndexedDB: битые записи пропускаются', function (assert) {
    const stored = [ivanov(), { id: 'x' }, 'мусор', petrov(), { ...petrov(), id: 'p5', facsimile: { png: 'не байты' } }];
    const errors = console.error;
    console.error = () => {};
    try {
      assert.deepEqual(sanitizeStoredPeople(stored).map((p) => p.id), ['p1', 'p2']);
    } finally {
      console.error = errors;
    }
    assert.deepEqual(sanitizeStoredPeople(undefined), []);
  });
});
