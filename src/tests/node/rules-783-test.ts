// Задача 1.2: конфиг правил, фрагменты (W04), УЛ без «.ИУЛ.» в имени (W05), подсказки.
import { module, test } from 'qunit';
import { checkPackage } from '@/rules/engine';
import { ALLOWED_EXTENSIONS, MAX_FILE_BYTES, MAX_NAME_LENGTH, RULES_VERSION } from '@/rules/config';
import { RULE_MESSAGES } from '@/rules/messages';
import { fileKind, fragmentOf } from '@/rules/files';
import type { IulData, PackageEntry, Profile } from '@/rules/types';

const iul = (file_name: string): IulData => ({
  designation: 'ТСТ', title: '', file_name, algorithm: 'CRC32', checksum: '0A0B0C0D',
  size: null, changed_at: null, signers: [{ role: 'ГИП', name: '—', date: '10.12.2026' }],
});
/** Документ с подписью и данными УЛ: сам по себе без замечаний. */
const signedDoc = (path: string, over: Partial<PackageEntry> = {}): PackageEntry[] => [
  {
    path, size: 10, mtime: '2026-12-09T12:00:00+03:00', crc32: '0A0B0C0D', hasTextLayer: true,
    iul: iul(path.slice(path.lastIndexOf('/') + 1)), ...over,
  },
  { path: `${path}.sig`, size: 10, mtime: '2026-12-09T12:00:00+03:00', crc32: null, hasTextLayer: null, iul: null },
];
const codes = (entries: PackageEntry[], profile?: Profile) =>
  checkPackage(entries, { profile }).map((f) => `${f.path}: ${f.code}`);

