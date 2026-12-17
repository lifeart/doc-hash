// Справочник в ИУЛ: выбор человека из справочника и факсимиле в предпросмотре печати.
// Только браузер (tests.html, CI); в песочнице без Chromium не запускался.
import { module, test } from 'qunit';
import { render, rerender } from '@lifeart/gxt/test-utils';
import { RoleForm } from '@/components/RoleForm';
import { Print } from '@/components/Print';
import { createPerson } from '@/people/directory';
import { encodePng } from '@/people/png';
import type { User } from '@/utils/constants';
import type { DocumentDTO } from '@/utils/file-manager';

const facsimile = () => {
  const data = new Uint8Array(30 * 10 * 4).fill(255);
  return { png: encodePng(data, 30, 10), width: 30, height: 10 };
};

module('Integration | components | справочник подписантов', function () {
  test('в выборе только активные; у подписанта с факсимиле есть галочка', async function (assert) {
    const ivanov = createPerson({ id: 'p1', lastName: 'Иванов', defaultRole: 'ГИП', facsimile: facsimile() });
    const fired = createPerson({ id: 'p2', lastName: 'Уволенный', inactive: true });
    const people = [ivanov, fired];
    const users: User[] = [
      { role: 'ГИП', lastName: 'Иванов', personId: 'p1' },
      { role: 'Эксперт', lastName: 'Петров' },
    ];
    const added: User[] = [];
    const onAdd = (u: User) => added.push(u);
    const noop = () => {};
    await render(
      <template>
        <RoleForm @users={{users}} @people={{people}} @onAdd={{onAdd}} @onRemove={{noop}} @onUpdate={{noop}} @onSaveToDirectory={{noop}} />
      </template>,
    );
    assert.dom('[data-test-signer-person] option').exists({ count: 2 }, 'заглушка и один активный');
    assert.dom('[data-test-signer-row]').exists({ count: 2 });
    assert.dom('[data-test-signer-facsimile]').exists({ count: 1 });

    const select = document.querySelector<HTMLSelectElement>('[data-test-signer-person]')!;
    select.value = 'p1';
    select.dispatchEvent(new Event('change'));
    await rerender();
    document.querySelector<HTMLFormElement>('[data-test-signer-from-directory]')!.requestSubmit();
    await rerender();
    assert.deepEqual(added, [{ role: 'ГИП', lastName: 'Иванов', personId: 'p1', dateMode: 'empty' }]);
  });

  test('печать: факсимиле и дата подписания', async function (assert) {
    const people = [createPerson({ id: 'p1', lastName: 'Иванов', facsimile: facsimile() })];
    const users: User[] = [{ role: 'ГИП', lastName: 'Иванов', personId: 'p1', dateMode: 'today' }];
    const doc = { objectName: '', designation: '', documentName: '', serialNumber: 1, lastChangeNumber: 1 } as unknown as DocumentDTO;
    const files: never[] = [];
    const algos = ['crc32'];
    await render(
      <template>
        <Print @users={{users}} @people={{people}} @today='16.12.2026' @doc={{doc}} @files={{files}} @selectedAlgo={{algos}} @hidePrintButton={{true}} />
      </template>,
    );
    assert.dom('[data-test-print-facsimile]').exists();
    assert.ok(document.querySelector('[data-test-print-facsimile]')?.getAttribute('src')?.startsWith('data:image/png;base64,'));
    assert.dom('[data-test-print-date]').hasText('16.12.2026');
  });
});
