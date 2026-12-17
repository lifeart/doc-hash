// Задача 1.5: перечень файлов для заключения (CSV, XLSX) и отчёт о готовности (PDF).
import { module, skip, test } from 'qunit';
import { unzipSync, strFromU8 } from 'fflate';
import manifest from '@/tests/fixtures/package-manifest.json';
import expected from '@/tests/fixtures/expected.json';
import realSamples from '@/tests/fixtures/real-samples.json';
import { checkPackage } from '@/rules/engine';
import { RULE_MESSAGES } from '@/rules/messages';
import type { PackageEntry } from '@/rules/types';
import { formatDateTime, missingCrc32, REGISTER_HEADERS, registerCells, registerRows } from '@/report/register';
import { csvCell, toCsv } from '@/report/csv';
import { buildXlsx, columnName, sheetName, xmlEscape } from '@/report/xlsx';
import { displayRulesVersion, findingRows, readinessReport } from '@/report/readiness';
import { readinessPdf, wrapText, type ReportFonts } from '@/report/readiness-pdf';
import { parseTtf } from '@/report/pdf/ttf';
import { RULES_VERSION } from '@/rules/config';
import type { PdfjsLib } from '@/scan/pdf-facts';
import { buildExport, type ExportInput } from '@/report/build';

const entries = manifest.entries as PackageEntry[];
const TZ = 'Europe/Moscow';

const entry = (path: string, extra: Partial<PackageEntry> = {}): PackageEntry => ({
  path,
  size: 10,
  mtime: '2026-12-09T12:00:00+03:00',
  crc32: null,
  hasTextLayer: null,
  iul: null,
  ...extra,
});

const isNode = (): boolean =>
  typeof (globalThis as { process?: { versions?: { node?: string } } }).process?.versions?.node === 'string';
const nodeTest = isNode() ? test : skip;

let fonts: Promise<ReportFonts> | null = null;
/** Шрифты отчёта: в node — с диска, в браузере (tests.html) — с dev-сервера Vite. */
function loadFonts(): Promise<ReportFonts> {
  return (fonts ??= (async () => {
    const read = async (name: string): Promise<Uint8Array> => {
      if (isNode()) {
        const specifier = 'node:fs';
        const fs = (await import(/* @vite-ignore */ specifier)) as { readFileSync(path: string): Uint8Array };
        return new Uint8Array(fs.readFileSync(`src/report/fonts/${name}`));
      }
      const response = await fetch(`/src/report/fonts/${name}`);
      return new Uint8Array(await response.arrayBuffer());
    };
    return { regular: await read('DejaVuSans.ttf'), bold: await read('DejaVuSans-Bold.ttf') };
  })());
}

/** Ячейки листа XLSX: строки по номерам, значения как текст; t — тип ячейки. */
function readSheet(xml: string): { value: string; type: string }[][] {
  const unescape = (s: string) =>
    s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  return [...xml.matchAll(/<row r="\d+">(.*?)<\/row>/g)].map(([, row]) =>
    [...row.matchAll(/<c r="([A-Z]+)\d+"[^>]*?(?: t="(\w+)")?>(.*?)<\/c>/g)].map(([, , type, body]) => ({
      type: type ?? 'n',
      value: unescape(/<t[^>]*>(.*?)<\/t>|<v>(.*?)<\/v>/.exec(body)?.slice(1).find((x) => x !== undefined) ?? ''),
    })),
  );
}