module('Node | rules | 1.2 правила по 783/пр', function () {
  test('config: дата версии и список расширений, из которого берутся E08 и его подсказка', function (assert) {
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(RULES_VERSION) && !Number.isNaN(Date.parse(RULES_VERSION)), RULES_VERSION);
    for (const ext of ALLOWED_EXTENSIONS) {
      assert.ok(RULE_MESSAGES.E08_extension_not_allowed.hint.includes(ext), ext);
    }
    assert.deepEqual(codes(signedDoc('П/Раздел ПД №1 ИЛО.IFC')), [], 'расширение без учёта регистра');
    assert.deepEqual(codes(signedDoc('П/Раздел ПД №1 ИЛО.rar')), ['П/Раздел ПД №1 ИЛО.rar: E08_extension_not_allowed']);
    assert.deepEqual(codes(signedDoc('П/Раздел ПД №1 ИЛО')), ['П/Раздел ПД №1 ИЛО: E08_extension_not_allowed'], 'нет расширения');
  });

  test('E02 — ошибка: экспертизы возвращают пакет без «Раздел ПД №»', function (assert) {
    const findings = checkPackage(signedDoc('П/Том 5 ИОС.pdf'));
    assert.deepEqual(findings, [{ path: 'П/Том 5 ИОС.pdf', code: 'E02_no_section_in_name', severity: 'error' }]);
    assert.deepEqual(codes(signedDoc('П/подраздел пд № 2 ИОС1.pdf')), [], 'без учёта регистра и пробелов');
    assert.deepEqual(codes(signedDoc('П/Раздел ПД N 3 АР.pdf')), [], '«N» вместо «№», как в 783/пр п. 4 «д»');
    assert.deepEqual(codes(signedDoc('П/Раздел ПД 3 АР.pdf')), [], 'без знака номера');
    assert.deepEqual(codes(signedDoc('П/Раздел ПД АР.pdf')), ['П/Раздел ПД АР.pdf: E02_no_section_in_name'], 'без номера');
  });

  test('W01: предел длины имени — из профиля в config', function (assert) {
    const limit = MAX_NAME_LENGTH.crimea!;
    const name = (n: number) => `П/Раздел ПД №1 ${'х'.repeat(n - 'Раздел ПД №1 .pdf'.length)}.pdf`;
    assert.deepEqual(codes(signedDoc(name(limit)), 'crimea'), [], 'ровно на пределе');
    assert.deepEqual(codes(signedDoc(name(limit + 1)), 'crimea'), [`${name(limit + 1)}: W01_name_over_44`]);
    assert.deepEqual(codes(signedDoc(name(limit + 1))), [], 'в общем профиле предела нет');
    assert.strictEqual(MAX_NAME_LENGTH.federal, undefined);
  });

  test('E09: подсказка объясняет, как разбить файл; фрагмент больше 80 МБ не ошибка', function (assert) {
    const { hint } = RULE_MESSAGES.E09_over_80mb;
    assert.ok(hint.includes('80 МБ') && hint.includes('Фрагмент 1') && hint.includes('без пропусков'), hint);
    const big = { size: MAX_FILE_BYTES + 1 };
    assert.deepEqual(codes(signedDoc('П/Раздел ПД №5 ИОС1.pdf', big)), ['П/Раздел ПД №5 ИОС1.pdf: E09_over_80mb']);
    assert.deepEqual(codes(signedDoc('П/Раздел ПД №5 ИОС1 Фрагмент 1.pdf', big)), []);
    assert.deepEqual(codes(signedDoc('П/Раздел ПД №5 ИОС1.pdf', { size: MAX_FILE_BYTES })), [], 'ровно 80 МБ');
  });

  test('fragmentOf: номер и ключ документа без учёта регистра и пробелов', function (assert) {
    assert.deepEqual(fragmentOf('П/Раздел ПД №5 ИОС1 Фрагмент 3.pdf'), { key: 'п/раздел пд №5 иос1 фрагмент #.pdf', n: 3 });
    assert.deepEqual(fragmentOf('П/Раздел ПД №5 ИОС1 фрагмент№03.pdf'), { key: 'п/раздел пд №5 иос1 фрагмент #.pdf', n: 3 });
    assert.strictEqual(fragmentOf('П/Раздел ПД №5 ИОС1.pdf'), null);
    assert.strictEqual(fragmentOf('П/Фрагмент 1/Раздел ПД №5 ИОС1.pdf'), null, 'номер в папке не в счёт');
  });

  test('W04: пропущен номер фрагмента', function (assert) {
    const p = 'П/Раздел ПД №5 ИОС1 Фрагмент';
    const parts = (...n: number[]) => n.flatMap((i) => signedDoc(`${p} ${i}.pdf`));
    assert.deepEqual(codes(parts(1, 2, 3)), [], 'подряд с 1');
    assert.deepEqual(codes(parts(1, 3)), [`${p} 3.pdf: W04_fragment_gap`], '«Фрагмент 1» и «Фрагмент 3»');
    assert.deepEqual(codes(parts(2)), [`${p} 2.pdf: W04_fragment_gap`], '«Фрагмент 2» без «Фрагмент 1»');
    assert.deepEqual(codes(parts(1, 2, 4, 6)), [`${p} 4.pdf: W04_fragment_gap`, `${p} 6.pdf: W04_fragment_gap`]);
    assert.deepEqual(codes(parts(1)), [], 'один фрагмент');
    assert.deepEqual(
      codes([...signedDoc('П/Раздел ПД №5 ИОС1 фрагмент1.pdf'), ...signedDoc(`${p} 2.pdf`)]),
      [],
      'одна группа при разном написании',
    );
    assert.deepEqual(
      codes([...signedDoc('П/А/Раздел ПД №5 ИОС1 Фрагмент 1.pdf'), ...signedDoc('П/Б/Раздел ПД №5 ИОС1 Фрагмент 2.pdf')]),
      ['П/Б/Раздел ПД №5 ИОС1 Фрагмент 2.pdf: W04_fragment_gap'],
      'фрагменты из другой папки не в счёт',
    );
    assert.deepEqual(
      codes([...signedDoc(`${p} 1.ifc`), ...signedDoc(`${p} 2.pdf`)]),
      [`${p} 2.pdf: W04_fragment_gap`],
      'другое расширение — другой документ',
    );
  });

  test('W04: УЛ и подписи фрагментов не проверяются отдельно', function (assert) {
    const p = 'П/Раздел ПД №5 ИОС1 Фрагмент';
    const entries = [
      ...signedDoc(`${p} 1.pdf`),
      ...signedDoc(`${p} 2.pdf`),
      ...signedDoc(`${p} 2.ИУЛ.pdf`, { iul: null, hasTextLayer: false }),
    ];
    assert.deepEqual(codes(entries), []);
  });

  test('классы файлов: УЛ без «.ИУЛ.» в имени', function (assert) {
    for (const path of [
      'П/Раздел ПД №1 ПЗ ТСТ-01-ПЗ-УЛ.pdf',
      'П/Раздел ПД №1 ПЗ ИУЛ.pdf',
      'П/Раздел ПД №1 ПЗ_ИУЛ.pdf',
      'П/ИУЛ Раздел ПД №1 ПЗ.pdf',
      'П/Раздел ПД №1 ПЗ (удостоверяющий лист).pdf',
      'П/Раздел ПД №1 ПЗ Информационно-удостоверяющий лист.pdf',
    ]) {
      assert.strictEqual(fileKind(path, 10), 'iul-unnamed', path);
    }
    for (const path of [
      'П/Раздел ПД №1 ПЗ Жилой дом по ул. Ленина.pdf',
      'П/Раздел ПД №1 ПЗ ТСТ-01-ПЗ.pdf',
      'П/Раздел ПД №1 ПЗ ФУЛЛ.pdf',
      'П/УЛ/Раздел ПД №1 ПЗ.pdf',
    ]) {
      assert.strictEqual(fileKind(path, 10), 'document', path);
    }
    assert.strictEqual(fileKind('П/Раздел ПД №1 ПЗ.ИУЛ.pdf', 10), 'iul');
    assert.strictEqual(fileKind('П/Раздел ПД №1 ПЗ-УЛ.pdf.sig', 10), 'signature');
    assert.strictEqual(fileKind('П/Раздел ПД №7 Удалён-УЛ.pdf', 0), 'placeholder');
  });

  test('W05: УЛ без «.ИУЛ.» — предупреждение; проверяется как УЛ, без E03 и W08', function (assert) {
    const doc = 'П/Раздел ПД №1 ПЗ ТСТ-01-ПЗ.pdf';
    const ul = 'П/Раздел ПД №1 ПЗ ТСТ-01-ПЗ-УЛ.pdf';
    const entries = [
      ...signedDoc(doc, { iul: null }),
      ...signedDoc(ul, { iul: null, hasTextLayer: false }),
    ];
    assert.deepEqual(codes(entries), [`${doc}: W08_iul_missing`, `${ul}: W05_iul_not_named`]);
    assert.deepEqual(checkPackage(entries).map((f) => f.severity), ['warning', 'warning'], 'W08 и W05 — предупреждения');
    assert.deepEqual(
      codes([{ ...entries[2], size: 0 }]),
      [`${ul}: E01_empty`, `${ul}: E06_signature_missing`, `${ul}: W05_iul_not_named`],
      'остальные проверки файла остаются',
    );
  });

  test('у новых правил есть текст, подсказка и источник-рекомендация', function (assert) {
    for (const code of ['W04_fragment_gap', 'W05_iul_not_named'] as const) {
      const m = RULE_MESSAGES[code];
      assert.ok(m.title && m.hint, code);
      assert.ok(m.source.startsWith('Рекомендация'), `${code}: нормы нет, поэтому предупреждение`);
    }
  });
});
