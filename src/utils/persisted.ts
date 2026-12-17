import { DocumentField } from "./constants";

const storageKey = `doc-hash-persisted`;

type StorageKey = 'objectName' | 'fileHash' | 'algo' | 'crc32Case' | 'timeZone' | 'designation' | 'documentName' | 'version' | 'lastChangeNumber' | 'users' | 'checkProfile' | DocumentField;

// Ключи, которые писали старые версии и которые больше не нужны.
// `fileLink` хранил готовый DOCX как data URL (до задачи 0.2).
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

export function remove(key: StorageKey) {
  removeRaw(`${storageKey}/${key}`);
}

/** Удаляет ключи, которые писали старые версии приложения (DOCX как data URL и т. п.). */
export function removeLegacyKeys() {
  legacyKeys.forEach((key) => removeRaw(`${storageKey}/${key}`));
}

function removeRaw(accessKey: string) {
  try {
    localStorage.removeItem(accessKey);
  } catch {
    // Не критично: localStorage может быть недоступен (запрет в настройках браузера).
  }
}
