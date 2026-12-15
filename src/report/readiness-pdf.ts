// Отчёт о готовности пакета в PDF (задача 1.5): вёрстка модели ReadinessReport на страницы A4.
// Шрифты передаются байтами (в приложении — DejaVu Sans из src/report/fonts, в тестах — с диска).
import { t } from '@/utils/t';
import { A4, PdfWriter, type Rgb } from './pdf/writer';
import { parseTtf } from './pdf/ttf';
import type { ReadinessReport } from './readiness';

export interface ReportFonts {
  regular: Uint8Array;
  bold: Uint8Array;
}

type FontKey = 'regular' | 'bold';

const MARGIN = { left: 50, right: 50, top: 50, bottom: 56 };
const CONTENT_WIDTH = A4.width - MARGIN.left - MARGIN.right;
const BLACK: Rgb = [0, 0, 0];
const GRAY: Rgb = [0.42, 0.45, 0.5];
const RED: Rgb = [0.73, 0.11, 0.11];
const AMBER: Rgb = [0.63, 0.38, 0];
const GREEN: Rgb = [0.08, 0.5, 0.24];

interface TextStyle {
  font?: FontKey;
  size?: number;
  color?: Rgb;
  indent?: number;
  /** Отступ после абзаца, пт. */
  after?: number;
}

/**
 * Разбивает текст на строки не шире `width`. Переносит по пробелам и после «/» в путях;
 * слово длиннее строки режется посимвольно. `\n` — принудительный перенос.
 */
export function wrapText(text: string, width: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    const tokens = paragraph.match(/[^\s/]*\/|[^\s/]+|\s+/g) ?? [''];
    let line = '';
    const flush = () => {
      lines.push(line.trimEnd());
      line = '';
    };
    for (const token of tokens) {
      if (measure((line + token).trimEnd()) <= width) {
        line += token;
        continue;
      }
      if (line.trim()) flush();
      if (/^\s+$/.test(token)) {
        line = '';
        continue; // пробелы в начале строки не нужны
      }
      if (measure(token) <= width) {
        line = token;
        continue;
      }
      // Токен не помещается даже в пустую строку: режем по символам.
      line = '';
      for (const char of token) {
        if (line && measure(line + char) > width) flush();
        line += char;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

class Layout {
  page = -1;
  y = 0;

  constructor(readonly pdf: PdfWriter) {
    this.newPage();
  }

  newPage(): void {
    this.page = this.pdf.addPage();
    this.y = A4.height - MARGIN.top;
  }

  /** Новая страница, если до нижнего поля осталось меньше `height`. */
  ensure(height: number): void {
    if (this.y - height < MARGIN.bottom) this.newPage();
  }

  paragraph(text: string, { font = 'regular', size = 10, color = BLACK, indent = 0, after = 0 }: TextStyle = {}): void {
    const lineHeight = size * 1.35;
    const lines = wrapText(text, CONTENT_WIDTH - indent, (s) => this.pdf.measure(s, font, size));
    for (const line of lines) {
      this.ensure(lineHeight);
      this.y -= lineHeight;
      if (line) this.pdf.text(this.page, MARGIN.left + indent, this.y + size * 0.25, line, font, size, color);
    }
    this.y -= after;
  }

  rule(after = 8): void {
    this.ensure(after);
    this.y -= 4;
    this.pdf.line(this.page, MARGIN.left, this.y, A4.width - MARGIN.right, this.y, 0.5, GRAY);
    this.y -= after;
  }

  space(points: number): void {
    this.y -= points;
  }
}

function verdict(report: ReadinessReport): { text: string; color: Rgb } {
  if (report.errorCount > 0) return { text: t.report_verdict_errors, color: RED };
  if (report.warningCount > 0) return { text: t.report_verdict_warnings, color: AMBER };
  return { text: t.report_verdict_clean, color: GREEN };
}

/** PDF-файл отчёта. */
export function readinessPdf(report: ReadinessReport, fonts: ReportFonts, now: Date = new Date()): Uint8Array {
  const pdf = new PdfWriter({ regular: parseTtf(fonts.regular), bold: parseTtf(fonts.bold) });
  const layout = new Layout(pdf);

  layout.paragraph(t.report_title, { font: 'bold', size: 16, after: 6 });
  layout.paragraph(`${t.report_checked_at}: ${report.checkedAt} (${report.timeZone})`);
  layout.paragraph(`${t.package_check_profile}: ${report.profile}`);
  layout.paragraph(`${t.package_check_rules_version}: ${report.rulesVersion}`, { after: 4 });
  layout.rule();

  layout.paragraph(t.report_summary, { font: 'bold', size: 12, after: 2 });
  layout.paragraph(
    `${t.report_files}: ${report.fileCount}. ${t.report_errors}: ${report.errorCount}. ` +
      `${t.report_warnings}: ${report.warningCount}.`,
    { after: 2 },
  );
  const { text, color } = verdict(report);
  layout.paragraph(text, { font: 'bold', color, after: 4 });
  layout.paragraph(t.report_disclaimer, { size: 8.5, color: GRAY, after: 4 });
  layout.rule();

  if (report.files.length) {
    layout.paragraph(t.report_findings_title, { font: 'bold', size: 12, after: 4 });
    for (const file of report.files) {
      layout.ensure(60); // не оставлять имя файла одно внизу страницы
      layout.paragraph(file.path, { font: 'bold', size: 10, after: 2 });
      for (const f of file.findings) {
        layout.ensure(40);
        layout.paragraph(`${f.code.slice(0, 3)} · ${f.label}: ${f.title}.`, {
          size: 9.5,
          color: f.severity === 'error' ? RED : AMBER,
          indent: 12,
        });
        layout.paragraph(f.hint, { size: 9, indent: 12 });
        layout.paragraph(`${t.package_check_source}: ${f.source}`, { size: 8, color: GRAY, indent: 12, after: 4 });
      }
      layout.space(4);
    }
  }

  if (report.scanned.length) {
    layout.rule();
    layout.paragraph(t.package_check_scanned_list, { font: 'bold', size: 10, after: 2 });
    for (const path of report.scanned) layout.paragraph(path, { size: 9, indent: 12 });
  }

  // Подвал: на каждой странице название и номер страницы.
  const total = pdf.pageCount;
  for (let page = 0; page < total; page++) {
    const footer = `doc-hash · ${t.report_title} · ${report.checkedAt} · ${t.report_page} ${page + 1} ${t.report_page_of} ${total}`;
    pdf.line(page, MARGIN.left, 40, A4.width - MARGIN.right, 40, 0.3, GRAY);
    pdf.text(page, MARGIN.left, 28, footer, 'regular', 7.5, GRAY);
  }

  return pdf.toBytes({ title: t.report_title, subject: t.report_subject, creationDate: now });
}
