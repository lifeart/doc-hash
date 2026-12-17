// Что записано в открепленной подписи CMS/CAdES (.sig, .p7s, .sgn, .sign): подписанты, сертификаты,
// алгоритмы, заявленное время подписания (задача 1.4). Только разбор структуры без сети:
// математика подписи, соответствие подписи файлу, цепочка, отзыв и квалифицированность
// сертификата НЕ проверяются (AGENTS.md, принцип 4; decisions.md, п. 8).

import type { AlgorithmInfo, SignatureInfo, SignatureSigner } from '@/rules/types';
import {
  bytesEqual,
  children,
  content,
  DerError,
  isContext,
  isUniversal,
  raw,
  readNode,
  readOid,
  readString,
  readTime,
  toHex,
  UNIVERSAL,
  type DerNode,
} from '@/utils/der';

/** Больше не читаем: подпись с цепочкой и списками отзыва (CAdES-X Long) укладывается с запасом. */
export const MAX_SIGNATURE_BYTES = 32 * 1024 * 1024;

const OID = {
  signedData: '1.2.840.113549.1.7.2',
  signingTime: '1.2.840.113549.1.9.5',
  signingCertificate: '1.2.840.113549.1.9.16.2.12',
  signingCertificateV2: '1.2.840.113549.1.9.16.2.47',
  signatureTimeStampToken: '1.2.840.113549.1.9.16.2.14',
  certValues: '1.2.840.113549.1.9.16.2.23',
  revocationValues: '1.2.840.113549.1.9.16.2.24',
  escTimeStamp: '1.2.840.113549.1.9.16.2.25',
  subjectKeyIdentifier: '2.5.29.14',
} as const;

const ALGORITHMS: Record<string, string> = {
  // хэш
  '1.2.643.7.1.1.2.2': 'ГОСТ Р 34.11-2012 (256 бит)',
  '1.2.643.7.1.1.2.3': 'ГОСТ Р 34.11-2012 (512 бит)',
  '1.2.643.2.2.9': 'ГОСТ Р 34.11-94',
  '2.16.840.1.101.3.4.2.1': 'SHA-256',
  '2.16.840.1.101.3.4.2.2': 'SHA-384',
  '2.16.840.1.101.3.4.2.3': 'SHA-512',
  '1.3.14.3.2.26': 'SHA-1',
  '1.2.840.113549.2.5': 'MD5',
  // подпись и ключ
  '1.2.643.7.1.1.1.1': 'ГОСТ Р 34.10-2012 (256 бит)',
  '1.2.643.7.1.1.1.2': 'ГОСТ Р 34.10-2012 (512 бит)',
  '1.2.643.7.1.1.3.2': 'ГОСТ Р 34.10-2012 с ГОСТ Р 34.11-2012 (256 бит)',
  '1.2.643.7.1.1.3.3': 'ГОСТ Р 34.10-2012 с ГОСТ Р 34.11-2012 (512 бит)',
  '1.2.643.2.2.19': 'ГОСТ Р 34.10-2001',
  '1.2.643.2.2.3': 'ГОСТ Р 34.10-2001 с ГОСТ Р 34.11-94',
  '1.2.840.113549.1.1.1': 'RSA',
  '1.2.840.113549.1.1.5': 'RSA с SHA-1',
  '1.2.840.113549.1.1.11': 'RSA с SHA-256',
  '1.2.840.113549.1.1.12': 'RSA с SHA-384',
  '1.2.840.113549.1.1.13': 'RSA с SHA-512',
  '1.2.840.10045.2.1': 'ECDSA',
  '1.2.840.10045.4.3.2': 'ECDSA с SHA-256',
  '1.2.840.10045.4.3.3': 'ECDSA с SHA-384',
  '1.2.840.10045.4.3.4': 'ECDSA с SHA-512',
};

export const algorithmInfo = (oid: string): AlgorithmInfo => ({
  oid,
  name: ALGORITHMS[oid] ?? oid,
  gost: oid.startsWith('1.2.643.'),
});

/** Атрибуты имени, которые показываем; ИНН, СНИЛС, ОГРН и почта не выводятся. */
const NAME_ATTRIBUTES: Record<string, string> = {
  '2.5.4.3': 'CN',
  '2.5.4.4': 'SN',
  '2.5.4.42': 'G',
  '2.5.4.12': 'T',
  '2.5.4.10': 'O',
  '2.5.4.11': 'OU',
  '2.5.4.7': 'L',
  '2.5.4.6': 'C',
};

type NameParts = { key: string; value: string }[];

