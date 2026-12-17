// Задача 1.4: разбор открепленных подписей без сети и пары «файл — подпись».
import { module, test } from 'qunit';
import expected from '@/tests/fixtures/expected.json';
import manifest from '@/tests/fixtures/package-manifest.json';
import type { PackageEntry, SignatureInfo } from '@/rules/types';
import { checkPackage } from '@/rules/engine';
import { signatureOverview } from '@/rules/signature-pairs';
import { MAX_SIGNATURE_BYTES, parseSignature, readSignature } from '@/scan/signature-info';
import { collectEntries } from '@/scan/check-input';
import { describeSignature, signatureRows } from '@/utils/signature-text';
import { t } from '@/utils/t';
import { readTestdata } from './testdata-files';

const entries = manifest.entries as PackageEntry[];
const SIG = /\.(sig|p7s|sgn|sign)$/i;
const sigPaths = (expected.hashes as { path: string }[]).map((h) => h.path).filter((p) => SIG.test(p));

// openssl x509 -in testdata/package/test-signer-cert.pem -noout -serial -dates -subject
const TEST_CERT = {
  name: 'Test signer (not a real certificate)',
  serial: '4084CA98207106C5BBC2B94AC43218B29FA81FE1',
  from: '2026-12-15T21:41:50Z',
  to: '2036-12-12T21:41:50Z',
};

// ---- Сборка DER для синтетических подписей (ГОСТ, атрибуты CAdES, неопределённая длина) ----
const bytes = (...parts: (Uint8Array | number[])[]) => {
  const out: number[] = [];
  for (const p of parts) out.push(...p);
  return new Uint8Array(out);
};
const len = (n: number) => (n < 0x80 ? [n] : n < 0x100 ? [0x81, n] : [0x82, n >> 8, n & 0xff]);
const tlv = (tag: number, ...parts: Uint8Array[]) => {
  const body = bytes(...parts);
  return bytes([tag, ...len(body.length)], body);
};
/** Неопределённая длина (BER): 0x80 и маркер конца 00 00. */
const indefinite = (tag: number, ...parts: Uint8Array[]) => bytes([tag, 0x80], ...parts, [0, 0]);
const seq = (...p: Uint8Array[]) => tlv(0x30, ...p);
const set = (...p: Uint8Array[]) => tlv(0x31, ...p);
const ctx = (n: number, ...p: Uint8Array[]) => tlv(0xa0 + n, ...p);
const text = (tag: number, s: string) => tlv(tag, new TextEncoder().encode(s));
const utf8 = (s: string) => text(0x0c, s);
const hex = (h: string) => new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16)));
function oid(value: string) {
  const [a, b, ...rest] = value.split('.').map(Number);
  const out = [a * 40 + b];
  for (const n of rest) {
    const chunk = [n & 0x7f];
    for (let v = Math.floor(n / 128); v > 0; v = Math.floor(v / 128)) chunk.unshift((v & 0x7f) | 0x80);
    out.push(...chunk);
  }
  return tlv(0x06, new Uint8Array(out));
}
const algorithm = (id: string) => seq(oid(id));
const attribute = (id: string, ...values: Uint8Array[]) => seq(oid(id), set(...values));
const rdn = (id: string, value: Uint8Array) => set(seq(oid(id), value));

const GOST = {
  digest256: '1.2.643.7.1.1.2.2',
  digest512: '1.2.643.7.1.1.2.3',
  key256: '1.2.643.7.1.1.1.1',
  sign256: '1.2.643.7.1.1.3.2',
  sign512: '1.2.643.7.1.1.3.3',
};

