// Задача 1.1/1.3 (перенесено из spec/). Разбор значений, как их пишут в реальных ИУЛ.
import { module, test } from 'qunit';
import { parseSize, parseChangedAt, parseSignDate } from '@/utils/iul-values';
import samples from '@/tests/fixtures/real-samples.json';

module('Spec | utils | iul-values', function () {
  test('размер с пробелами-разделителями', function (assert) {
    for (const [raw, value] of Object.entries(samples.parser_expectations.size)) {
      assert.strictEqual(parseSize(raw), value, raw);
    }
    assert.strictEqual(parseSize('2 402 924'), 2402924, 'неразрывные пробелы');
    assert.strictEqual(parseSize('12 МБ'), null);
  });

  test('дата изменения в форматах из реальных ИУЛ', function (assert) {
    for (const [raw, iso] of Object.entries(samples.parser_expectations.changed_at)) {
      assert.strictEqual(parseChangedAt(raw), iso, raw);
    }
    assert.strictEqual(parseChangedAt('19 октября 2021 г., 16:18:14'), '2021-10-19T16:18:14');
    assert.strictEqual(parseChangedAt('31.02'), null);
    assert.strictEqual(parseChangedAt('вчера'), null);
  });

  test('дата подписи: с временем и без, время отбрасывается', function (assert) {
    assert.strictEqual(parseSignDate('16.03.2022'), '2022-03-16');
    assert.strictEqual(parseSignDate('16.03.2022 10:00'), '2022-03-16');
    assert.strictEqual(parseSignDate('16.03.2022 10:00:15'), '2022-03-16');
    assert.strictEqual(parseSignDate(' 6.3.2022  9:05 '), '2022-03-06');
    assert.strictEqual(parseSignDate('6 июля 2022 г.'), '2022-07-06');
    assert.strictEqual(parseSignDate('6 июля 2022 г., 16:52:29'), '2022-07-06');
    assert.strictEqual(parseSignDate('16.03.2022 10'), null);
    assert.strictEqual(parseSignDate('16.03.2022 полдень'), null);
    assert.strictEqual(parseSignDate(''), null);
  });

  test('каждая дата из реальных ИУЛ разбирается', function (assert) {
    for (const s of samples.iul) {
      if (s.changed_at) assert.ok(parseChangedAt(s.changed_at), s.changed_at);
      assert.ok(parseSignDate(s.signed), s.signed);
    }
  });
});
