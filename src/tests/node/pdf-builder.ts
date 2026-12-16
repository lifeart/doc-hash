// Маленькие PDF для тестов задачи 1.3: страницы с текстом или без, закладки, «балласт» нужного размера.

export interface PdfSpec {
  /** Текст каждой страницы; '' — страница без текста. */
  pages: string[];
  /** Добавить закладку на первую страницу. */
  outline?: boolean;
  /** Байт неиспользуемого потока в начале файла — чтобы получить большой файл с корректной структурой. */
  padding?: number;
}

const latin1 = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));

export function buildPdf({ pages, outline = false, padding = 0 }: PdfSpec): Uint8Array<ArrayBuffer> {
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (bytes: Uint8Array) => {
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (n: number, body: string | Uint8Array, streamHead?: string) => {
    offsets[n] = length;
    if (typeof body === 'string' && streamHead === undefined) {
      push(latin1(`${n} 0 obj\n${body}\nendobj\n`));
      return;
    }
    const data = typeof body === 'string' ? latin1(body) : body;
    push(latin1(`${n} 0 obj\n<< ${streamHead ?? ''} /Length ${data.length} >>\nstream\n`));
    push(data);
    push(latin1('\nendstream\nendobj\n'));
  };

  push(latin1('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'));
  // 1 — каталог, 2 — дерево страниц, 3 — шрифт, 4/5 — закладки, 6 — балласт, дальше страницы и их содержимое.
  const pageRef = (i: number) => 7 + i * 2;
  if (padding > 0) object(6, new Uint8Array(padding).fill(0x20));
  object(1, `<< /Type /Catalog /Pages 2 0 R${outline ? ' /Outlines 4 0 R' : ''} >>`);
  object(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${pageRef(i)} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  object(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  if (outline) {
    object(4, '<< /Type /Outlines /First 5 0 R /Last 5 0 R /Count 1 >>');
    object(5, `<< /Title (Section 1) /Parent 4 0 R /Dest [${pageRef(0)} 0 R /Fit] >>`);
  }
  pages.forEach((text, i) => {
    object(
      pageRef(i),
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageRef(i) + 1} 0 R >>`,
    );
    const escaped = text.replace(/[\\()]/g, (c) => `\\${c}`);
    object(pageRef(i) + 1, text ? `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET` : '0 0 m 10 10 l S', '');
  });

  const size = pageRef(pages.length);
  const xrefAt = length;
  let xref = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let n = 1; n < size; n++) {
    xref += offsets[n] === undefined ? '0000000000 65535 f \n' : `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  }
  push(latin1(`${xref}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`));

  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
