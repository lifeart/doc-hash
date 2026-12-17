#!/usr/bin/env python3
"""Генератор тестового набора для doc-hash (этап 1: проверка пакета перед подачей).
Все данные вымышленные. Запуск: python3 gen.py OUT_DIR [--big]"""
import os, sys, json, zlib, hashlib, subprocess, shutil, tempfile, datetime as dt
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from minipdf import leading_zero_crc_pdf

OUT = os.path.abspath(sys.argv[1]); BIG = '--big' in sys.argv
MSK = dt.timezone(dt.timedelta(hours=3))
def ts(s): return dt.datetime.strptime(s, '%d.%m.%Y %H:%M:%S').replace(tzinfo=MSK).timestamp()

def text_pdf(path, lines):
    tmp = tempfile.mkdtemp()
    src = os.path.join(tmp, 'doc.txt')
    open(src, 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
    subprocess.run(['soffice', '--headless', '--convert-to', 'pdf', '--outdir', tmp, src],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    shutil.move(os.path.join(tmp, 'doc.pdf'), path); shutil.rmtree(tmp)

def scan_pdf(path, lines):
    img = Image.new('L', (1240, 1754), 255); d = ImageDraw.Draw(img)
    for i, l in enumerate(lines): d.rectangle([100, 120 + i * 60, 100 + 18 * len(l), 150 + i * 60], fill=60)
    img.save(path, 'PDF', resolution=150)  # только картинка, без текстового слоя, 150 dpi

def xlsx(path, rows):
    tmp = tempfile.mkdtemp(); src = os.path.join(tmp, 'doc.csv')
    open(src, 'w', encoding='utf-8').write('\n'.join(';'.join(r) for r in rows) + '\n')
    subprocess.run(['soffice', '--headless', '--infilter=CSV:59,34,76', '--convert-to', 'xlsx', '--outdir', tmp, src],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    shutil.move(os.path.join(tmp, 'doc.xlsx'), path); shutil.rmtree(tmp)

def sign(path):
    """Открепленная подпись CMS (RSA, тестовый сертификат). Только для проверки пар файл–подпись,
    это НЕ УКЭП по ГОСТ."""
    subprocess.run(['openssl', 'cms', '-sign', '-binary', '-in', path, '-signer', CERT, '-inkey', KEY,
                    '-outform', 'DER', '-out', path + '.sig', '-nosmimecap', '-noattr'], check=True)

def crc(path):
    c = 0
    with open(path, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''): c = zlib.crc32(b, c)
    return c & 0xFFFFFFFF

SIGNERS = [('Разработал', 'Петров'), ('Проверил', 'Сидоров'), ('Н. контроль', 'Кузнецова'), ('ГИП', 'Орлов')]
def iul(path, designation, title, signed, crc_written=None, signers=SIGNERS, changed_override=None):
    """ИУЛ по форме 15 ГОСТ Р 21.101-2026: PDF с текстом + iul.json рядом (то, что парсер должен извлечь)."""
    st = os.stat(path); name = os.path.basename(path)
    changed = changed_override or dt.datetime.fromtimestamp(st.st_mtime, MSK).strftime('%d.%m.%Y %H:%M:%S')
    data = {'designation': designation, 'title': title, 'file_name': name, 'algorithm': 'CRC32',
            'checksum': crc_written or f'{crc(path):08X}', 'size': f'{st.st_size:,}'.replace(',', ' '),
            'changed_at': changed, 'signers': [{'role': r, 'name': n, 'date': signed} for r, n in signers]}
    base = path[:path.rfind('.')]
    iul_pdf = base + '.ИУЛ.pdf'
    text_pdf(iul_pdf, ['Удостоверяющий лист ' + designation + '-УЛ', title,
                       'Имя файла: ' + name, 'Алгоритм: CRC32', 'Контрольная сумма: ' + data['checksum'],
                       'Размер, байт: ' + data['size'], 'Дата и время изменения файла: ' + changed] +
             [f'{r}: {n} {signed}' for r, n in signers])
    json.dump(data, open(base + '.ИУЛ.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    return iul_pdf

def doc(path, designation, title, mtime, signed='10.12.2026', kind='text', **kw):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    lines = [title, 'Обозначение: ' + designation, 'Объект: Тестовый жилой дом (вымышленный)'] + \
            [f'Пункт {i}. Текст раздела для проверки текстового слоя.' for i in range(1, 25)]
    if kind == 'text': text_pdf(path, lines)
    elif kind == 'scan': scan_pdf(path, lines)
    elif kind == 'xlsx': xlsx(path, [['N', 'Наименование', 'Сумма'], ['1', 'Земляные работы', '100000']])
    elif kind == 'empty': open(path, 'wb').close()
    elif kind == 'raw': open(path, 'wb').write(kw.pop('raw'))
    os.utime(path, (ts(mtime), ts(mtime)))
    return path

shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT)
work = tempfile.mkdtemp(); KEY = os.path.join(work, 'k.pem'); CERT = os.path.join(work, 'c.pem')
subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', KEY, '-out', CERT,
                '-days', '3650', '-subj', '/CN=Test signer (not a real certificate)'], check=True,
               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
EXPECT = []  # (путь относительно OUT, [правила])
def exp(p, rules): EXPECT.append((os.path.relpath(p, OUT), rules))

def full(p, des, title, mtime='09.12.2026 12:00:00', signed='10.12.2026', sig=True, iul_kw=None, **kw):
    doc(p, des, title, mtime, **kw)
    ip = iul(p, des, title, signed, **(iul_kw or {}))
    if sig: sign(p); sign(ip)
    return p, ip

# ---------- Пакет 1: корректный, ошибок быть не должно ----------
A = os.path.join(OUT, '01-корректный пакет')
for n, des, t, k in [('Раздел ПД №1 ПЗ ТСТ-01-ПЗ.pdf', 'ТСТ-01-ПЗ', 'Раздел 1. Пояснительная записка', 'text'),
                     ('Раздел ПД №2 ПЗУ ТСТ-01-ПЗУ.pdf', 'ТСТ-01-ПЗУ', 'Раздел 2. Схема планировочной организации', 'text'),
                     ('Раздел ПД №3 АР ТСТ-01-АР.pdf', 'ТСТ-01-АР', 'Раздел 3. Объемно-планировочные решения', 'text'),
                     ('Раздел ПД №12 СМ ТСТ-01-СМ.xlsx', 'ТСТ-01-СМ', 'Раздел 12. Смета на строительство', 'xlsx')]:
    p, ip = full(os.path.join(A, n), des, t, kind=k); exp(p, []); exp(ip, [])
# файл больше 80 МБ, разбитый на фрагменты: допустимо
for i in (1, 2):
    p, ip = full(os.path.join(A, f'Раздел ПД №5 ИОС1 ТСТ-01-ИОС1 Фрагмент {i}.pdf'), 'ТСТ-01-ИОС1',
                 f'Подраздел 1. Электроснабжение, фрагмент {i}'); exp(p, []); exp(ip, [])
# заглушка «Удалён» нулевого размера допустима
p = doc(os.path.join(A, 'Раздел ПД №7 Удалён.pdf'), '-', '-', '09.12.2026 12:00:00', kind='empty'); exp(p, [])

# ---------- Пакет 2: по одной ошибке на файл ----------
B = os.path.join(OUT, '02-пакет с ошибками')
p = doc(os.path.join(B, 'Раздел ПД №4 КР ТСТ-01-КР.pdf'), 'ТСТ-01-КР', 'Раздел 4', '09.12.2026 12:00:00', kind='empty')
sign(p); exp(p, ['E01_empty', 'W08_iul_missing'])
p, ip = full(os.path.join(B, 'Том 5 ИОС.pdf'), 'ТСТ-01-ИОС', 'Том 5'); exp(p, ['E02_no_section_in_name']); exp(ip, ['E02_no_section_in_name'])
p, ip = full(os.path.join(B, 'Раздел ПД №6 ПОС ТСТ-01-ПОС.pdf'), 'ТСТ-01-ПОС', 'Раздел 6. Проект организации строительства', kind='scan')
exp(p, ['E03_no_text_layer']); exp(ip, [])
p, ip = full(os.path.join(B, 'Раздел ПД №8 ООС ТСТ-01-ООС.pdf'), 'ТСТ-01-ООС', 'Раздел 8. Охрана окружающей среды',
             mtime='12.12.2026 09:15:00', signed='10.12.2026'); exp(p, ['E04_changed_after_signing']); exp(ip, [])
p, ip = full(os.path.join(B, 'Раздел ПД №9 ПБ ТСТ-01-ПБ.pdf'), 'ТСТ-01-ПБ', 'Раздел 9. Пожарная безопасность',
             iul_kw={'crc_written': '1A2B3C4D'}); exp(p, ['E05_checksum_mismatch']); exp(ip, [])
p, ip = full(os.path.join(B, 'Раздел ПД №10 ТБЭ ТСТ-01-ТБЭ.pdf'), 'ТСТ-01-ТБЭ', 'Раздел 10', sig=False)
sign(ip); exp(p, ['E06_signature_missing']); exp(ip, [])
op = os.path.join(B, 'Раздел ПД №11 ОДИ ТСТ-01-ОДИ.pdf.sig'); open(op, 'wb').write(open(ip + '.sig', 'rb').read())
exp(op, ['E07_orphan_signature'])
# подпись документа №10 под старым именем: файл переименовали после подписания (регистр и пробел)
rp = os.path.join(B, 'Раздел ПД №10 ТБЭ  ТСТ-01-тбэ.pdf.sig'); open(rp, 'wb').write(open(ip + '.sig', 'rb').read())
exp(rp, ['E07_orphan_signature', 'W07_signature_name_mismatch'])
p = doc(os.path.join(B, 'Раздел ПД №13 ИЛО ТСТ-01-ИЛО.rar'), '-', '-', '09.12.2026 12:00:00', kind='raw', raw=b'Rar!\x1a\x07\x00' + b'\0' * 64)
sign(p); exp(p, ['E08_extension_not_allowed', 'W08_iul_missing'])
for sub in ('Корпус 1', 'Корпус 2'):
    p, ip = full(os.path.join(B, sub, 'Раздел ПД №3 АР ТСТ-01-АР.pdf'), f'ТСТ-01-АР-{sub[-1]}', f'Раздел 3, {sub}')
    exp(p, ['W03_same_name_other_folder']); exp(ip, ['W03_same_name_other_folder'])
p, ip = full(os.path.join(B, 'Раздел ПД №14 ТХ Технологические решения ТСТ-01-ТХ.pdf'), 'ТСТ-01-ТХ', 'Раздел 14')
exp(p, []); exp(ip, [])  # длинные имена: см. профиль crimea в check.py
# файл с текстовым слоем, чья CRC32 начинается с нуля; в ИУЛ записана без ведущего нуля (7 знаков)
raw = leading_zero_crc_pdf(['Section 15. Energy efficiency (test document, fictional)', 'Designation: TST-01-EE',
                            'Item 1. Text for the text layer check.'])
p = doc(os.path.join(B, 'Раздел ПД №15 ЭЭ ТСТ-01-ЭЭ.pdf'), '-', '-', '09.12.2026 12:00:00', kind='raw', raw=raw)
sign(p); ip = iul(p, 'ТСТ-01-ЭЭ', 'Раздел 15', '10.12.2026', crc_written=f'{zlib.crc32(raw):X}'); sign(ip)
exp(p, ['W02_crc_leading_zero_dropped']); exp(ip, [])
# фрагменты: пропуск номера («Фрагмент 1» и «Фрагмент 3») и «Фрагмент 2» без «Фрагмент 1»
for n, i, rules in [('ИОС3', 1, []), ('ИОС3', 3, ['W04_fragment_gap']), ('ИОС4', 2, ['W04_fragment_gap'])]:
    p, ip = full(os.path.join(B, f'Раздел ПД №5 {n} ТСТ-01-{n} Фрагмент {i}.pdf'), f'ТСТ-01-{n}',
                 f'Подраздел {n[-1]}, фрагмент {i}'); exp(p, rules); exp(ip, [])
# УЛ назван по обозначению («…-УЛ.pdf»), без «.ИУЛ.»: экспертиза его не распознает, и у документа нет УЛ
p = doc(os.path.join(B, 'Раздел ПД №2 ПЗУ ТСТ-01-ПЗУ.pdf'), 'ТСТ-01-ПЗУ', 'Раздел 2', '09.12.2026 12:00:00'); sign(p)
ip = iul(p, 'ТСТ-01-ПЗУ', 'Раздел 2', '10.12.2026'); up = p[:-len('.pdf')] + '-УЛ.pdf'
os.rename(ip, up); os.remove(p[:-len('.pdf')] + '.ИУЛ.json'); sign(up)
exp(p, ['W08_iul_missing']); exp(up, ['W05_iul_not_named'])
if BIG:
    p = os.path.join(B, 'Раздел ПД №16 ИОС2 ТСТ-01-ИОС2.pdf')
    with open(p, 'wb') as f: f.write(b'%PDF-1.4\n'); f.truncate(81 * 1024 * 1024)
    os.utime(p, (ts('09.12.2026 12:00:00'),) * 2); exp(p, ['E09_over_80mb', 'E03_no_text_layer', 'E06_signature_missing', 'W08_iul_missing'])

# ---------- контрольные суммы всех файлов и ожидаемые результаты ----------
rows = []
for root, _, files in os.walk(OUT):
    for f in sorted(files):
        fp = os.path.join(root, f); b = open(fp, 'rb').read()
        rows.append({'path': os.path.relpath(fp, OUT), 'size': len(b), 'crc32': f'{zlib.crc32(b):08x}',
                     'md5': hashlib.md5(b).hexdigest(), 'sha1': hashlib.sha1(b).hexdigest(),
                     'sha256': hashlib.sha256(b).hexdigest()})
json.dump({'note': 'Ожидаемые срабатывания правил. Файлы без записи в expect не проверяются на правила.',
           'expect': {p: r for p, r in EXPECT}, 'hashes': sorted(rows, key=lambda r: r['path'])},
          open(os.path.join(OUT, 'expected.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
shutil.copy(CERT, os.path.join(OUT, 'test-signer-cert.pem')); shutil.rmtree(work)
print('ok', len(rows), 'files')
