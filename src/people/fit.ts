// Размер факсимиле в графе «Подпись»: чистая функция, общая для .docx и печати.
//
// Единицы: пиксели при 96 dpi (так считает docx: ImageRun.transformation в пикселях),
// 1 дюйм = 96 px = 1440 twips (DXA) = 25,4 мм.
//
// Как выбран размер:
// - 100 % — «обычная» подпись: вписать в 30 × 10 мм (типичный размер росчерка от руки);
// - масштаб человека (50–150 %) умножает эту рамку;
// - верхний предел 40 × 15 мм: крупнее настоящая подпись не бывает, даже если графа большая;
// - и всё это не больше внутренней области графы минус поле `padding` с каждой стороны;
// - пропорции сохраняются всегда.

export const PX_PER_INCH = 96;
export const TWIPS_PER_INCH = 1440;
export const MM_PER_INCH = 25.4;

export const twipsToPx = (twips: number) => (twips * PX_PER_INCH) / TWIPS_PER_INCH;
export const mmToPx = (mm: number) => (mm * PX_PER_INCH) / MM_PER_INCH;
export const pxToMm = (px: number) => (px * MM_PER_INCH) / PX_PER_INCH;
/** CSS-длина в мм для размера в px. */
export const cssMm = (px: number) => `${pxToMm(px).toFixed(2)}mm`;
export const mmToTwips = (mm: number) => Math.round((mm * TWIPS_PER_INCH) / MM_PER_INCH);

export type Size = { width: number; height: number };

/** Подпись при 100 %, мм. */
export const SIGNATURE_NOMINAL_MM: Size = { width: 30, height: 10 };
/** Больше этого подпись не рисуется ни при каком масштабе и размере графы, мм. */
export const SIGNATURE_MAX_MM: Size = { width: 40, height: 15 };
/** Поле между подписью и краем внутренней области графы, мм. */
export const SIGNATURE_PADDING_MM = 1;

export const SCALE_MIN = 50;
export const SCALE_MAX = 150;
export const SCALE_DEFAULT = 100;

/** Масштаб в процентах, приведённый к SCALE_MIN–SCALE_MAX; мусор → 100 %. */
export function clampScale(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return SCALE_DEFAULT;
  return Math.min(SCALE_MAX, Math.max(SCALE_MIN, Math.round(n)));
}

export type FitOptions = {
  /** Масштаб, %; по умолчанию 100. */
  scale?: number;
  /** Поле с каждой стороны, px; по умолчанию 1 мм. */
  padding?: number;
  /** Рамка при 100 %, px. */
  nominal?: Size;
  /** Предел размера, px. */
  max?: Size;
};

const positive = (n: number) => Number.isFinite(n) && n > 0;

/**
 * Размер факсимиле (px) для картинки `image` (px) в графе с внутренней областью `box` (px).
 * Пропорции сохраняются. Ошибочные размеры (0, отрицательные, NaN) дают { 0, 0 } без исключения.
 */
export function fitSignature(image: Size, box: Size, opts: FitOptions = {}): Size {
  const zero = { width: 0, height: 0 };
  if (!image || !box) return zero;
  if (!positive(image.width) || !positive(image.height)) return zero;
  if (!positive(box.width) || !positive(box.height)) return zero;

  const padding = Number.isFinite(opts.padding) && (opts.padding as number) >= 0
    ? (opts.padding as number)
    : mmToPx(SIGNATURE_PADDING_MM);
  const nominal = opts.nominal ?? { width: mmToPx(SIGNATURE_NOMINAL_MM.width), height: mmToPx(SIGNATURE_NOMINAL_MM.height) };
  const max = opts.max ?? { width: mmToPx(SIGNATURE_MAX_MM.width), height: mmToPx(SIGNATURE_MAX_MM.height) };
  const k = clampScale(opts.scale ?? SCALE_DEFAULT) / 100;

  const limitW = Math.min(box.width - 2 * padding, max.width, nominal.width * k);
  const limitH = Math.min(box.height - 2 * padding, max.height, nominal.height * k);
  if (!positive(limitW) || !positive(limitH)) return zero;

  const ratio = Math.min(limitW / image.width, limitH / image.height);
  return { width: image.width * ratio, height: image.height * ratio };
}
