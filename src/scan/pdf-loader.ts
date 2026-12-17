// pdfjs в браузере (задача 1.3): библиотека грузится лениво, при первой проверке PDF;
// разбор идёт в одном модульном воркере pdfjs, не в основном потоке. Воркер — локальный файл сборки
// (assets/pdf.worker.min-*.mjs), он в precache service worker'а; сеть не нужна.
// Сборка legacy: основная сборка pdfjs 6 вызывает Map#getOrInsertComputed и Math.sumPrecise без
// полифилов, а их нет в Chromium-браузерах пользователей. Та же сборка проверяется в node-тестах.

import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { readPdfFacts, UNKNOWN_PDF, type PdfFacts, type PdfjsLib } from './pdf-facts';

let pdfjs: Promise<PdfjsLib> | null = null;

async function loadPdfjs(): Promise<PdfjsLib> {
  const lib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // Один воркер на все документы: pdfjs переиспользует порт и не создаёт воркер на каждый файл.
  lib.GlobalWorkerOptions.workerPort ??= new Worker(workerUrl, { type: 'module', name: 'pdfjs' });
  return lib;
}

/** Факты о PDF для `collectEntries({ inspectPdf })`. Если pdfjs не загрузился — «не знаем», E03 и W06 молчат. */
export async function inspectPdfFile(file: Blob): Promise<PdfFacts> {
  pdfjs ??= loadPdfjs();
  let lib: PdfjsLib;
  try {
    lib = await pdfjs;
  } catch (error) {
    pdfjs = null;
    console.warn('pdfjs не загрузился, текстовый слой PDF не проверяется', error);
    return UNKNOWN_PDF;
  }
  return readPdfFacts(lib, file);
}
