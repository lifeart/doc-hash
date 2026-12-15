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
}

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
  | 'E10_iul_missing'
  | 'W01_name_over_44'
  | 'W02_crc_leading_zero_dropped'
  | 'W03_same_name_other_folder'
  // 1.2
  | 'W04_fragment_gap'
  | 'W05_iul_not_named';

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