module('Report | перечень файлов для заключения', () => {
  test('CRC32 в перечне — 8 знаков строчными и совпадают с expected.json', (assert) => {
    const rows = registerRows(entries, TZ);
    const byPath = new Map(rows.map((r) => [r.path, r]));
    let checked = 0;
    for (const { path, crc32 } of expected.hashes) {
      const row = byPath.get(path);
      if (!row) continue;
      assert.strictEqual(row.crc32, crc32, path);
      assert.ok(/^[0-9a-f]{8}$/.test(row.crc32), `${path}: 8 hex строчными`);
      checked++;
    }
    assert.ok(checked >= 70, `сверено ${checked} файлов`);
  });

  test('колонки: путь, имя, формат, размер, дата, CRC32, файл подписи', (assert) => {
    const rows = registerRows(entries, TZ);
    const doc = rows.find((r) => r.path === '01-корректный пакет/Раздел ПД №1 ПЗ ТСТ-01-ПЗ.pdf')!;
    assert.deepEqual(registerCells(doc), [
      '01-корректный пакет/Раздел ПД №1 ПЗ ТСТ-01-ПЗ.pdf',
      'Раздел ПД №1 ПЗ ТСТ-01-ПЗ.pdf',
      'pdf',
      17278,
      '09.12.2026 12:00:00',
      '2cc5b779',
      'Раздел ПД №1 ПЗ ТСТ-01-ПЗ.pdf.sig',
    ]);
    const sig = rows.find((r) => r.path === '01-корректный пакет/Раздел ПД №1 ПЗ ТСТ-01-ПЗ.pdf.sig')!;
    assert.strictEqual(sig.format, 'sig');
    assert.strictEqual(sig.signatures, '', 'у самой подписи колонка подписи пустая');
    assert.strictEqual(REGISTER_HEADERS.length, registerCells(doc).length);
    assert.strictEqual(rows.length, entries.length, 'все файлы пакета, включая подписи и УЛ');
  });

  test('строки заключений из real-samples: имя, формат, CRC32 как в опубликованных заключениях', (assert) => {
    const samples = realSamples.conclusion_rows;
    const rows = registerRows(
      samples.map((s) => entry(`Пакет/${s.file}`, { crc32: s.checksum.toUpperCase() })),
      TZ,
    );
    assert.deepEqual(
      rows.map((r) => ({ file: r.name, format: r.format, checksum: r.crc32 })),
      samples,
    );
    assert.strictEqual(rows[0].signatures, 'Раздел ПД № 1 часть 1 СП.pdf.sig');
    assert.strictEqual(rows[2].signatures, 'Раздел ПД № 1 часть 1 СП.ИУЛ.pdf.sig');
    assert.strictEqual(rows[4].signatures, '', 'подписи нет');
  });

  test('подпись с расширением заглавными (X.pdf.SIG) — в графе подписи документа', (assert) => {
    const rows = registerRows([entry('П/Раздел ПД №1 ПЗ.pdf'), entry('П/Раздел ПД №1 ПЗ.pdf.SIG')], TZ);
    assert.deepEqual(
      rows.map((r) => [r.name, r.signatures]),
      [
        ['Раздел ПД №1 ПЗ.pdf', 'Раздел ПД №1 ПЗ.pdf.SIG'],
        ['Раздел ПД №1 ПЗ.pdf.SIG', ''],
      ],
    );
  });

  test('CRC32: ведущие нули, регистр, нет суммы', (assert) => {
    const rows = registerRows(
      [
        entry('П/a.pdf', { crc32: '0012ABCD' }),
        entry('П/b.pdf', { crc32: 'ABCDEF' }),
        entry('П/c.pdf', { crc32: null }),
        entry('П/d.pdf', { crc32: 'не сумма' }),
      ],
      TZ,
    );
    assert.deepEqual(rows.map((r) => r.crc32), ['0012abcd', '00abcdef', '', '']);
    assert.strictEqual(missingCrc32(rows), 2);
  });

  test('формат — расширение строчными, до 4 символов', (assert) => {
    const rows = registerRows(
      [entry('П/A.PDF'), entry('П/b.sign'), entry('П/c.jpeg2000'), entry('П/без расширения')],
      TZ,
    );
    assert.deepEqual(rows.map((r) => r.format), ['pdf', 'sign', 'jpeg', '']);
  });

  test('дата изменения — в часовом поясе пользователя', (assert) => {
    assert.strictEqual(formatDateTime('2026-12-09T12:00:00+03:00', 'Europe/Moscow'), '09.12.2026 12:00:00');
    assert.strictEqual(formatDateTime('2026-12-09T12:00:00+03:00', 'Asia/Yekaterinburg'), '09.12.2026 14:00:00');
    assert.strictEqual(formatDateTime('2026-01-01T00:00:05Z', 'UTC'), '01.01.2026 00:00:05');
    assert.strictEqual(formatDateTime('не дата', TZ), '');
  });
});

