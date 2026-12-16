// Проверка загружаемой картинки факсимиле до раскодирования: размер и сигнатура файла.
import { FACSIMILE_MAX_BYTES } from './directory';
import { isJpeg, isPng } from './png';
import { t } from '@/utils/t';

/** Текст ошибки для пользователя или null, если файл подходит. `head` — первые байты файла (хватит 16). */
export function checkUploadedImage(size: number, head: Uint8Array): string | null {
  if (size > FACSIMILE_MAX_BYTES) return t.facsimile_too_large;
  if (size === 0 || !(isPng(head) || isJpeg(head))) return t.facsimile_not_image;
  return null;
}
