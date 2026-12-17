"""Минимальный одностраничный PDF с текстовым слоем (Helvetica, ASCII), без внешних программ.
Нужен для файла с заданным свойством CRC32: `pad` меняет байты комментария, а не текст."""


def text_pdf_bytes(lines, pad=''):
    esc = lambda s: s.replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)')
    ops = ['BT', '/F1 12 Tf', '72 770 Td', '16 TL'] + [f'({esc(l)}) Tj T*' for l in lines] + ['ET']
    content = '\n'.join(ops).encode('ascii')
    objs = [b'<< /Type /Catalog /Pages 2 0 R >>',
            b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
            b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
            b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
            b'<< /Length %d >>\nstream\n' % len(content) + content + b'\nendstream']
    out = bytearray(b'%PDF-1.4\n% ' + pad.encode('ascii') + b'\n')
    offsets = []
    for i, body in enumerate(objs, 1):
        offsets.append(len(out))
        out += b'%d 0 obj\n' % i + body + b'\nendobj\n'
    xref = len(out)
    out += b'xref\n0 %d\n0000000000 65535 f \n' % (len(objs) + 1)
    out += b''.join(b'%010d 00000 n \n' % o for o in offsets)
    out += b'trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % (len(objs) + 1, xref)
    return bytes(out)


def leading_zero_crc_pdf(lines):
    """PDF с текстом, чья CRC32 начинается с нуля (меньше 0x10000000): перебор комментария."""
    import zlib
    for i in range(1_000_000):
        raw = text_pdf_bytes(lines, f'pad {i}')
        if zlib.crc32(raw) < 0x10000000:
            return raw
    raise RuntimeError('не нашли')
