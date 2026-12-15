// Строки таблицы «Подписи» на экране проверки пакета (задача 1.4). Чистая логика без DOM.
import type { SignatureInfo, SignatureSigner } from '@/rules/types';
import type { SignatureOverview } from '@/rules/signature-pairs';
import { baseName } from '@/rules/files';
import { t } from './t';
import { formatFileDate } from './time-zone';

export interface SignatureRow {
  path: string;
  /** Файлы подписи: имя и что в них записано (по строке на подписанта). */
  signatures: { name: string; text: string }[];
  missing: boolean;
  /** «2 файла подписи, 3 подписантов» — для документа с несколькими подписями. */
  count: string;
}

const date = (iso: string, timeZone: string) => formatFileDate(Date.parse(iso), timeZone);
const day = (iso: string, timeZone: string) => date(iso, timeZone).slice(0, 10);

/** «Петров Пётр Петрович · ГОСТ Р 34.11-2012 (256 бит) · CAdES-BES · …». */
export function describeSigner(signer: SignatureSigner, timeZone: string): string {
  const parts = [signer.name ?? t.signature_signer_unknown, signer.digestAlgorithm.name, signer.format];
  if (signer.signingTime) parts.push(`${t.signature_signed_at}: ${date(signer.signingTime, timeZone)}`);
  if (signer.certificateValidFrom && signer.certificateValidTo) {
    parts.push(
      `${t.signature_certificate_valid} ${day(signer.certificateValidFrom, timeZone)}–${day(signer.certificateValidTo, timeZone)}`,
    );
  }
  return parts.join(' · ');
}

export function describeSignature(info: SignatureInfo | undefined, timeZone: string): string[] {
  if (!info) return [t.signature_not_read];
  if (!info.ok) return [info.reason === 'too-large' ? t.signature_too_large : t.signature_not_cms];
  const lines = info.signers.map((s) => describeSigner(s, timeZone));
  if (!lines.length) lines.push(t.signature_no_signers);
  if (!info.detached) lines.push(t.signature_attached);
  return lines;
}

export function signatureRows(overview: SignatureOverview, timeZone: string): SignatureRow[] {
  return overview.documents.map((doc) => ({
    path: doc.path,
    signatures: doc.signatures.map((s) => ({
      name: baseName(s.path),
      text: describeSignature(s.signature, timeZone).join('\n'),
    })),
    missing: doc.signatures.length === 0,
    count:
      doc.signatures.length > 1 || doc.signerCount > 1
        ? `${t.signatures_column_signature}: ${doc.signatures.length}, ${t.signatures_count}: ${doc.signerCount}`
        : '',
  }));
}
