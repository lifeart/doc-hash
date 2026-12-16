// Подписанты ИУЛ: старый формат из localStorage, человек из справочника, дата подписания.
import { module, test } from 'qunit';
import {
  formatToday,
  isoToRuDate,
  parseUsers,
  personDisplayName,
  resolveSigners,
  splitFullName,
  facsimileSrc,
  todayIso,
  userFromPerson,
  usesFacsimile,
} from '@/people/signers';
import { createPerson } from '@/people/directory';
import { encodePng } from '@/people/png';

const facsimile = { png: encodePng(new Uint8Array(4 * 6), 3, 2), width: 3, height: 2 };
const ivanov = createPerson({ id: 'p1', lastName: 'Иванов', initials: 'И.И.', defaultRole: 'ГИП', facsimile, signatureScale: 80 });
const petrov = createPerson({ id: 'p2', lastName: 'Петров', defaultRole: 'Проверил' });

module('Node | people | подписанты ИУЛ', function () {
  test('старый формат { role, lastName } читается как есть', function (assert) {
    const old = JSON.stringify([{ lastName: 'Иванов Иван Иванович', role: 'Эксперт' }]);
    assert.deepEqual(parseUsers(old), [{ lastName: 'Иванов Иван Иванович', role: 'Эксперт' }]);
    assert.deepEqual(resolveSigners(parseUsers(old)), [{ role: 'Эксперт', name: 'Иванов Иван Иванович', date: '', facsimile: null }]);
    assert.deepEqual(parseUsers('не json'), []);
    assert.deepEqual(parseUsers('{}'), []);
    assert.deepEqual(parseUsers(JSON.stringify([{ role: 1 }, null, { role: 'a', lastName: 'b', dateMode: 'вчера', date: '2026-02-30' }])), [{ role: 'a', lastName: 'b' }], 'мусор отброшен');
  });

  test('подписант из справочника: роль по умолчанию, факсимиле, дата пусто', function (assert) {
    const u = userFromPerson(ivanov);
    assert.deepEqual(u, { role: 'ГИП', lastName: 'Иванов И.И.', personId: 'p1', dateMode: 'empty' });
    assert.strictEqual(userFromPerson(ivanov, 'Разработал').role, 'Разработал');
    assert.ok(usesFacsimile(u, [ivanov]), 'факсимиле по умолчанию вставляется');
    const later = { ...petrov, facsimile };
    assert.ok(usesFacsimile(userFromPerson(petrov), [later]), 'картинку добавили позже — тоже вставляется');
    assert.deepEqual(splitFullName(' Иванов  Иван Иванович '), { lastName: 'Иванов', initials: 'Иван Иванович' });
    assert.deepEqual(splitFullName('Петров'), { lastName: 'Петров', initials: '' });
    assert.strictEqual(personDisplayName(petrov), 'Петров');
    assert.deepEqual(parseUsers(JSON.stringify([u])), [u], 'сохраняется и читается');
  });

  test('даты: пусто, сегодня, вручную — ДД.ММ.ГГГГ', function (assert) {
    const now = new Date('2026-12-16T22:30:00Z'); // в Москве уже 17-е
    assert.strictEqual(formatToday(now, 'Europe/Moscow'), '17.12.2026');
    assert.strictEqual(formatToday(now, 'UTC'), '16.12.2026');
    assert.strictEqual(todayIso(now, 'Europe/Moscow'), '2026-12-17');
    assert.strictEqual(isoToRuDate('2026-03-01'), '01.03.2026');
    assert.strictEqual(isoToRuDate('2026-13-01'), '');
    const base = userFromPerson(petrov);
    const rows = resolveSigners(
      [base, { ...base, dateMode: 'today' }, { ...base, dateMode: 'manual', date: '2026-03-01' }, { ...base, dateMode: 'manual' }],
      [petrov],
      '16.12.2026',
    );
    assert.deepEqual(rows.map((r) => r.date), ['', '16.12.2026', '01.03.2026', '']);
  });

  test('факсимиле: только если есть у человека и галочка не снята; имя — из справочника', function (assert) {
    const u = userFromPerson(ivanov);
    const [row] = resolveSigners([u], [ivanov]);
    assert.strictEqual(row.facsimile?.scale, 80);
    assert.strictEqual(row.facsimile?.width, 3);
    assert.ok(usesFacsimile(u, [ivanov]));
    assert.strictEqual(resolveSigners([{ ...u, facsimile: false }], [ivanov])[0].facsimile, null, 'галочка снята');
    assert.notOk(usesFacsimile({ ...u, facsimile: false }, [ivanov]));
    const renamed = { ...ivanov, initials: 'И.П.' };
    assert.strictEqual(resolveSigners([u], [renamed])[0].name, 'Иванов И.П.', 'правка в справочнике видна в ИУЛ');
    assert.ok(facsimileSrc(facsimile).startsWith('data:image/png;base64,iVBORw0KGgo'));
    assert.strictEqual(facsimileSrc(facsimile), facsimileSrc(facsimile), 'из кэша');
    const [gone] = resolveSigners([u], []);
    assert.deepEqual(gone, { role: 'ГИП', name: 'Иванов И.И.', date: '', facsimile: null }, 'человека удалили — остаётся снимок');
  });
});
