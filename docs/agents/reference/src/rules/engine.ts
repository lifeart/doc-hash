// Эталонный движок правил этапа 1. Порядок и смысл правил — docs/agents/rules.md.
import type { Finding, PackageEntry, RuleCode, RuleOptions } from './types';
import { compareCrc32 } from '../utils/checksum';
import { parseChangedAt, parseSignDate } from '../utils/iul-values';

export const ALLOWED_EXTENSIONS = new Set([
  'pdf', 'doc', 'docx', 'odt', 'xls', 'xlsx', 'ods', 'xml', 'gge', 'ifc', 'zip',
  'sig', 'p7s', 'sgn', 'sign',
]);
export const SIGNATURE_EXTENSIONS = ['.sig', '.p7s', '.sgn', '.sign'];
export const MAX_FILE_BYTES = 80 * 1024 * 1024;
const SECTION = /(раздел|подраздел)\s*ПД\s*(№|N)?\s*\d/iu;
const PLACEHOLDER = /(удал[её]н|аннулирован)/iu;

const baseName = (p: string) => p.slice(p.lastIndexOf('/') + 1);
const ext = (p: string) => {
  const b = baseName(p);
  return b.includes('.') ? b.slice(b.lastIndexOf('.') + 1).toLowerCase() : '';
};
const stem = (p: string) => (baseName(p).includes('.') ? p.slice(0, p.lastIndexOf('.')) : p);
export const isSignature = (p: string) => SIGNATURE_EXTENSIONS.some((e) => p.toLowerCase().endsWith(e));
export const isIul = (p: string) => baseName(p).includes('.ИУЛ.') && !isSignature(p);
const packageOf = (p: string) => (p.includes('/') ? p.slice(0, p.indexOf('/')) : '');

function localDate(iso: string, timeZone: string): string {
  // en-CA даёт YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(iso));
}

export function checkPackage(entries: PackageEntry[], options: RuleOptions = {}): Finding[] {
  const profile = options.profile ?? 'federal';
  const timeZone = options.timeZone ?? 'Europe/Moscow';
  const paths = new Set(entries.map((e) => e.path));
  const nonSig = entries.filter((e) => !isSignature(e.path)).map((e) => e.path);
  const byName = new Map<string, number>();
  for (const p of nonSig) {
    const k = `${packageOf(p)}\u0000${baseName(p)}`;
    byName.set(k, (byName.get(k) ?? 0) + 1);
  }
  const out: Finding[] = [];
  const hit = (path: string, code: RuleCode) =>
    out.push({ path, code, severity: code.startsWith('E') ? 'error' : 'warning' });

  for (const e of entries) {
    const { path } = e;
    const name = baseName(path);
    if (isSignature(path)) {
      const base = path.slice(0, path.lastIndexOf('.'));
      const hasTarget = paths.has(base) || nonSig.some((p) => p.startsWith(base + '.'));
      if (!hasTarget) hit(path, 'E07_orphan_signature');
      continue;
    }
    const placeholder = e.size === 0 && PLACEHOLDER.test(name);
    if (!ALLOWED_EXTENSIONS.has(ext(path))) hit(path, 'E08_extension_not_allowed');
    if (e.size === 0 && !placeholder) hit(path, 'E01_empty');
    if (!SECTION.test(name)) hit(path, 'E02_no_section_in_name');
    if (profile === 'crimea' && [...name].length > 44) hit(path, 'W01_name_over_44');
    if ((byName.get(`${packageOf(path)}\u0000${name}`) ?? 0) > 1) hit(path, 'W03_same_name_other_folder');
    if (placeholder) continue;

    const signed = SIGNATURE_EXTENSIONS.some((x) => paths.has(path + x) || paths.has(stem(path) + x));
    if (!signed) hit(path, 'E06_signature_missing');
    if (e.size > MAX_FILE_BYTES && !/фрагмент/iu.test(name)) hit(path, 'E09_over_80mb');
    if (ext(path) === 'pdf' && !isIul(path) && e.size > 0 && e.hasTextLayer === false) hit(path, 'E03_no_text_layer');
    if (isIul(path)) continue;

    const iulPresent = [...paths].some((p) => isIul(p) && stem(p) === stem(path) + '.ИУЛ');
    if (!iulPresent && !e.iul) {
      hit(path, 'W08_iul_missing');
      continue;
    }
    const iul = e.iul;
    if (!iul) continue; // УЛ есть, но не разобран: правила по его данным не применяем
    if (e.crc32) {
      const cmp = compareCrc32(iul.checksum, e.crc32);
      if (cmp === 'leading-zero-dropped') hit(path, 'W02_crc_leading_zero_dropped');
      else if (cmp !== 'match') hit(path, 'E05_checksum_mismatch');
    }
    const signDates = iul.signers.map((s) => parseSignDate(s.date)).filter((d): d is string => !!d);
    if (signDates.length) {
      const lastSigned = signDates.sort().at(-1)!;
      const fileDate = localDate(e.mtime, timeZone);
      const written = iul.changed_at ? parseChangedAt(iul.changed_at)?.slice(0, 10) : null;
      if (fileDate > lastSigned || (written && written > lastSigned)) hit(path, 'E04_changed_after_signing');
    }
  }
  return out;
}