function readName(bytes: Uint8Array, name: DerNode): NameParts {
  const parts: NameParts = [];
  for (const rdn of children(bytes, name)) {
    if (!isUniversal(rdn, UNIVERSAL.SET)) continue;
    for (const pair of children(bytes, rdn)) {
      const [type, value] = children(bytes, pair);
      if (!type || !value) continue;
      const key = NAME_ATTRIBUTES[readOid(bytes, type)];
      const text = readString(bytes, value);
      if (key && text) parts.push({ key, value: text.trim() });
    }
  }
  return parts;
}

const pick = (parts: NameParts, key: string) => parts.find((p) => p.key === key)?.value ?? null;

function personName(parts: NameParts): string | null {
  const surname = pick(parts, 'SN');
  const given = pick(parts, 'G');
  if (surname && given) return `${surname} ${given}`;
  return pick(parts, 'CN') ?? surname;
}

const formatName = (parts: NameParts): string | null =>
  parts.length ? parts.map((p) => `${p.key}=${p.value}`).join(', ') : null;

interface Certificate {
  issuer: Uint8Array;
  serial: Uint8Array;
  subjectKeyId: Uint8Array | null;
  subject: NameParts;
  issuerName: NameParts;
  validFrom: string | null;
  validTo: string | null;
}

function readCertificate(bytes: Uint8Array, node: DerNode): Certificate | null {
  if (!isUniversal(node, UNIVERSAL.SEQUENCE)) return null;
  const tbs = children(bytes, node)[0];
  if (!isUniversal(tbs, UNIVERSAL.SEQUENCE)) return null;
  const fields = children(bytes, tbs);
  if (isContext(fields[0], 0)) fields.shift(); // версия
  const [serial, , issuer, validity, subject] = fields;
  if (!isUniversal(serial, UNIVERSAL.INTEGER) || !issuer || !validity || !subject) return null;
  const [from, to] = children(bytes, validity);
  let subjectKeyId: Uint8Array | null = null;
  const extensions = fields.find((f) => isContext(f, 3));
  if (extensions) {
    const list = children(bytes, extensions)[0];
    for (const ext of list ? children(bytes, list) : []) {
      const [id, ...rest] = children(bytes, ext);
      const value = rest[rest.length - 1];
      if (!id || !isUniversal(value, UNIVERSAL.OCTET_STRING)) continue;
      if (readOid(bytes, id) === OID.subjectKeyIdentifier) {
        const inner = readNode(bytes, value.contentStart, value.contentEnd);
        subjectKeyId = content(bytes, inner);
      }
    }
  }
  return {
    issuer: raw(bytes, issuer),
    serial: content(bytes, serial),
    subjectKeyId,
    subject: readName(bytes, subject),
    issuerName: readName(bytes, issuer),
    validFrom: from ? readTime(bytes, from) : null,
    validTo: to ? readTime(bytes, to) : null,
  };
}

/** OID атрибутов из SET OF Attribute и значение signingTime, если есть. */
function readAttributes(bytes: Uint8Array, node: DerNode | undefined) {
  const oids = new Set<string>();
  let signingTime: string | null = null;
  for (const attr of node ? children(bytes, node) : []) {
    const [type, values] = children(bytes, attr);
    if (!type) continue;
    const oid = readOid(bytes, type);
    oids.add(oid);
    if (oid === OID.signingTime && values) {
      const first = children(bytes, values)[0];
      signingTime = first ? readTime(bytes, first) : null;
    }
  }
  return { oids, signingTime };
}

function signatureFormat(signed: Set<string>, unsigned: Set<string>): SignatureSigner['format'] {
  if (unsigned.has(OID.escTimeStamp) && unsigned.has(OID.certValues) && unsigned.has(OID.revocationValues)) {
    return 'CAdES-X Long Type 1';
  }
  if (unsigned.has(OID.signatureTimeStampToken)) return 'CAdES-T';
  if (signed.has(OID.signingCertificate) || signed.has(OID.signingCertificateV2)) return 'CAdES-BES';
  return 'CMS';
}

