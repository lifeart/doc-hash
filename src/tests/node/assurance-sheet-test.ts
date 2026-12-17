// ИУЛ в .docx (createAssuranceSheet): после обновления docx файл собирается, открывается как zip
// и содержит то, что ввёл пользователь, — подписантов, обозначение, имя файла и контрольную сумму.
import { module, test } from 'qunit';
import { unzipSync, strFromU8 } from 'fflate';
import { createAssuranceSheet } from '@/utils/document-creator';
import { AlgorithmType } from '@/utils/constants';
import type { DocumentDTO, FileDTO } from '@/utils/file-manager';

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
