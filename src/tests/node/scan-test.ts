// Задача 0.5: пути файлов, выбор папки, перетаскивание, PackageEntry. Чистые тесты (node и браузер).
import { module, test } from 'qunit';
import manifest from '@/tests/fixtures/package-manifest.json';
import type { PackageEntry } from '@/rules/types';
import { keyForPath, normalizeRelativePath, isSystemPath } from '@/scan/paths';
import {
  collectDropped,
  fromFileList,
  takeDropped,
  type DataTransferItemLike,
  type EntryLike,
  type FileLike,
} from '@/scan/collect';
import { toIsoWithOffset, toPackageEntries } from '@/scan/package-entries';

const entries = manifest.entries as PackageEntry[];

interface FakeFile extends FileLike {
  webkitRelativePath: string;
}

const fakeFile = (name: string, size = 1, lastModified = 0, webkitRelativePath = ''): FakeFile => ({
  name,
  size,
  lastModified,
  webkitRelativePath,
});

// Поддельная файловая система в духе FileSystemEntry: readEntries отдаёт порциями, как Chromium.
type Tree = { [name: string]: Tree | FakeFile | Error };

function fakeEntry(name: string, node: Tree | FakeFile | Error, batch = 100): EntryLike {
  if (node instanceof Error) {
    return {
      name,
      isFile: true,
      isDirectory: false,
      file: (_ok: (f: FakeFile) => void, fail: (e: unknown) => void) => fail(node),
    } as EntryLike;
  }
  if ('lastModified' in node && typeof node.lastModified === 'number') {
    const file = node as FakeFile;
    return {
      name,
      isFile: true,
      isDirectory: false,
      file: (ok: (f: FakeFile) => void) => setTimeout(() => ok(file), 0),
    } as EntryLike;
  }
  const children = Object.entries(node as Tree).map(([n, child]) => fakeEntry(n, child, batch));
  return {
    name,
    isFile: false,
    isDirectory: true,
    createReader() {
      let pos = 0;
      return {
        readEntries(ok: (e: EntryLike[]) => void) {
          const chunk = children.slice(pos, pos + batch);
          pos += chunk.length;
          setTimeout(() => ok(chunk), 0);
        },
      };
    },
  } as EntryLike;
}

/** Дерево папки из списка путей; у файла name = последняя часть пути. */
function treeFromPaths(files: { path: string; size: number; lastModified: number }[]): Tree {
  const root: Tree = {};
  for (const { path, size, lastModified } of files) {
    const parts = path.split('/');
    const name = parts.pop()!;
    let dir = root;
    for (const part of parts) {
      dir = (dir[part] ??= {}) as Tree;
    }
    dir[name] = fakeFile(name, size, lastModified);
  }
  return root;
}

module('Unit | scan | paths', function () {
  test('normalizeRelativePath приводит путь к виду пакета', function (assert) {
    assert.strictEqual(normalizeRelativePath('a\\b\\c.pdf'), 'a/b/c.pdf');
    assert.strictEqual(normalizeRelativePath('/a//b/./c.pdf'), 'a/b/c.pdf');
    assert.strictEqual(normalizeRelativePath('./c.pdf'), 'c.pdf');
    const nfd = 'Раздел ПД №7 Удалён.pdf'.normalize('NFD');
    assert.notStrictEqual(nfd, 'Раздел ПД №7 Удалён.pdf');
    assert.strictEqual(normalizeRelativePath(nfd), 'Раздел ПД №7 Удалён.pdf');
  });

  test('ключ зависит от пути, а не только от имени', function (assert) {
    assert.notStrictEqual(
      keyForPath('02-пакет с ошибками/Корпус 1/Раздел ПД №3 АР ТСТ-01-АР.pdf'),
      keyForPath('02-пакет с ошибками/Корпус 2/Раздел ПД №3 АР ТСТ-01-АР.pdf'),
    );
    assert.strictEqual(keyForPath('a\\b.pdf'), keyForPath('a/b.pdf'));
  });

  test('служебные файлы ОС', function (assert) {
    assert.true(isSystemPath('p/.DS_Store'));
    assert.true(isSystemPath('p/Thumbs.db'));
    assert.true(isSystemPath('p/__MACOSX/a.pdf'));
    assert.true(isSystemPath('p/._a.pdf'));
    assert.false(isSystemPath('p/Раздел ПД №1 ПЗ.pdf'));
  });
});

