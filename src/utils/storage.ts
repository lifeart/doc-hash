// Хранилище данных приложения в IndexedDB — для того, что не помещается в localStorage
// (справочник людей). Сеть не используется: данные остаются в браузере пользователя.
import {
  createStore,
  del,
  get,
  keys,
  set,
  type UseStore,
} from 'idb-keyval';

const STORAGE_DB_NAME = 'doc-hash';
const STORAGE_STORE_NAME = 'kv';

let store: UseStore | null = null;

export function isStorageAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function getStore(): UseStore {
  if (!isStorageAvailable()) {
    throw new Error('IndexedDB недоступен в этом окружении');
  }
  store ??= createStore(STORAGE_DB_NAME, STORAGE_STORE_NAME);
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

/** Просит браузер не вытеснять данные сайта, один раз за сессию. */
function requestPersistentStorage(): Promise<boolean> {
  persistRequest ??= persist();
  return persistRequest;
}

async function persist(): Promise<boolean> {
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
