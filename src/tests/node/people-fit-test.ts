// Масштабирование факсимиле в графу «Подпись»: пропорции, масштаб человека, пределы, мусорные размеры.
import { module, test } from 'qunit';
import {
  clampScale,
  fitSignature,
  mmToPx,
  pxToMm,
  twipsToPx,
  SIGNATURE_MAX_MM,
  SIGNATURE_NOMINAL_MM,
} from '@/people/fit';
import {
  IUL_COLUMN_WIDTHS,
  IUL_TABLE_WIDTH,
  SIGNATURE_CELL_WIDTH_TWIPS,
  SIGNATURE_ROW_HEIGHT_MM,
  signatureBoxPx,
} from '@/people/iul-geometry';

const close = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps;
const BIG = { width: 2000, height: 2000 };

module('Node | people | fitSignature', function () {
  test('единицы: 1 дюйм = 96 px = 1440 twips = 25,4 мм', function (assert) {
    assert.strictEqual(twipsToPx(1440), 96);
    assert.ok(close(mmToPx(25.4), 96));
    assert.ok(close(pxToMm(96), 25.4));
  });

  test('графа «Подпись» в .docx: 20 % таблицы = колонки 6 и 7 сетки', function (assert) {
    assert.strictEqual(IUL_TABLE_WIDTH, IUL_COLUMN_WIDTHS.reduce((a, b) => a + b, 0));
    assert.strictEqual(SIGNATURE_CELL_WIDTH_TWIPS, IUL_COLUMN_WIDTHS[5] + IUL_COLUMN_WIDTHS[6]);
    const box = signatureBoxPx();
    assert.ok(close(pxToMm(box.width), 30.09, 0.01), `ширина ${pxToMm(box.width)} мм`);
    assert.ok(close(pxToMm(box.height), SIGNATURE_ROW_HEIGHT_MM));
  });

  test('пропорции сохраняются, размер картинки в пикселях не важен', function (assert) {
    const box = signatureBoxPx();
    const a = fitSignature({ width: 600, height: 200 }, box);
    const b = fitSignature({ width: 60, height: 20 }, box);
    assert.ok(close(a.width / a.height, 3) && close(a.width, b.width) && close(a.height, b.height));
    // по ширине: внутренняя ширина минус 2 × 1 мм
    assert.ok(close(a.width, box.width - 2 * mmToPx(1)), `${pxToMm(a.width)} мм`);
  });

  test('100 % — обычная подпись 30 × 10 мм, даже если графа огромная', function (assert) {
    const wide = fitSignature({ width: 300, height: 100 }, BIG);
    assert.ok(close(pxToMm(wide.width), SIGNATURE_NOMINAL_MM.width) && close(pxToMm(wide.height), 10));
    const tall = fitSignature({ width: 100, height: 100 }, BIG);
    assert.ok(close(pxToMm(tall.height), SIGNATURE_NOMINAL_MM.height) && close(tall.width, tall.height));
  });

  test('масштаб человека 50–150 %, но не больше 40 × 15 мм и не больше графы', function (assert) {
    const img = { width: 300, height: 100 };
    const half = fitSignature(img, BIG, { scale: 50 });
    assert.ok(close(pxToMm(half.width), 15));
    const big = fitSignature(img, BIG, { scale: 150 });
    assert.ok(close(pxToMm(big.width), SIGNATURE_MAX_MM.width), `предел ширины: ${pxToMm(big.width)}`);
    const square = fitSignature({ width: 100, height: 100 }, BIG, { scale: 150 });
    assert.ok(close(pxToMm(square.height), 15), 'высота 10 × 1,5 = 15 мм');
    const inCell = fitSignature(img, signatureBoxPx(), { scale: 150 });
    const box = signatureBoxPx();
    assert.ok(inCell.width <= box.width - 2 * mmToPx(1) + 1e-9, 'не шире графы');
    assert.deepEqual(fitSignature(img, BIG, { scale: 500 }), big, 'выше 150 % — как 150 %');
    assert.deepEqual(fitSignature(img, BIG, { scale: 1 }), half, 'ниже 50 % — как 50 %');
    assert.deepEqual(fitSignature(img, BIG, { scale: Number.NaN }), fitSignature(img, BIG), 'NaN — 100 %');
  });

  test('маленькая графа: вписывается с полем; совсем крошечная — 0 × 0', function (assert) {
    const r = fitSignature({ width: 300, height: 100 }, { width: 40, height: 20 }, { padding: 2 });
    assert.ok(close(r.width, 36) && close(r.height, 12));
    assert.deepEqual(fitSignature({ width: 300, height: 100 }, { width: 5, height: 5 }), { width: 0, height: 0 });
    const noPad = fitSignature({ width: 300, height: 100 }, { width: 30, height: 30 }, { padding: 0 });
    assert.ok(close(noPad.width, 30));
  });

  test('мусорные размеры не роняют расчёт', function (assert) {
    const zero = { width: 0, height: 0 };
    const box = signatureBoxPx();
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.deepEqual(fitSignature({ width: bad, height: 10 }, box), zero, `картинка ${bad}`);
      assert.deepEqual(fitSignature({ width: 10, height: bad }, box), zero, `картинка ${bad}`);
      assert.deepEqual(fitSignature({ width: 10, height: 10 }, { width: bad, height: 50 }), zero, `графа ${bad}`);
    }
    assert.deepEqual(fitSignature({ width: 10, height: 10 }, box, { padding: Number.NaN }), fitSignature({ width: 10, height: 10 }, box));
    // @ts-expect-error проверка на undefined
    assert.deepEqual(fitSignature(undefined, box), zero);
  });

  test('никогда не больше графы, предела и не меняет пропорций (перебор)', function (assert) {
    let ok = true;
    for (let i = 0; i < 500; i++) {
      const img = { width: 1 + ((i * 37) % 1500), height: 1 + ((i * 91) % 700) };
      const box = { width: 10 + ((i * 13) % 400), height: 10 + ((i * 7) % 200) };
      const scale = 30 + ((i * 11) % 150);
      const r = fitSignature(img, box, { scale });
      const pad = mmToPx(1);
      if (r.width === 0) continue;
      ok &&= r.width <= box.width - 2 * pad + 1e-9 && r.height <= box.height - 2 * pad + 1e-9;
      ok &&= r.width <= mmToPx(40) + 1e-9 && r.height <= mmToPx(15) + 1e-9;
      ok &&= close(r.width / r.height, img.width / img.height, 1e-9 * img.width);
    }
    assert.ok(ok);
  });

  test('clampScale', function (assert) {
    assert.strictEqual(clampScale(100), 100);
    assert.strictEqual(clampScale('120'), 120);
    assert.strictEqual(clampScale(10), 50);
    assert.strictEqual(clampScale(999), 150);
    assert.strictEqual(clampScale('x'), 100);
    assert.strictEqual(clampScale(undefined), 100);
  });
});
