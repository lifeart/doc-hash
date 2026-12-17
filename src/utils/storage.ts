// Хранилище данных приложения в IndexedDB (задача 0.2).
// Нужно для будущего реестра проекта и всего, что не помещается в localStorage.
// Сеть не используется: данные остаются в браузере пользователя.
import {
  createStore,
  del,
  get,
  keys,
  set,
  type UseStore,
} from 'idb-keyval';

export const STORAGE_DB_NAME = 'doc-hash';
export const STORAGE_STORE_NAME = 'kv';

let store: UseStore | null = null;

export function isStorageAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function getStore(): UseStore {
  if (!isStorageAvailable()) {
    throw new Error('IndexedDB недоступен в этом окружении');
  }
  if (store === null) {
    store = createStore(STORAGE_DB_NAME, STORAGE_STORE_NAME);
  }
  return store;
}

export async function storageGet<T>(key: string): Promise<T | undefined> {
  return get<T>(key, getStore());
}

export async function storageSet<T>(key: string, value: T): Promise<void> {
  await set(key, value, getStore());
  // Просим стойкое хранилище при первой реальной записи, а не при старте:
  // до этого хранить нечего, а Firefox показывает на persist() запрос.
  void requestPersistentStorage();
}

export async function storageDelete(key: string): Promise<void> {
  await del(key, getStore());
}

export async function storageKeys(): Promise<string[]> {
  const all = await keys(getStore());
  return all.filter((key): key is string => typeof key === 'string');
}

let persistRequest: Promise<boolean> | null = null;

/**
 * Просит браузер не вытеснять данные сайта (`navigator.storage.persist()`).
 * Вызывается один раз за сессию; `true`, если хранилище уже стойкое или браузер согласился.
 */
export function requestPersistentStorage(): Promise<boolean> {
  if (persistRequest === null) {
    persistRequest = doRequestPersistentStorage();
  }
  return persistRequest;
}

async function doRequestPersistentStorage(): Promise<boolean> {
  const storageManager =
    typeof navigator !== 'undefined' ? navigator.storage : undefined;
  if (!storageManager || typeof storageManager.persist !== 'function') {
    return false;
  }
  try {
    if (
      typeof storageManager.persisted === 'function' &&
      (await storageManager.persisted())
    ) {
      return true;
    }
    return await storageManager.persist();
  } catch {
    return false;
  }
}
