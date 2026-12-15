// Задача 0.4: выбор алгоритмов галочками, перенос старого `algo`, вид сумм в ИУЛ,
// часовой пояс дат. Чистые тесты (node и браузер).
import { module, test } from 'qunit';
import {
  AlgorithmType,
  algos,
  formatHash,
  parseAlgoSelection,
  parseHexCase,
  toggleAlgo,
} from '@/utils/constants';
import {
  DEFAULT_TIME_ZONE,
  formatFileDate,
  resolveTimeZone,
} from '@/utils/time-zone';

const { MD5, SHA1, SHA256, CRC32 } = AlgorithmType;

module('Node | utils | algorithms', function () {
  test('SHA-256 есть в списке алгоритмов', function (assert) {
    assert.deepEqual(
      algos.map((a) => a.value),
      [MD5, SHA1, SHA256, CRC32],
    );
    assert.strictEqual(algos.find((a) => a.value === SHA256)?.label, 'SHA-256');
  });

  test('старый формат `algo` (одно имя) переносится в список', function (assert) {
    assert.deepEqual(parseAlgoSelection('crc32'), [CRC32]);
    assert.deepEqual(parseAlgoSelection('sha1'), [SHA1]);
    assert.deepEqual(parseAlgoSelection(''), [MD5], 'пусто — по умолчанию');
    assert.deepEqual(parseAlgoSelection(null), [MD5]);
    assert.deepEqual(parseAlgoSelection('sha512'), [MD5], 'неизвестный');
  });

  test('новый формат — JSON-массив, порядок как в списке', function (assert) {
    assert.deepEqual(parseAlgoSelection('["crc32","md5"]'), [MD5, CRC32]);
    assert.deepEqual(parseAlgoSelection('["sha256","x","sha256"]'), [SHA256]);
    assert.deepEqual(parseAlgoSelection('[]'), [MD5]);
    assert.deepEqual(parseAlgoSelection('[oops'), [MD5], 'испорченный JSON');
    assert.deepEqual(
      parseAlgoSelection(JSON.stringify([CRC32, SHA256])),
      [SHA256, CRC32],
      'то, что пишет приложение, читается обратно',
    );
  });

  test('галочки: любые алгоритмы без клавиатуры, последний не снимается', function (assert) {
    let selected = [MD5];
    selected = toggleAlgo(selected, CRC32);
    assert.deepEqual(selected, [MD5, CRC32]);
    selected = toggleAlgo(selected, SHA256);
    assert.deepEqual(selected, [MD5, SHA256, CRC32]);
    selected = toggleAlgo(selected, MD5);
    assert.deepEqual(selected, [SHA256, CRC32]);
    selected = toggleAlgo(toggleAlgo(selected, SHA256), CRC32);
    assert.deepEqual(selected, [CRC32], 'последний остаётся выбранным');
  });

  test('CRC32 в ИУЛ — 8 знаков, по умолчанию заглавными', function (assert) {
    assert.strictEqual(formatHash(CRC32, '0d4a1185'), '0D4A1185');
    assert.strictEqual(formatHash(CRC32, '7ac1df0'), '07AC1DF0');
    assert.strictEqual(formatHash(CRC32, '0D4A1185', 'lower'), '0d4a1185');
    assert.strictEqual(
      formatHash(MD5, '5eb63bbbe01eeed093cb22bb8f5acdc3', 'upper'),
      '5eb63bbbe01eeed093cb22bb8f5acdc3',
      'другие алгоритмы не трогаем',
    );
    assert.strictEqual(formatHash(CRC32, ''), '', 'ещё не посчитана');
    assert.strictEqual(formatHash(SHA256, undefined), '');
  });

  test('настройка регистра CRC32', function (assert) {
    assert.strictEqual(parseHexCase('lower'), 'lower');
    assert.strictEqual(parseHexCase('upper'), 'upper');
    assert.strictEqual(parseHexCase(''), 'upper');
    assert.strictEqual(parseHexCase('мусор'), 'upper');
  });

  test('часовой пояс: по умолчанию Москва, можно другой', function (assert) {
    assert.strictEqual(DEFAULT_TIME_ZONE, 'Europe/Moscow');
    assert.strictEqual(resolveTimeZone(''), 'Europe/Moscow');
    assert.strictEqual(resolveTimeZone('Not/AZone'), 'Europe/Moscow');
    assert.strictEqual(resolveTimeZone('Asia/Yekaterinburg'), 'Asia/Yekaterinburg');

    const t = Date.UTC(2022, 8, 7, 12, 43);
    assert.strictEqual(formatFileDate(t, 'Europe/Moscow'), '07.09.2022, 15:43');
    assert.strictEqual(formatFileDate(t, 'Asia/Yekaterinburg'), '07.09.2022, 17:43');
    assert.strictEqual(formatFileDate(t), '07.09.2022, 15:43', 'без настройки — Москва');
  });
});
