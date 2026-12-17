import { DocumentField } from "./constants";

const storageKey = `doc-hash-persisted`;

type StorageKey = 'objectName' | 'fileHash' | 'algo' | 'crc32Case' | 'timeZone' | 'designation' | 'documentName' | 'version' | 'lastChangeNumber' | 'users' | 'checkProfile' | DocumentField;

// Ключи старых версий: `fileLink` хранил готовый DOCX как data URL.
const legacyKeys = ['fileLink'] as const;

export type WriteErrorListener = (key: StorageKey, error: unknown) => void;

const writeErrorListeners = new Set<WriteErrorListener>();

/** Подписка на ошибки записи (хранилище переполнено, запрещено и т. п.). Возвращает отписку. */
export function onWriteError(listener: WriteErrorListener): () => void {
  writeErrorListeners.add(listener);
  return () => {
    writeErrorListeners.delete(listener);
  };
}

function reportWriteError(key: StorageKey, error: unknown) {
  console.error(`doc-hash: не удалось сохранить "${key}" в localStorage`, error);
  writeErrorListeners.forEach((listener) => {
    try {
      listener(key, error);
    } catch (listenerError) {
      console.error(listenerError);
    }
  });
}

export function read(key: StorageKey, defaultValue: string): string {
  const accessKey = `${storageKey}/${key}`;
  try {
    return localStorage.getItem(accessKey) ?? String(defaultValue);
  } catch {
    return defaultValue;
  }
}

/** Пишет значение. При ошибке возвращает `false` и сообщает подписчикам `onWriteError`. */
export function write(key: StorageKey, rawValue: string | object): boolean {
  const value = typeof rawValue === 'string' ? rawValue : JSON.stringify(rawValue);
  const accessKey = `${storageKey}/${key}`;
  try {
    localStorage.setItem(accessKey, value);
    return true;
  } catch (e) {
    reportWriteError(key, e);
    return false;
  }
}

export function removeLegacyKeys() {
  for (const key of legacyKeys) {
    try {
      localStorage.removeItem(`${storageKey}/${key}`);
    } catch {
      // Не критично: localStorage может быть недоступен (запрет в настройках браузера).
    }
  }
}