function readSigner(bytes: Uint8Array, node: DerNode, certificates: Certificate[]): SignatureSigner {
  const fields = children(bytes, node);
  const [, sid, digestAlgorithm] = fields;
  if (!sid || !isUniversal(digestAlgorithm, UNIVERSAL.SEQUENCE)) throw new DerError('неполный SignerInfo');
  let cert: Certificate | undefined;
  if (isUniversal(sid, UNIVERSAL.SEQUENCE)) {
    // IssuerAndSerialNumber
    const [issuer, serial] = children(bytes, sid);
    if (issuer && serial) {
      const issuerBytes = raw(bytes, issuer);
      const serialBytes = content(bytes, serial);
      cert = certificates.find((c) => bytesEqual(c.issuer, issuerBytes) && bytesEqual(c.serial, serialBytes));
    }
  } else if (isContext(sid, 0)) {
    // SubjectKeyIdentifier
    const keyId = content(bytes, sid);
    cert = certificates.find((c) => c.subjectKeyId && bytesEqual(c.subjectKeyId, keyId));
  }
  let i = 3;
  const signedAttrs = isContext(fields[i], 0) ? fields[i++] : undefined;
  const signatureAlgorithm = fields[i];
  const unsignedAttrs = fields.find((f, index) => index > i && isContext(f, 1));
  if (!isUniversal(signatureAlgorithm, UNIVERSAL.SEQUENCE)) throw new DerError('нет алгоритма подписи');
  const signed = readAttributes(bytes, signedAttrs);
  const unsigned = readAttributes(bytes, unsignedAttrs);
  const algorithm = (seq: DerNode) => {
    const id = children(bytes, seq)[0];
    if (!id) throw new DerError('пустой AlgorithmIdentifier');
    return algorithmInfo(readOid(bytes, id));
  };
  return {
    name: cert ? personName(cert.subject) : null,
    subject: cert ? formatName(cert.subject) : null,
    issuer: cert ? pick(cert.issuerName, 'CN') ?? pick(cert.issuerName, 'O') : null,
    serialNumber: cert ? toHex(cert.serial) : null,
    certificateValidFrom: cert?.validFrom ?? null,
    certificateValidTo: cert?.validTo ?? null,
    digestAlgorithm: algorithm(digestAlgorithm),
    signatureAlgorithm: algorithm(signatureAlgorithm),
    signingTime: signed.signingTime,
    format: signatureFormat(signed.oids, unsigned.oids),
  };
}

const PEM = /-----BEGIN [^-]+-----|-----END [^-]+-----/g;

/** Подпись бывает сохранена в base64 (с заголовками PEM или без) — тогда декодируем. */
function decodeText(bytes: Uint8Array): Uint8Array | null {
  const text = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 200)));
  if (!/^\s*(-----BEGIN |[A-Za-z0-9+/]{16})/.test(text)) return null;
  const body = new TextDecoder('latin1').decode(bytes).replace(PEM, '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(body)) return null;
  try {
    const binary = atob(body);
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

function parseDer(bytes: Uint8Array): SignatureInfo {
  const contentInfo = readNode(bytes, 0);
  if (!isUniversal(contentInfo, UNIVERSAL.SEQUENCE)) return { ok: false, reason: 'not-cms' };
  const [type, wrapped] = children(bytes, contentInfo);
  if (!isUniversal(type, UNIVERSAL.OID) || readOid(bytes, type) !== OID.signedData || !isContext(wrapped, 0)) {
    return { ok: false, reason: 'not-cms' };
  }
  const signedData = children(bytes, wrapped)[0];
  if (!isUniversal(signedData, UNIVERSAL.SEQUENCE)) return { ok: false, reason: 'not-cms' };
  const fields = children(bytes, signedData);
  const encap = fields[2];
  if (!isUniversal(encap, UNIVERSAL.SEQUENCE)) return { ok: false, reason: 'not-cms' };
  const detached = !children(bytes, encap).some((f) => isContext(f, 0));
  const certificates: Certificate[] = [];
  const certSet = fields.find((f) => isContext(f, 0));
  for (const node of certSet ? children(bytes, certSet) : []) {
    const cert = readCertificate(bytes, node);
    if (cert) certificates.push(cert);
  }
  const signerInfos = fields[fields.length - 1];
  if (!isUniversal(signerInfos, UNIVERSAL.SET)) return { ok: false, reason: 'not-cms' };
  const signers = children(bytes, signerInfos).map((s) => readSigner(bytes, s, certificates));
  return { ok: true, detached, signers };
}

/** Разбирает файл подписи. Не бросает исключений: испорченный файл — `{ ok: false }`. */
export function parseSignature(bytes: Uint8Array): SignatureInfo {
  const candidates = bytes[0] === 0x30 ? [bytes] : [];
  const decoded = bytes[0] === 0x30 ? null : decodeText(bytes);
  if (decoded) candidates.push(decoded);
  for (const data of candidates) {
    try {
      return parseDer(data);
    } catch {
      // испорченная или чужая структура: это не подпись CMS
    }
  }
  return { ok: false, reason: 'not-cms' };
}

/** Читает и разбирает файл подписи целиком (подписи маленькие; больше лимита — не читаем). */
export async function readSignature(file: Pick<Blob, 'arrayBuffer' | 'size'>): Promise<SignatureInfo> {
  if (file.size > MAX_SIGNATURE_BYTES) return { ok: false, reason: 'too-large' };
  return parseSignature(new Uint8Array(await file.arrayBuffer()));
}