/** Подпись ГОСТ на двух подписантов: CAdES-T с сертификатом и CAdES-X Long Type 1 без него. */
function gostSignature(): Uint8Array {
  const issuer = seq(rdn('2.5.4.3', utf8('Тестовый УЦ (вымышленный)')));
  const serial = tlv(0x02, hex('01A2B3'));
  const subject = seq(
    rdn('2.5.4.4', utf8('Петров')),
    rdn('2.5.4.42', utf8('Пётр Петрович')),
    rdn('2.5.4.3', utf8('Петров Пётр Петрович')),
    rdn('1.2.643.100.3', text(0x12, '00000000000')), // СНИЛС — не выводится
    rdn('2.5.4.12', utf8('ГИП')),
  );
  const tbs = seq(
    ctx(0, tlv(0x02, hex('02'))),
    serial,
    algorithm(GOST.sign256),
    issuer,
    seq(text(0x17, '260101000000Z'), text(0x18, '20270101000000Z')),
    subject,
    seq(algorithm(GOST.key256), tlv(0x03, hex('0000'))),
    ctx(3, seq(seq(oid('2.5.29.14'), tlv(0x04, tlv(0x04, hex('AABBCC')))))),
  );
  const certificate = seq(tbs, algorithm(GOST.sign256), tlv(0x03, hex('0000')));
  const first = seq(
    tlv(0x02, hex('01')),
    seq(issuer, serial),
    algorithm(GOST.digest256),
    ctx(
      0,
      attribute('1.2.840.113549.1.9.5', text(0x17, '261210090000Z')),
      attribute('1.2.840.113549.1.9.16.2.47', seq()),
    ),
    algorithm(GOST.sign256),
    tlv(0x04, hex('00')),
    ctx(1, attribute('1.2.840.113549.1.9.16.2.14', seq())),
  );
  const second = seq(
    tlv(0x02, hex('03')),
    tlv(0x80, hex('DDEEFF')), // SubjectKeyIdentifier сертификата, которого нет в файле
    algorithm(GOST.digest512),
    algorithm(GOST.sign512),
    tlv(0x04, hex('00')),
    ctx(
      1,
      attribute('1.2.840.113549.1.9.16.2.14', seq()),
      attribute('1.2.840.113549.1.9.16.2.23', seq()),
      attribute('1.2.840.113549.1.9.16.2.24', seq()),
      attribute('1.2.840.113549.1.9.16.2.25', seq()),
    ),
  );
  const signedData = indefinite(
    0x30,
    tlv(0x02, hex('01')),
    set(algorithm(GOST.digest256), algorithm(GOST.digest512)),
    seq(oid('1.2.840.113549.1.7.1')),
    ctx(0, certificate),
    set(first, second),
  );
  return indefinite(0x30, oid('1.2.840.113549.1.7.2'), indefinite(0xa0, signedData));
}

const signers = (info: SignatureInfo) => (info.ok ? info.signers : []);

