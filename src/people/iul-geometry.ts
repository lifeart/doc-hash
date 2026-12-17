// Геометрия таблицы ИУЛ в .docx (document-creator.ts) и размер графы «Подпись». Ширины — в twips (DXA).
import { fitSignature, mmToPx, mmToTwips, twipsToPx, type Size } from './fit';
import type { ResolvedSigner } from './signers';

const COLUMN = 910;
/** Сетка таблицы ИУЛ: 10 колонок, всего 9100 twips (≈ 160,5 мм). */
export const IUL_COLUMN_WIDTHS: readonly number[] = [
  COLUMN + 200,
  COLUMN,
  COLUMN,
  COLUMN,
  COLUMN - 200,
  COLUMN,
  COLUMN,
  COLUMN - 100,
  COLUMN,
  COLUMN + 100,
];
export const IUL_TABLE_WIDTH = COLUMN * IUL_COLUMN_WIDTHS.length;

/** Графа «Подпись» — 20 % ширины таблицы, как в document-creator.ts (колонки 6 и 7 сетки). */
export const SIGNATURE_CELL_PERCENT = 20;
export const SIGNATURE_CELL_WIDTH_TWIPS = (IUL_TABLE_WIDTH * SIGNATURE_CELL_PERCENT) / 100;

/** Поля ячейки «Подпись» слева и справа, когда в ИУЛ есть факсимиле: ≈ 1 мм. */
export const SIGNATURE_CELL_MARGIN_TWIPS = 57;

/** Высота строки подписанта, когда хоть у кого-то есть факсимиле: подпись не выше 12 мм (14 − 2 × 1 мм поля). */
export const SIGNATURE_ROW_HEIGHT_MM = 14;
export const SIGNATURE_ROW_HEIGHT_TWIPS = mmToTwips(SIGNATURE_ROW_HEIGHT_MM);

/** Внутренняя область графы «Подпись», px при 96 dpi: в неё вписывает fitSignature. */
export function signatureBoxPx(): Size {
  return {
    width: twipsToPx(SIGNATURE_CELL_WIDTH_TWIPS - 2 * SIGNATURE_CELL_MARGIN_TWIPS),
    height: mmToPx(SIGNATURE_ROW_HEIGHT_MM),
  };
}

/** Размер факсимиле в графе «Подпись» ИУЛ (px при 96 dpi) — один и тот же для .docx и печати. */
export function signatureSizeInSheet(signer: Pick<ResolvedSigner, 'facsimile'>): Size {
  if (!signer.facsimile) return { width: 0, height: 0 };
  return fitSignature(signer.facsimile, signatureBoxPx(), { scale: signer.facsimile.scale });
}
