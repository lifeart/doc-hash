#!/usr/bin/env python3
"""Эталонная проверка пакета ПД для этапа 1 doc-hash. Нужны pdftotext, pdfinfo, pdftohtml (poppler).
Запуск: python3 check.py PACKAGE_DIR [--profile=crimea] [--expect=expected.json]
Правила — из требований приказа 783/пр, ГОСТ Р 21.101-2026 и типичных замечаний экспертиз при приеме."""
import os, re, sys, json, zlib, subprocess, datetime as dt
args = [a for a in sys.argv[1:] if not a.startswith('--')]; opts = dict(a[2:].split('=', 1) for a in sys.argv[1:] if a.startswith('--') and '=' in a)
ROOT = os.path.abspath(args[0]); PROFILE = opts.get('profile', 'federal')
ALLOWED = {'pdf', 'doc', 'docx', 'odt', 'xls', 'xlsx', 'ods', 'xml', 'gge', 'ifc', 'zip', 'sig', 'p7s', 'sgn', 'sign'}
SIG_EXT = ('.sig', '.p7s', '.sgn', '.sign')
SKIP = {'expected.json', 'test-signer-cert.pem'}
SECTION = re.compile(r'(раздел|подраздел)\s*ПД\s*(№|N)?\s*\d', re.I)
PLACEHOLDER = re.compile(r'(удал[её]н|аннулирован)', re.I)
MB80 = 80 * 1024 * 1024
FRAGMENT = re.compile(r'фрагмент\s*№?\s*(\d+)', re.I)
IUL_LIKE = re.compile(r'(^|[^А-ЯЁа-яё])И?УЛ([^А-ЯЁа-яё]|$)')  # «ИУЛ»/«УЛ» словом, заглавными

def crc(p):
    c = 0
    with open(p, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''): c = zlib.crc32(b, c)
    return c & 0xFFFFFFFF
def has_text(p):
    r = subprocess.run(['pdftotext', '-l', '3', p, '-'], capture_output=True)
    return len(re.sub(rb'\s', b'', r.stdout)) >= 20
def pdf_pages(p):
    r = subprocess.run(['pdfinfo', p], capture_output=True, text=True)
    m = re.search(r'^Pages:\s*(\d+)', r.stdout, re.M)
    return int(m.group(1)) if m else 0
def has_bookmarks(p):  # закладки (outline) есть в XML-выводе pdftohtml
    r = subprocess.run(['pdftohtml', '-xml', '-stdout', '-i', '-q', p], capture_output=True)
    return b'<outline' in r.stdout
def parse_date(s):
    s = s.strip()
    for f in ('%d.%m.%Y %H:%M:%S', '%d.%m.%Y %H:%M', '%d.%m.%Y'):
        try: return dt.datetime.strptime(s, f)
        except ValueError: pass
    raise ValueError(s)

files = []; listed = {}  # (папка, имя файла) -> данные из общего УЛ со списком «files»
for r, _, fs in os.walk(ROOT):
    for f in fs:
        rel = os.path.relpath(os.path.join(r, f), ROOT)
        if f.endswith('.ИУЛ.json'):
            d = json.load(open(os.path.join(r, f), encoding='utf-8'))
            for item in d.get('files', []): listed[(os.path.dirname(rel), item['file_name'])] = {**d, **item}
        if f in SKIP or f.endswith('.ИУЛ.json'): continue
        files.append(rel)
fileset = set(files); found = {f: [] for f in files}
def hit(f, rule): found[f].append(rule)
is_sig = lambda f: f.lower().endswith(SIG_EXT)
is_iul = lambda f: '.ИУЛ.' in os.path.basename(f) and not is_sig(f)
def stem(f):  # имя без расширения: «Раздел ... .pdf» -> «Раздел ...»
    return f[:f.rfind('.')] if '.' in os.path.basename(f) else f
def iul_unnamed(f):  # похоже на УЛ, но без «.ИУЛ.» в имени
    n = os.path.basename(f)
    return not is_sig(f) and not is_iul(f) and bool(IUL_LIKE.search(stem(n)) or 'удостоверяющ' in n.lower())
def fragment(f):  # (документ с номером, заменённым на #; номер) или None
    n = os.path.basename(f); m = FRAGMENT.search(n)
    return ((os.path.dirname(f) + '/' + n[:m.start()] + 'фрагмент #' + n[m.end():]).lower(), int(m.group(1))) if m else None
fragments = {fragment(f) for f in files if not is_sig(f) and fragment(f)}