// Копия testdata/package/test-signer-cert.pem: dev-сервер Vite не отдаёт *.pem (server.fs.deny),
// поэтому в браузерном прогоне сертификат нельзя прочитать через readTestdata.
const TEST_SIGNER_CERT_PEM = `-----BEGIN CERTIFICATE-----
MIIDPzCCAiegAwIBAgIUQITKmCBxBsW7wrlKxDIYsp+oH+EwDQYJKoZIhvcNAQEL
BQAwLzEtMCsGA1UEAwwkVGVzdCBzaWduZXIgKG5vdCBhIHJlYWwgY2VydGlmaWNh
dGUpMB4XDTI2MTIxNTIxNDE1MFoXDTM2MTIxMjIxNDE1MFowLzEtMCsGA1UEAwwk
VGVzdCBzaWduZXIgKG5vdCBhIHJlYWwgY2VydGlmaWNhdGUpMIIBIjANBgkqhkiG
9w0BAQEFAAOCAQ8AMIIBCgKCAQEAvLP5e/1SsPViwsRltaeecVtkyiOJp1Lf8qXb
4/Sz66cabMVtDuh3fnZSepvWrXNy6uHfNWHdN5VoXjpeeNNuhZp98SNxwulqqj9f
fGPckPuYshEYiMNUDheQBU6ccKOkrxnPQh97nTH832/9gKDIEiBbzlBY4xlK5iNA
9Dnk7+geLBB3Ngw04OY7tJNVdcoayfd6K5+elLjgMqEbXJfIvGtzTF9tToK7EilA
3dmldoDDKIx1Wb3LHrSfXC9iUv43CTSbRY4dno12jd3FJHWjGAlTRig3XuY9stZZ
yUOp8jhSKgWFfvrE+M3DO+MlsvRMaZGXOy+DzyQRhMZK7AvGkwIDAQABo1MwUTAd
BgNVHQ4EFgQUt1iCvuCb3jUxI1E+D9W+DPilwqowHwYDVR0jBBgwFoAUt1iCvuCb
3jUxI1E+D9W+DPilwqowDwYDVR0TAQH/BAUwAwEB/zANBgkqhkiG9w0BAQsFAAOC
AQEAdniF6tCElipw6kl6IjWOccVpMj8wm2ceIDwtVT87UvOfyxLkpiEd0jceDiiz
osPe0OAxtddeGVDTSFeRg2Z1dfTqjzn5hnkrpcUI9rdJ3OElepzzjc/kJ3XljoJO
HItKt4YnZyrA6hhjpeJbLxZ2T9DPMEghzNXV5qVKcLg3E23tKjBKhAzM70CUYxX6
yMWgz+4AhSodU5ibtSkANS/USYm6PXm2Pqssv2rGMrkfNyp8GtwFBV/Z3ma4kJ97
7tusRQ8IaG/MnHr2HSD+l8R0hG44jcAs+3je8zoYgwbuVNIt0q1xzyGKYtrJWjD5
3J+vQggKHPMYCrsf+BpSGSASdA==
-----END CERTIFICATE-----\n`;