module('Unit | scan | fromFileList', function () {
  test('берёт webkitRelativePath, а без него — имя', function (assert) {
    const picked = fromFileList([
      fakeFile('b.pdf', 1, 0, 'Пакет/Корпус 2/b.pdf'),
      fakeFile('b.pdf', 1, 0, 'Пакет/Корпус 1/b.pdf'),
      fakeFile('одиночный.pdf'),
    ]);
    assert.deepEqual(
      picked.map((p) => p.relativePath),
      ['одиночный.pdf', 'Пакет/Корпус 1/b.pdf', 'Пакет/Корпус 2/b.pdf'],
      'по алфавиту без учёта регистра',
    );
  });

  test('служебные файлы отбрасываются только при выборе папки', function (assert) {
    const picked = fromFileList([
      fakeFile('.DS_Store', 1, 0, 'Пакет/.DS_Store'),
      fakeFile('a.pdf', 1, 0, 'Пакет/a.pdf'),
      fakeFile('Thumbs.db'),
    ]);
    assert.deepEqual(picked.map((p) => p.relativePath), ['Пакет/a.pdf', 'Thumbs.db']);
  });

  test('сортировка по номеру раздела, повтор пути — одна запись', function (assert) {
    const picked = fromFileList([
      fakeFile('Раздел ПД №12.pdf', 1, 0, 'П/Раздел ПД №12.pdf'),
      fakeFile('Раздел ПД №2.pdf', 1, 0, 'П/Раздел ПД №2.pdf'),
      fakeFile('Раздел ПД №2.pdf', 2, 0, 'П/Раздел ПД №2.pdf'),
    ]);
    assert.deepEqual(picked.map((p) => p.relativePath), ['П/Раздел ПД №2.pdf', 'П/Раздел ПД №12.pdf']);
    assert.strictEqual(picked[0].file.size, 2, 'остаётся последний');
  });
});

