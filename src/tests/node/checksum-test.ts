// Задача 0.4. Спецификация: когда появится src/utils/checksum.ts, перенести в src/tests/node/.
import { module, test } from 'qunit';
import { formatCrc32, compareCrc32 } from '@/utils/checksum';
import samples from '@/tests/fixtures/real-samples.json';

module('Spec | utils | checksum', function () {
  test('formatCrc32 даёт 8 знаков с ведущими нулями', function (assert) {
    assert.strictEqual(formatCrc32('cbf43926'), 'CBF43926');
    assert.strictEqual(formatCrc32('7ac1df0'), '07AC1DF0');
    assert.strictEqual(formatCrc32(0x0d4a1185), '0D4A1185');
    assert.strictEqual(formatCrc32('0D4A1185', 'lower'), '0d4a1185');
    assert.strictEqual(formatCrc32(' 3F59 CDC2 '), '3F59CDC2');
  });

  test('formatCrc32 отказывает на мусоре', function (assert) {
    assert.throws(() => formatCrc32('XYZ'));
    assert.throws(() => formatCrc32('123456789'));
  });

  test('compareCrc32 различает совпадение, потерянный ноль и ошибку', function (assert) {
    assert.strictEqual(compareCrc32('cbf43926', 'CBF43926'), 'match');
    assert.strictEqual(compareCrc32('7AC1DF0', '07AC1DF0'), 'leading-zero-dropped');
    assert.strictEqual(compareCrc32('1A2B3C4D', 'CBF43926'), 'mismatch');
    assert.strictEqual(compareCrc32('не сумма', 'CBF43926'), 'invalid');
  });

  test('реальные суммы из ИУЛ и заключений проходят нормализацию без изменений', function (assert) {
    for (const s of samples.iul) {
      assert.strictEqual(formatCrc32(s.checksum), s.checksum, s.designation);
    }
    for (const r of samples.conclusion_rows) {
      assert.strictEqual(formatCrc32(r.checksum, 'lower'), r.checksum, r.file);
    }
  });
});
