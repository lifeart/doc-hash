// Задача 1.3: текстовый слой, страницы и закладки PDF — на настоящих файлах testdata/package.
// Читает файлы с диска, поэтому идёт только в node (test:node); в браузере (tests.html) пропускается.
import { module, skip, test } from 'qunit';
import manifest from '@/tests/fixtures/package-manifest.json';
import expected from '@/tests/fixtures/expected.json';
import { checkPackage } from '@/rules/engine';
import { fileKind } from '@/rules/files';
import type { PackageEntry } from '@/rules/types';
import { countNonWhitespace, readPdfFacts, UNKNOWN_PDF, type PdfjsLib, type PdfSource } from '@/scan/pdf-facts';
import { collectEntries, type CheckSource } from '@/scan/check-input';
import { buildPdf } from './pdf-builder';

interface NodeFs {
  openAsBlob(path: string): Promise<Blob>;
  promises: {
    mkdtemp(prefix: string): Promise<string>;
    writeFile(path: string, data: Uint8Array): Promise<void>;
    truncate(path: string, length: number): Promise<void>;
    rm(path: string, options: { recursive: boolean; force: boolean }): Promise<void>;
  };
}

const nodeVersion = (globalThis as { process?: { versions?: { node?: string } } }).process?.versions?.node;
const nodeTest = nodeVersion ? test : skip;
// Имена модулей в переменных, чтобы Vite не тянул их в браузерную сборку tests.html.
const FS = 'node:fs';
const PDFJS_LEGACY = 'pdfjs-dist/legacy/build/pdf.mjs';
const ROOT = 'testdata/package';

let deps: Promise<{ fs: NodeFs; pdfjs: PdfjsLib; tmp: string }> | null = null;
function nodeDeps() {
  return (deps ??= (async () => {
    const fs = (await import(/* @vite-ignore */ FS)) as NodeFs;
    const pdfjs = (await import(/* @vite-ignore */ PDFJS_LEGACY)) as PdfjsLib;
    const tmp = await fs.promises.mkdtemp('/tmp/doc-hash-pdf-');
    return { fs, pdfjs, tmp };
  })());
}

/** Обёртка над Blob, которая считает прочитанные байты. */
function counting(blob: Blob) {
  const source = {
    read: 0,
    size: blob.size,
    slice(start?: number, end?: number) {
      source.read += Math.min(end ?? blob.size, blob.size) - (start ?? 0);
      return blob.slice(start, end);
    },
  };
  return source satisfies PdfSource;
}

async function writePdf(name: string, bytes: Uint8Array): Promise<Blob> {
  const { fs, tmp } = await nodeDeps();
  const path = `${tmp}/${name}`;
  await fs.promises.writeFile(path, bytes);
  return fs.openAsBlob(path);
}

const real = (manifest.entries as PackageEntry[]).filter((e) => !e.virtual);
const pdfs = real.filter((e) => e.path.endsWith('.pdf') && e.size > 0);
const expect = expected.expect as Record<string, string[]>;

/**
 * Настоящие файлы testdata/package с фактами из манифеста (время изменения в git теряется, CRC32 —
 * как после хэширования) и .ИУЛ.json рядом с документами.
 */
async function testdataSources(fs: NodeFs): Promise<CheckSource[]> {
  const files = real.map(async (e) => ({
    relativePath: e.path,
    size: e.size,
    lastModified: Date.parse(e.mtime),
    crc32: e.crc32,
    file: await fs.openAsBlob(`${ROOT}/${e.path}`),
  }));
  const sidecars = real
    .filter((e) => e.iul)
    .map(async (e) => {
      const relativePath = `${e.path.slice(0, e.path.lastIndexOf('.'))}.ИУЛ.json`;
      const file = await fs.openAsBlob(`${ROOT}/${relativePath}`);
      return { relativePath, size: file.size, lastModified: 0, file };
    });
  return Promise.all([...files, ...sidecars]);
}

