// Задачи 1.1–1.4 (перенесено из spec/). Движок правил должен выдавать ровно то, что записано в expected.json.
import { module, test } from 'qunit';
import { checkPackage } from '@/rules/engine';
import type { PackageEntry, RuleCode } from '@/rules/types';
import manifest from '@/tests/fixtures/package-manifest.json';
import expected from '@/tests/fixtures/expected.json';

const entries = manifest.entries as PackageEntry[];
const expect = expected.expect as Record<string, string[]>;
const isSig = (p: string) => /\.(sig|p7s|sgn|sign)$/i.test(p);
const base = (p: string) => p.slice(p.lastIndexOf('/') + 1);

function byPath(findings: { path: string; code: RuleCode }[]) {
  const m = new Map<string, string[]>();
  for (const f of findings) m.set(f.path, [...(m.get(f.path) ?? []), f.code]);
  return m;
}

module('Spec | rules | checkPackage', function () {
  test('федеральный профиль совпадает с expected.json', function (assert) {
    const got = byPath(checkPackage(entries));
    for (const e of entries) {
      assert.deepEqual((got.get(e.path) ?? []).sort(), [...(expect[e.path] ?? [])].sort(), e.path);
    }
  });

  test('профиль crimea добавляет W01 к именам длиннее 44 символов', function (assert) {
    const got = byPath(checkPackage(entries, { profile: 'crimea' }));
    for (const e of entries) {
      const want = [...(expect[e.path] ?? [])];
      if (!isSig(e.path) && [...base(e.path)].length > 44) want.push('W01_name_over_44');
      assert.deepEqual((got.get(e.path) ?? []).sort(), want.sort(), e.path);
    }
  });

  test('корректный пакет чист', function (assert) {
    const ok = entries.filter((e) => e.path.startsWith('01-'));
    assert.deepEqual(checkPackage(ok), []);
  });

  test('реальный ИУЛ 01-19-1400-КР1.1: файл изменён после подписания', function (assert) {
    const doc = 'pkg/Раздел ПД №4 КР 01-19-1400-КР1.1.pdf';
    const entry = (path: string, iul: PackageEntry['iul'] = null): PackageEntry => ({
      path, size: 40371557, mtime: '2022-03-31T14:25:12+03:00', crc32: '96CA86E9', hasTextLayer: true, iul,
    });
    const findings = checkPackage([
      entry(doc, {
        designation: '01-19-1400-КР1.1', title: '', file_name: '01-19-1400-КР1.1.pdf', algorithm: 'CRC32',
        checksum: '96CA86E9', size: '40 371 557', changed_at: '31.03.2022 14:25:12',
        signers: [{ role: 'ГИП', name: '—', date: '16.03.2022' }],
      }),
      entry(doc + '.sig'),
    ]);
    assert.deepEqual(findings.map((f) => f.code), ['E04_changed_after_signing']);
  });

  test('ошибки и предупреждения различаются по severity', function (assert) {
    for (const f of checkPackage(entries, { profile: 'crimea' })) {
      assert.strictEqual(f.severity, f.code.startsWith('E') ? 'error' : 'warning', f.code);
    }
  });
});
