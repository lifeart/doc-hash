// Факты о PDF для правил E03 и W06 (задача 1.3): есть ли текстовый слой, сколько страниц, есть ли закладки.
// Библиотека pdfjs передаётся параметром: в браузере — основная сборка со своим воркером
// (pdf-loader.ts), в node-тестах — legacy-сборка. Сам модуль без DOM.

import type { getDocument as GetDocument, PDFDataRangeTransport as RangeTransport } from 'pdfjs-dist';

/** Что нужно от pdfjs. */
export interface PdfjsLib {
  getDocument: typeof GetDocument;
  PDFDataRangeTransport: typeof RangeTransport;
}

export interface PdfFacts {
  /** ≥ TEXT_LAYER_MIN_CHARS непробельных символов на первых TEXT_LAYER_PAGES страницах; null — не удалось проверить. */
  hasTextLayer: boolean | null;
  pageCount: number | null;
  hasBookmarks: boolean | null;
}

/** Тот же порог, что у эталона: `pdftotext -l 3` и ≥ 20 непробельных символов (tools/testset/build_manifest.py). */
export const TEXT_LAYER_PAGES = 3;
export const TEXT_LAYER_MIN_CHARS = 20;
/** Кусок, которым читается файл: pdfjs просит только нужные диапазоны, файл целиком не читается. */
export const PDF_RANGE_CHUNK = 64 * 1024;

/**
 * Без `startxref` в конце файла pdfjs восстанавливает структуру, перебирая весь файл (81 МБ мусора — около
 * 16 секунд). Это делаем только для файлов не больше этого размера; больший файл без `startxref` — испорченный.
 */
export const PDF_RECOVERY_MAX_BYTES = 8 * 1024 * 1024;
const TAIL_BYTES = 64 * 1024;
/**
 * Сколько ждать, что pdfjs сам завершит разбор после ошибки чтения файла (обычно — миллисекунды).
 * Дальше разбор прерывается `task.destroy()`, а результат — «не знаем».
 */
export const PDF_READ_ERROR_GRACE_MS = 1000;

export const UNKNOWN_PDF: PdfFacts = { hasTextLayer: null, pageCount: null, hasBookmarks: null };
/** Испорченный PDF: текста из него не достать, как и у эталона (`pdftotext` ничего не выдаёт). */
const DAMAGED_PDF: PdfFacts = { ...UNKNOWN_PDF, hasTextLayer: false };

/** Непробельные символы в строке (пробелы, переводы строк, неразрывный пробел и т. п. не считаются). */
export const countNonWhitespace = (text: string): number => text.replace(/\s/gu, '').length;

/** Что читать из файла: Blob (File) или его обёртка с тем же `size` и `slice`. */
export type PdfSource = Pick<Blob, 'size' | 'slice'>;

/**
 * Источник данных для pdfjs по диапазонам: pdfjs сам просит куски (xref в конце файла, объекты первых
 * страниц), остальное не читается. Так 80-мегабайтный PDF проверяется без чтения в память целиком.
 *
 * У PDFDataRangeTransport нет способа сообщить pdfjs об ошибке чтения: на `onDataRange(begin, null)`
 * (пустой кусок) он молча ждёт данные дальше, и `task.promise` не завершается никогда. Поэтому ошибка
 * уходит в `onReadError`, а pdfjs получает кусок заведомо неверной длины: такой кусок его менеджер
 * диапазонов отвергает («Bad end offset»), и ожидание этих данных в pdfjs завершается обычной ошибкой.
 */
function rangeTransport(
  pdfjs: PdfjsLib,
  file: PdfSource,
  onReadError: (error: unknown) => void,
): RangeTransport {
  const transport = new pdfjs.PDFDataRangeTransport(file.size, null);
  transport.requestDataRange = (begin: number, end: number) => {
    let read: Promise<ArrayBuffer>;
    try {
      read = file.slice(begin, end).arrayBuffer();
    } catch (error) {
      read = Promise.reject(error);
    }
    read.then(
      (buffer) => transport.onDataRange(begin, new Uint8Array(buffer)),
      (error: unknown) => {
        onReadError(error);
        // Длина не кратна куску и не доходит до конца файла (1 байт, а у последнего байта файла — 2).
        transport.onDataRange(begin, new Uint8Array(begin + 1 === file.size ? 2 : 1));
      },
    );
  };
  return transport;
}

