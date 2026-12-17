import { module, test } from 'qunit';
import { RULES } from '@/rules/rules';
import { RULE_MESSAGES, ruleSourceText } from '@/rules/messages';
import { t } from '@/utils/t';
import type { RuleCode } from '@/rules/types';

const codes = RULES.map((r) => r.code);
const ruleTexts = (code: RuleCode) => {
  const m = RULE_MESSAGES[code];
  return [m.title, m.hint, m.source];
};

module('Node | texts | тексты замечаний и справка (1.6)', function () {
  test('у каждого правила есть что не так, что сделать, источник и дата (или null)', function (assert) {
    assert.deepEqual([...codes].sort(), (Object.keys(RULE_MESSAGES) as RuleCode[]).sort());
    for (const code of codes) {
      const m = RULE_MESSAGES[code];
      for (const text of ruleTexts(code)) {
        assert.ok(text.trim().length > 0 && text === text.trim(), `${code}: «${text}»`);
      }
      assert.notOk(m.title.endsWith('.'), `${code}: точку после заголовка ставит экран`);
      assert.ok(/[.…]$/.test(m.hint), `${code}: подсказка — законченная фраза`);
      assert.ok('since' in m, `${code}: дата указана явно`);
      if (m.since !== null) {
        const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(m.since);
        assert.ok(match, `${code}: ${m.since}`);
        const [, d, mo, y] = match!;
        const date = new Date(Date.UTC(+y, +mo - 1, +d));
        assert.strictEqual(date.getUTCDate(), +d, `${code}: настоящая дата`);
      }
    }
  });

  test('даты вступления в силу — из rules.md и context.md', function (assert) {
    assert.strictEqual(RULE_MESSAGES.E01_empty.since, '30.09.2026', 'ЕГРЗ: пустые файлы');
    assert.strictEqual(RULE_MESSAGES.E08_extension_not_allowed.since, '03.12.2026', 'ЕГРЗ: расширения');
    assert.strictEqual(RULE_MESSAGES.E06_signature_missing.since, '01.03.2026', 'ГрК ч. 5.3 ст. 49');
    assert.ok(RULE_MESSAGES.E06_signature_missing.source.includes('ч. 5.3 ст. 49'));
    assert.strictEqual(RULE_MESSAGES.E05_checksum_mismatch.since, '01.04.2026', 'ГОСТ Р 21.101-2026');
  });

  test('строка источника: основание и дата', function (assert) {
    assert.strictEqual(
      ruleSourceText('E01_empty'),
      `${t.package_check_source}: ${RULE_MESSAGES.E01_empty.source}. ${t.rule_since} 30.09.2026.`,
    );
    assert.strictEqual(ruleSourceText('W03_same_name_other_folder'), `${t.package_check_source}: Практика загрузки пакета.`);
  });

  test('один термин: в текстах замечаний «ИУЛ», а не «УЛ»', function (assert) {
    for (const code of codes) {
      for (const text of ruleTexts(code)) {
        assert.notOk(/(?<![А-ЯЁа-яё])УЛ(?![А-ЯЁа-яё])/u.test(text), `${code}: «${text}»`);
      }
    }
  });

  test('все тексты интерфейса — непустые строки', function (assert) {
    for (const [key, value] of Object.entries(t)) {
      assert.ok(typeof value === 'string' && value.trim().length > 0, key);
    }
  });

  test('оговорки: ИУЛ не заменяет УКЭП, МЧД, проверка подписей предварительная', function (assert) {
    for (const part of ['УКЭП', 'ГрК РФ, ч. 5.3 ст. 49', '16826-ОГ/08', 'не заменяют']) {
      assert.ok(t.ukep_note.includes(part), part);
    }
    assert.ok(t.mchd_note.includes('МЧД') && t.mchd_note.includes('подаёт заявление'));
    assert.ok(t.package_check_disclaimer.includes('не замена экспертизы'));
    assert.ok(t.signatures_note.startsWith('Предварительная проверка без сети'));
    assert.ok(t.signatures_note.includes('не юридическая проверка квалифицированной'));
  });
});
