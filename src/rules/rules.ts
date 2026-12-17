// Правила проверки пакета. Смысл, порядок и источники — docs/agents/rules.md.
// Новое правило: код в конец RuleCode (types.ts), объект в RULES, текст в messages.ts.
// Списки и пределы, которые меняются вместе с требованиями, — в config.ts.
import type { PackageEntry, Profile, RuleCode } from './types';
import type { RuleContext } from './context';
import { baseName, extension, fragmentOf, stem, type FileKind } from './files';
import { ALLOWED_EXTENSIONS, MAX_FILE_BYTES, MAX_NAME_LENGTH } from './config';
import { compareCrc32, type ChecksumComparison } from '../utils/checksum';
import { parseChangedAt, parseSignDate } from '../utils/iul-values';

export interface Rule {
  code: RuleCode;
  /** К каким классам файлов применяется. */
  appliesTo: readonly FileKind[];
  /** Только в этих профилях; не задано — во всех. */
  profiles?: readonly Profile[];
  /** true — правило сработало на файле. */
  test(entry: PackageEntry, ctx: RuleContext): boolean;
}

const SECTION = /(раздел|подраздел)\s*ПД\s*(№|N)?\s*\d/iu;
const FRAGMENT = /фрагмент/iu;
const CRC32_ALGORITHM = /crc\s*-?\s*32/iu;

// УЛ без «.ИУЛ.» в имени проверяется как УЛ (плюс W05): без E03, W08 и сверки с данными УЛ.
const ALL: readonly FileKind[] = ['iul', 'iul-unnamed', 'placeholder', 'document'];
const NOT_PLACEHOLDER: readonly FileKind[] = ['iul', 'iul-unnamed', 'document'];
const DOCUMENT: readonly FileKind[] = ['document'];

/** Сверка суммы из УЛ с CRC32 файла; null — сверять нечем или в УЛ другой алгоритм. */
function checksumComparison(entry: PackageEntry): ChecksumComparison | null {
  const { iul, crc32 } = entry;
  if (!iul || !crc32) return null;
  if (iul.algorithm && !CRC32_ALGORITHM.test(iul.algorithm)) return null;
  return compareCrc32(iul.checksum, crc32);
}

/** Календарная дата 'YYYY-MM-DD' момента в часовом поясе. */
function localDate(iso: string, timeZone: string): string {
  // en-CA форматирует как YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(iso),
  );
}

function changedAfterSigning(entry: PackageEntry, ctx: RuleContext): boolean {
  const { iul } = entry;
  if (!iul) return false;
  let lastSigned = '';
  for (const signer of iul.signers) {
    const date = parseSignDate(signer.date);
    if (date && date > lastSigned) lastSigned = date;
  }
  if (!lastSigned) return false;
  // Сравнение по календарному дню: изменение и подпись в один день допустимы.
  if (localDate(entry.mtime, ctx.timeZone) > lastSigned) return true;
  const written = iul.changed_at ? parseChangedAt(iul.changed_at) : null;
  return !!written && written.slice(0, 10) > lastSigned;
}

/** В порядке применения к файлу (таблица в rules.md). */
export const RULES: readonly Rule[] = [
  {
    code: 'E07_orphan_signature',
    appliesTo: ['signature'],
    test: (e, ctx) => !ctx.hasSignatureTarget(stem(e.path)),
  },
  {
    code: 'E08_extension_not_allowed',
    appliesTo: ALL,
    test: (e) => !ALLOWED_EXTENSIONS.has(extension(e.path)),
  },
  {
    code: 'E01_empty',
    appliesTo: NOT_PLACEHOLDER,
    test: (e) => e.size === 0,
  },
  {
    code: 'E02_no_section_in_name',
    appliesTo: ALL,
    test: (e) => !SECTION.test(baseName(e.path)),
  },
  {
    code: 'W01_name_over_44',
    appliesTo: ALL,
    profiles: Object.keys(MAX_NAME_LENGTH) as Profile[],
    test: (e, ctx) => [...baseName(e.path)].length > (MAX_NAME_LENGTH[ctx.profile] ?? Infinity),
  },
  {
    code: 'W03_same_name_other_folder',
    appliesTo: ALL,
    test: (e, ctx) => ctx.sameNameCount(e.path) > 1,
  },
  {
    code: 'E06_signature_missing',
    appliesTo: NOT_PLACEHOLDER,
    test: (e, ctx) => ctx.signaturesOf(e.path).length === 0 && ctx.signaturesOf(stem(e.path)).length === 0,
  },
  {
    code: 'E09_over_80mb',
    appliesTo: NOT_PLACEHOLDER,
    test: (e) => e.size > MAX_FILE_BYTES && !FRAGMENT.test(baseName(e.path)),
  },
  {
    // УЛ обязан быть сканом, поэтому только документы. Отметка «скан с бумажного оригинала» снимает E03.
    code: 'E03_no_text_layer',
    appliesTo: DOCUMENT,
    test: (e) => extension(e.path) === 'pdf' && e.size > 0 && e.hasTextLayer === false && !e.scannedOriginal,
  },
  {
    // 1.3. Одностраничному документу оглавление не нужно.
    code: 'W06_no_bookmarks',
    appliesTo: DOCUMENT,
    test: (e) => extension(e.path) === 'pdf' && (e.pageCount ?? 0) > 1 && e.hasBookmarks === false,
  },
  {
    code: 'W08_iul_missing',
    appliesTo: DOCUMENT,
    test: (e, ctx) => !e.iul && !ctx.hasIulFile(e.path),
  },
  {
    code: 'E05_checksum_mismatch',
    appliesTo: DOCUMENT,
    test: (e) => {
      const cmp = checksumComparison(e);
      return cmp === 'mismatch' || cmp === 'invalid';
    },
  },
  {
    code: 'W02_crc_leading_zero_dropped',
    appliesTo: DOCUMENT,
    test: (e) => checksumComparison(e) === 'leading-zero-dropped',
  },
  {
    code: 'E04_changed_after_signing',
    appliesTo: DOCUMENT,
    test: changedAfterSigning,
  },
  // 1.2: фрагменты и УЛ без «.ИУЛ.» в имени
  {
    // Пропущен предыдущий номер: «Фрагмент 1» и «Фрагмент 3»; «Фрагмент 2» без «Фрагмент 1».
    code: 'W04_fragment_gap',
    appliesTo: DOCUMENT,
    test: (e, ctx) => {
      const fragment = fragmentOf(e.path);
      return !!fragment && fragment.n > 1 && !ctx.hasFragment(fragment.key, fragment.n - 1);
    },
  },
  {
    code: 'W05_iul_not_named',
    appliesTo: ['iul-unnamed'],
    test: () => true,
  },
  // задача 1.4: подписи
  {
    // Подпись есть, но имя совпадает с файлом только без учёта регистра или пробелов.
    code: 'W07_signature_name_mismatch',
    appliesTo: ['signature'],
    test: (e, ctx) => !ctx.hasSignatureTarget(stem(e.path)) && ctx.hasLooseSignatureTarget(stem(e.path)),
  },
];
