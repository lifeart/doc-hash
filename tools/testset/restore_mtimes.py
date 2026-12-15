#!/usr/bin/env python3
"""Git, zip-архивы и облачные папки не сохраняют время изменения файлов, а правило E04 на нём держится.
Скрипт возвращает файлам testdata/package время из src/tests/fixtures/package-manifest.json.
Запускать перед check.py: python3 tools/testset/restore_mtimes.py"""
import os, json, sys, datetime as dt
ROOT = sys.argv[1] if len(sys.argv) > 1 else 'testdata/package'
MAN = sys.argv[2] if len(sys.argv) > 2 else 'src/tests/fixtures/package-manifest.json'
n = 0
for e in json.load(open(MAN, encoding='utf-8'))['entries']:
    p = os.path.join(ROOT, e['path'])
    if e.get('virtual') or not os.path.exists(p): continue
    t = dt.datetime.fromisoformat(e['mtime']).timestamp(); os.utime(p, (t, t)); n += 1
print('restored', n, 'files')