module('Report | CSV', () => {
  test('UTF-8 BOM, «;», CRLF, числа без кавычек', (assert) => {
    const csv = toCsv(['Имя', 'Размер'], [['Раздел ПД №1.pdf', 17278], ['b', 0]]);
    assert.strictEqual(csv, '﻿Имя;Размер\r\nРаздел ПД №1.pdf;17278\r\nb;0\r\n');
  });

  test('экранирование: разделитель, кавычки, переводы строк, пробелы по краям', (assert) => {
    assert.strictEqual(csvCell('a;b'), '"a;b"');
    assert.strictEqual(csvCell('Раздел «ПД» "1"'), '"Раздел «ПД» ""1"""');
    assert.strictEqual(csvCell('две\nстроки'), '"две\nстроки"');
    assert.strictEqual(csvCell(' пробел '), '" пробел "');
    assert.strictEqual(csvCell('a,b'), 'a,b', 'запятая при «;» — не разделитель');
    assert.strictEqual(csvCell('a,b', ','), '"a,b"');
    assert.strictEqual(csvCell(null), '');
    assert.strictEqual(csvCell('0012abcd'), '0012abcd');
  });

  test('ячейки, с которых Excel начал бы формулу, экранируются апострофом', (assert) => {
    assert.strictEqual(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
    assert.strictEqual(csvCell('+7'), "'+7");
    assert.strictEqual(csvCell('-x.pdf'), "'-x.pdf");
    assert.strictEqual(csvCell('@a'), "'@a");
    assert.strictEqual(csvCell(-1), '-1', 'число — не формула');
  });

  test('перечень пакета в CSV: строка на файл, CRC32 строчными', (assert) => {
    const rows = registerRows(entries, TZ);
    const csv = toCsv(REGISTER_HEADERS, rows.map(registerCells));
    const lines = csv.slice(1).split('\r\n');
    assert.strictEqual(lines.length, entries.length + 2, 'заголовок, строки и пустой хвост после последнего CRLF');
    assert.strictEqual(lines[0], REGISTER_HEADERS.join(';'));
    assert.ok(lines.includes(
      '01-корректный пакет/Раздел ПД №1 ПЗ ТСТ-01-ПЗ.pdf;Раздел ПД №1 ПЗ ТСТ-01-ПЗ.pdf;pdf;17278;09.12.2026 12:00:00;2cc5b779;Раздел ПД №1 ПЗ ТСТ-01-ПЗ.pdf.sig',
    ));
  });
});

module('Report | XLSX', () => {
  test('буквы колонок, имена листов, экранирование XML', (assert) => {
    assert.deepEqual([0, 25, 26, 27, 701, 702].map(columnName), ['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
    assert.strictEqual(sheetName('Перечень: файлы [1]/2'), 'Перечень_ файлы _1__2');
    assert.strictEqual(sheetName('x'.repeat(40)).length, 31);
    assert.strictEqual(xmlEscape('a<b>&"c"\u0001'), 'a&lt;b&gt;&amp;&quot;c&quot;');
  });

  test('книга читается обратно: листы, заголовки, текст и числа', (assert) => {
    const rows = registerRows(entries, TZ);
    const report = readinessReport({
      entries,
      findings: checkPackage(entries),
      profile: 'federal',
      checkedAt: Date.parse('2026-12-15T10:00:00Z'),
      timeZone: TZ,
    });
    const bytes = buildXlsx([
      { name: 'Перечень файлов', headers: REGISTER_HEADERS, widths: [10, 10], rows: rows.map(registerCells) },
      { name: 'Замечания', headers: ['Путь', 'Уровень'], rows: findingRows(report).map((r) => r.slice(0, 2)), wrap: true },
    ]);
    assert.deepEqual([...bytes.slice(0, 2)], [0x50, 0x4b], 'zip');
    const files = unzipSync(bytes);
    for (const name of [
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
    ]) {
      assert.ok(files[name], name);
    }
    const workbook = strFromU8(files['xl/workbook.xml']);
    assert.ok(workbook.includes('<sheet name="Перечень файлов" sheetId="1" r:id="rId1"/>'));
    assert.ok(workbook.includes('<sheet name="Замечания" sheetId="2" r:id="rId2"/>'));

    const sheet = readSheet(strFromU8(files['xl/worksheets/sheet1.xml']));
    assert.strictEqual(sheet.length, entries.length + 1);
    assert.deepEqual(sheet[0].map((c) => c.value), [...REGISTER_HEADERS]);
    const first = sheet[1];
    assert.deepEqual(
      first.map((c) => c.value),
      registerCells(rows[0]).map(String),
    );
    assert.strictEqual(first[3].type, 'n', 'размер — число');
    assert.strictEqual(first[5].type, 'inlineStr', 'CRC32 — текст, ведущие нули не пропадут');
    const crcs = new Set(sheet.slice(1).map((r) => r[5]?.value));
    assert.ok(expected.hashes.filter((h) => !h.path.includes('.ИУЛ.json')).every((h) => crcs.has(h.crc32)));

    const findings = readSheet(strFromU8(files['xl/worksheets/sheet2.xml']));
    assert.strictEqual(findings.length, findingRows(report).length + 1);
  });

  test('пустые ячейки пропускаются, спецсимволы экранируются', (assert) => {
    const files = unzipSync(buildXlsx([{ name: 'Л', headers: ['a', 'b', 'c'], rows: [['<&>', null, ' x ']] }]));
    const xml = strFromU8(files['xl/worksheets/sheet1.xml']);
    assert.ok(xml.includes('<c r="A2" t="inlineStr"><is><t>&lt;&amp;&gt;</t></is></c>'));
    assert.notOk(xml.includes('r="B2"'));
    assert.ok(xml.includes('<t xml:space="preserve"> x </t>'));
    assert.ok(xml.includes('<autoFilter ref="A1:C2"/>'));
  });
});

module('Report | отчёт о готовности', () => {
  const findings = checkPackage(entries, { profile: 'federal' });
  const report = readinessReport({
    entries: entries.map((e, i) => (i === 0 ? { ...e, scannedOriginal: true } : e)),
    findings,
    profile: 'federal',
    checkedAt: Date.parse('2026-12-15T10:00:00Z'),
    timeZone: TZ,
  });

  test('модель: сводка, замечания по файлам, дата, версия правил, профиль', (assert) => {
    assert.strictEqual(report.checkedAt, '15.12.2026 13:00:00');
    assert.strictEqual(report.rulesVersion, displayRulesVersion(RULES_VERSION));
    assert.strictEqual(report.profile, 'Общие');
    assert.strictEqual(report.fileCount, entries.length);
    assert.strictEqual(report.errorCount + report.warningCount, findings.length);
    assert.ok(report.errorCount > 0);
    assert.strictEqual(
      report.files.reduce((n, f) => n + f.findings.length, 0),
      findings.length,
      'каждое замечание в отчёте',
    );
    const mismatch = report.files.flatMap((f) => f.findings).find((f) => f.code === 'E05_checksum_mismatch')!;
    assert.strictEqual(mismatch.label, 'Ошибка');
    assert.ok(mismatch.hint.length > 0 && mismatch.source.includes('ГОСТ'));
    assert.deepEqual(report.scanned, [entries[0].path]);
    assert.strictEqual(displayRulesVersion('2026-12-15'), '15.12.2026');
  });

  test('перенос строк: по пробелам и после «/», длинное слово режется', (assert) => {
    const measure = (s: string) => s.length;
    assert.deepEqual(wrapText('один два три', 7, measure), ['один', 'два три']);
    assert.deepEqual(wrapText('один два три', 8, measure), ['один два', 'три']);
    assert.deepEqual(wrapText('папка/подпапка/файл.pdf', 10, measure), ['папка/', 'подпапка/', 'файл.pdf']);
    assert.deepEqual(wrapText('abcdefghij', 4, measure), ['abcd', 'efgh', 'ij']);
    assert.deepEqual(wrapText('a\nb', 10, measure), ['a', 'b']);
    for (const line of wrapText(RULES_VERSION.repeat(20) + ' ' + 'слово '.repeat(30), 30, measure)) {
      assert.ok(line.length <= 30, line);
    }
  });

  test('шрифт: кириллица есть, имя и метрики читаются', async (assert) => {
    const font = parseTtf((await loadFonts()).regular);
    assert.strictEqual(font.postScriptName, 'DejaVuSans');
    for (const char of 'АЯЁжё№«»—') assert.notStrictEqual(font.glyphOf(char.codePointAt(0)!), 0, char);
    assert.strictEqual(font.glyphOf(0x4e2d), 0, 'иероглифов в урезанном шрифте нет');
    assert.ok(font.advanceOf(font.glyphOf(0x416)) > 0);
    assert.strictEqual(parseTtf((await loadFonts()).bold).postScriptName, 'DejaVuSans-Bold');
  });

  test('PDF: заголовок, конец файла, встроенные шрифты', async (assert) => {
    const bytes = readinessPdf(report, await loadFonts(), new Date('2026-12-15T10:00:00Z'));
    const text = new TextDecoder('latin1').decode(bytes);
    assert.ok(text.startsWith('%PDF-1.7'));
    assert.ok(text.trimEnd().endsWith('%%EOF'));
    assert.ok(text.includes('/FontFile2') && text.includes('/ToUnicode') && text.includes('/Identity-H'));
    assert.ok(bytes.length > 20_000 && bytes.length < 200_000, `размер ${bytes.length}`);
    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    assert.ok(text.slice(xref).startsWith('xref'), 'startxref указывает на таблицу xref');
  });

  nodeTest('PDF читается pdfjs: текст на кириллице ищется и копируется', async (assert) => {
    const specifier = 'pdfjs-dist/legacy/build/pdf.mjs';
    const pdfjs = (await import(/* @vite-ignore */ specifier)) as PdfjsLib;
    const bytes = readinessPdf(report, await loadFonts(), new Date('2026-12-15T10:00:00Z'));
    const task = pdfjs.getDocument({ data: bytes.slice() });
    const doc = await task.promise;
    let text = '';
    for (let i = 1; i <= doc.numPages; i++) {
      const content = await (await doc.getPage(i)).getTextContent();
      text += content.items.map((item) => ('str' in item ? item.str : '')).join('\n') + '\n';
    }
    const meta = await doc.getMetadata();
    await task.destroy();
    assert.ok(doc.numPages >= 2, `${doc.numPages} стр.`);
    assert.strictEqual((meta.info as { Title?: string }).Title, 'Отчёт о готовности пакета к экспертизе');
    for (const needle of [
      'Отчёт о готовности пакета к экспертизе',
      'Дата проверки: 15.12.2026 13:00:00 (Europe/Moscow)',
      'Требования: Общие',
      `Версия правил: ${displayRulesVersion()}`,
      `Файлов: ${entries.length}. Ошибок: ${report.errorCount}. Предупреждений: ${report.warningCount}.`,
      'Есть ошибки: с ними пакет вернут. Исправьте их до подачи.',
      'Замечания по файлам',
      `E05 · Ошибка: ${RULE_MESSAGES.E05_checksum_mismatch.title}.`,
      `Действует с ${RULE_MESSAGES.E05_checksum_mismatch.since}`,
      'Основание: ГОСТ Р 21.101-2026, форма 15',
      `стр. 1 из ${doc.numPages}`,
    ]) {
      assert.ok(text.includes(needle), needle);
    }
    for (const file of report.files) {
      // Длинный путь может перенестись: сверяем без пробелов и переводов строк.
      assert.ok(text.replace(/\s/g, '').includes(file.path.replace(/\s/g, '')), file.path);
    }
  });
});

module('Report | файлы выгрузки', () => {
  const input: ExportInput = {
    entries,
    findings: checkPackage(entries),
    profile: 'federal',
    checkedAt: Date.parse('2026-12-15T22:30:00Z'), // в Москве уже 16 декабря
    timeZone: TZ,
  };
  const noFonts = () => Promise.reject(new Error('шрифты нужны только PDF'));

  test('CSV и XLSX: имя файла с датой проверки, тип, содержимое', async (assert) => {
    const csv = await buildExport('csv', input, noFonts);
    assert.strictEqual(csv.fileName, 'Перечень файлов 2026-12-16.csv');
    assert.strictEqual(csv.blob.type, 'text/csv;charset=utf-8');
    const bytes = new Uint8Array(await csv.blob.arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], 'UTF-8 BOM в файле');
    assert.ok(new TextDecoder().decode(bytes).includes(';2cc5b779;'));

    const xlsx = await buildExport('xlsx', input, noFonts);
    assert.strictEqual(xlsx.fileName, 'Перечень файлов 2026-12-16.xlsx');
    const files = unzipSync(new Uint8Array(await xlsx.blob.arrayBuffer()));
    assert.ok(strFromU8(files['xl/workbook.xml']).includes('name="Замечания"'));
  });

  test('PDF: имя файла и тип', async (assert) => {
    const pdf = await buildExport('pdf', input, loadFonts);
    assert.strictEqual(pdf.fileName, 'Отчёт о проверке пакета 2026-12-16.pdf');
    assert.strictEqual(pdf.blob.type, 'application/pdf');
    assert.ok(pdf.blob.size > 20_000);
  });
});