module('Node | signatures | разбор .sig', function () {
  test('все подписи testdata/package: CMS, открепленная, один подписант с тестовым сертификатом', async function (assert) {
    assert.ok(sigPaths.length >= 30, `подписей в наборе: ${sigPaths.length}`);
    for (const path of sigPaths) {
      const info = parseSignature(await readTestdata(path));
      assert.true(info.ok && info.detached && info.signers.length === 1, path);
      const [s] = signers(info);
      assert.deepEqual(
        s && [s.name, s.subject, s.issuer, s.serialNumber, s.certificateValidFrom, s.certificateValidTo],
        [TEST_CERT.name, `CN=${TEST_CERT.name}`, TEST_CERT.name, TEST_CERT.serial, TEST_CERT.from, TEST_CERT.to],
        path,
      );
      // gen.py подписывает с -noattr: нет signingTime и атрибутов CAdES
      assert.deepEqual(
        s && [s.digestAlgorithm, s.signatureAlgorithm.name, s.signingTime, s.format],
        [{ oid: '2.16.840.1.101.3.4.2.1', name: 'SHA-256', gost: false }, 'RSA', null, 'CMS'],
        path,
      );
    }
  });

  test('подпись в base64 (PEM) читается так же, как двоичная', async function (assert) {
    const der = await readTestdata(sigPaths[0]);
    const b64 = btoa(Array.from(der, (b) => String.fromCharCode(b)).join(''));
    const pem = `-----BEGIN CMS-----\n${b64.replace(/.{64}/g, '$&\n')}\n-----END CMS-----\n`;
    assert.deepEqual(parseSignature(new TextEncoder().encode(pem)), parseSignature(der));
    assert.deepEqual(parseSignature(new TextEncoder().encode(b64)), parseSignature(der));
  });

  test('не подпись и испорченная подпись — { ok: false }, без исключений', async function (assert) {
    const der = await readTestdata(sigPaths[0]);
    const notCms: SignatureInfo = { ok: false, reason: 'not-cms' };
    assert.deepEqual(parseSignature(new TextEncoder().encode(TEST_SIGNER_CERT_PEM)), notCms, 'сертификат');
    assert.deepEqual(parseSignature(await readTestdata('01-корректный пакет/Раздел ПД №1 ПЗ ТСТ-01-ПЗ.pdf')), notCms, 'PDF');
    assert.deepEqual(parseSignature(new Uint8Array()), notCms, 'пустой');
    assert.deepEqual(parseSignature(der.subarray(0, 200)), notCms, 'обрезанный');
    assert.deepEqual(parseSignature(bytes([0x30, 0x84, 0xff, 0xff, 0xff, 0xff])), notCms, 'длина за границей');
    const deep = new Uint8Array(400);
    for (let i = 0; i < 200; i++) deep.set([0x30, 0x80], i * 2);
    assert.deepEqual(parseSignature(deep), notCms, 'бесконечная вложенность');
  });

  test('ГОСТ, CAdES-T и CAdES-X Long Type 1, неопределённая длина, поиск сертификата', function (assert) {
    const info = parseSignature(gostSignature());
    assert.true(info.ok && info.detached);
    const [first, second] = signers(info);
    assert.deepEqual(first, {
      name: 'Петров Пётр Петрович',
      subject: 'SN=Петров, G=Пётр Петрович, CN=Петров Пётр Петрович, T=ГИП',
      issuer: 'Тестовый УЦ (вымышленный)',
      serialNumber: '01A2B3',
      certificateValidFrom: '2026-01-01T00:00:00Z',
      certificateValidTo: '2027-01-01T00:00:00Z',
      digestAlgorithm: { oid: GOST.digest256, name: 'ГОСТ Р 34.11-2012 (256 бит)', gost: true },
      signatureAlgorithm: { oid: GOST.sign256, name: 'ГОСТ Р 34.10-2012 с ГОСТ Р 34.11-2012 (256 бит)', gost: true },
      signingTime: '2026-12-10T09:00:00Z',
      format: 'CAdES-T',
    });
    assert.deepEqual(
      second && [second.name, second.subject, second.serialNumber, second.digestAlgorithm.name, second.signingTime, second.format],
      [null, null, null, 'ГОСТ Р 34.11-2012 (512 бит)', null, 'CAdES-X Long Type 1'],
      'сертификата подписанта в файле нет',
    );
  });

  test('неизвестный алгоритм показывается OID; большой файл не читается', async function (assert) {
    const signerInfo = seq(
      tlv(0x02, hex('01')),
      tlv(0x80, hex('01')),
      algorithm('1.2.3.4'),
      algorithm('1.2.643.99.1'),
      tlv(0x04, hex('00')),
    );
    const signedData = seq(
      tlv(0x02, hex('01')),
      set(),
      seq(oid('1.2.840.113549.1.7.1'), ctx(0, tlv(0x04, hex('41')))),
      set(signerInfo),
    );
    const unknown = seq(oid('1.2.840.113549.1.7.2'), ctx(0, signedData));
    const info = parseSignature(unknown);
    assert.false(info.ok && info.detached, 'подписанное содержимое внутри: присоединённая подпись');
    assert.deepEqual(
      signers(info).map((s) => [s.digestAlgorithm, s.signatureAlgorithm.gost]),
      [[{ oid: '1.2.3.4', name: '1.2.3.4', gost: false }, true]],
    );
    let read = false;
    const huge = { size: MAX_SIGNATURE_BYTES + 1, arrayBuffer: async () => ((read = true), new ArrayBuffer(0)) };
    assert.deepEqual(await readSignature(huge), { ok: false, reason: 'too-large' });
    assert.false(read, 'содержимое не читали');
  });
});

