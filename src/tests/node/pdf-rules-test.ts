// Задача 1.3: правила E03 (нет текстового слоя) и W06 (нет закладок) в движке.
import { module, test } from 'qunit';
import { checkPackage } from '@/rules/engine';
import { RULES } from '@/rules/rules';
import { RULE_MESSAGES } from '@/rules/messages';
import type { PackageEntry } from '@/rules/types';

const DOC = 'П/Раздел ПД №1 ПЗ.pdf';
const entry = (over: Partial<PackageEntry> = {}, path = DOC): PackageEntry => ({
  path, size: 10, mtime: '2026-12-09T12:00:00+03:00', crc32: null, hasTextLayer: true, iul: null, ...over,
});
const PDF_RULES = RULES.filter((r) => r.code === 'E03_no_text_layer' || r.code === 'W06_no_bookmarks');
const codes = (...entries: PackageEntry[]) => checkPackage(entries, {}, PDF_RULES).map((f) => `${f.path}: ${f.code}`);

module('Node | rules | PDF: E03 и W06', function () {
  test('E03: PDF-документ без текстового слоя', function (assert) {
    assert.deepEqual(codes(entry({ hasTextLayer: false })), [`${DOC}: E03_no_text_layer`]);
    assert.deepEqual(codes(entry({ hasTextLayer: null })), [], 'не проверяли — молчит');
    assert.deepEqual(codes(entry({ hasTextLayer: true })), []);
    assert.deepEqual(codes(entry({ hasTextLayer: false, size: 0 })), [], 'пустой — это E01');
    assert.deepEqual(codes(entry({ hasTextLayer: false }, 'П/Раздел ПД №1 ПЗ.ИУЛ.pdf')), [], 'УЛ — скан по определению');
    assert.deepEqual(codes(entry({ hasTextLayer: false }, 'П/Раздел ПД №1 ПЗ.docx')), [], 'не PDF');
  });

  test('E03: отметка «скан с бумажного оригинала» снимает ошибку', function (assert) {
    assert.deepEqual(codes(entry({ hasTextLayer: false, scannedOriginal: true })), []);
    assert.deepEqual(codes(entry({ hasTextLayer: false, scannedOriginal: false })), [`${DOC}: E03_no_text_layer`]);
  });

  test('W06: многостраничный PDF-документ без закладок — предупреждение', function (assert) {
    const findings = checkPackage([entry({ pageCount: 12, hasBookmarks: false })], {}, PDF_RULES);
    assert.deepEqual(findings, [{ path: DOC, code: 'W06_no_bookmarks', severity: 'warning' }]);
    assert.deepEqual(codes(entry({ pageCount: 12, hasBookmarks: true })), []);
    assert.deepEqual(codes(entry({ pageCount: 1, hasBookmarks: false })), [], 'одной странице оглавление не нужно');
    assert.deepEqual(codes(entry({ pageCount: null, hasBookmarks: null })), [], 'не проверяли');
    assert.deepEqual(codes(entry()), [], 'полей нет (факты без разбора PDF)');
    assert.deepEqual(codes(entry({ pageCount: 3, hasBookmarks: false }, 'П/Раздел ПД №1 ПЗ.ИУЛ.pdf')), [], 'УЛ');
    assert.deepEqual(codes(entry({ pageCount: 3, hasBookmarks: false }, 'П/Раздел ПД №1 ПЗ.xlsx')), [], 'не PDF');
  });

  test('скан без закладок: E03, затем W06 (порядок RULES); у обоих есть текст и источник', function (assert) {
    assert.deepEqual(codes(entry({ hasTextLayer: false, pageCount: 5, hasBookmarks: false })), [
      `${DOC}: E03_no_text_layer`,
      `${DOC}: W06_no_bookmarks`,
    ]);
    assert.ok(RULE_MESSAGES.W06_no_bookmarks.source.includes('783/пр'));
  });
});
