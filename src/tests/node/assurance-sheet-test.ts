// ИУЛ в .docx (createAssuranceSheet): после обновления docx файл собирается, открывается как zip
// и содержит то, что ввёл пользователь, — подписантов, обозначение, имя файла и контрольную сумму.
import { module, test } from 'qunit';
import { unzipSync, strFromU8 } from 'fflate';
import { createAssuranceSheet } from '@/utils/document-creator';
import { AlgorithmType } from '@/utils/constants';
import type { DocumentDTO, FileDTO } from '@/utils/file-manager';
import type { User } from '@/utils/constants';
import { createPerson } from '@/people/directory';
import { encodePng } from '@/people/png';
import { fitSignature } from '@/people/fit';
import { signatureBoxPx, SIGNATURE_ROW_HEIGHT_TWIPS } from '@/people/iul-geometry';
import type { Person } from '@/people/types';

const doc = {
  objectName: 'Тестовый объект',
  designation: 'ТСТ-01-ПЗ',
  documentName: 'Пояснительная записка',
  serialNumber: 3,
  lastChangeNumber: 1,
} as unknown as DocumentDTO;

const file = (name: string, crc: string) =>
  ({
    fileName: name,
    fileLastModified: '15.12.2026 21:00',
    formattedSize: '1 024',
    hash: { [AlgorithmType.MD5]: '', [AlgorithmType.SHA1]: '', [AlgorithmType.SHA256]: '', [AlgorithmType.CRC32]: crc },
  }) as unknown as FileDTO;

async function documentXml(files: FileDTO[]): Promise<string> {
  const blob = await createAssuranceSheet({
    hashFunction: [AlgorithmType.CRC32],
    users: [
      { role: 'Разработал', lastName: 'Иванов' },
      { role: 'Проверил', lastName: 'Петров' },
    ],
    doc,
    files,
  });
  const zip = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  assertDefined(zip['word/document.xml']);
  return strFromU8(zip['word/document.xml']);
}

function assertDefined<T>(v: T | undefined): asserts v is T {
  if (v === undefined) throw new Error('word/document.xml нет в архиве');
}

module('Node | ИУЛ | createAssuranceSheet (docx)', function () {
  test('один файл: подписанты, обозначение, имя файла и CRC32 в документе', async function (assert) {
    const xml = await documentXml([file('ТСТ-01-ПЗ.pdf', 'abcdef01')]);
    for (const text of ['Иванов', 'Петров', 'Разработал', 'ТСТ-01-ПЗ', 'ТСТ-01-ПЗ.pdf', 'ABCDEF01']) {
      assert.ok(xml.includes(text), text);
    }
  });

  test('несколько файлов: у каждого своя строка', async function (assert) {
    const xml = await documentXml([file('a.pdf', '00000001'), file('b.pdf', '00000002')]);
    for (const text of ['a.pdf', 'b.pdf', '00000001', '00000002']) assert.ok(xml.includes(text), text);
  });
});

// Факсимиле в ИУЛ: картинка в графе «Подпись», размер по fitSignature, дата подписания.
async function sheet(users: User[], people: Person[] = [], today = '16.12.2026') {
  const blob = await createAssuranceSheet({
    hashFunction: [AlgorithmType.CRC32],
    users,
    people,
    today,
    doc,
    files: [file('ТСТ-01-ПЗ.pdf', 'abcdef01')],
  });
  const zip = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  assertDefined(zip['word/document.xml']);
  return { zip, xml: strFromU8(zip['word/document.xml']) };
}

const rowWith = (xml: string, text: string) =>
  (xml.match(/<w:tr>.*?<\/w:tr>|<w:tr [^>]*>.*?<\/w:tr>/gs) ?? []).find((row) => row.includes(text)) ?? '';

const signatureImage = () => {
  const w = 60;
  const h = 20;
  const data = new Uint8Array(w * h * 4);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { png: encodePng(data, w, h), width: w, height: h };
};

module('Node | ИУЛ | факсимиле в .docx', function () {
  const ivanov = createPerson({ id: 'p1', lastName: 'Иванов', initials: 'И.И.', facsimile: signatureImage(), signatureScale: 100 });
  const petrov = createPerson({ id: 'p2', lastName: 'Петров' });
  const signers: User[] = [
    { role: 'Разработал', lastName: 'Иванов И.И.', personId: 'p1', dateMode: 'today', facsimile: true },
    { role: 'Проверил', lastName: 'Петров', personId: 'p2', dateMode: 'manual', date: '2026-03-01' },
  ];

  test('картинка в архиве и в строке подписанта, размер по fitSignature', async function (assert) {
    const { zip, xml } = await sheet(signers, [ivanov, petrov]);
    const media = Object.keys(zip).filter((name) => /^word\/media\/.+\.png$/.test(name));
    assert.strictEqual(media.length, 1, media.join());
    const row = rowWith(xml, 'Иванов И.И.');
    assert.ok(row.includes('<w:drawing>'), 'рисунок в строке Иванова');
    const fit = fitSignature(ivanov.facsimile!, signatureBoxPx(), { scale: 100 });
    const extent = /<wp:extent cx="(\d+)" cy="(\d+)"\/>/.exec(row);
    assert.deepEqual(
      extent && [Number(extent[1]), Number(extent[2])],
      [Math.round(fit.width * 9525), Math.round(fit.height * 9525)],
      'размер рисунка = fitSignature',
    );
    assert.ok(row.includes('16.12.2026'), 'дата «сегодня»');
    assert.ok(row.includes(`<w:trHeight w:val="${SIGNATURE_ROW_HEIGHT_TWIPS}" w:hRule="atLeast"/>`), 'высота строки');
    const other = rowWith(xml, '>Петров<');
    assert.notOk(other.includes('<w:drawing>'), 'у Петрова нет факсимиле');
    assert.ok(other.includes('01.03.2026'), 'дата вручную');
    assert.ok(other.includes('w:trHeight'), 'строки подписантов одной высоты');
    assert.strictEqual((xml.match(/<w:drawing>/g) ?? []).length, 1);
  });

  test('факсимиле выключено у подписанта — рисунка нет, документ как без справочника', async function (assert) {
    const off = signers.map((u) => ({ ...u, facsimile: false, dateMode: 'empty' as const }));
    const { zip, xml } = await sheet(off, [ivanov, petrov]);
    assert.notOk(Object.keys(zip).some((name) => name.startsWith('word/media/')));
    for (const part of ['<w:drawing>', 'w:trHeight', 'w:tcMar']) assert.notOk(xml.includes(part), part);
    const legacy = await sheet([
      { role: 'Разработал', lastName: 'Иванов И.И.' },
      { role: 'Проверил', lastName: 'Петров' },
    ]);
    assert.strictEqual(xml, legacy.xml, 'тот же document.xml, что у старых записей { role, lastName }');
  });

  test('старые записи без дат: строки подписантов без высоты и с пустыми графами', async function (assert) {
    const { xml } = await sheet([{ role: 'Разработал', lastName: 'Иванов' }]);
    const row = rowWith(xml, '>Иванов<');
    assert.ok(row.length > 0);
    assert.notOk(row.includes('w:trHeight'));
    assert.notOk(/\d{2}\.\d{2}\.\d{4}/.test(row), 'дата пустая');
  });
});
