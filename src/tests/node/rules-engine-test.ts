// Задача 1.1: устройство движка правил сверх спецификации (package-rules-test.ts).
import { module, test } from 'qunit';
import { checkPackage, severityOf } from '@/rules/engine';
import { RULES, type Rule } from '@/rules/rules';
import { RULE_MESSAGES } from '@/rules/messages';
import { fileKind } from '@/rules/files';
import type { IulData, PackageEntry, RuleCode } from '@/rules/types';

const doc = 'П/Раздел ПД №1 ПЗ.pdf';
const iul = (over: Partial<IulData> = {}): IulData => ({
  designation: 'ПЗ', title: '', file_name: 'Раздел ПД №1 ПЗ.pdf', algorithm: 'CRC32', checksum: '0A0B0C0D',
  size: null, changed_at: null, signers: [{ role: 'ГИП', name: '—', date: '10.12.2026' }], ...over,
});
const entry = (path: string, over: Partial<PackageEntry> = {}): PackageEntry => ({
  path, size: 10, mtime: '2026-12-09T12:00:00+03:00', crc32: '0A0B0C0D', hasTextLayer: true, iul: null, ...over,
});
const codes = (entries: PackageEntry[], profile?: 'federal' | 'crimea') =>
  checkPackage(entries, { profile }).map((f) => `${f.path}: ${f.code}`);

module('Node | rules | engine', function () {
  test('у каждого кода правила есть текст и источник; коды в RULES не повторяются', function (assert) {
    const inRules = RULES.map((r) => r.code);
    assert.strictEqual(new Set(inRules).size, inRules.length);
    assert.deepEqual([...inRules].sort(), (Object.keys(RULE_MESSAGES) as RuleCode[]).sort());
    for (const [code, m] of Object.entries(RULE_MESSAGES)) {
      assert.ok(m.title && m.hint && m.source, code);
    }
    assert.strictEqual(severityOf('E01_empty'), 'error');
    assert.strictEqual(severityOf('W03_same_name_other_folder'), 'warning');
  });

  test('классы файлов: заглушка важнее УЛ', function (assert) {
    assert.strictEqual(fileKind('П/X.pdf.SIG', 5), 'signature');
    assert.strictEqual(fileKind('П/X.ИУЛ.pdf', 5), 'iul');
    assert.strictEqual(fileKind('П/Раздел ПД №7 Удалён.ИУЛ.pdf', 0), 'placeholder');
    assert.strictEqual(fileKind('П/Раздел ПД №7 Аннулирован.pdf', 0), 'placeholder');
    assert.strictEqual(fileKind('П/Раздел ПД №7 Удалён.pdf', 3), 'document');
  });

  test('новое правило — один объект: профиль и класс файла учитываются', function (assert) {
    const extra: Rule = {
      code: 'W01_name_over_44',
      appliesTo: ['signature'],
      profiles: ['crimea'],
      test: () => true,
    };
    const entries = [entry(doc), entry(doc + '.sig')];
    assert.deepEqual(checkPackage(entries, {}, [extra]), []);
    assert.deepEqual(checkPackage(entries, { profile: 'crimea' }, [extra]), [
      { path: doc + '.sig', code: 'W01_name_over_44', severity: 'warning' },
    ]);
  });

  test('E05 и W02 сверяют только CRC32 и только когда сумма посчитана', function (assert) {
    const signed = (over: Partial<PackageEntry>) => [entry(doc, over), entry(doc + '.sig')];
    assert.deepEqual(codes(signed({ iul: iul() })), []);
    assert.deepEqual(codes(signed({ iul: iul({ checksum: 'A0B0C0D' }) })), [`${doc}: W02_crc_leading_zero_dropped`]);
    assert.deepEqual(codes(signed({ iul: iul({ checksum: 'FFFFFFFF' }) })), [`${doc}: E05_checksum_mismatch`]);
    assert.deepEqual(codes(signed({ iul: iul({ checksum: 'FFFFFFFF' }), crc32: null })), [], 'сумма не посчитана');
    assert.deepEqual(
      codes(signed({ iul: iul({ checksum: 'd41d8cd98f00b204e9800998ecf8427e', algorithm: 'MD5' }) })),
      [],
      'в УЛ другой алгоритм',
    );
    assert.deepEqual(codes(signed({ iul: iul({ algorithm: 'Алгоритм расчёта CRC32', checksum: '0a0b0c0d' }) })), []);
  });

  test('E04: по календарному дню в часовом поясе пользователя', function (assert) {
    // 10.12.2026 00:30 по Москве = 09.12.2026 21:30 UTC; подписано 09.12.2026.
    const late = [
      entry(doc, { mtime: '2026-12-09T21:30:00Z', iul: iul({ signers: [{ role: 'ГИП', name: '—', date: '09.12.2026' }] }) }),
      entry(doc + '.sig'),
    ];
    assert.deepEqual(codes(late), [`${doc}: E04_changed_after_signing`]);
    assert.deepEqual(checkPackage(late, { timeZone: 'UTC' }), [], 'в UTC — тот же день');
    const written = [entry(doc, { iul: iul({ changed_at: '11.12.2026 09:00' }) }), entry(doc + '.sig')];
    assert.deepEqual(codes(written), [`${doc}: E04_changed_after_signing`], 'дата в графе УЛ позже подписи');
  });

  test('E04: дата подписи с временем («09.12.2026 10:00») не отбрасывает подписанта', function (assert) {
    const signedAt = (date: string) => [
      entry(doc, { mtime: '2026-12-10T12:00:00+03:00', iul: iul({ signers: [{ role: 'ГИП', name: '—', date }] }) }),
      entry(doc + '.sig'),
    ];
    assert.deepEqual(codes(signedAt('09.12.2026 10:00')), [`${doc}: E04_changed_after_signing`]);
    assert.deepEqual(codes(signedAt('09.12.2026 10:00:00')), [`${doc}: E04_changed_after_signing`]);
    assert.deepEqual(codes(signedAt('10.12.2026 09:00')), [], 'изменён в день подписи — допустимо');
  });

  test('E07: подпись X.sig находит X.pdf, X.pdf.sig — только X.pdf', function (assert) {
    const p = 'П/Раздел ПД №1 ПЗ';
    assert.deepEqual(codes([entry(`${p}.pdf`, { iul: iul() }), entry(`${p}.sig`)]), []);
    assert.deepEqual(codes([entry(`${p}.pdf.p7s`)]), [`${p}.pdf.p7s: E07_orphan_signature`]);
    assert.deepEqual(codes([entry(`${p}.pdf.sig`), entry(`${p}.sig`)]), [
      `${p}.pdf.sig: E07_orphan_signature`,
      `${p}.sig: E07_orphan_signature`,
    ], 'подпись не цель другой подписи');
  });
});