by_name = {}  # одинаковые имена ищем внутри одного пакета (папка верхнего уровня)
pkg = lambda f: f.split(os.sep)[0] if os.sep in f else ''
for f in files:
    if not is_sig(f): by_name.setdefault((pkg(f), os.path.basename(f)), []).append(f)
# подпись X.pdf.sig / X.pdf.SIG -> «X.pdf»: расширение подписи без учёта регистра, остальное имя точно (E06)
sig_bases = {stem(f) for f in files if is_sig(f)}
def loose(f):  # имя без учета регистра и пробелов, папки как есть (W07)
    d, n = os.path.split(f); return os.path.join(d, re.sub(r'\s+', '', n.lower()))
loose_targets = set()
for f in files:
    if is_sig(f): continue
    loose_targets.add(loose(f))
    for i, ch in enumerate(f):
        if ch == '.': loose_targets.add(loose(f[:i]))

for f in files:
    p = os.path.join(ROOT, f); name = os.path.basename(f); ext = name.rsplit('.', 1)[-1].lower() if '.' in name else ''
    size = os.path.getsize(p)
    if is_sig(f):
        base = f[:f.rfind('.')]
        if base not in fileset and not any(x.startswith(base + '.') and not is_sig(x) for x in files):
            hit(f, 'E07_orphan_signature')
            if loose(base) in loose_targets: hit(f, 'W07_signature_name_mismatch')
        continue
    placeholder = size == 0 and PLACEHOLDER.search(name)
    if ext not in ALLOWED: hit(f, 'E08_extension_not_allowed')
    if size == 0 and not placeholder: hit(f, 'E01_empty')
    if not SECTION.search(name): hit(f, 'E02_no_section_in_name')
    if PROFILE == 'crimea' and len(name) > 44: hit(f, 'W01_name_over_44')
    if len(by_name[(pkg(f), name)]) > 1: hit(f, 'W03_same_name_other_folder')
    if placeholder: continue
    if f not in sig_bases and stem(f) not in sig_bases: hit(f, 'E06_signature_missing')
    if size > MB80 and 'фрагмент' not in name.lower(): hit(f, 'E09_over_80mb')
    if ext == 'pdf' and not is_iul(f) and not iul_unnamed(f) and size and not has_text(p): hit(f, 'E03_no_text_layer')
    if ext == 'pdf' and not is_iul(f) and not iul_unnamed(f) and size and pdf_pages(p) > 1 and not has_bookmarks(p): hit(f, 'W06_no_bookmarks')
    if iul_unnamed(f): hit(f, 'W05_iul_not_named')
    if is_iul(f) or iul_unnamed(f): continue
    fr = fragment(f)
    if fr and fr[1] > 1 and (fr[0], fr[1] - 1) not in fragments: hit(f, 'W04_fragment_gap')
    jp = os.path.join(ROOT, stem(f) + '.ИУЛ.json')
    iul = json.load(open(jp, encoding='utf-8')) if os.path.exists(jp) else None
    if not iul or 'files' in iul: iul = listed.get((os.path.dirname(f), name))
    if not iul:
        if ext != 'json': hit(f, 'W08_iul_missing')
        continue
    w = iul['checksum'].strip().replace(' ', '').upper(); real = f'{crc(p):08X}'
    if w != real:
        hit(f, 'W02_crc_leading_zero_dropped' if w.zfill(8) == real else 'E05_checksum_mismatch')
    signed = max(parse_date(s['date']) for s in iul['signers']).date()
    mtime = dt.datetime.fromtimestamp(os.path.getmtime(p), dt.timezone(dt.timedelta(hours=3))).date()
    if mtime > signed or parse_date(iul['changed_at']).date() > signed: hit(f, 'E04_changed_after_signing')

exp = json.load(open(opts['expect'], encoding='utf-8'))['expect'] if 'expect' in opts else None
bad = 0
for f in sorted(found):
    got = sorted(found[f])
    if exp is None:
        if got: print(f'{f}: {", ".join(got)}')
        continue
    want = sorted(exp.get(f, []))
    if PROFILE == 'crimea' and len(os.path.basename(f)) > 44 and not is_sig(f): want = sorted(want + ['W01_name_over_44'])
    if f in exp or got:
        ok = got == want; bad += not ok
        print(('OK  ' if ok else 'FAIL'), f, got if ok else f'got={got} want={want}')
if exp is not None: print(f'\n{len([f for f in found if f in exp])} проверено, расхождений: {bad}'); sys.exit(1 if bad else 0)
