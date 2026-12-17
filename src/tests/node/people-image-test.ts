// Обработка факсимиле на синтетических RGBA: обрезка полей, удаление фона, уменьшение, PNG.
import { module, test } from 'qunit';
import {
  downscale,
  downscaleSize,
  findContentBounds,
  processFacsimile,
  removeBackground,
  resize,
  toFacsimile,
  trimImage,
  MAX_STORED_SIDE,
} from '@/people/image';
import { encodePng, isJpeg, isPng, readPngSize } from '@/people/png';
import { checkUploadedImage } from '@/people/upload-check';
import { t } from '@/utils/t';
import { blank, decodePng, fillRect, pixel } from './people-helpers';

const INK: [number, number, number, number] = [20, 30, 120, 255];

module('Node | people | обработка факсимиле', function () {
  test('рамка подписи: белое и прозрачное — фон', function (assert) {
    const img = fillRect(blank(100, 60), 30, 20, 25, 10, INK);
    assert.deepEqual(findContentBounds(img), { x: 30, y: 20, width: 25, height: 10 });
    assert.strictEqual(findContentBounds(blank(10, 10)), null, 'белая картинка пустая');
    assert.strictEqual(findContentBounds(blank(10, 10, [0, 0, 0, 0])), null, 'прозрачная картинка пустая');
    const faint = fillRect(blank(10, 10, [0, 0, 0, 0]), 2, 2, 1, 1, [0, 0, 0, 10]);
    assert.strictEqual(findContentBounds(faint), null, 'почти прозрачный пиксель — фон');
  });

  test('обрезка оставляет поле и не выходит за картинку', function (assert) {
    const img = fillRect(blank(100, 60), 30, 20, 25, 10, INK);
    const trimmed = trimImage(img, { padding: 4 });
    assert.deepEqual([trimmed.width, trimmed.height], [33, 18]);
    assert.deepEqual(pixel(trimmed, 4, 4), INK, 'подпись начинается после поля');
    assert.deepEqual(pixel(trimmed, 0, 0), [255, 255, 255, 255]);

    const edge = fillRect(blank(50, 40), 0, 0, 10, 5, INK);
    const trimmedEdge = trimImage(edge, { padding: 4 });
    assert.deepEqual([trimmedEdge.width, trimmedEdge.height], [14, 9], 'у края поле обрезано границей');

    const empty = blank(20, 20);
    assert.strictEqual(trimImage(empty), empty, 'пустая не меняется');
  });

  test('порог «почти белого» настраивается', function (assert) {
    // серая бумага (яркость 220) — подпись по умолчанию, фон при пороге 200
    const img = fillRect(blank(40, 40, [220, 220, 220, 255]), 10, 10, 5, 5, INK);
    assert.deepEqual(findContentBounds(img), { x: 0, y: 0, width: 40, height: 40 });
    assert.deepEqual(findContentBounds(img, { whiteThreshold: 200 }), { x: 10, y: 10, width: 5, height: 5 });
    assert.deepEqual(trimImage(img, { whiteThreshold: 200, padding: 0 }).width, 5);
  });

  test('удаление фона: белое прозрачно, чернила как были, край мягкий и без белого ореола', function (assert) {
    const img = blank(4, 1);
    img.data.set([255, 255, 255, 255], 0); // белый
    img.data.set(INK, 4); // чернила
    img.data.set([250, 250, 250, 255], 8); // почти белый
    // сглаженный край: синий 50 % на белом
    const blend = (c: number) => Math.round(0.5 * c + 0.5 * 255);
    img.data.set([blend(20), blend(30), blend(200), 255], 12);
    const out = removeBackground(img);
    assert.strictEqual(pixel(out, 0, 0)[3], 0, 'белый прозрачен');
    assert.strictEqual(pixel(out, 2, 0)[3], 0, 'почти белый прозрачен');
    assert.deepEqual(pixel(out, 1, 0), INK, 'тёмный не тронут');
    const [r, g, b, a] = pixel(out, 3, 0);
    assert.ok(a > 0 && a < 255, `край полупрозрачен: ${a}`);
    assert.ok(r < blend(20) && g < blend(30) && b <= 255, 'цвет края темнее, чем был на белом');
    assert.ok(b > r && b > g, 'оттенок чернил сохранился');
    // на белом фоне край выглядит почти как раньше
    const onWhite = (c: number) => Math.round((c * a + 255 * (255 - a)) / 255);
    assert.ok(Math.abs(onWhite(r) - blend(20)) <= 30, 'на белом выглядит так же');
    assert.notStrictEqual(out, img, 'исходник не меняется');
    assert.deepEqual(pixel(img, 0, 0), [255, 255, 255, 255]);
  });

  test('уменьшение: длинная сторона до предела, пропорции, без увеличения', function (assert) {
    assert.deepEqual(downscaleSize(4000, 1000), { width: MAX_STORED_SIDE, height: 300 });
    assert.deepEqual(downscaleSize(1000, 3000, 1200), { width: 400, height: 1200 });
    assert.deepEqual(downscaleSize(300, 100), { width: 300, height: 100 }, 'маленькие не увеличиваются');
    assert.deepEqual(downscaleSize(5000, 1, 1200), { width: 1200, height: 1 }, 'не меньше 1 px');
    const small = blank(10, 10);
    assert.strictEqual(downscale(small, 100), small);
  });

  test('уменьшение усредняет по площади и не даёт тёмной каймы у прозрачного', function (assert) {
    const img = blank(4, 2, [0, 0, 0, 0]);
    fillRect(img, 0, 0, 2, 2, [200, 0, 0, 255]);
    const out = resize(img, 2, 1);
    assert.deepEqual(pixel(out, 0, 0), [200, 0, 0, 255]);
    assert.deepEqual(pixel(out, 1, 0)[3], 0);
    const half = resize(fillRect(blank(2, 1, [0, 0, 0, 0]), 0, 0, 1, 1, [200, 0, 0, 255]), 1, 1);
    assert.deepEqual(pixel(half, 0, 0), [200, 0, 0, 128], 'цвет не темнеет от прозрачного соседа');
    const big = fillRect(blank(3000, 600), 0, 0, 3000, 600, INK);
    const scaled = downscale(big);
    assert.deepEqual([scaled.width, scaled.height], [1200, 240]);
    assert.deepEqual(pixel(scaled, 600, 120), INK);
  });

  test('конвейер: фон → обрезка → уменьшение; пустая картинка — ошибка', function (assert) {
    const scan = fillRect(blank(4000, 3000), 1000, 1000, 2000, 500, INK);
    const result = processFacsimile(scan, { removeBackground: true });
    assert.ok(result.ok);
    if (!result.ok) return;
    // 2000 + 2 × 4 поля = 2008 → 1200; 508 → 304
    assert.deepEqual([result.image.width, result.image.height], [1200, 304]);
    assert.strictEqual(pixel(result.image, 0, 0)[3], 0, 'поле прозрачное');
    assert.deepEqual(processFacsimile(blank(100, 100)), { ok: false, reason: 'empty' });
    assert.deepEqual(processFacsimile(blank(100, 100), { removeBackground: true }), { ok: false, reason: 'empty' });
    const kept = processFacsimile(fillRect(blank(200, 100), 50, 50, 20, 10, INK));
    assert.ok(kept.ok && pixel(kept.image, 0, 0)[3] === 255, 'без «убрать фон» белый фон остаётся');
  });

  test('PNG: пишется, читается обратно, размер из заголовка', function (assert) {
    const img = fillRect(blank(7, 5, [0, 0, 0, 0]), 1, 1, 3, 2, [10, 200, 30, 128]);
    const png = encodePng(img.data, img.width, img.height);
    assert.ok(isPng(png));
    assert.deepEqual(readPngSize(png), { width: 7, height: 5 });
    const back = decodePng(png);
    assert.deepEqual(Array.from(back.data), Array.from(img.data));
    const f = toFacsimile(img);
    assert.deepEqual([f.width, f.height], [7, 5]);
    assert.throws(() => encodePng(new Uint8Array(3), 1, 1));
    assert.strictEqual(readPngSize(new Uint8Array([1, 2, 3])), null);
  });

  test('загрузка: только PNG и JPEG до 5 МБ', function (assert) {
    const png = encodePng(new Uint8Array(4), 1, 1);
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
    assert.ok(isJpeg(jpeg));
    assert.strictEqual(checkUploadedImage(png.length, png.subarray(0, 16)), null);
    assert.strictEqual(checkUploadedImage(1000, jpeg), null);
    assert.strictEqual(checkUploadedImage(6 * 1024 * 1024, png), t.facsimile_too_large);
    assert.strictEqual(checkUploadedImage(10, new TextEncoder().encode('<svg xmlns=')), t.facsimile_not_image);
    assert.strictEqual(checkUploadedImage(0, new Uint8Array()), t.facsimile_not_image);
  });
});
