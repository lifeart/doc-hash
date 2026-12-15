// Пары «файл — подпись» для отчёта (задача 1.4): какие подписи у каждого документа и УЛ,
// сколько в них подписантов и какие подписи остались без файла. Чистая функция над фактами.
import type { PackageEntry, SignatureInfo } from './types';
import { createContext } from './context';
import { fileKind, SIGNATURE_EXTENSIONS, stem } from './files';

export interface PairedSignature {
  path: string;
  /** Что прочитано из файла подписи; undefined — файл не читали. */
  signature?: SignatureInfo;
}

export interface DocumentSignatures {
  /** Документ или УЛ (заглушки удалённых разделов подписи не требуют и сюда не входят). */
  path: string;
  /** Файлы подписи этого документа: `имя.ext.sig` и `имя.sig` со всеми расширениями подписи. */
  signatures: PairedSignature[];
  /** Сколько подписантов найдено внутри прочитанных подписей. */
  signerCount: number;
}

export interface SignatureOverview {
  documents: DocumentSignatures[];
  /** Подписи без подписываемого файла (как E07). */
  orphans: string[];
}

/** Подписи документа ищутся так же, как в правиле E06; несколько подписей — не замечание. */
export function signatureOverview(entries: PackageEntry[]): SignatureOverview {
  const ctx = createContext(entries);
  const byPath = new Map(entries.map((e) => [e.path, e]));
  const documents: DocumentSignatures[] = [];
  const orphans: string[] = [];
  for (const entry of entries) {
    const kind = fileKind(entry.path, entry.size);
    if (kind === 'signature') {
      if (!ctx.hasSignatureTarget(stem(entry.path))) orphans.push(entry.path);
      continue;
    }
    if (kind === 'placeholder') continue;
    const candidates = new Set(SIGNATURE_EXTENSIONS.flatMap((x) => [entry.path + x, stem(entry.path) + x]));
    const signatures: PairedSignature[] = [];
    for (const path of candidates) {
      const sig = byPath.get(path);
      if (sig) signatures.push(sig.signature ? { path, signature: sig.signature } : { path });
    }
    const signerCount = signatures.reduce((n, s) => n + (s.signature?.ok ? s.signature.signers.length : 0), 0);
    documents.push({ path: entry.path, signatures, signerCount });
  }
  return { documents, orphans };
}
