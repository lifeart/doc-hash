#!/usr/bin/env python3
"""Собирает src/tests/fixtures/package-manifest.json из testdata/package.
Манифест — это «факты о файлах», которые в приложении даст сканер пакета:
путь, размер, время изменения, CRC32, есть ли текстовый слой в PDF, данные УЛ.
Движок правил получает только эти факты, поэтому его тесты не читают файлы.
Запуск из корня репозитория: python3 tools/testset/build_manifest.py
Нужен pdftotext (poppler-utils)."""
import os, re, sys, json, zlib, subprocess, datetime as dt
ROOT = sys.argv[1] if len(sys.argv) > 1 else 'testdata/package'
OUT = sys.argv[2] if len(sys.argv) > 2 else 'src/tests/fixtures/package-manifest.json'
SKIP = {'expected.json', 'test-signer-cert.pem'}
MSK = dt.timezone(dt.timedelta(hours=3))

def crc(p):
    c = 0
    with open(p, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''): c = zlib.crc32(b, c)
    return f'{c & 0xFFFFFFFF:08X}'

def text_layer(p):
    r = subprocess.run(['pdftotext', '-l', '3', p, '-'], capture_output=True)
    return len(re.sub(rb'\s', b'', r.stdout)) >= 20

entries = []
for r, _, fs in os.walk(ROOT):
    for f in sorted(fs):
        if f in SKIP or f.endswith('.ИУЛ.json'): continue
        p = os.path.join(r, f); rel = os.path.relpath(p, ROOT).replace(os.sep, '/')
        st = os.stat(p)
        e = {'path': rel, 'size': st.st_size,
             'mtime': dt.datetime.fromtimestamp(int(st.st_mtime), MSK).isoformat(),
             'crc32': crc(p), 'hasTextLayer': None, 'iul': None}
        if f.lower().endswith('.pdf') and st.st_size: e['hasTextLayer'] = text_layer(p)
        base = p[:p.rfind('.')]
        if not f.lower().endswith(('.sig', '.p7s', '.sgn', '.sign')) and '.ИУЛ.' not in f and os.path.exists(base + '.ИУЛ.json'):
            e['iul'] = json.load(open(base + '.ИУЛ.json', encoding='utf-8'))
        entries.append(e)
# файл больше 80 МБ не храним в репозитории: добавляем его факты напрямую (gen.py --big создаёт сам файл)
entries.append({'path': '02-пакет с ошибками/Раздел ПД №16 ИОС2 ТСТ-01-ИОС2.pdf', 'size': 81 * 1024 * 1024,
                'mtime': '2026-12-09T12:00:00+03:00', 'crc32': None, 'hasTextLayer': False, 'iul': None, 'virtual': True})
entries.sort(key=lambda e: e['path'])
json.dump({'note': 'Факты о файлах testdata/package. Пересобрать: python3 tools/testset/build_manifest.py',
           'entries': entries}, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(entries), 'entries ->', OUT)
