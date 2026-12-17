// Контракт движка правил (задача 1.1). Движок получает только факты о файлах и не читает файлы сам.

export interface IulSigner { role: string; name: string; date: string }

/** Данные, извлеченные из УЛ (или введенные пользователем при создании УЛ в doc-hash). */
export interface IulData {
  designation: string;
  title: string;
  file_name: string;
  algorithm: string;
  checksum: string;
  size: string | null;
  changed_at: string | null;
  signers: IulSigner[];
}

export interface PackageEntry {
  /** Относительный путь с '/', первая часть — корневая папка пакета (как webkitRelativePath). */
  path: string;
  size: number;
  /** Время изменения файла, ISO 8601 со смещением. */
  mtime: string;
  /** CRC32 файла, 8 hex заглавными; null, если не считали. */
  crc32: string | null;
  /** Есть ли в PDF текстовый слой; null — не PDF или не проверяли. */
  hasTextLayer: boolean | null;
  /** Данные УЛ этого файла, если УЛ найден и разобран. */
  iul: IulData | null;
  virtual?: boolean;
  /** Только у файла подписи, если его удалось прочитать: что записано внутри (задача 1.4). */
  signature?: SignatureInfo;
  /** Число страниц PDF; нет или null — не PDF или не проверяли (задача 1.3). */
  pageCount?: number | null;
  /** Есть ли в PDF закладки (оглавление); нет или null — не проверяли (задача 1.3). */
  hasBookmarks?: boolean | null;
  /** Пользователь отметил файл как скан с бумажного оригинала: E03 не применяется (задача 1.3). */
  scannedOriginal?: boolean;
}

/** Алгоритм по OID; `gost` — отечественный (OID в ветке 1.2.643). */
export interface AlgorithmInfo {
  oid: string;
  /** Понятное имя или сам OID, если алгоритм неизвестен. */
  name: string;
  gost: boolean;
}

/**
 * Подписант из открепленной подписи CMS. Это то, что записано в файле, без проверки
 * математики подписи, цепочки сертификатов, отзыва и квалифицированности.
 */
export interface SignatureSigner {
  /** ФИО (SN + G) или CN сертификата; null — сертификата подписанта нет в файле. */
  name: string | null;
  /** Владелец сертификата: CN, SN, G, T, O, OU, L, C. Номера (ИНН, СНИЛС, ОГРН) не выводятся. */
  subject: string | null;
  /** Издатель сертификата (удостоверяющий центр), CN или O. */
  issuer: string | null;
  /** Серийный номер сертификата, hex заглавными. */
  serialNumber: string | null;
  /** Срок действия сертификата, ISO 8601 UTC. */
  certificateValidFrom: string | null;
  certificateValidTo: string | null;
  digestAlgorithm: AlgorithmInfo;
  signatureAlgorithm: AlgorithmInfo;
  /** Время подписания из подписанного атрибута signingTime (заявлено подписантом), ISO 8601 UTC. */
  signingTime: string | null;
  /** Формат по составу атрибутов: CMS без атрибутов CAdES, CAdES-BES, CAdES-T, CAdES-X Long Type 1. */
  format: 'CMS' | 'CAdES-BES' | 'CAdES-T' | 'CAdES-X Long Type 1';
}

export type SignatureInfo =
  /** detached — подпись открепленная (подписанного содержимого внутри нет). */
  | { ok: true; detached: boolean; signers: SignatureSigner[] }
  /** not-cms — файл не похож на подпись CMS; too-large — не читали из-за размера. */
  | { ok: false; reason: 'not-cms' | 'too-large' };

export type RuleCode =
  | 'E01_empty'
  | 'E02_no_section_in_name'
  | 'E03_no_text_layer'
  | 'E04_changed_after_signing'
  | 'E05_checksum_mismatch'
  | 'E06_signature_missing'
  | 'E07_orphan_signature'
  | 'E08_extension_not_allowed'
  | 'E09_over_80mb'
  | 'W01_name_over_44'
  | 'W02_crc_leading_zero_dropped'
  | 'W03_same_name_other_folder'
  // 1.2
  | 'W04_fragment_gap'
  | 'W05_iul_not_named'
  // задача 1.4: подписи
  | 'W07_signature_name_mismatch'
  // 1.3: PDF
  | 'W06_no_bookmarks'
  // было E10
  | 'W08_iul_missing';

export interface Finding {
  path: string;
  code: RuleCode;
  severity: 'error' | 'warning';
}

export interface RuleOptions {
  /** federal — общие правила; crimea — плюс лимит 44 символа на имя файла. */
  profile?: 'federal' | 'crimea';
  /** Часовой пояс для даты изменения файла; по умолчанию Europe/Moscow. */
  timeZone?: string;
}

/** Профиль требований экспертизы. */
export type Profile = NonNullable<RuleOptions['profile']>;

export type Severity = Finding['severity'];
