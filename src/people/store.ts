// Справочник подписантов в IndexedDB (через storage.ts). Только это устройство, без сети.
import { isStorageAvailable, storageGet, storageSet } from '@/utils/storage';
import { sanitizeStoredPeople } from './directory';
import type { Person } from './types';

export const PEOPLE_STORAGE_KEY = 'people/v1';

export async function loadPeople(): Promise<Person[]> {
  if (!isStorageAvailable()) return [];
  return sanitizeStoredPeople(await storageGet<unknown>(PEOPLE_STORAGE_KEY));
}

export async function savePeople(people: readonly Person[]): Promise<void> {
  // Копии объектов: в IndexedDB уходит structured clone, Uint8Array сохраняется как есть.
  await storageSet(PEOPLE_STORAGE_KEY, people.map((p) => ({ ...p })));
}