module('Unit | scan | перетаскивание', function () {
  test('takeDropped берёт запись, а без неё — файл; не-файлы пропускает', function (assert) {
    const dir = fakeEntry('Пакет', {});
    const loose = fakeFile('a.pdf');
    const items: DataTransferItemLike<FakeFile>[] = [
      { kind: 'string', webkitGetAsEntry: () => null, getAsFile: () => null },
      { kind: 'file', webkitGetAsEntry: () => dir, getAsFile: () => null },
      { kind: 'file', webkitGetAsEntry: () => null, getAsFile: () => loose },
    ];
    const dropped = takeDropped(items);
    assert.strictEqual(dropped.length, 2);
    assert.deepEqual(dropped[0], { entry: dir });
    assert.deepEqual(dropped[1], { file: loose });
  });

  test('обход вложенных папок: пути от перетащенной папки, порции readEntries, ошибки', async function (assert) {
    const many: Tree = {};
    for (let i = 1; i <= 250; i++) {
      many[`Лист ${i}.pdf`] = fakeFile(`Лист ${i}.pdf`);
    }
    const tree: Tree = {
      'Корпус 1': { 'Раздел ПД №3 АР.pdf': fakeFile('Раздел ПД №3 АР.pdf', 10, 1000) },
      'Корпус 2': { 'Раздел ПД №3 АР.pdf': fakeFile('Раздел ПД №3 АР.pdf', 10, 1000) },
      'Много': many,
      '.DS_Store': fakeFile('.DS_Store'),
      __MACOSX: { 'x.pdf': fakeFile('x.pdf') },
      'Пустая': {},
      'Нет доступа.pdf': new Error('NotReadableError'),
    };
    const result = await collectDropped([
      { entry: fakeEntry('Пакет', tree) },
      { entry: fakeEntry('Отдельный.pdf', fakeFile('Отдельный.pdf')) },
      { file: fakeFile('Без записи.pdf') },
    ]);
    const paths = result.files.map((f) => f.relativePath);
    assert.strictEqual(paths.length, 2 + 250 + 2);
    assert.true(paths.includes('Пакет/Корпус 1/Раздел ПД №3 АР.pdf'));
    assert.true(paths.includes('Пакет/Корпус 2/Раздел ПД №3 АР.pdf'));
    assert.true(paths.includes('Пакет/Много/Лист 250.pdf'), 'все порции прочитаны');
    assert.true(paths.includes('Отдельный.pdf'));
    assert.true(paths.includes('Без записи.pdf'));
    assert.false(paths.some((p) => p.includes('DS_Store') || p.includes('__MACOSX')));
    assert.deepEqual(result.failed, ['Пакет/Нет доступа.pdf']);
    assert.strictEqual(new Set(paths).size, paths.length, 'дублей нет');
    const first = result.files.find((f) => f.relativePath === 'Пакет/Корпус 1/Раздел ПД №3 АР.pdf');
    assert.strictEqual(first?.file.lastModified, 1000, 'время изменения сохраняется');
  });

  test('папка testdata/package целиком: пути как в манифесте, Корпус 1 и 2 — разные записи', async function (assert) {
    const files = entries.map((e) => ({ path: e.path, size: e.size, lastModified: Date.parse(e.mtime) }));
    const { files: picked, failed } = await collectDropped([{ entry: fakeEntry('package', treeFromPaths(files), 7) }]);
    assert.deepEqual(failed, []);
    assert.strictEqual(picked.length, entries.length);
    assert.deepEqual(
      picked.map((p) => p.relativePath).sort(),
      entries.map((e) => `package/${e.path}`).sort(),
    );
    const korpus = picked.filter((p) => p.relativePath.includes('/Корпус '));
    assert.strictEqual(korpus.length, 8);
  });
});

module('Unit | scan | toPackageEntries', function () {
  test('toIsoWithOffset: смещение пояса, секунды без миллисекунд', function (assert) {
    const t = Date.UTC(2026, 11, 9, 9, 0, 0, 999);
    assert.strictEqual(toIsoWithOffset(t), '2026-12-09T12:00:00+03:00');
    assert.strictEqual(toIsoWithOffset(t, 'UTC'), '2026-12-09T09:00:00+00:00');
    assert.strictEqual(toIsoWithOffset(t, 'America/St_Johns'), '2026-12-09T05:30:00-03:30');
    assert.strictEqual(toIsoWithOffset(t, 'Asia/Kamchatka'), '2026-12-09T21:00:00+12:00');
    assert.strictEqual(toIsoWithOffset(Date.UTC(2026, 0, 1, 21)), '2026-01-02T00:00:00+03:00');
  });

  test('на манифесте testdata даёт те же path, size, mtime; crc32, hasTextLayer, iul — null', function (assert) {
    const sources = entries.map((e) => ({ relativePath: e.path, size: e.size, lastModified: Date.parse(e.mtime) }));
    const result = toPackageEntries(sources);
    assert.deepEqual(
      result,
      entries.map((e) => ({ path: e.path, size: e.size, mtime: e.mtime, crc32: null, hasTextLayer: null, iul: null })),
    );
  });

  test('путь нормализуется, повтор пути — одна запись', function (assert) {
    const result = toPackageEntries([
      { relativePath: 'П\\a.pdf', size: 1, lastModified: 0 },
      { relativePath: 'П/b.pdf', size: 2, lastModified: 0 },
      { relativePath: 'П/a.pdf', size: 3, lastModified: 0 },
    ], { timeZone: 'UTC' });
    assert.deepEqual(result.map((e) => [e.path, e.size, e.mtime]), [
      ['П/a.pdf', 3, '1970-01-01T00:00:00+00:00'],
      ['П/b.pdf', 2, '1970-01-01T00:00:00+00:00'],
    ]);
  });
});