module('Node | signatures | пары «файл — подпись»', function () {
  const entry = (path: string, over: Partial<PackageEntry> = {}): PackageEntry => ({
    path, size: 10, mtime: '2026-12-09T12:00:00+03:00', crc32: null, hasTextLayer: true, iul: null, ...over,
  });
  const codes = (list: PackageEntry[]) =>
    checkPackage(list).filter((f) => f.code.startsWith('W07') || f.code === 'E06_signature_missing' || f.code === 'E07_orphan_signature')
      .map((f) => `${f.path}: ${f.code}`);

  test('W07: имя подписи отличается только регистром или пробелами', function (assert) {
    const doc = 'П/Раздел ПД №1 ПЗ.pdf';
    assert.deepEqual(codes([entry(doc), entry('П/раздел пд №1 пз.PDF.sig')]), [
      `${doc}: E06_signature_missing`,
      'П/раздел пд №1 пз.PDF.sig: E07_orphan_signature',
      'П/раздел пд №1 пз.PDF.sig: W07_signature_name_mismatch',
    ]);
    assert.deepEqual(codes([entry(doc), entry('П/Раздел ПД  №1 ПЗ.sig')]).slice(1), [
      'П/Раздел ПД  №1 ПЗ.sig: E07_orphan_signature',
      'П/Раздел ПД  №1 ПЗ.sig: W07_signature_name_mismatch',
    ], 'пробелы, неразрывный пробел, X.sig без расширения документа');
    assert.deepEqual(codes([entry(doc), entry(doc + '.sig')]), [], 'точное совпадение');
    assert.deepEqual(codes([entry(doc), entry('Д/раздел пд №1 пз.pdf.sig')]).slice(1), [
      'Д/раздел пд №1 пз.pdf.sig: E07_orphan_signature',
    ], 'в другой папке — только E07');
    assert.deepEqual(codes([entry(doc), entry('П/Раздел ПД №2 ПЗ.pdf.sig')]).slice(1), [
      'П/Раздел ПД №2 ПЗ.pdf.sig: E07_orphan_signature',
    ], 'другое имя — только E07');
  });

  test('расширение подписи — без учёта регистра: X.pdf.SIG и X.P7S — пара, без E06, E07 и W07', function (assert) {
    const doc = 'П/Раздел ПД №1 ПЗ.pdf';
    assert.deepEqual(codes([entry(doc), entry(doc + '.SIG')]), []);
    assert.deepEqual(codes([entry(doc), entry('П/Раздел ПД №1 ПЗ.P7S')]), [], 'X.P7S без расширения документа');
    assert.deepEqual(codes([entry(doc), entry(doc + '.Sign')]), []);
    const list = [entry(doc), entry('П/Раздел ПД №1 ПЗ.P7S'), entry(doc + '.SIG'), entry(doc + '.sig')];
    const { documents, orphans } = signatureOverview(list);
    assert.deepEqual(orphans, []);
    assert.deepEqual(
      documents.map((d) => [d.path, d.signatures.map((s) => s.path)]),
      [[doc, [doc + '.SIG', doc + '.sig', 'П/Раздел ПД №1 ПЗ.P7S']]],
      'по порядку расширений, имя.ext.* раньше имя.*',
    );
    assert.deepEqual(
      codes([entry(doc), entry('П/Раздел ПД №1 ПЗ.PDF.SIG')]),
      [
        `${doc}: E06_signature_missing`,
        'П/Раздел ПД №1 ПЗ.PDF.SIG: E07_orphan_signature',
        'П/Раздел ПД №1 ПЗ.PDF.SIG: W07_signature_name_mismatch',
      ],
      'регистр расширения документа — это уже имя: только W07',
    );
  });

  test('несколько подписей на один документ — не замечание, видно число', function (assert) {
    const doc = 'П/Раздел ПД №1 ПЗ.pdf';
    const info = (...names: string[]): SignatureInfo => ({
      ok: true,
      detached: true,
      signers: names.map((name) => ({ ...signers(parseSignature(gostSignature()))[0], name })),
    });
    const list = [
      entry(doc),
      entry(doc + '.sig', { signature: info('Петров', 'Сидоров') }),
      entry('П/Раздел ПД №1 ПЗ.p7s', { signature: info('Орлов') }),
      entry(doc + '.sgn'),
    ];
    assert.deepEqual(checkPackage(list).map((f) => f.code), ['W08_iul_missing'], 'только нет УЛ: к подписям замечаний нет');
    const { documents, orphans } = signatureOverview(list);
    assert.deepEqual(orphans, []);
    assert.deepEqual(
      documents.map((d) => [d.path, d.signatures.map((s) => s.path), d.signerCount]),
      [[doc, [doc + '.sig', 'П/Раздел ПД №1 ПЗ.p7s', doc + '.sgn'], 3]],
    );
  });

  test('testdata/package: подписи без файла — те же, что E07; у документов без подписи пусто', function (assert) {
    const { documents, orphans } = signatureOverview(entries);
    const e07 = checkPackage(entries).filter((f) => f.code === 'E07_orphan_signature').map((f) => f.path);
    assert.deepEqual(orphans, e07);
    const e06 = new Set(checkPackage(entries).filter((f) => f.code === 'E06_signature_missing').map((f) => f.path));
    for (const d of documents) {
      assert.strictEqual(d.signatures.length === 0, e06.has(d.path), d.path);
    }
    assert.false(documents.some((d) => d.path.includes('Удалён')), 'заглушка подписи не требует');
  });

  test('collectEntries читает подписи из файлов; без файла сведений нет', async function (assert) {
    const doc = '01-корректный пакет/Раздел ПД №1 ПЗ ТСТ-01-ПЗ.pdf';
    const sig = await readTestdata(doc + '.sig');
    const got = await collectEntries([
      { relativePath: doc, size: 1, lastModified: 0, file: null },
      { relativePath: doc + '.sig', size: sig.length, lastModified: 0, file: new Blob([sig]) },
      { relativePath: 'П/X.pdf.sig', size: 1, lastModified: 0, file: null },
    ]);
    assert.false('signature' in got[0]);
    assert.strictEqual(signers(got[1].signature!)[0]?.name, TEST_CERT.name);
    assert.false('signature' in got[2]);
  });
});