module('Node | scan | факты о PDF (pdfjs)', function (hooks) {
  hooks.after(async function () {
    if (!deps) return;
    const { fs, tmp } = await deps;
    await fs.promises.rm(tmp, { recursive: true, force: true });
  });

  test('countNonWhitespace не считает пробелы, переводы строк и неразрывные пробелы', function (assert) {
    assert.strictEqual(countNonWhitespace(' а б\n\tв г '), 4);
    assert.strictEqual(countNonWhitespace(''), 0);
  });

  nodeTest('testdata/package: hasTextLayer совпадает с манифестом (pdftotext) для каждого PDF', async function (assert) {
    const { fs, pdfjs } = await nodeDeps();
    assert.ok(pdfs.length >= 25, `PDF в манифесте: ${pdfs.length}`);
    for (const e of pdfs) {
      const facts = await readPdfFacts(pdfjs, await fs.openAsBlob(`${ROOT}/${e.path}`));
      assert.strictEqual(facts.hasTextLayer, e.hasTextLayer, e.path);
    }
  });

  nodeTest('скан ПОС — без текста, страница одна, закладок нет; испорченный PDF — без текста', async function (assert) {
    const { fs, pdfjs } = await nodeDeps();
    const scan = await readPdfFacts(pdfjs, await fs.openAsBlob(`${ROOT}/02-пакет с ошибками/Раздел ПД №6 ПОС ТСТ-01-ПОС.pdf`));
    assert.deepEqual(scan, { hasTextLayer: false, pageCount: 1, hasBookmarks: false });
    const text = await readPdfFacts(pdfjs, await fs.openAsBlob(`${ROOT}/01-корректный пакет/Раздел ПД №1 ПЗ ТСТ-01-ПЗ.pdf`));
    assert.deepEqual(text, { hasTextLayer: true, pageCount: 1, hasBookmarks: false });
    const broken = await readPdfFacts(pdfjs, await fs.openAsBlob(`${ROOT}/02-пакет с ошибками/Раздел ПД №15 ЭЭ ТСТ-01-ЭЭ.pdf`));
    assert.deepEqual(broken, { hasTextLayer: false, pageCount: null, hasBookmarks: null });
  });

  nodeTest('порог: 20 непробельных символов на первых трёх страницах', async function (assert) {
    const { pdfjs } = await nodeDeps();
    const facts = async (pages: string[]) => readPdfFacts(pdfjs, new Blob([buildPdf({ pages })]));
    assert.strictEqual((await facts(['0123456789 012345678'])).hasTextLayer, false, '19 символов');
    assert.strictEqual((await facts(['0123456789 0123456789'])).hasTextLayer, true, '20 символов');
    assert.strictEqual((await facts(['', '0123456789', '0123456789'])).hasTextLayer, true, '20 символов на страницах 2–3');
    assert.deepEqual(await facts(['', '', '', '0123456789 0123456789']), {
      hasTextLayer: false, pageCount: 4, hasBookmarks: false,
    }, 'текст только на 4-й странице не считается');
  });

  nodeTest('небольшой PDF без xref (обрезан) восстанавливается и читается', async function (assert) {
    const { pdfjs } = await nodeDeps();
    const whole = buildPdf({ pages: ['Recovered text on page one'] });
    const cut = whole.slice(0, new TextDecoder('latin1').decode(whole).lastIndexOf('xref'));
    assert.deepEqual(await readPdfFacts(pdfjs, new Blob([cut])), { hasTextLayer: true, pageCount: 1, hasBookmarks: false });
  });

  nodeTest('закладки и число страниц', async function (assert) {
    const { pdfjs } = await nodeDeps();
    const withOutline = await readPdfFacts(pdfjs, new Blob([buildPdf({ pages: ['Section one text here', 'Two'], outline: true })]));
    assert.deepEqual(withOutline, { hasTextLayer: true, pageCount: 2, hasBookmarks: true });
  });

  nodeTest('PDF 85 МБ: читается не целиком и быстрее 5 секунд', async function (assert) {
    const { pdfjs } = await nodeDeps();
    const size = 85 * 1024 * 1024;
    const source = counting(await writePdf('big.pdf', buildPdf({ pages: ['Large drawing set, page one'], padding: size })));
    const started = Date.now();
    const facts = await readPdfFacts(pdfjs, source);
    const ms = Date.now() - started;
    assert.deepEqual(facts, { hasTextLayer: true, pageCount: 1, hasBookmarks: false });
    assert.ok(source.read < 1024 * 1024, `прочитано ${source.read} байт из ${source.size}`);
    assert.ok(ms < 5000, `${ms} мс`);
  });

  nodeTest('файл пропал посреди разбора (чтение куска отклонено): «не знаем», и быстро, а не навсегда', async function (assert) {
    const { pdfjs } = await nodeDeps();
    const blob = new Blob([buildPdf({ pages: ['Text that will never be read'], padding: 1024 * 1024 })]);
    /** Источник, у которого чтения с номером failFrom и дальше отклоняются (файл удалён или изменён). */
    const failing = (failFrom: number) => {
      let reads = 0;
      const source = {
        size: blob.size,
        slice(start?: number, end?: number) {
          const n = ++reads;
          const part = blob.slice(start, end);
          return {
            arrayBuffer: () =>
              n >= failFrom
                ? Promise.reject(new DOMException('The requested file could not be read', 'NotReadableError'))
                : part.arrayBuffer(),
          } as Blob;
        },
      };
      return source satisfies PdfSource;
    };
    for (const failFrom of [2, 1]) {
      const started = Date.now();
      const timeout = new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 3000));
      const facts = await Promise.race([readPdfFacts(pdfjs, failing(failFrom)), timeout]);
      const ms = Date.now() - started;
      assert.deepEqual(facts, UNKNOWN_PDF, `отклонено чтение №${failFrom}`);
      assert.ok(ms < 2000, `${ms} мс`);
    }
    assert.deepEqual(
      await readPdfFacts(pdfjs, failing(Infinity)),
      { hasTextLayer: true, pageCount: 1, hasBookmarks: false },
      'без ошибок тот же источник читается',
    );
  });

  nodeTest('81 МБ без структуры PDF (как gen.py --big): без текста, быстрее 5 секунд', async function (assert) {
    const { fs, pdfjs, tmp } = await nodeDeps();
    const path = `${tmp}/junk.pdf`;
    await fs.promises.writeFile(path, new TextEncoder().encode('%PDF-1.4\n'));
    await fs.promises.truncate(path, 81 * 1024 * 1024);
    const started = Date.now();
    const facts = await readPdfFacts(pdfjs, await fs.openAsBlob(path));
    const ms = Date.now() - started;
    assert.strictEqual(facts.hasTextLayer, false);
    assert.ok(ms < 5000, `${ms} мс`);
  });

  nodeTest('collectEntries с проверкой PDF: факты только у документов-PDF, УЛ не разбираются', async function (assert) {
    const { fs, pdfjs } = await nodeDeps();
    const sources = await testdataSources(fs);
    const inspected: string[] = [];
    const got = await collectEntries(sources, {
      inspectPdf: (file) => {
        inspected.push(sources.find((s) => s.file === file)!.relativePath);
        return readPdfFacts(pdfjs, file);
      },
    });
    // УЛ, в том числе без «.ИУЛ.» в имени (W05), не разбираются: E03 и W06 к ним не применяются
    const docs = real.filter((e) => e.path.endsWith('.pdf') && e.size > 0 && fileKind(e.path, e.size) === 'document');
    assert.deepEqual(inspected.sort(), docs.map((e) => e.path).sort(), 'читаются только PDF-документы');
    for (const e of real) {
      const entry = got.find((g) => g.path === e.path)!;
      const isDoc = docs.includes(e);
      assert.strictEqual(entry.hasTextLayer, isDoc ? e.hasTextLayer : null, e.path);
      // все PDF testdata одностраничные; испорченный ЭЭ не разбирается
      assert.strictEqual(entry.pageCount ?? null, isDoc && !e.path.includes('№15 ЭЭ') ? 1 : null, `${e.path}: страницы`);
    }
  });

  nodeTest('testdata/package целиком: замечания как в expected.json, включая E03; отметка скана снимает E03', async function (assert) {
    const { fs, pdfjs } = await nodeDeps();
    const entries = await collectEntries(await testdataSources(fs), { inspectPdf: (file) => readPdfFacts(pdfjs, file) });
    const got = new Map<string, string[]>();
    for (const f of checkPackage(entries)) got.set(f.path, [...(got.get(f.path) ?? []), f.code]);
    for (const e of real) {
      assert.deepEqual((got.get(e.path) ?? []).sort(), [...(expect[e.path] ?? [])].sort(), e.path);
    }
    const pos = '02-пакет с ошибками/Раздел ПД №6 ПОС ТСТ-01-ПОС.pdf';
    const marked = entries.map((e) => (e.path === pos ? { ...e, scannedOriginal: true } : e));
    assert.deepEqual(checkPackage(marked).filter((f) => f.path === pos), []);
  });
});
