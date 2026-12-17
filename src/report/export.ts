// Выгрузка результатов проверки пакета в браузере (задача 1.5). Модуль грузится лениво, по первой
// кнопке «Выгрузка»: fflate, писатель PDF и шрифты не попадают в основной чанк. Шрифты — локальные
// файлы сборки (assets/DejaVuSans-*.ttf, они в precache service worker'а), без CDN; всё — без сети.
import regularUrl from './fonts/DejaVuSans.ttf?url';
import boldUrl from './fonts/DejaVuSans-Bold.ttf?url';
import type { ReportFonts } from './readiness-pdf';
import { buildExport as build, type ExportFile, type ExportInput, type ExportKind } from './build';

export type { ExportKind, ExportInput, ExportFile };

let fonts: Promise<ReportFonts> | null = null;

async function fetchBytes(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

function loadFonts(): Promise<ReportFonts> {
  if (!fonts) {
    fonts = Promise.all([fetchBytes(regularUrl), fetchBytes(boldUrl)]).then(([regular, bold]) => ({ regular, bold }));
    fonts.catch(() => {
      fonts = null; // следующая попытка загрузит заново
    });
  }
  return fonts;
}

export const buildExport = (kind: ExportKind, input: ExportInput): Promise<ExportFile> => build(kind, input, loadFonts);

/** Скачивание через временную blob:-ссылку; ссылка освобождается вскоре после клика. */
export function download({ blob, fileName }: ExportFile): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Не сразу: Firefox и Safari начинают скачивание асинхронно.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