module('Node | signatures | таблица «Подписи»', function () {
  test('строки таблицы: подписанты, время в поясе пользователя, нет подписи, не прочитано', function (assert) {
    const info = parseSignature(gostSignature());
    assert.deepEqual(describeSignature(info, 'Europe/Moscow'), [
      'Петров Пётр Петрович · ГОСТ Р 34.11-2012 (256 бит) · CAdES-T · ' +
        `${t.signature_signed_at}: 10.12.2026, 12:00 · ${t.signature_certificate_valid} 01.01.2026–01.01.2027`,
      `${t.signature_signer_unknown} · ГОСТ Р 34.11-2012 (512 бит) · CAdES-X Long Type 1`,
    ]);
    assert.deepEqual(describeSignature({ ok: false, reason: 'not-cms' }, 'UTC'), [t.signature_not_cms]);
    assert.deepEqual(describeSignature(undefined, 'UTC'), [t.signature_not_read]);
    const rows = signatureRows(
      signatureOverview([
        { path: 'П/А.pdf', size: 1, mtime: '', crc32: null, hasTextLayer: null, iul: null },
        { path: 'П/А.pdf.sig', size: 1, mtime: '', crc32: null, hasTextLayer: null, iul: null, signature: info },
        { path: 'П/Б.pdf', size: 1, mtime: '', crc32: null, hasTextLayer: null, iul: null },
      ]),
      'UTC',
    );
    assert.deepEqual(rows.map((r) => [r.path, r.missing, r.signatures.map((s) => s.name), r.count]), [
      ['П/А.pdf', false, ['А.pdf.sig'], `${t.signatures_column_signature}: 1, ${t.signatures_count}: 2`],
      ['П/Б.pdf', true, [], ''],
    ]);
  });

  test('оговорка о предварительной проверке на экране', function (assert) {
    assert.ok(/[Пп]редварительн/.test(t.signatures_note));
    assert.ok(/не юридическая проверка квалифицированной/.test(t.signatures_note));
  });
});