/** Есть ли `startxref` в последних 64 КБ: у целого PDF (в том числе линеаризованного) он в конце файла. */
async function hasStartXref(file: PdfSource): Promise<boolean> {
  const tail = await file.slice(Math.max(0, file.size - TAIL_BYTES), file.size).arrayBuffer();
  return new TextDecoder('latin1').decode(tail).includes('startxref');
}

const errorName = (error: unknown): string =>
  error && typeof error === 'object' && 'name' in error ? String((error as { name: unknown }).name) : '';

/**
 * Число страниц, закладки и текстовый слой PDF. Ошибки не бросает:
 * - испорченный файл (не разбирается как PDF или больше PDF_RECOVERY_MAX_BYTES без `startxref`) →
 *   `hasTextLayer: false`, как у эталона (`pdftotext` ничего не даёт);
 * - пароль, ошибка чтения файла или самого pdfjs → всё null (не знаем — правило не срабатывает).
 *   Файл исчез или изменился посреди разбора — тоже всё null, и сразу: разбор останавливается.
 */
export async function readPdfFacts(pdfjs: PdfjsLib, file: PdfSource): Promise<PdfFacts> {
  if (file.size === 0) return UNKNOWN_PDF;
  try {
    if (file.size > PDF_RECOVERY_MAX_BYTES && !(await hasStartXref(file))) return DAMAGED_PDF;
  } catch {
    return UNKNOWN_PDF;
  }
  // Файл исчез или изменился посреди разбора: запоминаем первую ошибку. pdfjs обычно сам завершает
  // ожидание с ошибкой (см. rangeTransport); если нет — через PDF_READ_ERROR_GRACE_MS все ожидания ниже
  // отклоняются, и разбор прерывается в finally (task.destroy()). Сразу не прерываем: destroy() во время
  // загрузки оставляет в воркере pdfjs необработанное «Worker was terminated».
  let readError: { error: unknown } | null = null;
  let graceTimer: ReturnType<typeof setTimeout> | undefined;
  let failRead: (error: unknown) => void = () => {};
  const readFailed = new Promise<never>((_, reject) => {
    failRead = reject;
  });
  readFailed.catch(() => {});
  const untilReadError = <T>(promise: Promise<T>): Promise<T> => Promise.race([promise, readFailed]);
  const onReadError = (error: unknown) => {
    if (readError) return;
    readError = { error };
    graceTimer = setTimeout(() => failRead(error), PDF_READ_ERROR_GRACE_MS);
  };
  const task = pdfjs.getDocument({
    range: rangeTransport(pdfjs, file, onReadError),
    rangeChunkSize: PDF_RANGE_CHUNK,
    // Только запрошенные диапазоны, без фоновой докачки всего файла.
    disableAutoFetch: true,
    disableStream: true,
    // Шрифты, картинки и wasm для текста не нужны; без cMapUrl/standardFontDataUrl — никаких запросов.
    disableFontFace: true,
    useSystemFonts: false,
    useWorkerFetch: false,
    useWasm: false,
    verbosity: 0,
  });
  try {
    const doc = await untilReadError(task.promise);
    const pageCount = doc.numPages;
    const outline = await untilReadError(doc.getOutline()).catch(() => null);
    let chars = 0;
    let pageError = false;
    for (let n = 1; n <= Math.min(pageCount, TEXT_LAYER_PAGES) && chars < TEXT_LAYER_MIN_CHARS; n++) {
      if (readError) break;
      try {
        const page = await untilReadError(doc.getPage(n));
        const content = await untilReadError(page.getTextContent());
        for (const item of content.items) {
          if ('str' in item) chars += countNonWhitespace(item.str);
        }
        page.cleanup();
      } catch {
        pageError = true;
      }
    }
    if (readError) return UNKNOWN_PDF;
    const hasTextLayer = chars >= TEXT_LAYER_MIN_CHARS ? true : pageError ? null : false;
    return { hasTextLayer, pageCount, hasBookmarks: !!outline && outline.length > 0 };
  } catch (error) {
    if (readError) return UNKNOWN_PDF;
    if (errorName(error) === 'InvalidPDFException') return DAMAGED_PDF;
    return UNKNOWN_PDF;
  } finally {
    clearTimeout(graceTimer);
    await task.destroy();
  }
}
