// Задача 1.1: вход экрана «Проверка пакета» — файлы и .ИУЛ.json рядом → PackageEntry[] → замечания.
import { module, test } from 'qunit';
import manifest from '@/tests/fixtures/package-manifest.json';
import expected from '@/tests/fixtures/expected.json';
import type { PackageEntry } from '@/rules/types';
import { checkPackage } from '@/rules/engine';
import { collectEntries, type CheckSource } from '@/scan/check-input';
import { attachIulData, parseIulData, parseMultiFileIul, readIulSidecars } from '@/scan/iul-sidecar';

const entries = manifest.entries as PackageEntry[];
const expect = expected.expect as Record<string, string[]>;
const blob = (text: string) => new Blob([text], { type: 'application/json' });
const stemOf = (p: string) => p.slice(0, p.lastIndexOf('.'));

/** Набор файлов как в testdata/package: документы без iul, данные УЛ — в .ИУЛ.json рядом. */
function testdataSources(): CheckSource[] {
  const sources: CheckSource[] = entries.map((e) => ({
    relativePath: e.path,
    size: e.size,
    lastModified: Date.parse(e.mtime),
    file: null,
    crc32: e.crc32?.toLowerCase(),
  }));
  for (const e of entries) {
    if (!e.iul) continue;
    const text = JSON.stringify(e.iul);
    sources.push({
      relativePath: `${stemOf(e.path)}.ИУЛ.json`,
      size: text.length,
      lastModified: 0,
      file: blob(text),
    });
  }
  return sources;
}

module('Node | scan | проверка пакета', function () {
  test('parseIulData принимает формат testdata и отвергает чужой JSON', function (assert) {
    const withIul = entries.find((e) => e.iul)!;
    assert.deepEqual(parseIulData(JSON.parse(JSON.stringify(withIul.iul))), withIul.iul);
    assert.strictEqual(parseIulData({ name: 'package.json' }), null);
    assert.strictEqual(parseIulData([]), null);
    assert.strictEqual(parseIulData({ ...withIul.iul, signers: [{ role: 'ГИП' }] }), null);
  });

  test('один УЛ на несколько файлов: данные попадают в документы той же папки по имени', async function (assert) {
    const { designation, title, algorithm, signers } = entries.find((e) => e.iul)!.iul!;
    const common = { designation, title, algorithm, signers };
    const files = [{ file_name: 'Ф1.pdf', checksum: '0A0B0C0D' }, { file_name: 'Ф2.pdf', checksum: '01020304', size: '5' }];
    assert.strictEqual(parseMultiFileIul({ ...common, files: [] }), null, 'пустой список');
    assert.strictEqual(parseMultiFileIul({ ...common, files: [{ file_name: 'Ф1.pdf' }] }), null, 'нет суммы');
    const sidecars = await readIulSidecars([{ relativePath: 'П/Р5.ИУЛ.json', file: blob(JSON.stringify({ ...common, files })) }]);
    const doc = (path: string): PackageEntry => ({ path, size: 1, mtime: '', crc32: null, hasTextLayer: null, iul: null });
    const got = attachIulData([doc('П/Ф1.pdf'), doc('П/Ф2.pdf'), doc('П/Ф3.pdf'), doc('Q/Ф1.pdf'), doc('П/Р5.ИУЛ.json')], sidecars);
    assert.deepEqual(
      got.map((e) => [e.path, e.iul?.checksum ?? null, e.iul?.size ?? null]),
      [['П/Ф1.pdf', '0A0B0C0D', null], ['П/Ф2.pdf', '01020304', '5'], ['П/Ф3.pdf', null, null], ['Q/Ф1.pdf', null, null]],
    );
    assert.deepEqual(got[0].iul!.signers, signers);
  });

  test('нечитаемый .ИУЛ.json остаётся обычным файлом пакета', async function (assert) {
    const sidecars = await readIulSidecars([
      { relativePath: 'П/А.ИУЛ.json', file: blob('{не json') },
      { relativePath: 'П/Б.ИУЛ.json', file: blob('{"a":1}') },
    ]);
    assert.strictEqual(sidecars.size, 0);
    const kept = attachIulData([{ path: 'П/А.ИУЛ.json', size: 1, mtime: '', crc32: null, hasTextLayer: null, iul: null }], sidecars);
    assert.strictEqual(kept.length, 1);
  });

  test('testdata/package: данные из .ИУЛ.json попадают в документы, сами .json — нет', async function (assert) {
    const got = await collectEntries(testdataSources());
    assert.deepEqual(
      got,
      entries.map(({ path, size, mtime, crc32, iul }) => ({ path, size, mtime, crc32, hasTextLayer: null, iul })),
    );
  });

  test('testdata/package: замечания как в expected.json (кроме E03: без inspectPdf текстовый слой не проверяется, см. pdf-facts-test)', async function (assert) {
    const got = new Map<string, string[]>();
    for (const f of checkPackage(await collectEntries(testdataSources()))) {
      got.set(f.path, [...(got.get(f.path) ?? []), f.code]);
    }
    for (const e of entries) {
      const want = (expect[e.path] ?? []).filter((c) => c !== 'E03_no_text_layer');
      assert.deepEqual((got.get(e.path) ?? []).sort(), [...want].sort(), e.path);
    }
  });
});
