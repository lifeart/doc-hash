// Правила проверки пакета. Смысл, порядок и источники — docs/agents/rules.md.
// Новое правило: код в конец RuleCode (types.ts), объект в RULES, текст в messages.ts.
import type { PackageEntry, Profile, RuleCode } from './types';
import type { RuleContext } from './context';
import { baseName, extension, SIGNATURE_EXTENSIONS, stem, type FileKind } from './files';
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

export const ALLOWED_EXTENSIONS = new Set([
  'pdf', 'doc', 'docx', 'odt', 'xls', 'xlsx', 'ods', 'xml', 'gge', 'ifc', 'zip',
  'sig', 'p7s', 'sgn', 'sign',
]);
export const MAX_FILE_BYTES = 80 * 1024 * 1024;
export const MAX_NAME_LENGTH_CRIMEA = 44;

const SECTION = /(раздел|подраздел)\s*ПД\s*№\s*\d/iu;
const FRAGMENT = /фрагмент/iu;
const CRC32_ALGORITHM = /crc\s*-?\s*32/iu;

const ALL: readonly FileKind[] = ['iul', 'placeholder', 'document'];
const NOT_PLACEHOLDER: readonly FileKind[] = ['iul', 'document'];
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
    profiles: ['crimea'],
    test: (e) => [...baseName(e.path)].length > MAX_NAME_LENGTH_CRIMEA,
  },
  {
    code: 'W03_same_name_other_folder',
    appliesTo: ALL,
    test: (e, ctx) => ctx.sameNameCount(e.path) > 1,
  },
  {
    code: 'E06_signature_missing',
    appliesTo: NOT_PLACEHOLDER,
    test: (e, ctx) => !SIGNATURE_EXTENSIONS.some((x) => ctx.has(e.path + x) || ctx.has(stem(e.path) + x)),
  },
  {
    code: 'E09_over_80mb',
    appliesTo: NOT_PLACEHOLDER,
    test: (e) => e.size > MAX_FILE_BYTES && !FRAGMENT.test(baseName(e.path)),
  },
  {
    // УЛ обязан быть сканом, поэтому только документы.
    code: 'E03_no_text_layer',
    appliesTo: DOCUMENT,
    test: (e) => extension(e.path) === 'pdf' && e.size > 0 && e.hasTextLayer === false,
  },
  {
    code: 'E10_iul_missing',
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
];
